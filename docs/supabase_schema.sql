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
  for all to authenticated using ((select auth.uid()) is not null) with check ((select auth.uid()) is not null);

drop policy if exists "Work days access policy" on public.work_days;
drop policy if exists "Work days authenticated policy" on public.work_days;
create policy "Work days authenticated policy" on public.work_days
  for all to authenticated using ((select auth.uid()) is not null) with check ((select auth.uid()) is not null);

drop policy if exists "Patients access policy" on public.patients;
drop policy if exists "Patients authenticated policy" on public.patients;
create policy "Patients authenticated policy" on public.patients
  for all to authenticated using ((select auth.uid()) is not null) with check ((select auth.uid()) is not null);

drop policy if exists "Handover logs access policy" on public.handover_logs;
drop policy if exists "Handover logs authenticated policy" on public.handover_logs;
create policy "Handover logs authenticated policy" on public.handover_logs
  for all to authenticated using ((select auth.uid()) is not null) with check ((select auth.uid()) is not null);

drop policy if exists "Department settings access policy" on public.department_settings;
drop policy if exists "Department settings authenticated policy" on public.department_settings;
create policy "Department settings authenticated policy" on public.department_settings
  for all to authenticated using ((select auth.uid()) is not null) with check ((select auth.uid()) is not null);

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
  if current_user = 'authenticated' and (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  delete from public.handover_logs where report_date < v_cutoff;
  get diagnostics v_deleted_logs = row_count;

  -- Chỉ xóa ca đã xóa mềm hoặc đã ra viện; ca đang điều trị nằm ở ngày cũ (chưa chuyển ngày) được giữ nguyên
  delete from public.patients
  where report_date < v_cutoff
    and (is_deleted = true or is_discharged = true);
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
