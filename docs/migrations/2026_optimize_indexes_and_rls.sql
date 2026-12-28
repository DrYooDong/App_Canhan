-- ==============================================================================
-- MIGRATION 2026: TỐI ƯU INDEXES, TRUY VẤN POSTGRES & HIỆU NĂNG RLS (SUPABASE)
-- Áp dụng Supabase Postgres Best Practices:
--   1. Thêm Foreign Key Index còn thiếu (handover_logs.patient_id)
--   2. Gỡ các index dư thừa gây chậm INSERT/UPDATE
--   3. Tạo Composite & Partial Index khớp đúng mệnh đề WHERE/ORDER BY của ứng dụng
--   4. Thay auth.role() (deprecated) bằng (select auth.uid()) is not null (InitPlan)
--   5. Cố định search_path cho toàn bộ trigger/function & kiểm tra auth.uid() trong SECURITY DEFINER
-- Chạy an toàn nhiều lần (idempotent) trong Supabase SQL Editor.
-- ==============================================================================

-- ==============================================================================
-- 1. FOREIGN KEY INDEX CÒN THIẾU (tránh Seq Scan khi DELETE CASCADE)
-- ==============================================================================
create index if not exists idx_handover_logs_patient_id
  on public.handover_logs (patient_id);

-- ==============================================================================
-- 2. GỠ CÁC INDEX DƯ THỪA (trùng lặp leftmost prefix / unique constraint)
-- ==============================================================================
-- Đã có unique index idx_patients_uid_report_date(patient_uid, report_date)
drop index if exists public.idx_patients_patient_uid;

-- Đã có unique constraint profiles_username_key(username)
drop index if exists public.idx_profiles_username;

-- Sẽ được bao phủ hoàn toàn bởi composite index idx_patients_report_date_order(report_date, sort_order, created_at)
drop index if exists public.idx_patients_report_date;

-- Thay bằng partial index chỉ lập chỉ mục các ca bàn giao đang hoạt động (không phải 'none' và chưa xóa)
drop index if exists public.idx_patients_handover_status;

-- Thay bằng partial composite index cho ngày làm việc active mới nhất
drop index if exists public.idx_work_days_status;

-- ==============================================================================
-- 3. TẠO COMPOSITE & PARTIAL INDEXES KHỚP CHÍNH XÁC TRUY VẤN ỨNG DỤNG
-- ==============================================================================

-- 3.1. fetchPatients / pullLatestChanges:
--      WHERE report_date = $1 ORDER BY sort_order ASC, created_at ASC
create index if not exists idx_patients_report_date_order
  on public.patients (report_date, sort_order, created_at);

-- 3.2. Rollover ngày mới trong fetchPatients:
--      WHERE is_deleted = false AND (is_discharged IS NULL OR is_discharged = false)
--        AND report_date < $1 ORDER BY report_date DESC, sort_order ASC LIMIT 300
create index if not exists idx_patients_active_rollover
  on public.patients (report_date desc, sort_order asc)
  where is_deleted = false and (is_discharged is null or is_discharged = false);

-- 3.3. inspectOldCloudData / purgeOldData / purge_old_medical_data:
--      WHERE report_date < $1 AND (is_deleted = true OR is_discharged = true)
create index if not exists idx_patients_purgeable_date
  on public.patients (report_date desc)
  where is_deleted = true or is_discharged = true;

-- 3.4. Lọc ca bàn giao đang mở (critical / pending / waiting_cls / note)
create index if not exists idx_patients_handover_active
  on public.patients (report_date, handover_status)
  where is_deleted = false and handover_status <> 'none';

-- 3.5. Lọc theo bác sĩ trên bản ghi chưa xóa mềm
drop index if exists public.idx_patients_date_doctor;
create index if not exists idx_patients_date_doctor_active
  on public.patients (report_date, doctor_id, sort_order)
  where is_deleted = false;

-- 3.6. Profiles: tối ưu verify_doctor_pin (lower(username)) & getCurrentUser fallback (email)
create index if not exists idx_profiles_lower_username
  on public.profiles (lower(username));

create index if not exists idx_profiles_email
  on public.profiles (email)
  where email is not null and email <> '';

-- 3.7. work_days: getActiveWorkDate()
--      WHERE status = 'active' ORDER BY report_date DESC LIMIT 1
create index if not exists idx_work_days_active_date
  on public.work_days (report_date desc)
  where status = 'active';

-- 3.8. department_settings: fetchDepartmentSettings()
--      ORDER BY updated_at DESC LIMIT 1
create index if not exists idx_department_settings_updated_at
  on public.department_settings (updated_at desc);

-- ==============================================================================
-- 4. TỐI ƯU RLS POLICIES (bỏ auth.role() deprecated, bọc (select auth.uid()) InitPlan, chặn anonymous)
-- ==============================================================================
drop policy if exists "Profiles authenticated policy" on public.profiles;
create policy "Profiles authenticated policy" on public.profiles
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

drop policy if exists "Work days authenticated policy" on public.work_days;
create policy "Work days authenticated policy" on public.work_days
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

drop policy if exists "Patients authenticated policy" on public.patients;
create policy "Patients authenticated policy" on public.patients
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

drop policy if exists "Handover logs authenticated policy" on public.handover_logs;
create policy "Handover logs authenticated policy" on public.handover_logs
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

drop policy if exists "Department settings authenticated policy" on public.department_settings;
create policy "Department settings authenticated policy" on public.department_settings
  for all to authenticated
  using ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false)
  with check ((select auth.uid()) is not null and coalesce((select auth.jwt()->>'is_anonymous')::boolean, false) = false);

-- ==============================================================================
-- 5. CỐ ĐỊNH search_path CHO TRIGGER & BẢO VỆ auth.uid() TRONG SECURITY DEFINER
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
  -- Chỉ cho phép phiên đã xác thực thực sự (hoặc service_role/postgres chạy pg_cron)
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

-- Cập nhật thống kê Postgres Planner ngay sau khi tạo index mới
analyze public.patients;
analyze public.handover_logs;
analyze public.work_days;
analyze public.profiles;
analyze public.department_settings;
