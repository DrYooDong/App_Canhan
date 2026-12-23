-- ==============================================================================
-- MIGRATION 2026: TÁCH BẢN GHI THEO NGÀY (LỖI 1) & SIẾT BẢO MẬT RLS/PIN (LỖI 4)
-- Chạy an toàn nhiều lần (idempotent) trong Supabase SQL Editor.
-- ==============================================================================

-- Bật extension pgcrypto để băm mã PIN bằng bcrypt trên server
create extension if not exists "pgcrypto";

-- ==============================================================================
-- PHẦN A (LỖI 1): TÁCH BẢN GHI NGƯỜI BỆNH THEO NGÀY (patient_uid + report_date)
-- Mỗi ngày một dòng riêng (id riêng), liên kết cùng người bệnh qua patient_uid
-- ==============================================================================
alter table public.patients add column if not exists patient_uid uuid;

-- Backfill dữ liệu cũ: gán patient_uid = id cho các bản ghi hiện có
update public.patients
set patient_uid = id
where patient_uid is null;

alter table public.patients alter column patient_uid set default gen_random_uuid();
alter table public.patients alter column patient_uid set not null;

create index if not exists idx_patients_patient_uid on public.patients(patient_uid);

-- Nếu từng có trùng (patient_uid, report_date), giữ bản ghi updated_at mới nhất trước khi tạo unique index
delete from public.patients p
using public.patients dup
where p.patient_uid = dup.patient_uid
  and p.report_date = dup.report_date
  and p.id <> dup.id
  and (
    p.updated_at < dup.updated_at
    or (p.updated_at = dup.updated_at and p.id::text < dup.id::text)
  );

create unique index if not exists idx_patients_uid_report_date
  on public.patients(patient_uid, report_date);

-- ==============================================================================
-- PHẦN B (LỖI 4): BĂM PIN, ẨN CỘT NHẠY CẢM & GỠ PROFILES KHỎI REALTIME
-- ==============================================================================
alter table public.profiles add column if not exists pin_hash text;

-- Chuyển toàn bộ PIN chữ thường hiện có sang bcrypt hash, sau đó xóa chữ thường
update public.profiles
set pin_hash = crypt(pin, gen_salt('bf'))
where pin is not null
  and length(trim(pin)) > 0
  and (pin_hash is null or pin_hash = '');

update public.profiles
set pin = null
where pin_hash is not null;

-- Khởi tạo sẵn tài khoản quản trị mặc định (BS. Nguyễn Hữu Đông, PIN: 123456) nếu chưa tồn tại trong profiles
insert into public.profiles (
  username, email, full_name, title, department, hospital, phone,
  role, pin, pin_hash, is_active, storage_limit_mb
)
values (
  'dongnh',
  'nguyenhuudongy18@gmail.com',
  'BS. Nguyễn Hữu Đông',
  'Bác sĩ điều trị / Trưởng tua',
  'Khoa Nhiễm',
  'BV ĐKKV Thủ Đức',
  '0988.765.432',
  'admin',
  null,
  crypt('123456', gen_salt('bf')),
  true,
  100
)
on conflict (username) do nothing;

-- Gỡ bảng profiles khỏi publication supabase_realtime (không phát thông tin tài khoản qua Realtime)
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    alter publication supabase_realtime drop table public.profiles;
  end if;
end $$;

-- Thu hồi quyền đọc trực tiếp cột pin và pin_hash trên bảng profiles
revoke select (pin, pin_hash) on public.profiles from public, anon, authenticated;

-- RPC 1: Lấy danh bạ bác sĩ an toàn cho màn hình khóa (KHÔNG trả về pin, pin_hash)
create or replace function public.get_department_doctors()
returns table (
  id uuid,
  username text,
  email text,
  full_name text,
  title text,
  department text,
  hospital text,
  phone text,
  role text,
  is_active boolean,
  storage_limit_mb integer
)
language sql
security definer
set search_path = public
as $$
  select
    p.id,
    p.username,
    p.email,
    p.full_name,
    p.title,
    p.department,
    p.hospital,
    p.phone,
    p.role,
    coalesce(p.is_active, true) as is_active,
    coalesce(p.storage_limit_mb, 100) as storage_limit_mb
  from public.profiles p
  where coalesce(p.is_active, true) = true
  order by p.full_name asc;
$$;

grant execute on function public.get_department_doctors() to anon, authenticated;

-- RPC 2: Xác thực mã PIN trên server (chỉ trả về true/false, không lộ PIN hay hash)
create or replace function public.verify_doctor_pin(p_username text, p_pin text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
  v_plain text;
begin
  if p_username is null or p_pin is null or length(trim(p_pin)) = 0 then
    return false;
  end if;

  select pin_hash, pin
  into v_hash, v_plain
  from public.profiles
  where lower(username) = lower(trim(p_username))
    and coalesce(is_active, true) = true
  limit 1;

  if not found then
    return false;
  end if;

  if v_hash is not null and length(v_hash) > 0 then
    return v_hash = crypt(trim(p_pin), v_hash);
  end if;

  if v_plain is not null and length(v_plain) > 0 then
    return trim(p_pin) = v_plain;
  end if;

  return false;
end;
$$;

grant execute on function public.verify_doctor_pin(text, text) to anon, authenticated;

-- RPC 3: Tạo/cập nhật hồ sơ bác sĩ và băm PIN ngay trên server
create or replace function public.upsert_doctor_profile(
  p_username text,
  p_email text default '',
  p_full_name text default 'Bác sĩ điều trị',
  p_title text default 'Bác sĩ điều trị',
  p_department text default 'Khoa Nhiễm',
  p_hospital text default 'Bệnh viện Đa khoa Khu vực Thủ Đức',
  p_phone text default '',
  p_role text default 'doctor',
  p_pin text default null,
  p_storage_limit_mb integer default 100,
  p_profile_id uuid default null
)
returns table (
  id uuid,
  username text,
  email text,
  full_name text,
  title text,
  department text,
  hospital text,
  phone text,
  role text,
  storage_limit_mb integer
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_clean_user text := lower(trim(coalesce(p_username, '')));
  v_hash text := null;
  v_id uuid;
  v_caller_uid uuid := (select auth.uid());
  v_caller_email text := lower(coalesce((select auth.jwt()->>'email'), ''));
  v_caller_is_admin boolean := false;
  v_existing_id uuid;
  v_existing_role text;
  v_target_role text;
begin
  if v_caller_uid is null or coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = true then
    raise exception 'Authentication required';
  end if;

  if v_clean_user = '' then
    raise exception 'username is required';
  end if;

  select exists(
    select 1 from public.profiles pr
    where pr.role = 'admin'
      and (
        pr.id = v_caller_uid
        or (v_caller_email <> '' and lower(coalesce(pr.email, '')) = v_caller_email)
        or (lower(pr.username) = 'dongnh' and v_caller_email in ('dongnh@thuduchospital.vn', 'nguyenhuudongy18@gmail.com'))
      )
  ) into v_caller_is_admin;

  select pr.id, pr.role into v_existing_id, v_existing_role
  from public.profiles pr
  where lower(pr.username) = v_clean_user
  limit 1;

  if v_existing_id is not null and not v_caller_is_admin then
    if v_existing_id <> v_caller_uid and lower(coalesce((select pr2.email from public.profiles pr2 where pr2.id = v_existing_id), '')) <> v_caller_email then
      raise exception 'Permission denied: cannot modify another doctor profile';
    end if;
  end if;

  v_target_role := case
    when v_caller_is_admin then coalesce(p_role, v_existing_role, 'doctor')
    when v_clean_user = 'dongnh' and v_caller_email in ('dongnh@thuduchospital.vn', 'nguyenhuudongy18@gmail.com') then 'admin'
    else coalesce(v_existing_role, 'doctor')
  end;

  if p_pin is not null and length(trim(p_pin)) > 0 then
    v_hash := crypt(trim(p_pin), gen_salt('bf'));
  end if;

  insert into public.profiles (
    id, username, email, full_name, title, department, hospital, phone,
    role, pin, pin_hash, storage_limit_mb, updated_at
  )
  values (
    coalesce(p_profile_id, v_existing_id, gen_random_uuid()),
    v_clean_user,
    coalesce(p_email, ''),
    coalesce(p_full_name, 'Bác sĩ điều trị'),
    coalesce(p_title, 'Bác sĩ điều trị'),
    coalesce(p_department, 'Khoa Nhiễm'),
    coalesce(p_hospital, 'Bệnh viện Đa khoa Khu vực Thủ Đức'),
    coalesce(p_phone, ''),
    v_target_role,
    null,
    coalesce(v_hash, crypt('123456', gen_salt('bf'))),
    coalesce(p_storage_limit_mb, 100),
    timezone('utc'::text, now())
  )
  on conflict (username) do update set
    email = case when excluded.email <> '' then excluded.email else public.profiles.email end,
    full_name = excluded.full_name,
    title = excluded.title,
    department = excluded.department,
    hospital = excluded.hospital,
    phone = excluded.phone,
    role = v_target_role,
    pin = null,
    pin_hash = coalesce(v_hash, public.profiles.pin_hash),
    storage_limit_mb = excluded.storage_limit_mb,
    updated_at = timezone('utc'::text, now())
  returning public.profiles.id into v_id;

  return query
  select
    pr.id, pr.username, pr.email, pr.full_name, pr.title,
    pr.department, pr.hospital, pr.phone, pr.role, pr.storage_limit_mb
  from public.profiles pr
  where pr.id = v_id;
end;
$$;

revoke execute on function public.upsert_doctor_profile(text, text, text, text, text, text, text, text, text, integer, uuid) from public;
grant execute on function public.upsert_doctor_profile(text, text, text, text, text, text, text, text, text, integer, uuid) to authenticated;

-- ==============================================================================
-- PHẦN C (LỖI 4): SIẾT QUYỀN & RLS — CHỈ CHO PHÉP PHIÊN ĐÃ XÁC THỰC (authenticated)
-- Lưu ý trước khi chạy Phần C:
--   Vào Supabase Dashboard -> Authentication -> Providers -> Email:
--   Tắt "Confirm email" (hoặc bật "Allow anonymous sign-ins") để app tự tạo phiên
--   Supabase Auth khi bác sĩ mở khóa bằng PIN.
-- ==============================================================================

-- Thu hồi toàn bộ quyền bảng lâm sàng của anon
revoke all on public.patients from anon;
revoke all on public.work_days from anon;
revoke all on public.handover_logs from anon;
revoke all on public.department_settings from anon;
revoke all on public.profiles from anon;

-- Chỉ cấp quyền bảng cho người dùng đã xác thực (authenticated)
grant select, insert, update, delete on public.patients to authenticated;
grant select, insert, update, delete on public.work_days to authenticated;
grant select, insert, update, delete on public.handover_logs to authenticated;
grant select, insert, update, delete on public.department_settings to authenticated;
grant select (id, email, username, full_name, title, department, hospital, phone, role, is_active, storage_limit_mb, created_at, updated_at),
      insert, update, delete on public.profiles to authenticated;

-- Cập nhật RLS policies: CHỈ authenticated (chặn hoàn toàn anon truy cập trực tiếp bằng anon key)
drop policy if exists "Profiles access policy" on public.profiles;
drop policy if exists "Profiles authenticated policy" on public.profiles;
create policy "Profiles authenticated policy" on public.profiles
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "Work days access policy" on public.work_days;
drop policy if exists "Work days authenticated policy" on public.work_days;
create policy "Work days authenticated policy" on public.work_days
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "Patients access policy" on public.patients;
drop policy if exists "Patients authenticated policy" on public.patients;
create policy "Patients authenticated policy" on public.patients
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "Handover logs access policy" on public.handover_logs;
drop policy if exists "Handover logs authenticated policy" on public.handover_logs;
create policy "Handover logs authenticated policy" on public.handover_logs
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

drop policy if exists "Department settings access policy" on public.department_settings;
drop policy if exists "Department settings authenticated policy" on public.department_settings;
create policy "Department settings authenticated policy" on public.department_settings
  for all to authenticated
  using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');

-- Tạo hoặc cập nhật hàm dọn dữ liệu cũ an toàn (chỉ xóa ca đã xóa mềm hoặc đã ra viện) và chỉ cho authenticated gọi
create or replace function public.purge_old_medical_data(keep_previous_days integer default 1)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_keep integer := greatest(0, coalesce(keep_previous_days, 1));
  v_cutoff date := (v_today - v_keep);
  v_deleted_logs integer := 0;
  v_deleted_patients integer := 0;
  v_deleted_work_days integer := 0;
begin
  if session_user = 'authenticator' and ((select auth.uid()) is null or coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = true) then
    raise exception 'Authentication required';
  end if;

  delete from public.handover_logs where report_date < v_cutoff;
  get diagnostics v_deleted_logs = row_count;

  -- Xóa an toàn bản ghi cũ (< v_cutoff) theo chuỗi patient_uid (chống hồi sinh Zombie sau khi tách ngày):
  --   1) Bản ghi thuộc ngày cũ hơn bản ghi mới nhất của cùng người bệnh (đã rollover sang ngày mới hơn) -> xóa snapshot cũ
  --   2) Bản ghi mới nhất của người bệnh nằm trước v_cutoff VÀ đã xóa mềm / đã ra viện -> xóa toàn bộ chuỗi lịch sử
  --   3) Giữ nguyên bản ghi mới nhất của ca ĐANG ĐIỀU TRỊ nằm ở ngày cũ (< v_cutoff) để lần mở app tới vẫn tự chuyển ngày
  with latest_per_uid as (
    select distinct on (coalesce(patient_uid, id))
      coalesce(patient_uid, id) as uid_key,
      report_date as latest_date,
      (
        coalesce(is_deleted, false) = true
        or coalesce(is_discharged, false) = true
        or lower(coalesce(handover_status, '')) = 'discharged'
      ) as latest_closed
    from public.patients
    order by coalesce(patient_uid, id), report_date desc, updated_at desc, id desc
  )
  delete from public.patients p
  using latest_per_uid l
  where coalesce(p.patient_uid, p.id) = l.uid_key
    and p.report_date < v_cutoff
    and (
      p.report_date < l.latest_date
      or l.latest_closed = true
    );
  get diagnostics v_deleted_patients = row_count;

  delete from public.work_days where report_date < v_cutoff;
  get diagnostics v_deleted_work_days = row_count;

  return jsonb_build_object(
    'today', v_today,
    'cutoff_date', v_cutoff,
    'handover_logs_deleted', v_deleted_logs,
    'patients_deleted', v_deleted_patients,
    'work_days_deleted', v_deleted_work_days
  );
end;
$$;

revoke execute on function public.purge_old_medical_data(integer) from public, anon;
grant execute on function public.purge_old_medical_data(integer) to authenticated;
