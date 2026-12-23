-- ==============================================================================
-- CƠ SỞ DỮ LIỆU SUPABASE MEDWARD PRO - CHUẨN HÓA TOÀN DIỆN 2026
-- Hệ thống Quản lý Bệnh nhân Nội trú, Bàn giao Lâm sàng & Đồng bộ Đa thiết bị
-- (Laptop <-> Mobile Realtime Sync, Multi-Doctor Workspaces & Date Partitions)
-- ==============================================================================

-- 1. BẬT EXTENSION CẦN THIẾT
create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- ==============================================================================
-- 2. BẢNG HỒ SƠ BÁC SĨ (PROFILES)
-- ==============================================================================
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  email text,
  username text unique,
  full_name text not null default '',
  title text default 'Bác sĩ điều trị',
  department text default 'Khoa Nhiễm',
  hospital text default 'Bệnh viện Đa khoa Khu vực Thủ Đức',
  phone text default '',
  role text default 'doctor',            -- 'admin' (BS. Đông) | 'doctor' | 'nurse'
  pin text,                              -- Cột cũ (đã thay bằng pin_hash, giữ null để tương thích)
  pin_hash text,                         -- Mã PIN đã băm bcrypt trên server (không trả ra client)
  is_active boolean default true,
  storage_limit_mb integer default 100,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- username đã có unique constraint (profiles_username_key) -> chỉ cần expression index lower(username) & email
create index if not exists idx_profiles_lower_username on public.profiles(lower(username));
create index if not exists idx_profiles_email on public.profiles(email) where email is not null and email <> '';
create index if not exists idx_profiles_role on public.profiles(role);

-- ==============================================================================
-- 3. BẢNG QUẢN LÝ NGÀY LÀM VIỆC & CA TRỰC (WORK_DAYS)
-- Đồng bộ Active Date thống nhất giữa Laptop và Mobile
-- ==============================================================================
create table if not exists public.work_days (
  report_date date primary key default current_date,
  department text not null default 'Khoa Nhiễm',
  status text not null default 'active',  -- 'active' (ngày đang làm) | 'archived' (ngày cũ đã khóa)
  doctor_on_duty text default '',        -- Bác sĩ trưởng tua trực
  total_patients integer default 0,
  handover_notes text default '',
  created_by uuid,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_work_days_active_date on public.work_days(report_date desc) where status = 'active';

-- ==============================================================================
-- 4. BẢNG DANH SÁCH BỆNH NHÂN & Y LỆNH (PATIENTS)
-- Phân vùng dữ liệu theo report_date để tách biệt ngày cũ và ngày mới
-- ==============================================================================
create table if not exists public.patients (
  id uuid default gen_random_uuid() primary key,
  patient_uid uuid not null default gen_random_uuid(), -- ĐỊNH DANH NGƯỜI BỆNH XUYÊN SUỐT CÁC NGÀY
  report_date date not null default current_date,  -- PHÂN VÙNG THEO NGÀY (CỐT LÕI)
  user_id uuid,
  department text default 'Khoa Nhiễm',
  
  -- THÔNG TIN HÀNH CHÍNH
  phong_giuong text not null default '',
  ten text not null default '',
  nam_sinh_tuoi text default '',
  chan_doan text default '',
  
  -- LÂM SÀNG, CLS VÀ Y LỆNH
  trieu_chung text default '',          -- (S) Triệu chứng cơ năng
  kham_lam_sang text default '',        -- (O) Triệu chứng thực thể / Khám lâm sàng
  cls text default '',                  -- Chuỗi tương thích ngược
  cls_hien_co text default '',          -- CLS hiện có
  cls_can_lam text default '',          -- CLS cần làm thêm
  y_lenh text default '',               -- (P) Y lệnh điều trị chính
  them_thuoc text default '',           -- Thuốc bổ sung trong ngày
  dengue_trends jsonb default '[]'::jsonb, -- Theo dõi diễn tiến Hct & Tiểu cầu (SXH)
  clinical_dates jsonb default '{}'::jsonb, -- Ngày nhập viện, ngày khởi phát sốt SXH Dengue, lịch dùng kháng sinh
  
  -- BÁC SĨ PHỤ TRÁCH
  doctor_id text default 'doc_dongnh',
  doctor_name text default 'BS. Nguyễn Hữu Đông',
  sort_order integer default 0,
  
  -- TRẠNG THÁI NẰM VIỆN & QUẢN TRỊ
  is_discharged boolean default false,  -- Đã ra viện / chuyển viện
  is_deleted boolean default false,     -- Soft delete chống lỗi Zombie record
  
  -- THÔNG TIN BÀN GIAO LÂM SÀNG (HANDOVER)
  handover_status text default 'none',  -- 'none' | 'pending' | 'critical' | 'resolved'
  handover_issues text default '',
  handover_actions text default '',
  handover_by text default '',
  handover_by_id uuid,
  handover_at timestamp with time zone,
  handover_resolved_by text default '',
  handover_resolved_at timestamp with time zone,
  
  -- KIỂM SOÁT ĐỒNG BỘ ĐA THIẾT BỊ
  version bigint default 1,
  last_client_id text default '',
  client_updated_at timestamp with time zone default timezone('utc'::text, now()),
  
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Bổ sung cột mới cho bảng đã tồn tại từ phiên bản trước
alter table public.patients add column if not exists patient_uid uuid;
update public.patients set patient_uid = id where patient_uid is null;
alter table public.patients alter column patient_uid set default gen_random_uuid();
alter table public.patients alter column patient_uid set not null;
alter table public.patients add column if not exists dengue_trends jsonb default '[]'::jsonb;
alter table public.patients add column if not exists clinical_dates jsonb default '{}'::jsonb;

-- INDEXES TỐI ƯU TRUY VẤN THEO NGÀY, BÁC SĨ, ROLLOVER & RETENTION (SUPABASE BEST PRACTICES)
create unique index if not exists idx_patients_uid_report_date on public.patients(patient_uid, report_date);
create index if not exists idx_patients_report_date_order on public.patients(report_date, sort_order, created_at);
create index if not exists idx_patients_date_doctor_active on public.patients(report_date, doctor_id, sort_order) where is_deleted = false;
create index if not exists idx_patients_date_deleted on public.patients(report_date, is_deleted);
create index if not exists idx_patients_active_rollover on public.patients(report_date desc, sort_order asc) where is_deleted = false and (is_discharged is null or is_discharged = false);
create index if not exists idx_patients_purgeable_date on public.patients(report_date desc) where is_deleted = true or is_discharged = true;
create index if not exists idx_patients_handover_active on public.patients(report_date, handover_status) where is_deleted = false and handover_status <> 'none';

-- ==============================================================================
-- 5. BẢNG NHẬT KÝ BÀN GIAO TRỰC TOÀN KHOA (HANDOVER_LOGS)
-- Đồng bộ lịch sử bàn giao giao ban ca trực giữa Laptop và Mobile
-- ==============================================================================
create table if not exists public.handover_logs (
  id uuid default gen_random_uuid() primary key,
  patient_id uuid references public.patients(id) on delete cascade,
  report_date date not null default current_date,
  patient_name text not null default '',
  phong_giuong text default '',
  status text not null default 'pending',
  issues text default '',
  actions text default '',
  doctor_from text default '',
  doctor_to text default '',
  resolved_by text default '',
  resolved_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_handover_logs_date on public.handover_logs(report_date);
create index if not exists idx_handover_logs_patient_id on public.handover_logs(patient_id);

-- ==============================================================================
-- 6. BẢNG THIẾT LẬP KHOA PHÒNG & TIÊU ĐỀ (DEPARTMENT_SETTINGS)
-- ==============================================================================
create table if not exists public.department_settings (
  id uuid default gen_random_uuid() primary key,
  department text not null default 'Khoa Nhiễm',
  hospital text not null default 'Bệnh viện Đa khoa Khu vực Thủ Đức',
  unit text not null default 'Sở Y tế TP. Hồ Chí Minh',
  main_title text not null default 'BẢNG THEO DÕI & Y LỆNH BỆNH NHÂN NỘI TRÚ',
  sub_title text not null default '(Giao ban - Đi buồng - Theo dõi SOAP lâm sàng & Bàn giao trực)',
  active_date date default current_date,  -- Ngày trực hiện hành đồng bộ cho cả khoa
  updated_by uuid,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_department_settings_updated_at on public.department_settings(updated_at desc);

-- ==============================================================================
-- 7. CẤP QUYỀN TRUY CẬP (GRANTS) — CHẶN ANON TRUY CẬP TRỰC TIẾP BẢNG LÂM SÀNG
-- ==============================================================================
grant usage on schema public to anon, authenticated;
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on public.patients to authenticated;
grant select, insert, update, delete on public.work_days to authenticated;
grant select, insert, update, delete on public.handover_logs to authenticated;
grant select, insert, update, delete on public.department_settings to authenticated;
grant select (id, email, username, full_name, title, department, hospital, phone, role, is_active, storage_limit_mb, created_at, updated_at),
      insert, update, delete on public.profiles to authenticated;
revoke select (pin, pin_hash) on public.profiles from public, anon, authenticated;
grant all on all sequences in schema public to authenticated;

-- ==============================================================================
-- 8. THIẾT LẬP BẢO MẬT ROW LEVEL SECURITY (RLS) — CHỈ CHO PHÉP AUTHENTICATED
-- ==============================================================================
alter table public.profiles enable row level security;
alter table public.work_days enable row level security;
alter table public.patients enable row level security;
alter table public.handover_logs enable row level security;
alter table public.department_settings enable row level security;

drop policy if exists "Profiles access policy" on public.profiles;
drop policy if exists "Profiles authenticated policy" on public.profiles;
create policy "Profiles authenticated policy" on public.profiles
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

drop policy if exists "Work days access policy" on public.work_days;
drop policy if exists "Work days authenticated policy" on public.work_days;
create policy "Work days authenticated policy" on public.work_days
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

drop policy if exists "Patients access policy" on public.patients;
drop policy if exists "Patients authenticated policy" on public.patients;
create policy "Patients authenticated policy" on public.patients
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

drop policy if exists "Handover logs access policy" on public.handover_logs;
drop policy if exists "Handover logs authenticated policy" on public.handover_logs;
create policy "Handover logs authenticated policy" on public.handover_logs
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

drop policy if exists "Department settings access policy" on public.department_settings;
drop policy if exists "Department settings authenticated policy" on public.department_settings;
create policy "Department settings authenticated policy" on public.department_settings
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

-- ==============================================================================
-- 8B. RPC BẢO MẬT DANH BẠ BÁC SĨ & XÁC THỰC PIN (ĐỒNG BỘ VỚI MIGRATION 2026)
-- ==============================================================================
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

  -- Kiểm tra quyền quản trị viên của người gọi dựa trên hồ sơ trong DB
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

  -- Chỉ Admin mới được sửa hồ sơ người khác hoặc cấp quyền admin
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

-- ==============================================================================
-- 9. KÍCH HOẠT REPLICA IDENTITY FULL & SUPABASE REALTIME AN TOÀN
-- KHÔNG đưa bảng profiles vào Realtime để tránh lộ thông tin tài khoản
-- ==============================================================================
alter table public.patients replica identity full;
alter table public.work_days replica identity full;
alter table public.handover_logs replica identity full;
alter table public.department_settings replica identity full;

-- Đăng ký bảng vào publication supabase_realtime an toàn (idempotent)
do $$
declare
  tbl text;
  tables text[] := array['patients', 'work_days', 'handover_logs', 'department_settings'];
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  -- Gỡ profiles khỏi realtime nếu từng đăng ký trước đây
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles'
  ) then
    alter publication supabase_realtime drop table public.profiles;
  end if;

  foreach tbl in array tables loop
    if not exists (
      select 1 from pg_publication_tables 
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

-- ==============================================================================
-- 10. TRIGGERS TỰ ĐỘNG CẬP NHẬT UPDATED_AT & TĂNG VERSION
-- ==============================================================================
create or replace function public.handle_patient_sync_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = timezone('utc'::text, now());
  if old is not null then
    new.version = coalesce(old.version, 0) + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists set_patients_version_sync on public.patients;
create trigger set_patients_version_sync
  before update on public.patients
  for each row execute function public.handle_patient_sync_version();

create or replace function public.handle_general_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = timezone('utc'::text, now());
  return new;
end;
$$;

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_general_updated_at();

drop trigger if exists set_work_days_updated_at on public.work_days;
create trigger set_work_days_updated_at
  before update on public.work_days
  for each row execute function public.handle_general_updated_at();

drop trigger if exists set_department_settings_updated_at on public.department_settings;
create trigger set_department_settings_updated_at
  before update on public.department_settings
  for each row execute function public.handle_general_updated_at();

-- ==============================================================================
-- 11. DỌN DỮ LIỆU CŨ TRÊN SUPABASE (GIỮ LẠI HÔM NAY & 1 NGÀY TRƯỚC ĐÓ)
-- VD: Hôm nay 17/12 (giờ Việt Nam) -> Giữ 17/12 & 16/12, xóa dữ liệu <= 15/12
-- Không ảnh hưởng đến bảng profiles (bác sĩ) và department_settings (khoa phòng)
-- ==============================================================================

-- Gỡ bỏ trigger tự động cũ nếu trước đây đã tạo
drop trigger if exists trg_auto_purge_patients on public.patients;
drop function if exists public.trigger_auto_purge_old_data();
drop function if exists public.purge_old_medical_data();

-- Hàm xóa dữ liệu cũ theo số ngày giữ lại trước hôm nay (mặc định keep_previous_days = 1)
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
  -- Kiểm tra xác thực thực tế (session_user/auth.jwt thay vì current_user vốn luôn là postgres trong SECURITY DEFINER)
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

-- (Tùy chọn) Nếu bật extension pg_cron trên Supabase để tự động chạy 00:05 giờ VN (17:05 UTC):
-- select cron.schedule('medward_daily_purge_old_data', '5 17 * * *', $$select public.purge_old_medical_data(1);$$);
