// ==============================================================================
// SUPABASE CLIENT SERVICE & REALTIME SYNC (WITH LOCAL FALLBACK)
// MedWard Pro - Chuẩn hóa 2026: Hỗ trợ Phân vùng Ngày & Granular Realtime Sync
// ==============================================================================

class SupabaseService {
  constructor() {
    this.client = null;
    this.isCloudEnabled = false;
    this.realtimeChannel = null;
    this.syncListeners = [];
    this.stateListeners = [];
    this.isSyncing = false;
    this.lastSyncedAt = null;
    this.batchSyncLock = false;
    this.pendingBatch = null;
    this.pendingBatchQueue = new Map();
    this._cloudDeletedScopeState = new Map();
    this._rolloverCheckedScopes = new Set();

    // Định danh phiên làm việc hiện tại (Device/Tab ID) để triệt tiêu triệt để echo loop
    const devType = (typeof window !== 'undefined' && window.innerWidth < 768) ? 'mob' : ((typeof window !== 'undefined' && window.innerWidth < 1025) ? 'tab' : 'desk');
    this.clientId = 'client_' + devType + '_' + Math.random().toString(36).substring(2, 8) + '_' + Date.now();
    this.deviceType = devType;
    this.recentlySavedPatientIds = new Map(); // patientId -> timestamp để chống echo chính xác theo ca bệnh
    this.recentlyDeletedPatientIds = new Map();
    this.realtimeStatus = 'DISCONNECTED';
    this.reconnectTimer = null;
    this._realtimeSeq = 0;
    this._connectingSince = 0;
    this._sessionAttempted = false;
    this._sessionPromise = null;
    this._realtimeSubscribedWithAuth = false;
    this.hasAuthSession = false;
    this.lastSyncError = null;
    this.supportsDengueTrendsCol = true;
    this.supportsClinicalDatesCol = true;
    this.supportsPatientUidCol = true;
    this.lastLocalSaveTimestamp = 0;
    this.SAFE_PROFILE_COLS = 'id, email, username, full_name, title, department, hospital, phone, role, is_active, storage_limit_mb, created_at, updated_at';

    this.init();
  }

  // ================= SYNC TRACKING & WORKSPACE MATCHING HELPERS =================

  _readStorageJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  _writeStorageJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { }
  }

  getPendingSyncIds() {
    const map = this._readStorageJson('medward_pending_sync_v2', {});
    return new Set(Object.keys(map || {}));
  }

  markPendingSync(patientId) {
    if (!patientId) return;
    const map = this._readStorageJson('medward_pending_sync_v2', {});
    map[patientId] = Date.now();
    this._writeStorageJson('medward_pending_sync_v2', map);
  }

  clearPendingSync(patientId) {
    if (!patientId) return;
    const map = this._readStorageJson('medward_pending_sync_v2', {});
    if (map[patientId] !== undefined) {
      delete map[patientId];
      this._writeStorageJson('medward_pending_sync_v2', map);
    }
  }

  getPendingDeleteIds() {
    const map = this._readStorageJson('medward_pending_deletes_v2', {});
    return new Set(Object.keys(map || {}));
  }

  markPendingDelete(patientId) {
    if (!patientId) return;
    const map = this._readStorageJson('medward_pending_deletes_v2', {});
    map[patientId] = Date.now();
    this._writeStorageJson('medward_pending_deletes_v2', map);
  }

  clearPendingDelete(patientId) {
    if (!patientId) return;
    const map = this._readStorageJson('medward_pending_deletes_v2', {});
    if (map[patientId] !== undefined) {
      delete map[patientId];
      this._writeStorageJson('medward_pending_deletes_v2', map);
    }
  }

  getDeletedTombstoneMap() {
    const map = this._readStorageJson('medward_deleted_ids_v2', {});
    const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;
    let changed = false;
    for (const [id, ts] of Object.entries(map)) {
      if (typeof ts !== 'number' || ts < cutoff) {
        delete map[id];
        changed = true;
      }
    }
    if (changed) this._writeStorageJson('medward_deleted_ids_v2', map);
    return map;
  }

  getDeletedTombstoneIds() {
    return new Set(Object.keys(this.getDeletedTombstoneMap()));
  }

  markDeletedTombstone(patientId) {
    if (!patientId) return;
    const map = this.getDeletedTombstoneMap();
    map[patientId] = Date.now();
    this._writeStorageJson('medward_deleted_ids_v2', map);
  }

  clearDeletedTombstone(patientId) {
    if (!patientId) return;
    const map = this.getDeletedTombstoneMap();
    if (map[patientId] !== undefined) {
      delete map[patientId];
      this._writeStorageJson('medward_deleted_ids_v2', map);
    }
  }

  isDongDoctor(doctor) {
    if (!doctor) return false;
    const docId = String(doctor.id || '').toLowerCase().trim();
    const docUsername = String(doctor.username || '').toLowerCase().trim();
    const docEmail = String(doctor.email || '').toLowerCase().trim();
    return docId === 'doc_dongnh' ||
           docUsername === 'dongnh' ||
           docEmail === 'nguyenhuudongy18@gmail.com';
  }

  _normalizeWorkspaceToken(val) {
    return String(val || '')
      .toLowerCase()
      .replace(/^(?:(?:pgs|gs|ts|ths|ck[12]|cki+|bs|bác\s*sĩ|bac\s*si)\.?\s+)+/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  matchesDoctorWorkspace(patient, doctor) {
    if (!patient) return false;
    if (!doctor) return true;
    const docId = String(doctor.id || '').toLowerCase().trim();
    const docProfileUuid = String(doctor.profile_uuid || '').toLowerCase().trim();
    const docUsername = String(doctor.username || '').toLowerCase().trim();
    const docUsernameId = docUsername ? `doc_${docUsername}` : '';
    const docNameRaw = String(doctor.full_name || '').toLowerCase().trim();
    const docNameNorm = this._normalizeWorkspaceToken(docNameRaw);
    const isDongTarget = this.isDongDoctor(doctor);

    const pDocId = String(patient.doctor_id || '').toLowerCase().trim();
    const pUserId = String(patient.user_id || '').toLowerCase().trim();
    const pHandoverId = String(patient.handover_by_id || '').toLowerCase().trim();
    const pDocNameRaw = String(patient.doctor_name || patient.handover_by || '').toLowerCase().trim();
    const pDocNameNorm = this._normalizeWorkspaceToken(pDocNameRaw);

    const matchesDocId = !!(
      pDocId && (
        (docId && pDocId === docId) ||
        (docProfileUuid && pDocId === docProfileUuid) ||
        (docUsername && (pDocId === docUsername || pDocId === docUsernameId)) ||
        (isDongTarget && pDocId === 'doc_dongnh')
      )
    );

    const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const nameMatch = !!(docNameNorm && pDocNameNorm && (
      pDocNameNorm === docNameNorm ||
      pDocNameRaw === docNameRaw
    ));

    // Tương thích ngược: tài khoản tạo ở phiên bản cũ (doctor_id dạng doc_<timestamp>) vẫn khớp đúng giữa các thiết bị
    // miễn là ID đó không thuộc một bác sĩ khác trong danh bạ và họ tên chuẩn hóa trùng khớp
    let isLegacyTimestampIdForSameDoctor = false;
    if (pDocId && !matchesDocId && nameMatch && !isDongTarget && pDocId !== 'doc_dongnh' && pDocId !== 'dongnh') {
      const knownDocs = (typeof window !== 'undefined' && window.authController?.getKnownDoctors?.()) || [];
      const belongsToOtherKnownDoc = knownDocs.some(d => {
        if (!d) return false;
        const kId = String(d.id || '').toLowerCase().trim();
        const kUser = String(d.username || '').toLowerCase().trim();
        const kUuid = String(d.profile_uuid || '').toLowerCase().trim();
        const isSelf = (docId && kId === docId) || (docUsername && kUser === docUsername) || (docProfileUuid && kUuid === docProfileUuid);
        if (isSelf) return false;
        return pDocId === kId || (kUser && (pDocId === kUser || pDocId === `doc_${kUser}`)) || (kUuid && pDocId === kUuid);
      });
      if (!belongsToOtherKnownDoc && /^doc_[a-z0-9]{6,12}$/.test(pDocId)) {
        isLegacyTimestampIdForSameDoctor = true;
      }
    }

    // Nếu bệnh nhân đã có doctor_id tường minh trỏ sang một bác sĩ KHÁC -> không khớp bằng user_id / handover_by_id cũ
    const hasExplicitOtherDocId = !!(
      pDocId &&
      !matchesDocId &&
      !isLegacyTimestampIdForSameDoctor
    );

    if (isDongTarget) {
      if (hasExplicitOtherDocId) return false;
      return matchesDocId ||
             (docId && (pDocId === docId || pUserId === docId)) ||
             /\bnguyễn hữu đông\b|\bnguyen huu dong\b/i.test(pDocNameRaw) ||
             (!pDocNameRaw && !pDocId);
    }

    if (hasExplicitOtherDocId) return false;

    const userMatch = docUsername && (
      pDocId === docUsername ||
      pDocId === docUsernameId ||
      pDocNameRaw === docUsername ||
      (docUsername.length >= 3 && new RegExp(`(?:^|[^a-z0-9])${escapeRx(docUsername)}(?:$|[^a-z0-9])`, 'i').test(pDocNameRaw))
    );

    return matchesDocId ||
           isLegacyTimestampIdForSameDoctor ||
           (docId && !pDocId && (pUserId === docId || pHandoverId === docId)) ||
           !!userMatch ||
           !!nameMatch;
  }

  _getDoctorRolloverKeys(patient) {
    if (!patient) return ['doc_dongnh'];
    const pDocId = String(patient.doctor_id || '').toLowerCase().trim();
    const pDocNameRaw = String(patient.doctor_name || patient.handover_by || '').toLowerCase().trim();
    if (
      pDocId === 'doc_dongnh' ||
      pDocId === 'dongnh' ||
      /\bnguyễn hữu đông\b|\bnguyen huu dong\b/i.test(pDocNameRaw) ||
      (!pDocId && !pDocNameRaw)
    ) {
      return ['doc_dongnh'];
    }
    const keys = [];
    if (pDocId) keys.push(`id:${pDocId}`);
    const normName = this._normalizeWorkspaceToken(pDocNameRaw);
    if (normName) keys.push(`name:${normName}`);
    return keys.length > 0 ? keys : ['doc_dongnh'];
  }

  extractPayloadRecord(payload) {
    const hasNew = payload?.new && Object.keys(payload.new).length > 0;
    return hasNew ? payload.new : (payload?.old || null);
  }

  isMissingColumnError(err, colName) {
    if (!err) return false;
    const msg = String(err.message || err.details || '');
    return (err.code === 'PGRST204' || err.code === '42703' || msg.includes('schema cache') || msg.includes('column')) && msg.includes(colName);
  }

  stripUnsupportedColsFromError(err, target) {
    if (!err || !target) return false;
    const list = Array.isArray(target) ? target : [target];
    let stripped = false;
    if (this.isMissingColumnError(err, 'dengue_trends')) {
      this.supportsDengueTrendsCol = false;
      list.forEach(r => { if (r && 'dengue_trends' in r) delete r.dengue_trends; });
      stripped = true;
    }
    if (this.isMissingColumnError(err, 'clinical_dates')) {
      this.supportsClinicalDatesCol = false;
      list.forEach(r => { if (r && 'clinical_dates' in r) delete r.clinical_dates; });
      stripped = true;
    }
    if (this.isMissingColumnError(err, 'patient_uid')) {
      this.supportsPatientUidCol = false;
      list.forEach(r => { if (r && 'patient_uid' in r) delete r.patient_uid; });
      stripped = true;
    }
    return stripped;
  }

  buildClinicalDatesPayload(p) {
    const base = (p && p.clinical_dates && typeof p.clinical_dates === 'object' && !Array.isArray(p.clinical_dates))
      ? p.clinical_dates
      : {};
    const ngayNhapVien = p?.ngay_nhap_vien !== undefined ? String(p.ngay_nhap_vien || '').trim() : String(base.ngay_nhap_vien || '').trim();
    const dengueOnsetDate = p?.dengue_onset_date !== undefined ? String(p.dengue_onset_date || '').trim() : String(base.dengue_onset_date || '').trim();
    const dengueOnsetSession = p?.dengue_onset_session !== undefined ? String(p.dengue_onset_session || '').trim() : String(base.dengue_onset_session || '').trim();
    const rawAbx = Array.isArray(p?.antibiotic_courses)
      ? p.antibiotic_courses
      : (Array.isArray(base.antibiotic_courses) ? base.antibiotic_courses : []);
    const antibioticCourses = rawAbx
      .filter(c => c && typeof c === 'object' && String(c.start_date || '').trim())
      .map(c => ({
        id: String(c.id || `abx_${Math.random().toString(36).slice(2, 8)}`),
        name: String(c.name || '').trim(),
        start_date: String(c.start_date || '').trim()
      }));
    const rawVitalsSrc = (p?.vitals && typeof p.vitals === 'object' && !Array.isArray(p.vitals))
      ? p.vitals
      : ((base.vitals && typeof base.vitals === 'object' && !Array.isArray(base.vitals)) ? base.vitals : null);
    const rawVitals = rawVitalsSrc ? { ...rawVitalsSrc } : null;
    const explicitClearWeight = (p?.can_nang === null);
    const rawWeight = explicitClearWeight
      ? null
      : (p?.can_nang !== undefined ? p.can_nang : (base.can_nang !== undefined ? base.can_nang : rawVitals?.weight));
    const parsedWeight = (rawWeight !== null && rawWeight !== undefined && rawWeight !== '')
      ? Number(String(rawWeight).replace(',', '.'))
      : null;
    const canNang = (Number.isFinite(parsedWeight) && parsedWeight >= 2 && parsedWeight <= 300)
      ? Math.round(parsedWeight * 10) / 10
      : null;
    if (rawVitals) {
      if (canNang !== null) rawVitals.weight = canNang;
      else if (explicitClearWeight && 'weight' in rawVitals) delete rawVitals.weight;
    }
    const hisMaNb = String(base.his_ma_nb || p?.his_ma_nb || '').trim();
    const out = {
      ngay_nhap_vien: ngayNhapVien,
      dengue_onset_date: dengueOnsetDate,
      dengue_onset_session: dengueOnsetSession,
      antibiotic_courses: antibioticCourses
    };
    if (hisMaNb) {
      out.his_ma_nb = hisMaNb;
    }
    if (canNang !== null) {
      out.can_nang = canNang;
    }
    if (rawVitals && Object.keys(rawVitals).length > 0) {
      out.vitals = rawVitals;
    }
    return out;
  }

  // ================= UTILITIES: DATE CONVERSION =================

  formatDateToISO(val) {
    if (!val) {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    if (val instanceof Date) {
      if (isNaN(val.getTime())) {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      }
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    if (typeof val === 'string') {
      const trimmed = val.trim();
      // Đã là YYYY-MM-DD hoặc YYYY-M-D
      const ymdDash = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      if (ymdDash) {
        return `${ymdDash[1]}-${ymdDash[2].padStart(2, '0')}-${ymdDash[3].padStart(2, '0')}`;
      }
      // Dạng timestamp ISO (YYYY-MM-DDTHH:mm...) -> quy về ngày địa phương
      if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed)) {
        const dt = new Date(trimmed);
        if (!isNaN(dt.getTime())) {
          return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        }
        return trimmed.slice(0, 10);
      }
      // Định dạng YYYY/MM/DD
      const ymdSlash = trimmed.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
      if (ymdSlash) {
        return `${ymdSlash[1]}-${ymdSlash[2].padStart(2, '0')}-${ymdSlash[3].padStart(2, '0')}`;
      }
      // Định dạng DD/MM/YYYY hoặc DD/MM/YY
      const dmySlash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
      if (dmySlash) {
        const d = dmySlash[1].padStart(2, '0');
        const m = dmySlash[2].padStart(2, '0');
        const y = dmySlash[3].length === 2 ? `20${dmySlash[3]}` : dmySlash[3];
        return `${y}-${m}-${d}`;
      }
      // Định dạng DD-MM-YYYY hoặc DD-MM-YY
      const dmyDash = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/);
      if (dmyDash) {
        const d = dmyDash[1].padStart(2, '0');
        const m = dmyDash[2].padStart(2, '0');
        const y = dmyDash[3].length === 2 ? `20${dmyDash[3]}` : dmyDash[3];
        return `${y}-${m}-${d}`;
      }
    }
    console.warn('⚠️ formatDateToISO: Không nhận diện được định dạng ngày, tạm dùng ngày hôm nay:', val);
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  getCurrentWorkDate() {
    return this.formatDateToISO(new Date());
  }

  // ================= INITIALIZATION =================

  async init() {
    let conf = null;
    const configStr = localStorage.getItem(CONFIG.STORAGE_KEYS.SUPABASE_CONFIG);
    if (configStr) {
      try {
        conf = JSON.parse(configStr);
      } catch (err) { }
    }

    // Tự động chuyển đổi nếu chưa có cấu hình hoặc đang lưu cấu hình của project cũ
    if (!conf || !conf.url || !conf.key || conf.url.includes('iqkrdzeymxdrqdvfjnyt') || conf.url.includes('vowgqkxlhsienxcgkrnd')) {
      if (CONFIG.DEFAULT_SUPABASE?.URL && CONFIG.DEFAULT_SUPABASE?.KEY) {
        conf = {
          url: CONFIG.DEFAULT_SUPABASE.URL,
          key: CONFIG.DEFAULT_SUPABASE.KEY
        };
        try {
          localStorage.setItem(CONFIG.STORAGE_KEYS.SUPABASE_CONFIG, JSON.stringify(conf));
        } catch (e) { }
      }
    }

    if (conf && conf.url && conf.key && window.supabase) {
      try {
        this.client = window.supabase.createClient(conf.url, conf.key, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        });
        this.isCloudEnabled = true;

        // Bảo mật PHI: chỉ tự khôi phục phiên & mở Realtime khi người dùng đã mở khóa phiên (tránh tải hồ sơ NB trước khi đăng nhập)
        const isUnlockedSession = (() => {
          try { return sessionStorage.getItem('medward_session_unlocked') === 'true'; } catch (e) { return false; }
        })();
        if (isUnlockedSession) {
          const initSession = await this.ensureSession();
          this.hasAuthSession = !!initSession;
          if (initSession?.access_token && this.client.realtime?.setAuth) {
            try { this.client.realtime.setAuth(initSession.access_token); } catch (e) { }
          }
          this.setupRealtimeSubscription();
        }

        this._attachAuthStateListener();
      } catch (err) {
        this.lastSyncError = this._formatSyncError(err);
        console.warn('Lưu ý khởi tạo Supabase:', err?.message || err);
      }
    }
    this.notifyStateChange();
  }

  _attachAuthStateListener() {
    if (!this.client?.auth?.onAuthStateChange) return;
    if (this._authSubscription?.unsubscribe) {
      try { this._authSubscription.unsubscribe(); } catch (e) { }
    }
    const { data } = this.client.auth.onAuthStateChange((event, session) => {
      this._cachedUser = null;
      this._cachedUserAt = 0;
      const hadAuth = this.hasAuthSession;
      this.hasAuthSession = !!session;
      if (session?.access_token) {
        this.lastSyncError = null;
        if (this.client?.realtime?.setAuth) {
          try { this.client.realtime.setAuth(session.access_token); } catch (e) { }
        }
        if (!hadAuth || !this._realtimeSubscribedWithAuth || event === 'SIGNED_IN') {
          setTimeout(() => this.setupRealtimeSubscription(), 0);
        }
      } else if (event === 'SIGNED_OUT') {
        if (this.client?.realtime?.setAuth) {
          try { this.client.realtime.setAuth(''); } catch (e) { }
        }
      }
      this.notifyStateChange();
      // Trì hoãn getCurrentUser qua setTimeout(0) để tránh deadlock Auth Lock trên Supabase JS v2
      if (window.authController) {
        setTimeout(async () => {
          try {
            window.authController.currentUser = await this.getCurrentUser();
            window.authController.updateUserUI();
          } catch (e) { }
        }, 0);
      }
    });
    this._authSubscription = data?.subscription || null;
  }

  _formatSyncError(err) {
    if (!err) return null;
    const code = String(err.code || '').toUpperCase();
    const msg = String(err.message || err.details || err || '').trim();
    const lower = msg.toLowerCase();
    if (code === '42501' || lower.includes('permission denied') || lower.includes('row-level security')) {
      return 'Chưa có phiên xác thực Supabase (RLS 42501). Hãy tắt "Confirm email" trên Supabase Dashboard (Authentication → Providers → Email) và mở khóa lại bằng mã PIN.';
    }
    if (code === 'PGRST102' || lower.includes('all object keys must match')) {
      return 'Cấu trúc dữ liệu đồng bộ không đồng nhất (PGRST102).';
    }
    if (code === '23505' || lower.includes('duplicate key')) {
      return 'Xung đột khóa duy nhất bản ghi ngày làm việc (23505).';
    }
    if (lower.includes('anonymous sign-ins are disabled') || lower.includes('email not confirmed')) {
      return 'Supabase Auth đang bật "Confirm email" — hãy tắt trong Authentication → Providers → Email để tài khoản mới tự nhận phiên đồng bộ.';
    }
    if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('offline')) {
      return 'Mất kết nối mạng tới Supabase Cloud.';
    }
    return msg || 'Lỗi đồng bộ Supabase Cloud';
  }

  _buildAuthPassword(username, pin) {
    const u = String(username || 'doctor').toLowerCase().trim();
    const p = String(pin || '').trim();
    return `MW#${u}#${p}`;
  }

  async updateAuthPasswordForPin(username, newPin) {
    if (!this.isCloudEnabled || !this.client || !username || !newPin) return { error: null };
    try {
      const { data: { session } } = await this.client.auth.getSession();
      if (!session || session.user?.is_anonymous) return { error: null };
      const derivedPwd = this._buildAuthPassword(username, newPin);
      const { error } = await this.client.auth.updateUser({ password: derivedPwd });
      if (!error) {
        try { sessionStorage.setItem('medward_session_pin', String(newPin).trim()); } catch (e) { }
      }
      return { error: error || null };
    } catch (e) {
      return { error: e };
    }
  }

  _isMissingRpcError(err) {
    if (!err) return false;
    const msg = String(err.message || err.details || '').toLowerCase();
    return err.code === 'PGRST202' || err.code === '42883' || msg.includes('could not find the function') || msg.includes('does not exist');
  }

  /**
   * Tạo/duy trì phiên Supabase Auth (JWT authenticated) cho bác sĩ sau khi mở khóa PIN
   * Giúp thỏa mãn chính sách RLS chặt (chặn anon đọc/ghi dữ liệu bệnh nhân)
   */
  async ensureAuthenticatedSession(doctor = null, pin = null) {
    if (!this.client) return null;
    if (pin) {
      try { sessionStorage.setItem('medward_session_pin', String(pin).trim()); } catch (e) { }
    }
    try {
      const { data: { session } } = await this.client.auth.getSession();
      if (session) {
        this.hasAuthSession = true;
        this.lastSyncError = null;
        if (session.access_token && this.client.realtime?.setAuth) {
          try { this.client.realtime.setAuth(session.access_token); } catch (e) { }
        }
        return session;
      }

      const targetDoc = doctor || window.authController?.getActiveDoctor?.() || CONFIG.DEFAULT_DEMO_DOCTOR;
      const username = String(targetDoc?.username || '').toLowerCase().trim();
      const rawEmail = String(targetDoc?.email || '').trim();
      const authEmail = (rawEmail && rawEmail.includes('@') && !rawEmail.endsWith('@medward.local'))
        ? rawEmail
        : (username ? this.usernameToEmail(username) : '');
      const sessionPin = (() => {
        try { return sessionStorage.getItem('medward_session_pin') || ''; } catch (e) { return ''; }
      })();
      const cleanPin = String(pin || sessionPin || targetDoc?.pin || '').trim();
      let authFailHint = null;

      if (authEmail && cleanPin) {
        const derivedPwd = this._buildAuthPassword(username || this.extractUsername(authEmail), cleanPin);
        const candidates = [derivedPwd];
        if (cleanPin.length >= 6 && cleanPin !== derivedPwd) candidates.push(cleanPin);

        for (const pwd of candidates) {
          const { data, error } = await this.client.auth.signInWithPassword({ email: authEmail, password: pwd });
          if (!error && data?.session) {
            this._cachedUser = null;
            this.hasAuthSession = true;
            this.lastSyncError = null;
            if (data.session.access_token && this.client.realtime?.setAuth) {
              try { this.client.realtime.setAuth(data.session.access_token); } catch (e) { }
            }
            this.setupRealtimeSubscription();
            this.notifyStateChange();
            return data.session;
          }
          if (error) authFailHint = error;
        }

        // Chưa có tài khoản trong auth.users -> tự động đăng ký (hoạt động khi tắt "Confirm email" trên Supabase)
        const { data: signUpData, error: signUpErr } = await this.client.auth.signUp({
          email: authEmail,
          password: derivedPwd,
          options: {
            data: {
              username: username || this.extractUsername(authEmail),
              full_name: targetDoc?.full_name || 'Bác sĩ điều trị',
              department: targetDoc?.department || 'Khoa Nhiễm'
            }
          }
        });
        if (!signUpErr && signUpData?.session) {
          this._cachedUser = null;
          this.hasAuthSession = true;
          this.lastSyncError = null;
          if (signUpData.session.access_token && this.client.realtime?.setAuth) {
            try { this.client.realtime.setAuth(signUpData.session.access_token); } catch (e) { }
          }
          this.setupRealtimeSubscription();
          this.notifyStateChange();
          return signUpData.session;
        }
        if (!signUpErr && signUpData?.user && !signUpData?.session) {
          authFailHint = new Error('Email not confirmed: cần tắt Confirm email trong Supabase Dashboard (Authentication → Providers → Email).');
        } else if (signUpErr) {
          authFailHint = signUpErr;
        }
      }

      // Dự phòng nếu dự án bật Anonymous Sign-in (vẫn nhận JWT role authenticated)
      if (typeof this.client.auth.signInAnonymously === 'function') {
        const { data: anonData, error: anonErr } = await this.client.auth.signInAnonymously();
        if (!anonErr && anonData?.session) {
          this._cachedUser = null;
          this.hasAuthSession = true;
          this.lastSyncError = null;
          if (anonData.session.access_token && this.client.realtime?.setAuth) {
            try { this.client.realtime.setAuth(anonData.session.access_token); } catch (e) { }
          }
          this.setupRealtimeSubscription();
          this.notifyStateChange();
          return anonData.session;
        }
        if (anonErr) authFailHint = anonErr;
      }

      this.hasAuthSession = false;
      if (authFailHint) {
        this.lastSyncError = this._formatSyncError(authFailHint);
        this.notifyStateChange();
      }
    } catch (e) {
      this.hasAuthSession = false;
      this.lastSyncError = this._formatSyncError(e);
      this.notifyStateChange();
    }
    return null;
  }

  // Đảm bảo có phiên xác thực hợp lệ trên cả Laptop và Mobile (dùng single-flight promise chống race condition)
  async ensureSession(forceRetry = false) {
    if (!this.client) return null;
    try {
      const { data: { session } } = await this.client.auth.getSession();
      if (session) {
        this.hasAuthSession = true;
        return session;
      }

      // Nếu đang có 1 luồng xác thực chạy dở -> cùng chờ kết quả thay vì trả về null sớm
      if (this._sessionPromise) {
        return await this._sessionPromise;
      }

      if (!forceRetry && this._sessionAttempted && (Date.now() - (this._lastSessionAttempt || 0) < 15000)) {
        return null;
      }

      this._sessionAttempted = true;
      this._sessionPromise = (async () => {
        try {
          const s = await this.ensureAuthenticatedSession();
          this._lastSessionAttempt = Date.now();
          return s;
        } finally {
          this._sessionPromise = null;
        }
      })();
      return await this._sessionPromise;
    } catch (e) {
      // Bỏ qua lỗi kết nối phiên để không gây nghẽn truy vấn dữ liệu
    }
    return null;
  }

  /**
   * Xác thực mã PIN trên server qua RPC verify_doctor_pin (không bao giờ tải PIN về máy)
   */
  async verifyDoctorPinOnCloud(username, pin) {
    if (!this.isCloudEnabled || !this.client || !username || !pin) {
      return { verified: false, supported: false };
    }
    const cleanUser = String(username).toLowerCase().trim();
    const cleanPin = String(pin).trim();
    try {
      const { data, error } = await this.client.rpc('verify_doctor_pin', {
        p_username: cleanUser,
        p_pin: cleanPin
      });
      if (error) {
        if (this._isMissingRpcError(error)) {
          return { verified: false, supported: false };
        }
        return { verified: false, supported: false, error };
      }
      if (data === true) {
        return { verified: true, supported: true, existsOnCloud: true };
      }
      // Khi verify_doctor_pin trả về false, kiểm tra danh bạ Cloud để phân biệt
      // "sai mã PIN" với "tài khoản chưa có trong bảng profiles trên Cloud"
      let existsOnCloud = true;
      try {
        const dirRes = await this.client.rpc('get_department_doctors');
        if (!dirRes.error && Array.isArray(dirRes.data)) {
          existsOnCloud = dirRes.data.some(d => String(d?.username || '').toLowerCase().trim() === cleanUser);
        }
      } catch (e) {
        existsOnCloud = true;
      }
      return { verified: false, supported: true, existsOnCloud };
    } catch (e) {
      return { verified: false, supported: false, error: e };
    }
  }

  _cleanupCurrentClient() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this._authSubscription?.unsubscribe) {
      try { this._authSubscription.unsubscribe(); } catch (e) { }
      this._authSubscription = null;
    }
    if (this.realtimeChannel) {
      try {
        if (this.client?.removeChannel) this.client.removeChannel(this.realtimeChannel);
        else this.realtimeChannel.unsubscribe?.();
      } catch (e) { }
      this.realtimeChannel = null;
    }
    this._sessionAttempted = false;
    this._lastSessionAttempt = 0;
    this._cachedUser = null;
    this._cachedUserAt = 0;
    this.hasAuthSession = false;
    this._realtimeSubscribedWithAuth = false;
    this.realtimeStatus = 'DISCONNECTED';
    this.supportsDengueTrendsCol = true;
    this.supportsClinicalDatesCol = true;
    this.supportsPatientUidCol = true;
  }

  // Cấu hình URL & Key
  configure(url, key) {
    if (!url || !key) {
      if (CONFIG.DEFAULT_SUPABASE?.URL && CONFIG.DEFAULT_SUPABASE?.KEY) {
        const defaultConf = {
          url: CONFIG.DEFAULT_SUPABASE.URL,
          key: CONFIG.DEFAULT_SUPABASE.KEY
        };
        this._cleanupCurrentClient();
        localStorage.setItem(CONFIG.STORAGE_KEYS.SUPABASE_CONFIG, JSON.stringify(defaultConf));
        this.client = window.supabase.createClient(defaultConf.url, defaultConf.key);
        this.isCloudEnabled = true;
        this._attachAuthStateListener();
        this.ensureSession(true).finally(() => {
          this.setupRealtimeSubscription();
          this.notifyStateChange();
        });
        return { success: true, message: 'Đã khôi phục về cấu hình Supabase Cloud mặc định' };
      }

      this._cleanupCurrentClient();
      localStorage.removeItem(CONFIG.STORAGE_KEYS.SUPABASE_CONFIG);
      this.client = null;
      this.isCloudEnabled = false;
      this.notifyStateChange();
      return { success: true, message: 'Đã chuyển về chế độ lưu trữ cục bộ (Offline)' };
    }

    try {
      if (!window.supabase) {
        throw new Error('Thư viện Supabase CDN chưa được tải');
      }
      const client = window.supabase.createClient(url.trim(), key.trim());
      this._cleanupCurrentClient();
      localStorage.setItem(CONFIG.STORAGE_KEYS.SUPABASE_CONFIG, JSON.stringify({
        url: url.trim(),
        key: key.trim()
      }));
      this.client = client;
      this.isCloudEnabled = true;
      this._attachAuthStateListener();
      this.ensureSession(true).finally(() => {
        this.setupRealtimeSubscription();
        this.notifyStateChange();
      });
      return { success: true, message: 'Kết nối Supabase Cloud thành công!' };
    } catch (e) {
      return { success: false, message: 'Lỗi thiết lập Supabase: ' + e.message };
    }
  }

  getConfig() {
    const configStr = localStorage.getItem(CONFIG.STORAGE_KEYS.SUPABASE_CONFIG);
    if (configStr) {
      try {
        const conf = JSON.parse(configStr);
        if (conf.url && conf.key) return conf;
      } catch (e) { }
    }
    return {
      url: CONFIG.DEFAULT_SUPABASE?.URL || '',
      key: CONFIG.DEFAULT_SUPABASE?.KEY || ''
    };
  }

  // Trạng thái kết nối
  getConnectionStatus() {
    return {
      isCloud: this.isCloudEnabled,
      isSyncing: this.isSyncing,
      hasAuthSession: !!this.hasAuthSession,
      lastSyncError: this.lastSyncError || null,
      pendingSyncCount: this.getPendingSyncIds().size,
      pendingDeleteCount: this.getPendingDeleteIds().size,
      lastSyncedAt: this.lastSyncedAt,
      realtimeStatus: this.realtimeStatus,
      clientId: this.clientId,
      deviceType: this.deviceType
    };
  }

  onStateChange(callback) {
    this.stateListeners.push(callback);
    callback(this.getConnectionStatus());
  }

  notifyStateChange() {
    const status = this.getConnectionStatus();
    this.stateListeners.forEach(cb => {
      try { cb(status); } catch (e) { }
    });
  }

  // Đăng ký nhận thông báo khi có dữ liệu mới từ thiết bị khác (Realtime)
  onRealtimeUpdate(callback) {
    this.syncListeners.push(callback);
  }

  notifyRealtimeSubscribers(payload) {
    const record = this.extractPayloadRecord(payload);

    if (payload?.eventType === 'DELETE') {
      if (record?.id && this.recentlyDeletedPatientIds?.has(record.id)) {
        const delTime = this.recentlyDeletedPatientIds.get(record.id);
        if (Date.now() - delTime < 3000) {
          return;
        }
      }
    } else {
      // 1. Kiểm tra Client ID để triệt tiêu echo loop (bản ghi do chính phiên/thiết bị này gửi lên)
      if (record?.last_client_id && record.last_client_id === this.clientId) {
        return;
      }

      // 2. Dự phòng: Nếu bản ghi không có last_client_id nhưng chính ID ca bệnh này vừa lưu trên phiên này trong 2000ms
      if (!record?.last_client_id && record?.id && this.recentlySavedPatientIds?.has(record.id)) {
        const saveTime = this.recentlySavedPatientIds.get(record.id);
        if (Date.now() - saveTime < 2000) {
          return;
        }
      }
    }

    // 3. Chuyển tiếp ngay lập tức đến các bộ lắng nghe (không bỏ sót bất kỳ thay đổi nào từ thiết bị khác)
    this.syncListeners.forEach(cb => {
      try { cb(payload); } catch (e) { }
    });
  }

  // Lắng nghe thay đổi Realtime qua Supabase Channels
  setupRealtimeSubscription() {
    if (!this.client || !this.isCloudEnabled) return;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const seq = ++this._realtimeSeq;

    if (this.realtimeChannel) {
      const oldChannel = this.realtimeChannel;
      this.realtimeChannel = null;
      try {
        if (typeof this.client.removeChannel === 'function') {
          this.client.removeChannel(oldChannel);
        } else {
          oldChannel.unsubscribe();
        }
      } catch (e) { }
    }

    try {
      this.realtimeStatus = 'CONNECTING';
      this._connectingSince = Date.now();
      this._realtimeSubscribedWithAuth = !!this.hasAuthSession;
      this.notifyStateChange();

      const channel = this.client
        .channel(`public:medward_realtime_${seq}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'patients' },
          (payload) => {
            if (seq !== this._realtimeSeq) return;
            this.lastSyncedAt = new Date();
            this.notifyStateChange();
            this.notifyRealtimeSubscribers(payload);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'work_days' },
          (payload) => {
            if (seq !== this._realtimeSeq) return;
            this.lastSyncedAt = new Date();
            this.notifyStateChange();
            if (window.patientController && typeof window.patientController.onWorkDayRealtimeUpdate === 'function') {
              window.patientController.onWorkDayRealtimeUpdate(payload);
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'department_settings' },
          (payload) => {
            if (seq !== this._realtimeSeq) return;
            this.lastSyncedAt = new Date();
            this.notifyStateChange();
            if (window.loadHospitalMetadata) {
              window.loadHospitalMetadata(payload?.new || null);
            }
          }
        )
        .subscribe((status) => {
          if (seq !== this._realtimeSeq) return;
          console.log('📡 Trạng thái kênh Realtime Supabase:', status);
          if (status === 'SUBSCRIBED') {
            this.realtimeStatus = 'CONNECTED';
            this._connectingSince = 0;
            this._reconnectAttempts = 0;
            this.notifyStateChange();
          } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            this.realtimeStatus = 'DISCONNECTED';
            this._connectingSince = 0;
            this.notifyStateChange();
            this.scheduleReconnect();
          }
        });

      this.realtimeChannel = channel;
    } catch (e) {
      console.warn('Không thể khởi tạo kênh Realtime:', e);
      this.realtimeStatus = 'DISCONNECTED';
      this._connectingSince = 0;
      this.notifyStateChange();
      this.scheduleReconnect();
    }
  }

  scheduleReconnect(delayMs = null) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this._reconnectAttempts = (this._reconnectAttempts || 0) + 1;
    const backoff = delayMs !== null
      ? delayMs
      : Math.min(30000, 3000 * Math.pow(2, Math.min(this._reconnectAttempts - 1, 4)));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (this.isCloudEnabled && this.client && this.realtimeStatus !== 'CONNECTED') {
        console.log('🔄 Đang tự động kết nối lại kênh Realtime...');
        this.setupRealtimeSubscription();
      }
    }, backoff);
  }

  checkRealtimeHealth() {
    if (!this.client || !this.isCloudEnabled) return;
    if (this.realtimeStatus === 'CONNECTED') return;
    if (this.realtimeStatus === 'CONNECTING' && this._connectingSince && (Date.now() - this._connectingSince < 15000)) {
      return;
    }
    if (!this.realtimeChannel || this.realtimeStatus === 'DISCONNECTED' || (Date.now() - this._connectingSince >= 15000)) {
      console.log('⚡ Phát hiện kênh Realtime chưa kết nối hoặc bị ngắt, đang kích hoạt kết nối lại...');
      this.setupRealtimeSubscription();
    }
  }

  /**
   * Kéo dữ liệu mới nhất của ngày làm việc từ Cloud (hỗ trợ đồng bộ khi chuyển tab / mở lại app)
   */
  async pullLatestChanges(targetDate = null) {
    if (!this.isCloudEnabled || !this.client) return null;
    const isoDate = this.formatDateToISO(targetDate || this.getCurrentWorkDate());
    try {
      await this.ensureSession();
      const { data, error } = await this.client
        .from('patients')
        .select('*')
        .eq('report_date', isoDate)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      if (error) throw error;
      this.lastSyncError = null;
      this.lastSyncedAt = new Date();
      this.notifyStateChange();
      return data || [];
    } catch (e) {
      this.lastSyncError = this._formatSyncError(e);
      this.notifyStateChange();
      console.warn(`Lỗi kéo dữ liệu ngày ${isoDate} từ Cloud:`, e);
      return null;
    }
  }

  // ================= AUTHENTICATION =================

  usernameToEmail(username) {
    if (!username) return '';
    const clean = String(username).toLowerCase().trim();
    if (clean.includes('@')) return clean;
    if (clean === 'dongnh' || clean === 'dong') {
      return 'nguyenhuudongy18@gmail.com';
    }
    return `${clean}@thuduchospital.vn`;
  }

  extractUsername(email) {
    if (!email) return '';
    if (email.endsWith('@thuduchospital.vn')) {
      return email.replace('@thuduchospital.vn', '');
    }
    if (email.includes('@')) {
      return email.split('@')[0];
    }
    return email;
  }

  async signUp(username, password, doctorData = {}) {
    const email = this.usernameToEmail(username);
    const cleanUsername = this.extractUsername(email);

    if (!this.isCloudEnabled || !this.client) {
      const localUser = {
        id: 'local_user_' + Date.now(),
        email: email,
        username: cleanUsername,
        full_name: doctorData.full_name || 'Bác sĩ điều trị',
        title: doctorData.title || 'Bác sĩ điều trị',
        department: doctorData.department || 'Khoa Nhiễm',
        hospital: doctorData.hospital || 'BV ĐKKV Thủ Đức',
        phone: doctorData.phone || ''
      };
      localStorage.setItem(CONFIG.STORAGE_KEYS.AUTH_USER, JSON.stringify(localUser));
      return { data: { user: localUser }, error: null };
    }

    try {
      const { data, error } = await this.client.auth.signUp({
        email,
        password,
        options: {
          data: {
            username: cleanUsername,
            full_name: doctorData.full_name || '',
            title: doctorData.title || 'Bác sĩ điều trị',
            department: doctorData.department || 'Khoa Nhiễm',
            hospital: doctorData.hospital || 'BV ĐKKV Thủ Đức',
            phone: doctorData.phone || ''
          }
        }
      });

      if (error) throw error;

      if (data && data.user) {
        await this.upsertDoctorProfile({
          id: data.user.id,
          profile_uuid: data.user.id,
          email: data.user.email,
          username: cleanUsername,
          full_name: doctorData.full_name || '',
          title: doctorData.title || 'Bác sĩ điều trị',
          department: doctorData.department || 'Khoa Nhiễm',
          hospital: doctorData.hospital || 'BV ĐKKV Thủ Đức',
          phone: doctorData.phone || '',
          role: doctorData.role || 'doctor',
          pin: doctorData.pin || '123456'
        });
      }

      return { data, error: null };
    } catch (err) {
      return { data: null, error: err };
    }
  }

  async signIn(username, password) {
    const email = this.usernameToEmail(username);
    const cleanUsername = this.extractUsername(email);

    if (!this.isCloudEnabled || !this.client) {
      const savedUserStr = localStorage.getItem(CONFIG.STORAGE_KEYS.AUTH_USER);
      let user = savedUserStr ? JSON.parse(savedUserStr) : CONFIG.DEFAULT_DEMO_DOCTOR;
      user.email = email;
      user.username = cleanUsername;
      localStorage.setItem(CONFIG.STORAGE_KEYS.AUTH_USER, JSON.stringify(user));
      return { data: { user }, error: null };
    }

    try {
      const { data, error } = await this.client.auth.signInWithPassword({
        email,
        password
      });
      if (error) throw error;
      return { data, error: null };
    } catch (err) {
      return { data: null, error: err };
    }
  }

  async signOut() {
    try { sessionStorage.removeItem('medward_session_pin'); } catch (e) { }
    this.hasAuthSession = false;
    this._cachedUser = null;
    this._cachedUserAt = 0;
    if (!this.isCloudEnabled || !this.client) {
      localStorage.removeItem(CONFIG.STORAGE_KEYS.AUTH_USER);
      return { error: null };
    }
    const res = await this.client.auth.signOut();
    this.notifyStateChange();
    return res;
  }

  async getCurrentUser() {
    if (!this.isCloudEnabled || !this.client) {
      const saved = localStorage.getItem(CONFIG.STORAGE_KEYS.AUTH_USER);
      const user = saved ? JSON.parse(saved) : CONFIG.DEFAULT_DEMO_DOCTOR;
      if (!user.username && user.email) {
        user.username = this.extractUsername(user.email);
      }
      return user;
    }

    try {
      const { data: { user } } = await this.client.auth.getUser();
      if (!user) return null;

      let { data: profile } = await this.client
        .from('profiles')
        .select(this.SAFE_PROFILE_COLS)
        .eq('id', user.id)
        .maybeSingle();

      // Dự phòng: Hồ sơ tạo từ danh bạ bác sĩ (upsertDoctorProfile) có UUID khác auth.users.id -> tìm theo email
      if (!profile && user.email) {
        const { data: byEmail } = await this.client
          .from('profiles')
          .select(this.SAFE_PROFILE_COLS)
          .eq('email', user.email)
          .limit(1);
        if (Array.isArray(byEmail) && byEmail.length > 0) profile = byEmail[0];
      }

      const displayUsername = user.user_metadata?.username || this.extractUsername(user.email);

      return {
        id: user.id,
        email: user.email,
        username: displayUsername,
        full_name: profile?.full_name || user.user_metadata?.full_name || 'Bác sĩ',
        title: profile?.title || user.user_metadata?.title || 'Bác sĩ điều trị',
        department: profile?.department || user.user_metadata?.department || 'Khoa Nhiễm',
        hospital: profile?.hospital || user.user_metadata?.hospital || 'BV ĐKKV Thủ Đức',
        phone: profile?.phone || user.user_metadata?.phone || '',
        role: profile?.role || 'doctor'
      };
    } catch (e) {
      console.warn('Lỗi lấy thông tin user:', e);
      return null;
    }
  }

  /**
   * Lấy user hiện tại có bộ nhớ đệm ngắn hạn (tránh gọi auth.getUser + profiles mỗi lần lưu ca bệnh)
   */
  async _getCachedCurrentUser(maxAgeMs = 60000) {
    if (this._cachedUser && (Date.now() - (this._cachedUserAt || 0) < maxAgeMs)) {
      return this._cachedUser;
    }
    const user = await this.getCurrentUser().catch(() => null);
    this._cachedUser = user;
    this._cachedUserAt = Date.now();
    return user;
  }

  async updateProfile(profileData) {
    const user = await this.getCurrentUser();
    if (!user) return { error: new Error('Chưa đăng nhập') };

    if (!this.isCloudEnabled || !this.client) {
      const updated = { ...user, ...profileData };
      localStorage.setItem(CONFIG.STORAGE_KEYS.AUTH_USER, JSON.stringify(updated));
      return { data: updated, error: null };
    }

    try {
      await this.ensureSession();
      const { data, error } = await this.client
        .from('profiles')
        .upsert({
          id: user.id,
          ...profileData,
          updated_at: new Date().toISOString()
        })
        .select(this.SAFE_PROFILE_COLS)
        .single();

      return { data, error };
    } catch (err) {
      return { data: null, error: err };
    }
  }

  async fetchDepartmentDoctors() {
    let docs = [];
    try {
      const saved = localStorage.getItem(CONFIG.STORAGE_KEYS.DOCTOR_WORKSPACES);
      if (saved) docs = JSON.parse(saved);
    } catch (e) { }

    const defaultDoctor = { ...(CONFIG.DEFAULT_DEMO_DOCTOR || CONFIG.DEFAULT_DOCTORS[0]) };
    const dongIdx = docs.findIndex(d => (d.username === 'dongnh' || d.id === 'doc_dongnh' || d.email === 'nguyenhuudongy18@gmail.com'));
    if (dongIdx === -1) {
      docs.unshift(defaultDoctor);
    } else {
      docs[dongIdx] = { ...defaultDoctor, ...docs[dongIdx], role: 'admin', storage_limit_mb: 100 };
    }

    if (this.isCloudEnabled && this.client) {
      try {
        // Ưu tiên RPC get_department_doctors (chỉ trả về thông tin danh bạ an toàn, KHÔNG trả về PIN)
        let data = null;
        let error = null;
        const rpcRes = await this.client.rpc('get_department_doctors');
        if (!rpcRes.error && Array.isArray(rpcRes.data)) {
          data = rpcRes.data;
        } else {
          // Dự phòng khi chưa chạy migration RPC: chỉ chọn các cột an toàn, TUYỆT ĐỐI không đọc cột pin/pin_hash
          const safeCols = 'id, email, username, full_name, title, department, hospital, phone, role, storage_limit_mb';
          const fallbackRes = await this.client
            .from('profiles')
            .select(safeCols)
            .order('full_name', { ascending: true });
          data = fallbackRes.data;
          error = fallbackRes.error;
        }
        if (!error && data && data.length > 0) {
          // Loại bỏ các tài khoản từng đồng bộ Cloud (có profile_uuid) nhưng đã bị Admin xóa trên Cloud
          const cloudUuids = new Set(data.map(p => String(p.id || '').toLowerCase()).filter(Boolean));
          const cloudUsernames = new Set(data.map(p => String(p.username || '').toLowerCase().trim()).filter(Boolean));
          docs = docs.filter(d => {
            if (!d) return false;
            if (this.isDongDoctor(d)) return true;
            if (!d.profile_uuid) return true; // Tài khoản tạo cục bộ chưa đồng bộ Cloud -> giữ nguyên
            const dUuid = String(d.profile_uuid).toLowerCase();
            const dUser = String(d.username || '').toLowerCase().trim();
            return cloudUuids.has(dUuid) || (dUser && cloudUsernames.has(dUser));
          });

          data.forEach(p => {
            const isDong = this.isDongDoctor(p);
            const cleanCloudUser = String(p.username || '').toLowerCase().trim();
            const existingIdx = docs.findIndex(d =>
              d.id === p.id ||
              d.profile_uuid === p.id ||
              (cleanCloudUser && String(d.username || '').toLowerCase().trim() === cleanCloudUser) ||
              (p.email && d.email && String(d.email).toLowerCase().trim() === String(p.email).toLowerCase().trim()) ||
              (isDong && (d.id === 'doc_dongnh' || d.username === 'dongnh'))
            );
            const preservedId = existingIdx >= 0 && docs[existingIdx]?.id
              ? docs[existingIdx].id
              : (isDong ? 'doc_dongnh' : (cleanCloudUser ? `doc_${cleanCloudUser}` : (p.id || `doc_${Date.now()}`)));
            const docObj = {
              id: preservedId,
              profile_uuid: p.id || null,
              username: cleanCloudUser || (p.email ? p.email.split('@')[0].toLowerCase() : 'bs'),
              email: p.email || (existingIdx >= 0 ? docs[existingIdx].email : '') || '',
              full_name: p.full_name || 'Bác sĩ điều trị',
              title: p.title || 'Bác sĩ điều trị',
              department: p.department || 'Khoa Nhiễm',
              hospital: p.hospital || 'BV ĐKKV Thủ Đức',
              phone: p.phone || '',
              pin: (existingIdx >= 0 && docs[existingIdx].pin) ? docs[existingIdx].pin : '',
              role: isDong ? 'admin' : (p.role || 'doctor'),
              storage_limit_mb: p.storage_limit_mb || 100
            };
            if (existingIdx >= 0) {
              docs[existingIdx] = { ...docs[existingIdx], ...docObj };
            } else {
              docs.push(docObj);
            }
          });
        }
      } catch (err) {
        console.warn('Lỗi lấy thông tin bác sĩ từ cloud:', err);
      }
    }

    try {
      localStorage.setItem(CONFIG.STORAGE_KEYS.DOCTOR_WORKSPACES, JSON.stringify(docs));
    } catch (e) { }

    return docs;
  }

  async upsertDoctorProfile(doc) {
    if (!this.isCloudEnabled || !this.client || !doc) return { data: null, error: null };
    const username = String(doc.username || '').trim().toLowerCase();
    if (!username) return { data: null, error: null };

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const payload = {
      username,
      email: doc.email || '',
      full_name: doc.full_name || 'Bác sĩ điều trị',
      title: doc.title || 'Bác sĩ điều trị',
      department: doc.department || 'Khoa Nhiễm',
      hospital: doc.hospital || 'Bệnh viện Đa khoa Khu vực Thủ Đức',
      phone: doc.phone || '',
      role: this.isDongDoctor(doc) ? 'admin' : (doc.role || 'doctor'),
      storage_limit_mb: doc.storage_limit_mb || 100,
      updated_at: new Date().toISOString()
    };
    if (doc.pin && String(doc.pin).trim()) {
      payload.pin = String(doc.pin).trim();
    }

    const existingUuid = doc.profile_uuid || (uuidRegex.test(doc.id) ? doc.id : null);
    if (existingUuid) {
      payload.id = existingUuid;
    }

    try {
      await this.ensureSession();

      // Ưu tiên RPC upsert_doctor_profile để băm mã PIN bằng bcrypt ngay trên server (không lưu PIN chữ thường)
      const rpcRes = await this.client.rpc('upsert_doctor_profile', {
        p_username: username,
        p_email: payload.email,
        p_full_name: payload.full_name,
        p_title: payload.title,
        p_department: payload.department,
        p_hospital: payload.hospital,
        p_phone: payload.phone,
        p_role: payload.role,
        p_pin: doc.pin ? String(doc.pin) : null,
        p_storage_limit_mb: payload.storage_limit_mb,
        p_profile_id: existingUuid
      });
      if (!rpcRes.error) {
        const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;
        if (row?.id) doc.profile_uuid = row.id;
        return { data: row || null, error: null };
      }
      if (!this._isMissingRpcError(rpcRes.error)) {
        throw rpcRes.error;
      }

      // Dự phòng nếu chưa chạy migration RPC
      const { data, error } = await this.client
        .from('profiles')
        .upsert(payload, { onConflict: 'username' })
        .select('id, username, email, full_name, title, department, hospital, phone, role, storage_limit_mb')
        .single();
      if (error) throw error;
      if (data?.id) doc.profile_uuid = data.id;
      return { data, error: null };
    } catch (err) {
      console.warn('Lưu ý đồng bộ hồ sơ bác sĩ lên Cloud:', err?.message || err);
      return { data: null, error: err };
    }
  }

  async deleteDoctorProfile(doc) {
    if (!this.isCloudEnabled || !this.client || !doc) return { success: true };
    try {
      await this.ensureSession();
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      let query = this.client.from('profiles').delete();
      if (doc.profile_uuid && uuidRegex.test(doc.profile_uuid)) {
        query = query.eq('id', doc.profile_uuid);
      } else if (doc.username) {
        query = query.eq('username', String(doc.username).toLowerCase().trim());
      } else if (uuidRegex.test(doc.id)) {
        query = query.eq('id', doc.id);
      } else {
        return { success: true };
      }
      const { error } = await query;
      if (error) throw error;
      return { success: true };
    } catch (err) {
      console.warn('Lưu ý xóa hồ sơ bác sĩ trên Cloud:', err?.message || err);
      return { success: false, error: err };
    }
  }

  // ================= DEPARTMENT SETTINGS & HANDOVER LOGS =================

  async fetchDepartmentSettings() {
    if (!this.isCloudEnabled || !this.client) return null;
    try {
      await this.ensureSession();
      const { data, error } = await this.client
        .from('department_settings')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      return (data && data.length > 0) ? data[0] : null;
    } catch (err) {
      console.warn('Lưu ý tải thiết lập khoa từ Cloud:', err?.message || err);
      return null;
    }
  }

  async saveDepartmentSettings(meta) {
    if (!this.isCloudEnabled || !this.client || !meta) return { data: null, error: null };
    try {
      await this.ensureSession();
      const existing = await this.fetchDepartmentSettings();
      const payload = {
        department: meta.dept || meta.department || 'KHOA NHIỄM',
        hospital: meta.hospital || 'BỆNH VIỆN ĐA KHOA KHU VỰC THỦ ĐỨC',
        unit: meta.unit || 'SỞ Y TẾ TP. HỒ CHÍ MINH',
        main_title: meta.title || meta.main_title || 'BẢNG THEO DÕI & Y LỆNH BỆNH NHÂN NỘI TRÚ',
        sub_title: meta.subTitle || meta.sub_title || '(Giao ban - Đi buồng - Theo dõi SOAP lâm sàng & Bàn giao trực)',
        active_date: this.getCurrentWorkDate(),
        updated_at: new Date().toISOString()
      };
      if (existing?.id) {
        payload.id = existing.id;
      }
      const { data, error } = existing?.id
        ? await this.client
          .from('department_settings')
          .upsert(payload, { onConflict: 'id' })
          .select()
          .single()
        : await this.client
          .from('department_settings')
          .insert(payload)
          .select()
          .single();
      if (error) throw error;
      return { data, error: null };
    } catch (err) {
      console.warn('Lưu ý đồng bộ thiết lập khoa lên Cloud:', err?.message || err);
      return { data: null, error: err };
    }
  }

  async saveHandoverLog(logEntry) {
    if (!logEntry) return { data: null, error: null };
    // Lưu local trước
    try {
      const logs = JSON.parse(localStorage.getItem(CONFIG.STORAGE_KEYS.HANDOVER_LOGS) || '[]');
      logs.unshift({ ...logEntry, id: logEntry.id || (CONFIG.generateUUID ? CONFIG.generateUUID() : String(Date.now())) });
      localStorage.setItem(CONFIG.STORAGE_KEYS.HANDOVER_LOGS, JSON.stringify(logs.slice(0, 200)));
    } catch (e) { }

    if (!this.isCloudEnabled || !this.client) return { data: logEntry, error: null };

    try {
      await this.ensureSession();
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const payload = {
        report_date: this.formatDateToISO(logEntry.report_date || this.getCurrentWorkDate()),
        patient_name: logEntry.patient_name || '',
        phong_giuong: logEntry.phong_giuong || '',
        status: logEntry.status || 'pending',
        issues: logEntry.issues || '',
        actions: logEntry.actions || '',
        doctor_from: logEntry.doctor_from || '',
        doctor_to: logEntry.doctor_to || '',
        resolved_by: logEntry.resolved_by || '',
        resolved_at: logEntry.resolved_at || null
      };
      if (logEntry.patient_id && uuidRegex.test(logEntry.patient_id)) {
        payload.patient_id = logEntry.patient_id;
      }
      const { data, error } = await this.client.from('handover_logs').insert(payload).select().single();
      if (error) throw error;
      return { data, error: null };
    } catch (err) {
      console.warn('Lưu ý ghi nhật ký giao ban lên Cloud:', err?.message || err);
      return { data: null, error: err };
    }
  }

  // ================= PATIENT DATA OPERATIONS =================

  _getFetchScopeKey(isoDate, targetDoctor = null) {
    const dKey = targetDoctor ? (targetDoctor.id || targetDoctor.username || 'doc') : 'all';
    return `${isoDate}::${dKey}`;
  }

  getLastFetchDeletedState(targetDate = null, targetDoctor = null) {
    const isoDate = this.formatDateToISO(targetDate || this.getCurrentWorkDate());
    const key = this._getFetchScopeKey(isoDate, targetDoctor);
    return this._cloudDeletedScopeState?.get(key) || {
      hasDeleted: false,
      deletedIds: new Set(),
      deletedUids: new Set(),
      excludedHistoricalUids: new Set()
    };
  }

  _getClearedDateKey(targetDoctor = null, isAll = false) {
    if (isAll || !targetDoctor) return 'medward_cleared_date_all';
    return `medward_cleared_date_${targetDoctor.id || targetDoctor.username || 'doc'}`;
  }

  _clearIntentionalEmptyFlag(isoDate, targetDoctor = null) {
    try {
      const todayIso = this.formatDateToISO(isoDate || this.getCurrentWorkDate());
      localStorage.removeItem('medward_cleared_date_all');
      if (targetDoctor?.id) localStorage.removeItem(`medward_cleared_date_${targetDoctor.id}`);
      if (targetDoctor?.username) localStorage.removeItem(`medward_cleared_date_${targetDoctor.username}`);
      const activeDoc = window.authController?.getActiveDoctor?.();
      if (activeDoc?.id) localStorage.removeItem(`medward_cleared_date_${activeDoc.id}`);
      void todayIso;
    } catch (e) { }
  }

  async flushPendingDeletes() {
    if (!this.isCloudEnabled || !this.client) return;
    const pendingIds = Array.from(this.getPendingDeleteIds());
    if (pendingIds.length === 0) return;

    await this.ensureSession().catch(() => { });
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const nowIso = new Date().toISOString();
    for (const pid of pendingIds) {
      if (!uuidRegex.test(pid)) {
        this.clearPendingDelete(pid);
        continue;
      }
      try {
        const { error } = await this.client
          .from('patients')
          .update({
            is_deleted: true,
            last_client_id: this.clientId,
            client_updated_at: nowIso,
            updated_at: nowIso
          })
          .eq('id', pid);
        if (!error) {
          this.clearPendingDelete(pid);
        }
      } catch (e) { }
    }
  }

  /**
   * Truy vấn danh sách bệnh nhân theo NGÀY (report_date) và BÁC SĨ (doctor)
   * @param {Object|null} targetDoctor Bác sĩ mục tiêu (null = Toàn khoa)
   * @param {string|Date|null} targetDate Ngày làm việc (định dạng DD/MM/YYYY hoặc YYYY-MM-DD hoặc Date)
   */
  async fetchPatients(targetDoctor = null, targetDate = null) {
    this.isSyncing = true;
    this.notifyStateChange();

    const isoDate = this.formatDateToISO(targetDate || this.getCurrentWorkDate());

    if (!this.isCloudEnabled || !this.client) {
      this.isSyncing = false;
      this.notifyStateChange();
      return null;
    }

    try {
      await this.ensureSession();
      await this.flushPendingDeletes();

      // 1. Truy vấn toàn bộ bản ghi của ngày isoDate (gồm cả is_deleted để phân biệt ngày mới vs ngày đã xóa trắng)
      const { data, error } = await this.client
        .from('patients')
        .select('*')
        .eq('report_date', isoDate)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      if (error) throw error;

      const allToday = data || [];
      if (allToday.length > 0 && !('dengue_trends' in allToday[0])) {
        this.supportsDengueTrendsCol = false;
      }
      if (allToday.length > 0 && !('clinical_dates' in allToday[0])) {
        this.supportsClinicalDatesCol = false;
      }
      if (allToday.length > 0 && !('patient_uid' in allToday[0])) {
        this.supportsPatientUidCol = false;
      }

      const scopeKey = this._getFetchScopeKey(isoDate, targetDoctor);
      const deletedTombstones = this.getDeletedTombstoneIds();
      const pendingDeleteIds = this.getPendingDeleteIds();
      const matchedTodayAll = targetDoctor
        ? allToday.filter(p => this.matchesDoctorWorkspace(p, targetDoctor))
        : allToday;
      const cloudDeletedIdsToday = new Set(
        matchedTodayAll.filter(p => p.is_deleted && p.id).map(p => p.id)
      );
      const cloudDeletedUidsToday = new Set();
      matchedTodayAll.forEach(p => {
        if (p?.is_deleted) {
          if (p.patient_uid) cloudDeletedUidsToday.add(String(p.patient_uid).toLowerCase());
          if (p.id) cloudDeletedUidsToday.add(String(p.id).toLowerCase());
        }
      });
      const excludedHistoricalUids = new Set();
      const hasDeletedToday = cloudDeletedIdsToday.size > 0;
      const scopeState = {
        hasDeleted: hasDeletedToday,
        deletedIds: cloudDeletedIdsToday,
        deletedUids: cloudDeletedUidsToday,
        excludedHistoricalUids
      };
      this._cloudDeletedScopeState.set(scopeKey, scopeState);
      const activeToday = matchedTodayAll.filter(p => !p.is_deleted && !deletedTombstones.has(p.id) && !pendingDeleteIds.has(p.id));

      // Tập định danh (patient_uid & id) của MỌI ca đã xuất hiện trong ngày hôm nay (kể cả đã xóa mềm hoặc đã xuất viện hôm nay)
      // -> Không hồi sinh ca đã xóa hôm nay, nhưng vẫn chuyển đủ các ca ngày cũ chưa rollover (VD: chế độ Toàn Khoa hoặc mới thêm 1 ca sau 0h)
      const todayKnownUids = new Set();
      for (const row of allToday) {
        if (row?.patient_uid) todayKnownUids.add(String(row.patient_uid).toLowerCase());
        if (row?.id) todayKnownUids.add(String(row.id).toLowerCase());
      }

      const isToday = (isoDate === this.formatDateToISO(new Date()));
      const clearedFlag = localStorage.getItem(this._getClearedDateKey(targetDoctor, !targetDoctor)) === isoDate ||
                          localStorage.getItem('medward_cleared_date_all') === isoDate;
      // CHỈ chuyển ngày khi ngày hôm nay CHƯA được khởi tạo trong phạm vi này:
      // - Phạm vi 1 bác sĩ (targetDoctor != null): chỉ chạy khi hôm nay CHƯA có bất kỳ bản ghi nào của bác sĩ đó
      //   (nếu hôm nay đã có dữ liệu — kể cả sau khi rollover, nạp đè HIS/Excel, hay xóa trắng — tuyệt đối KHÔNG trộn thêm ca ngày cũ!)
      // - Phạm vi Toàn Khoa (targetDoctor == null): chạy khi hôm nay trống, hoặc kiểm tra 1 lần/phiên cho bác sĩ khác chưa có bản ghi hôm nay
      const shouldCheckRollover = isToday && !clearedFlag && (
        targetDoctor
          ? (matchedTodayAll.length === 0)
          : (allToday.length === 0 || !this._rolloverCheckedScopes.has(scopeKey))
      );

      let mergedResult = [...activeToday];
      let rolloverSyncError = null;

      if (shouldCheckRollover) {
        try {
          // Lấy lịch sử các ngày trước isoDate, sắp xếp theo ngày mới nhất trước (không lọc is_deleted/is_discharged
          // để nhận diện chính xác ngày làm việc gần nhất & trạng thái mới nhất của từng người bệnh)
          const { data: latestHistory, error: latestErr } = await this.client
            .from('patients')
            .select('*')
            .lt('report_date', isoDate)
            .order('report_date', { ascending: false })
            .order('sort_order', { ascending: true })
            .order('updated_at', { ascending: false })
            .limit(1000);

          if (!latestErr && latestHistory && latestHistory.length > 0) {
            if (!('dengue_trends' in latestHistory[0])) {
              this.supportsDengueTrendsCol = false;
            }
            if (!('clinical_dates' in latestHistory[0])) {
              this.supportsClinicalDatesCol = false;
            }
            if (!('patient_uid' in latestHistory[0])) {
              this.supportsPatientUidCol = false;
            }

            const recordExcludedUid = (p) => {
              if (!p) return;
              if (p.patient_uid) excludedHistoricalUids.add(String(p.patient_uid).toLowerCase());
              if (p.id) excludedHistoricalUids.add(String(p.id).toLowerCase());
            };

            // Bước 1: Xác định bản ghi MỚI NHẤT của từng người bệnh (theo patient_uid/id) xuyên suốt lịch sử
            // để biết chắc ca đó có bị cho ra viện / xóa / chuyển sang BS khác ở một ngày mới hơn hay không
            const latestByUid = new Map();
            for (const p of latestHistory) {
              const key = (p && (p.patient_uid || p.id)) ? String(p.patient_uid || p.id).toLowerCase() : null;
              if (!key) continue;
              const prev = latestByUid.get(key);
              if (!prev) {
                latestByUid.set(key, p);
              } else {
                const pDate = p.report_date ? this.formatDateToISO(p.report_date) : '';
                const prevDate = prev.report_date ? this.formatDateToISO(prev.report_date) : '';
                if (pDate > prevDate) {
                  latestByUid.set(key, p);
                } else if (pDate === prevDate) {
                  const pTime = new Date(p.updated_at || p.client_updated_at || 0).getTime();
                  const prevTime = new Date(prev.updated_at || prev.client_updated_at || 0).getTime();
                  if (pTime > prevTime) latestByUid.set(key, p);
                }
              }
            }

            // Bước 2: Xác định ĐÚNG 1 NGÀY LÀM VIỆC GẦN NHẤT (latestSourceDate < isoDate) trong phạm vi hiện tại
            // TUYỆT ĐỐI KHÔNG gom/trộn người bệnh từ nhiều ngày cũ khác nhau (VD: 21/12, 22/12 trộn chung với 23/12 -> 24/12)!
            // Xét toàn bộ bản ghi của phạm vi (gồm cả is_deleted & is_discharged) để xác định đúng ngày hoạt động cuối cùng.
            let latestSourceDate = null;
            for (const p of latestHistory) {
              if (!p || !p.report_date) continue;
              if (targetDoctor && !this.matchesDoctorWorkspace(p, targetDoctor)) continue;
              const rowDateIso = this.formatDateToISO(p.report_date);
              if (!rowDateIso || rowDateIso >= isoDate) continue;
              if (!latestSourceDate || rowDateIso > latestSourceDate) {
                latestSourceDate = rowDateIso;
              }
            }

            // Trong chế độ Toàn Khoa khi hôm nay đã có dữ liệu của một số bác sĩ:
            // KHÔNG rollover lại cho những bác sĩ đã có bản ghi ngày hôm nay (tránh hồi sinh ca họ đã xóa/thay thế HIS hôm nay)
            const todayDoctorBuckets = new Set();
            if (!targetDoctor && allToday.length > 0) {
              for (const row of allToday) {
                for (const bk of this._getDoctorRolloverKeys(row)) {
                  todayDoctorBuckets.add(bk);
                }
              }
            }

            // Bước 3: CHỈ chuyển sang ngày mới các ca ĐANG ĐIỀU TRỊ thuộc ĐÚNG ngày làm việc gần nhất (latestSourceDate)
            // Mọi bản ghi thuộc các ngày cũ hơn (rowDateIso < latestSourceDate) đều bị bỏ qua để không trộn lẫn nhiều ngày!
            const seenSourceUids = new Set();
            const keptUids = new Set();
            const keptIds = new Set();
            const matchedRecent = [];

            if (latestSourceDate) {
              for (const p of latestHistory) {
                if (!p || !p.report_date) continue;
                const rowDateIso = this.formatDateToISO(p.report_date);
                if (rowDateIso !== latestSourceDate) continue;

                const belongs = targetDoctor ? this.matchesDoctorWorkspace(p, targetDoctor) : true;
                if (!belongs) continue;

                const uidKey = (p.patient_uid || p.id) ? String(p.patient_uid || p.id).toLowerCase() : null;
                if (uidKey) {
                  if (seenSourceUids.has(uidKey)) continue;
                  seenSourceUids.add(uidKey);
                }

                const latestState = (uidKey && latestByUid.get(uidKey)) || p;
                const latestBelongs = targetDoctor ? this.matchesDoctorWorkspace(latestState, targetDoctor) : true;
                const isClosed =
                  p.is_deleted === true || p.is_discharged === true || p.handover_status === 'discharged' ||
                  latestState.is_deleted === true || latestState.is_discharged === true || latestState.handover_status === 'discharged';
                if (isClosed || !latestBelongs) continue;

                if (deletedTombstones.has(p.id) || pendingDeleteIds.has(p.id) ||
                    deletedTombstones.has(latestState.id) || pendingDeleteIds.has(latestState.id)) {
                  continue;
                }

                const pUidKey = p.patient_uid ? String(p.patient_uid).toLowerCase() : null;
                const pIdKey = p.id ? String(p.id).toLowerCase() : null;
                if ((pUidKey && todayKnownUids.has(pUidKey)) || (pIdKey && todayKnownUids.has(pIdKey))) {
                  continue;
                }

                if (!targetDoctor && todayDoctorBuckets.size > 0) {
                  const docKeys = this._getDoctorRolloverKeys(p);
                  if (docKeys.some(k => todayDoctorBuckets.has(k))) {
                    continue;
                  }
                }

                matchedRecent.push(p);
                if (pUidKey) keptUids.add(pUidKey);
                if (pIdKey) keptIds.add(pIdKey);
              }
            }

            // Đánh dấu mọi bản ghi lịch sử KHÔNG được chuyển ngày (ngày cũ hơn, đã ra viện, đã xóa, khác BS)
            // để localStorage fallback trên thiết bị khác không hồi sinh chúng
            for (const p of latestHistory) {
              if (!p) continue;
              const pUidKey = p.patient_uid ? String(p.patient_uid).toLowerCase() : null;
              const pIdKey = p.id ? String(p.id).toLowerCase() : null;
              if ((pUidKey && keptUids.has(pUidKey)) || (pIdKey && keptIds.has(pIdKey))) continue;
              recordExcludedUid(p);
            }

            if (matchedRecent.length > 0) {
              const nowIso = new Date().toISOString();
              const baseOrderOffset = activeToday.length > 0
                ? (Math.max(...activeToday.map(x => Number(x.sort_order) || 0)) + 1)
                : 0;
              const activeRecent = matchedRecent.map((p, idx) => {
                // Nếu DB đã hỗ trợ patient_uid: TẠO DÒNG MỚI cho ngày hôm nay, giữ nguyên dòng ngày cũ trên Cloud
                const cloned = this.supportsPatientUidCol
                  ? {
                      ...p,
                      id: (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID()),
                      patient_uid: p.patient_uid || p.id,
                      report_date: isoDate,
                      sort_order: activeToday.length > 0 ? (baseOrderOffset + idx) : (typeof p.sort_order === 'number' ? p.sort_order : idx),
                      version: 1,
                      created_at: nowIso,
                      updated_at: nowIso
                    }
                  : {
                      ...p,
                      report_date: isoDate,
                      updated_at: nowIso
                    };
                if (window.patientController && typeof window.patientController.normalizePatientClsAndOrders === 'function') {
                  window.patientController.normalizePatientClsAndOrders(cloned);
                }
                return cloned;
              });

              // Lưu ngay các ca chuyển ngày lên Cloud để thiết bị khác và lần reload sau không bị mất danh sách
              const rolloverPayloads = this._normalizeBatchPayloads(
                activeRecent.map((p, idx) =>
                  this.sanitizePatientForSupabase({ ...p, sort_order: typeof p.sort_order === 'number' ? p.sort_order : (baseOrderOffset + idx) }, isoDate)
                )
              );
              let savedRolloverRows = null;
              let needsCanonicalReload = false;

              if (rolloverPayloads.length > 0) {
                try {
                  let conflictTarget = this.supportsPatientUidCol ? 'patient_uid,report_date' : 'id';
                  let ignoreDup = this.supportsPatientUidCol;
                  let { data: rolloverSaved, error: rolloverErr } = await this.client
                    .from('patients')
                    .upsert(rolloverPayloads, { onConflict: conflictTarget, ignoreDuplicates: ignoreDup })
                    .select();
                  // Nếu DB chưa tạo unique index (patient_uid, report_date) -> fallback về onConflict: 'id'
                  if (rolloverErr && (rolloverErr.code === '42P10' || String(rolloverErr.message || '').includes('ON CONFLICT'))) {
                    conflictTarget = 'id';
                    ignoreDup = false;
                    const fb = await this.client
                      .from('patients')
                      .upsert(rolloverPayloads, { onConflict: 'id', ignoreDuplicates: false })
                      .select();
                    rolloverSaved = fb.data;
                    rolloverErr = fb.error;
                  }
                  for (let attempt = 0; attempt < 3 && rolloverErr && this.stripUnsupportedColsFromError(rolloverErr, rolloverPayloads); attempt++) {
                    if (!this.supportsPatientUidCol) {
                      conflictTarget = 'id';
                      ignoreDup = false;
                    }
                    const retryRollover = await this.client
                      .from('patients')
                      .upsert(this._normalizeBatchPayloads(rolloverPayloads), { onConflict: conflictTarget, ignoreDuplicates: ignoreDup })
                      .select();
                    rolloverSaved = retryRollover.data;
                    rolloverErr = retryRollover.error;
                  }
                  if (rolloverErr) {
                    console.warn('Lưu ý lưu rollover mẻ lên Cloud, chuyển sang lưu từng ca:', rolloverErr?.message || rolloverErr);
                    const perRowSaved = [];
                    for (const rowPayload of rolloverPayloads) {
                      try {
                        let rowConflict = this.supportsPatientUidCol ? conflictTarget : 'id';
                        let rowIgnore = this.supportsPatientUidCol ? ignoreDup : false;
                        let singleRes = await this.client
                          .from('patients')
                          .upsert(rowPayload, { onConflict: rowConflict, ignoreDuplicates: rowIgnore })
                          .select();
                        if (singleRes.error && (singleRes.error.code === '42P10' || String(singleRes.error.message || '').includes('ON CONFLICT'))) {
                          singleRes = await this.client
                            .from('patients')
                            .upsert(rowPayload, { onConflict: 'id', ignoreDuplicates: false })
                            .select();
                        }
                        if (singleRes.error && this.supportsPatientUidCol && this._isPatientUidConflictError(singleRes.error)) {
                          needsCanonicalReload = true;
                        } else if (singleRes.error) {
                          rolloverSyncError = rolloverSyncError || singleRes.error;
                          this.markPendingSync(rowPayload.id);
                        } else if (this.supportsPatientUidCol && (!Array.isArray(singleRes.data) || singleRes.data.length === 0)) {
                          // Thiết bị khác đã chèn bản ghi cho (patient_uid, report_date) trước -> cần tải lại danh sách chuẩn
                          needsCanonicalReload = true;
                        } else if (Array.isArray(singleRes.data) && singleRes.data.length > 0) {
                          perRowSaved.push(singleRes.data[0]);
                        }
                      } catch (singleRollErr) {
                        rolloverSyncError = rolloverSyncError || singleRollErr;
                        this.markPendingSync(rowPayload.id);
                      }
                    }
                    if (!rolloverSyncError && !needsCanonicalReload && perRowSaved.length === rolloverPayloads.length) {
                      savedRolloverRows = perRowSaved;
                    }
                  } else if (this.supportsPatientUidCol && Array.isArray(rolloverSaved) && rolloverSaved.length < rolloverPayloads.length) {
                    needsCanonicalReload = true;
                  } else if (Array.isArray(rolloverSaved) && rolloverSaved.length === rolloverPayloads.length) {
                    savedRolloverRows = rolloverSaved;
                  }

                  if (needsCanonicalReload) {
                    // Thiết bị khác vừa tạo (hoặc đã xóa) một số ca cho hôm nay trước -> tải lại danh sách chuẩn của hôm nay để khớp ID và trạng thái
                    const { data: canonicalToday, error: canonicalErr } = await this.client
                      .from('patients')
                      .select('*')
                      .eq('report_date', isoDate)
                      .order('sort_order', { ascending: true })
                      .order('created_at', { ascending: true });
                    if (!canonicalErr && Array.isArray(canonicalToday)) {
                      const scopedCanonicalAll = targetDoctor
                        ? canonicalToday.filter(p => this.matchesDoctorWorkspace(p, targetDoctor))
                        : canonicalToday;
                      scopedCanonicalAll.forEach(p => {
                        if (p?.is_deleted) {
                          if (p.id) scopeState.deletedIds.add(p.id);
                          if (p.patient_uid) scopeState.deletedUids.add(String(p.patient_uid).toLowerCase());
                          if (p.id) scopeState.deletedUids.add(String(p.id).toLowerCase());
                        }
                      });
                      scopeState.hasDeleted = scopeState.deletedIds.size > 0;
                      const scopedCanonical = scopedCanonicalAll.filter(p => !p.is_deleted && !deletedTombstones.has(p.id) && !pendingDeleteIds.has(p.id));
                      scopedCanonical.forEach(p => {
                        if (window.patientController && typeof window.patientController.normalizePatientClsAndOrders === 'function') {
                          window.patientController.normalizePatientClsAndOrders(p);
                        }
                      });
                      if (!rolloverSyncError) {
                        this._rolloverCheckedScopes.add(scopeKey);
                      }
                      this.lastSyncError = rolloverSyncError ? this._formatSyncError(rolloverSyncError) : null;
                      this.isSyncing = false;
                      this.lastSyncedAt = new Date();
                      this.notifyStateChange();
                      return scopedCanonical;
                    }
                  }
                } catch (rolloverEx) {
                  rolloverSyncError = rolloverSyncError || rolloverEx;
                  console.warn('Lưu ý lưu rollover lên Cloud:', rolloverEx?.message || rolloverEx);
                  rolloverPayloads.forEach(r => { if (r?.id) this.markPendingSync(r.id); });
                }
              }

              mergedResult = [...activeToday, ...(savedRolloverRows || activeRecent)];
            }
          }

          if (!latestErr && !rolloverSyncError) {
            this._rolloverCheckedScopes.add(scopeKey);
          }
        } catch (e) {
          rolloverSyncError = rolloverSyncError || e;
          console.warn('Lỗi truy vấn danh sách gần nhất trên cloud:', e);
        }
      }

      mergedResult.forEach(p => {
        if (window.patientController && typeof window.patientController.normalizePatientClsAndOrders === 'function') {
          window.patientController.normalizePatientClsAndOrders(p);
        }
      });
      mergedResult.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));

      this.lastSyncError = rolloverSyncError ? this._formatSyncError(rolloverSyncError) : null;
      this.isSyncing = false;
      this.lastSyncedAt = new Date();
      this.notifyStateChange();
      return mergedResult;
    } catch (err) {
      this.lastSyncError = this._formatSyncError(err);
      console.warn(`Lỗi tải dữ liệu bệnh nhân ngày ${isoDate} từ cloud:`, err);
      this.isSyncing = false;
      this.notifyStateChange();
      return null;
    }
  }

  /**
   * Lọc và chuẩn hóa dữ liệu bản ghi bệnh nhân phù hợp với Supabase Schema 2026
   */
  sanitizePatientForSupabase(p, targetDate = null) {
    const allowedCols = [
      'id', 'report_date', 'user_id', 'department', 'phong_giuong', 'ten', 'nam_sinh_tuoi',
      'chan_doan', 'cls', 'cls_hien_co', 'cls_can_lam', 'y_lenh', 'them_thuoc',
      'trieu_chung', 'kham_lam_sang',
      'doctor_id', 'doctor_name', 'sort_order',
      'is_discharged', 'is_deleted',
      'handover_status', 'handover_issues', 'handover_actions', 'handover_by', 'handover_by_id',
      'handover_at', 'handover_resolved_by', 'handover_resolved_at',
      'last_client_id', 'client_updated_at',
      'created_at', 'updated_at'
    ];
    if (this.supportsDengueTrendsCol) {
      allowedCols.push('dengue_trends');
    }
    if (this.supportsClinicalDatesCol) {
      allowedCols.push('clinical_dates');
    }
    if (this.supportsPatientUidCol) {
      allowedCols.push('patient_uid');
    }
    const nullableClearCols = new Set(['handover_at', 'handover_resolved_at']);
    const out = {};
    for (const col of allowedCols) {
      if (p[col] !== undefined && p[col] !== null) {
        out[col] = p[col];
      } else if (p[col] === null && nullableClearCols.has(col)) {
        out[col] = null;
      }
    }
    if (this.supportsDengueTrendsCol) {
      if (Array.isArray(out.dengue_trends)) {
        // giữ nguyên
      } else if (out.dengue_trends !== undefined) {
        out.dengue_trends = [];
      } else {
        out.dengue_trends = [];
      }
    }
    if (this.supportsClinicalDatesCol) {
      out.clinical_dates = this.buildClinicalDatesPayload(p);
    }

    // 0. Chuẩn hóa trường SOAP: trieu_chung (S) & kham_lam_sang (O)
    if (p.trieu_chung !== undefined && p.trieu_chung !== null) {
      out.trieu_chung = String(p.trieu_chung).trim();
    }
    if (p.kham_lam_sang !== undefined && p.kham_lam_sang !== null) {
      out.kham_lam_sang = String(p.kham_lam_sang).trim();
    }

    // 1. BẮT BUỘC CÓ report_date HỢP LỆ THEO CHUẨN ISO YYYY-MM-DD
    out.report_date = this.formatDateToISO(p.report_date || targetDate || this.getCurrentWorkDate());

    // 2. Gán doctor_name và doctor_id
    if (p.doctor_name) {
      out.doctor_name = p.doctor_name;
      if (!out.handover_by) out.handover_by = p.doctor_name;
    }
    if (p.doctor_id) {
      out.doctor_id = p.doctor_id;
    }

    // 3. Chuẩn hóa CLS
    if (p.cls_hien_co !== undefined && p.cls_hien_co !== null) {
      out.cls_hien_co = String(p.cls_hien_co).trim();
    }
    if (p.cls_can_lam !== undefined && p.cls_can_lam !== null) {
      out.cls_can_lam = String(p.cls_can_lam).trim();
    }
    const hc = (out.cls_hien_co !== undefined ? out.cls_hien_co : (p.cls_hien_co || '')).trim();
    const cl = (out.cls_can_lam !== undefined ? out.cls_can_lam : (p.cls_can_lam || '')).trim();
    if (hc && cl) {
      out.cls = `[Hiện có]: ${hc}\n[Cần làm]: ${cl}`;
    } else if (cl) {
      out.cls = `[Cần làm]: ${cl}`;
    } else if (hc) {
      out.cls = hc;
    } else if (p.cls_hien_co !== undefined || p.cls_can_lam !== undefined) {
      // Xóa trắng cả 2 phần CLS -> phải xóa luôn out.cls để không hồi sinh dữ liệu cũ khi tải lại
      out.cls = '';
    }

    // 4. Chuẩn hóa Thêm thuốc (gỡ phần [Thêm thuốc]: cũ trong y_lenh trước khi ghép bản mới để không lưu thuốc cũ đã xóa)
    if (p.them_thuoc !== undefined && p.them_thuoc !== null) {
      out.them_thuoc = String(p.them_thuoc).trim();
    }
    const rawYl = (out.y_lenh !== undefined ? out.y_lenh : (p.y_lenh || '')).trim();
    const cleanBaseYl = rawYl.replace(/(?:\r?\n)?\[Thêm thuốc\]:[\s\S]*$/i, '').trim();
    const extraRx = (out.them_thuoc !== undefined ? out.them_thuoc : (p.them_thuoc || '')).trim();
    if (extraRx) {
      out.y_lenh = cleanBaseYl ? `${cleanBaseYl}\n[Thêm thuốc]: ${extraRx}` : `[Thêm thuốc]: ${extraRx}`;
    } else if (p.them_thuoc !== undefined) {
      out.y_lenh = cleanBaseYl;
    }

    // 5. Cờ quản lý đồng bộ
    out.is_discharged = !!p.is_discharged;
    out.is_deleted = !!p.is_deleted;
    out.last_client_id = this.clientId;
    out.client_updated_at = new Date().toISOString();

    // 6. Timestamps ISO
    const nowIso = new Date().toISOString();
    if (!out.created_at || out.created_at === 'null' || typeof out.created_at !== 'string') {
      out.created_at = (p.created_at && p.created_at !== 'null' && typeof p.created_at === 'string')
        ? p.created_at
        : nowIso;
    }
    out.updated_at = nowIso;

    // 7. Tên người bệnh không rỗng
    if (!out.ten || !String(out.ten).trim()) {
      out.ten = (p.ten && String(p.ten).trim()) || 'BỆNH NHÂN MỚI';
    }

    if (!out.handover_status) {
      out.handover_status = p.handover_status || 'none';
    }

    if (typeof out.sort_order !== 'number' || isNaN(out.sort_order)) {
      out.sort_order = 0;
    }

    // 8. UUID RFC4122
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (out.id && !uuidRegex.test(out.id)) {
      out.id = (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID());
    }
    if (this.supportsPatientUidCol) {
      if (!out.patient_uid || !uuidRegex.test(out.patient_uid)) {
        out.patient_uid = (p.patient_uid && uuidRegex.test(p.patient_uid))
          ? p.patient_uid
          : (out.id || (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID()));
      }
    }
    if (out.user_id && !uuidRegex.test(out.user_id)) {
      delete out.user_id;
    }
    if (out.handover_by_id && !uuidRegex.test(out.handover_by_id)) {
      delete out.handover_by_id;
    }

    return out;
  }

  /**
   * Chuẩn hóa đồng nhất tập key giữa mọi bản ghi trong 1 mảng bulk upsert
   * để tránh lỗi PostgREST PGRST102 ("All object keys must match")
   */
  _normalizeBatchPayloads(records) {
    if (!Array.isArray(records) || records.length <= 1) return records;
    const allKeys = new Set();
    for (const rec of records) {
      if (rec && typeof rec === 'object') {
        Object.keys(rec).forEach(k => allKeys.add(k));
      }
    }
    const keysArr = Array.from(allKeys);
    return records.map(rec => {
      const normalized = {};
      for (const k of keysArr) {
        normalized[k] = (rec && Object.prototype.hasOwnProperty.call(rec, k) && rec[k] !== undefined)
          ? rec[k]
          : null;
      }
      return normalized;
    });
  }

  _isPatientUidConflictError(err) {
    if (!err) return false;
    const msg = String(err.message || err.details || '').toLowerCase();
    return err.code === '23505' && (msg.includes('patient_uid') || msg.includes('idx_patients_uid_report_date'));
  }

  async _resolvePatientUidConflict(payload, localPatient = null) {
    if (!this.client || !payload?.patient_uid || !payload?.report_date) return false;
    try {
      const { data: existingByUid } = await this.client
        .from('patients')
        .select('id')
        .eq('patient_uid', payload.patient_uid)
        .eq('report_date', payload.report_date)
        .maybeSingle();
      if (existingByUid?.id && existingByUid.id !== payload.id) {
        const oldId = payload.id;
        payload.id = existingByUid.id;
        if (localPatient) {
          localPatient.id = existingByUid.id;
          try { window.patientController?.saveLocalCache?.(); } catch (e) { }
        }
        if (oldId) {
          this.clearPendingSync(oldId);
          this.recentlySavedPatientIds.set(existingByUid.id, Date.now());
        }
        return true;
      }
    } catch (e) { }
    return false;
  }

  async savePatient(patient, targetDate = null) {
    if (!patient) return { data: null, error: new Error('Thiếu thông tin người bệnh') };
    this.lastLocalSaveTimestamp = Date.now();

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!patient.id || !uuidRegex.test(patient.id)) {
      patient.id = (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID());
    }

    this.recentlySavedPatientIds.set(patient.id, Date.now());
    if (this.recentlySavedPatientIds.size > 100) {
      const threshold = Date.now() - 15000;
      for (const [id, t] of this.recentlySavedPatientIds.entries()) {
        if (t < threshold) this.recentlySavedPatientIds.delete(id);
      }
    }

    this.clearDeletedTombstone(patient.id);
    this.clearPendingDelete(patient.id);
    // Đánh dấu người bệnh có chỉnh sửa cục bộ thực sự (không còn là bản sao rollover chưa sửa)
    if (patient._isRolloverClone) {
      delete patient._isRolloverClone;
    }
    // Đánh dấu chờ đồng bộ ngay trước khi gọi mạng để không bị mất sửa đổi nếu tắt tab/app giữa chừng
    this.markPendingSync(patient.id);

    this.isSyncing = true;
    this.notifyStateChange();

    const isoDate = this.formatDateToISO(patient.report_date || targetDate || this.getCurrentWorkDate());
    patient.report_date = isoDate;
    this._clearIntentionalEmptyFlag(isoDate, { id: patient.doctor_id, username: patient.doctor_id });

    if (!this.isCloudEnabled || !this.client) {
      this.isSyncing = false;
      this.lastSyncedAt = new Date();
      this.notifyStateChange();
      return { data: patient, error: null, offlineSaved: true };
    }

    try {
      await this.ensureSession();
      const payload = this.sanitizePatientForSupabase(patient, isoDate);
      const currentUser = await this._getCachedCurrentUser();
      // Giữ người tạo gốc (user_id), không ghi đè bằng người sửa cuối cùng
      if (!payload.user_id && currentUser && currentUser.id && uuidRegex.test(currentUser.id)) {
        payload.user_id = currentUser.id;
      }
      payload.updated_at = new Date().toISOString();

      // CHẶN KÉO LÙI NGÀY: Chỉ cần truy vấn kiểm tra khi đang lưu ở ngày lịch sử (< hôm nay),
      // giúp giảm 50% số lượng round-trip Postgres khi tự động lưu trong ngày hiện hành.
      const todayIsoGuard = this.getCurrentWorkDate();
      if (payload.report_date && payload.report_date < todayIsoGuard) {
        try {
          const { data: existingRow } = await this.client
            .from('patients')
            .select('report_date, sort_order, is_deleted')
            .eq('id', payload.id)
            .maybeSingle();
          if (existingRow && !existingRow.is_deleted && existingRow.report_date && existingRow.report_date > payload.report_date) {
            console.warn(`🛡️ [Chặn kéo lùi ngày] Ca ${payload.ten || payload.id} đang ở ngày ${existingRow.report_date} trên Cloud -> giữ nguyên ngày, không chuyển về ${payload.report_date}.`);
            payload.report_date = existingRow.report_date;
            if (typeof existingRow.sort_order === 'number') payload.sort_order = existingRow.sort_order;
          }
        } catch (guardErr) { }
      }

      let { data, error } = await this.client
        .from('patients')
        .upsert(payload, { onConflict: 'id' })
        .select()
        .single();

      for (let attempt = 0; attempt < 3 && error && this.stripUnsupportedColsFromError(error, payload); attempt++) {
        const retry = await this.client
          .from('patients')
          .upsert(payload, { onConflict: 'id' })
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      // Xử lý xung đột unique index (patient_uid, report_date) khi 2 máy cùng rollover tạo 2 UUID khác nhau
      if (error && this.supportsPatientUidCol && this._isPatientUidConflictError(error)) {
        const resolved = await this._resolvePatientUidConflict(payload, patient);
        if (resolved) {
          const retryUid = await this.client
            .from('patients')
            .upsert(payload, { onConflict: 'id' })
            .select()
            .single();
          data = retryUid.data;
          error = retryUid.error;
        }
      }

      if (error) throw error;

      this.clearPendingSync(patient.id);
      if (data) {
        if (data.version !== undefined) patient.version = data.version;
        if (data.updated_at) patient.updated_at = data.updated_at;
        if (data.report_date) patient.report_date = data.report_date;
      }

      this.lastSyncError = null;
      this.isSyncing = false;
      this.lastSyncedAt = new Date();
      this.notifyStateChange();
      return { data: data || patient, error: null };
    } catch (err) {
      this.lastSyncError = this._formatSyncError(err);
      console.warn('Lưu ý lưu bệnh nhân lên cloud:', err?.message || err);
      this.markPendingSync(patient.id);
      this.isSyncing = false;
      this.notifyStateChange();
      return { data: patient, error: err, offlineSaved: true };
    }
  }

  async syncBatchPatients(patientsArray, targetDate = null, options = {}) {
    if (!patientsArray || !Array.isArray(patientsArray)) {
      return { data: [], error: null };
    }

    const isoDate = this.formatDateToISO(targetDate || this.getCurrentWorkDate());
    const targetDoctor = options?.doctor || window.patientController?.getEffectiveDoctor?.()?.doctor || null;
    const isAllScope = options?.isAll !== undefined ? !!options.isAll : !!window.patientController?.getEffectiveDoctor?.()?.isAll;

    if (patientsArray.length > 0) {
      this._clearIntentionalEmptyFlag(isoDate, targetDoctor);
    }

    if (this.batchSyncLock) {
      const scopeKey = `${isoDate}::${isAllScope ? 'all' : (targetDoctor?.id || targetDoctor?.username || 'doc')}`;
      const existingQueued = this.pendingBatchQueue.get(scopeKey);
      const mergedOptions = {
        ...(options || {}),
        isFullReplace: !!(existingQueued?.options?.isFullReplace || options?.isFullReplace)
      };
      this.pendingBatchQueue.set(scopeKey, { array: [...patientsArray], date: isoDate, options: mergedOptions });
      return { data: patientsArray, error: null, queued: true };
    }

    this.lastLocalSaveTimestamp = Date.now();
    this.batchSyncLock = true;
    this.isSyncing = true;
    this.notifyStateChange();

    if (!this.isCloudEnabled || !this.client) {
      patientsArray.forEach(p => { if (p?.id) this.markPendingSync(p.id); });
      this.batchSyncLock = false;
      this.isSyncing = false;
      this.lastSyncedAt = new Date();
      this.notifyStateChange();
      return { data: patientsArray, error: null, offlineSaved: true };
    }

    try {
      await this.ensureSession().catch(() => { });
      await this.flushPendingDeletes();
      const currentUser = await this._getCachedCurrentUser().catch(() => null);
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const nowIso = new Date().toISOString();

      const deletedTombstones = this.getDeletedTombstoneIds();
      const pendingDeletes = this.getPendingDeleteIds();

      const rawSources = patientsArray
        .filter(p => p && (!p.id || (!deletedTombstones.has(p.id) && !pendingDeletes.has(p.id))));

      const rawRecords = rawSources.map((p, idx) => {
        // Đồng bộ lại UUID mới ngay trên object gốc nếu ID chưa phải UUID chuẩn (tránh tạo bản ghi trùng mỗi lần sync)
        if (!p.id || !uuidRegex.test(p.id)) {
          p.id = (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID());
        }
        const item = this.sanitizePatientForSupabase({ ...p, sort_order: idx }, isoDate);
        if (!item.id || !uuidRegex.test(item.id)) {
          item.id = (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID());
          if (p) p.id = item.id;
        }
        // Giữ người tạo gốc (user_id), không ghi đè bằng người sửa cuối cùng
        if (!item.user_id && currentUser && currentUser.id && uuidRegex.test(currentUser.id)) {
          item.user_id = currentUser.id;
        }
        if (!item.created_at || item.created_at === 'null') {
          item.created_at = nowIso;
        }
        item.updated_at = nowIso;
        this.recentlySavedPatientIds.set(item.id, Date.now());
        return item;
      });

      // Khử trùng lặp ID và (patient_uid, report_date) trong cùng 1 request (tránh lỗi 21000 / 23505)
      const seenIds = new Set();
      const seenUidDates = new Set();
      let deduplicatedRecords = [];
      for (let i = 0; i < rawRecords.length; i++) {
        const item = rawRecords[i];
        const lowerId = String(item.id).toLowerCase();
        if (seenIds.has(lowerId)) {
          item.id = (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID());
          if (rawSources[i]) rawSources[i].id = item.id;
        }
        seenIds.add(String(item.id).toLowerCase());
        if (this.supportsPatientUidCol && item.patient_uid) {
          const uidDateKey = `${String(item.patient_uid).toLowerCase()}::${item.report_date}`;
          if (seenUidDates.has(uidDateKey)) {
            item.patient_uid = item.id;
            if (rawSources[i]) rawSources[i].patient_uid = item.patient_uid;
          }
          seenUidDates.add(`${String(item.patient_uid).toLowerCase()}::${item.report_date}`);
        }
        deduplicatedRecords.push(item);
      }

      // KIỂM SOÁT TRƯỚC KHI GHI (đọc bản Cloud hiện tại của các ca trong mẻ):
      // (a) CHẶN KÉO LÙI NGÀY: Ca đã được chuyển sang ngày mới hơn trên Cloud thì không được ghi lại về ngày cũ
      //     (VD: đang xem ngày hôm qua rồi bấm Ctrl+S / sắp xếp) -> bỏ qua ca đó, trừ khi có sửa đổi offline chờ đẩy.
      // (b) CHỐNG GHI ĐÈ DỮ LIỆU MỚI HƠN (Optimistic concurrency theo version):
      //     Nếu bản trên máy cũ hơn Cloud và máy này không có sửa đổi offline chờ đẩy,
      //     giữ nguyên nội dung lâm sàng trên Cloud, chỉ cập nhật ngày làm việc & thứ tự sắp xếp.
      let staleRefreshedCount = 0;
      if (deduplicatedRecords.length > 0) {
        try {
          // Nếu DB có patient_uid: khớp ID sẵn có của ngày isoDate theo patient_uid để tránh trùng (patient_uid, report_date) khi 2 máy cùng chuyển ngày
          if (this.supportsPatientUidCol) {
            const { data: dateRows } = await this.client
              .from('patients')
              .select('id, patient_uid')
              .eq('report_date', isoDate);
            if (Array.isArray(dateRows) && dateRows.length > 0) {
              const uidToId = new Map();
              dateRows.forEach(r => {
                if (r?.patient_uid && r?.id) uidToId.set(String(r.patient_uid).toLowerCase(), r.id);
              });
              for (let i = 0; i < deduplicatedRecords.length; i++) {
                const rec = deduplicatedRecords[i];
                const uidKey = rec.patient_uid ? String(rec.patient_uid).toLowerCase() : null;
                if (uidKey && uidToId.has(uidKey)) {
                  const existingId = uidToId.get(uidKey);
                  if (existingId && existingId !== rec.id) {
                    const oldId = rec.id;
                    rec.id = existingId;
                    if (rawSources[i]) rawSources[i].id = existingId;
                    this.clearPendingSync(oldId);
                    if (options?.isFullReplace) {
                      this.clearDeletedTombstone(existingId);
                      this.clearPendingDelete(existingId);
                    }
                    this.recentlySavedPatientIds.set(existingId, Date.now());
                  }
                }
              }
            }
          }

          const checkStale = !options?.isFullReplace && !options?.preferLocal;
          const todayIsoBatch = this.getCurrentWorkDate();
          const needDateGuard = deduplicatedRecords.some(r => r.report_date && r.report_date < todayIsoBatch);
          const cloudRows = (checkStale || needDateGuard)
            ? await this._fetchPatientsByIds(deduplicatedRecords.map(r => r.id))
            : [];
          if (cloudRows && cloudRows.length > 0) {
            const cloudMap = new Map(cloudRows.map(r => [String(r.id).toLowerCase(), r]));
            const pendingSyncNow = this.getPendingSyncIds();
            const skipIdx = new Set();
            let dateGuardCount = 0;
            for (let i = 0; i < deduplicatedRecords.length; i++) {
              const rec = deduplicatedRecords[i];
              const src = rawSources[i];
              const cloudRow = cloudMap.get(String(rec.id).toLowerCase());
              if (!cloudRow || !src) continue;
              const isPending = pendingSyncNow.has(rec.id);

              // (a) Chặn kéo lùi ngày
              if (cloudRow.report_date && rec.report_date && !cloudRow.is_deleted && cloudRow.report_date > rec.report_date) {
                dateGuardCount++;
                if (isPending) {
                  rec.report_date = cloudRow.report_date;
                  if (typeof cloudRow.sort_order === 'number') rec.sort_order = cloudRow.sort_order;
                } else {
                  skipIdx.add(i);
                  continue;
                }
              }

              // (b) Chống ghi đè bản mới hơn & chống hồi sinh ca đã xóa mềm trên Cloud
              if (!checkStale) continue;
              if (isPending) continue; // Sửa đổi offline chưa đẩy -> ưu tiên bản trên máy
              if (cloudRow.is_deleted) {
                // Ca đã bị xóa mềm trên Cloud ở thiết bị khác và máy này không có chỉnh sửa offline -> bỏ qua để tránh hồi sinh Zombie
                skipIdx.add(i);
                continue;
              }
              if (src.version === undefined || src.version === null || src.version === '') continue;
              const localVer = Number(src.version);
              const cloudVer = Number(cloudRow.version);
              const cloudTime = new Date(cloudRow.updated_at || cloudRow.client_updated_at || 0).getTime();
              const localTime = new Date(src.updated_at || src.client_updated_at || 0).getTime();
              const isCloudNewer = (Number.isFinite(localVer) && Number.isFinite(cloudVer))
                ? (cloudVer > localVer || (cloudVer === localVer && cloudTime > localTime))
                : (cloudTime > localTime);
              if (!isCloudNewer) continue;

              const refreshed = this.sanitizePatientForSupabase({
                ...cloudRow,
                report_date: rec.report_date,
                sort_order: rec.sort_order
              }, isoDate);
              refreshed.id = rec.id;
              deduplicatedRecords[i] = refreshed;
              this._applyCloudRowToLocal(src, cloudRow);
              staleRefreshedCount++;
            }
            if (skipIdx.size > 0) {
              deduplicatedRecords = deduplicatedRecords.filter((_, i) => !skipIdx.has(i));
            }
            if (dateGuardCount > 0) {
              console.warn(`🛡️ [Chặn kéo lùi ngày] ${dateGuardCount} ca đã ở ngày mới hơn trên Cloud -> không ghi lại về ngày ${isoDate}.`);
            }
            if (staleRefreshedCount > 0) {
              console.log(`🛡️ [Chống ghi đè] ${staleRefreshedCount} ca trên máy cũ hơn Cloud -> giữ nội dung mới nhất từ Cloud, chỉ cập nhật ngày & thứ tự.`);
            }
          }
        } catch (staleErr) {
          console.warn('Lưu ý kiểm tra phiên bản trước khi đồng bộ:', staleErr?.message || staleErr);
        }
      }

      let syncedData = deduplicatedRecords;
      let batchFailureError = null;

      if (deduplicatedRecords.length > 0) {
        // Đảm bảo không còn trùng ID sau bước ánh xạ uidToId và đồng nhất tập key chống PGRST102
        const finalIdSet = new Set();
        deduplicatedRecords = deduplicatedRecords.filter(r => {
          const k = String(r.id).toLowerCase();
          if (finalIdSet.has(k)) return false;
          finalIdSet.add(k);
          return true;
        });
        const batchPayloads = this._normalizeBatchPayloads(deduplicatedRecords);

        let upsertSuccess = false;
        try {
          let { data, error: upsertError } = await this.client
            .from('patients')
            .upsert(batchPayloads, { onConflict: 'id', ignoreDuplicates: false })
            .select();

          for (let attempt = 0; attempt < 3 && upsertError && this.stripUnsupportedColsFromError(upsertError, batchPayloads); attempt++) {
            const retryBatch = await this.client
              .from('patients')
              .upsert(this._normalizeBatchPayloads(batchPayloads), { onConflict: 'id', ignoreDuplicates: false })
              .select();
            data = retryBatch.data;
            upsertError = retryBatch.error;
          }

          if (!upsertError && data && data.length > 0) {
            syncedData = data;
            upsertSuccess = true;
            this.lastSyncError = null;
            const syncedMap = new Map(data.map(d => [d.id, d]));
            rawSources.forEach(p => {
              if (!p?.id) return;
              this.clearPendingSync(p.id);
              const s = syncedMap.get(p.id);
              if (s) {
                if (s.version !== undefined) p.version = s.version;
                if (s.updated_at) p.updated_at = s.updated_at;
              }
            });
          } else if (upsertError) {
            batchFailureError = upsertError;
            console.warn('Lưu ý upsert mẻ:', upsertError?.message || upsertError);
          }
        } catch (batchErr) {
          batchFailureError = batchErr;
          console.warn('Lỗi mạng khi upsert mẻ, chuyển sang lưu từng bản ghi:', batchErr?.message || batchErr);
        }

        if (!upsertSuccess) {
          const individuallySaved = [];
          for (const item of deduplicatedRecords) {
            try {
              let res = await this.client.from('patients').upsert(item, { onConflict: 'id' }).select().single();
              for (let attempt = 0; attempt < 3 && res.error && this.stripUnsupportedColsFromError(res.error, item); attempt++) {
                res = await this.client.from('patients').upsert(item, { onConflict: 'id' }).select().single();
              }
              if (res.error && this.supportsPatientUidCol && this._isPatientUidConflictError(res.error)) {
                const srcMatch = rawSources.find(s => s?.id === item.id);
                const resolved = await this._resolvePatientUidConflict(item, srcMatch);
                if (resolved) {
                  res = await this.client.from('patients').upsert(item, { onConflict: 'id' }).select().single();
                }
              }
              if (!res.error) {
                const savedRow = res.data || item;
                individuallySaved.push(savedRow);
                this.clearPendingSync(item.id);
                const src = rawSources.find(s => s?.id === item.id);
                if (src && savedRow) {
                  if (savedRow.version !== undefined) src.version = savedRow.version;
                  if (savedRow.updated_at) src.updated_at = savedRow.updated_at;
                }
              } else {
                batchFailureError = batchFailureError || res.error;
                this.markPendingSync(item.id);
              }
            } catch (singleErr) {
              batchFailureError = batchFailureError || singleErr;
              this.markPendingSync(item.id);
            }
          }
          if (individuallySaved.length > 0) {
            syncedData = individuallySaved;
            if (individuallySaved.length === deduplicatedRecords.length) {
              this.lastSyncError = null;
            }
          } else {
            throw (batchFailureError || new Error('Đồng bộ danh sách lên Cloud thất bại'));
          }
        }
      }

      // BƯỚC RECONCILE (CÁCH LY AN TOÀN THEO BÁC SĨ & SOFT-DELETE CHỐNG ZOMBIE):
      try {
        const currentValidIds = new Set(deduplicatedRecords.map(r => String(r.id).toLowerCase()));

        if (options && options.isFullReplace) {
          const { data: cloudList } = await this.client
            .from('patients')
            .select('id, doctor_id, user_id, handover_by_id, doctor_name, handover_by')
            .eq('report_date', isoDate)
            .eq('is_deleted', false);

          if (cloudList && cloudList.length > 0) {
            const scopedCloudList = (isAllScope || !targetDoctor)
              ? cloudList
              : cloudList.filter(p => this.matchesDoctorWorkspace(p, targetDoctor));

            const orphanIds = scopedCloudList
              .map(p => p.id)
              .filter(id => !currentValidIds.has(String(id).toLowerCase()));

            if (orphanIds.length > 0) {
              await this.client
                .from('patients')
                .update({
                  is_deleted: true,
                  last_client_id: this.clientId,
                  client_updated_at: nowIso,
                  updated_at: nowIso
                })
                .in('id', orphanIds);
              orphanIds.forEach(id => {
                this.clearPendingSync(id);
                this.markDeletedTombstone(id);
              });
              console.log(`🧹 [Reconcile Full-Replace] Đã soft-delete ${orphanIds.length} bản ghi thừa trong phạm vi workspace để khớp chính xác ${deduplicatedRecords.length} ca.`);
            }
          }
        } else {
          const deletedTombstones = this.getDeletedTombstoneIds();
          const { data: cloudList } = await this.client
            .from('patients')
            .select('*')
            .eq('report_date', isoDate)
            .eq('is_deleted', false);

          if (cloudList && cloudList.length > 0) {
            const scopedCloud = (isAllScope || !targetDoctor)
              ? cloudList
              : cloudList.filter(p => this.matchesDoctorWorkspace(p, targetDoctor));

            const localIdSet = new Set(deduplicatedRecords.map(p => String(p.id).toLowerCase()));
            const missingFromLocal = scopedCloud.filter(p =>
              !localIdSet.has(String(p.id).toLowerCase()) && !deletedTombstones.has(p.id)
            );

            if (missingFromLocal.length > 0) {
              const trulyMissing = missingFromLocal.filter(cloudP => {
                const cName = (cloudP.ten || '').trim().toLowerCase();
                if (!cName) return false;
                return !deduplicatedRecords.some(localP => {
                  const lName = (localP.ten || '').trim().toLowerCase();
                  if (cName !== lName) return false;
                  const cYear = String(cloudP.nam_sinh_tuoi || '').trim().toLowerCase();
                  const lYear = String(localP.nam_sinh_tuoi || '').trim().toLowerCase();
                  if (cYear && lYear && cYear === lYear) return true;
                  const cRoom = String(cloudP.phong_giuong || '').trim().toLowerCase();
                  const lRoom = String(localP.phong_giuong || '').trim().toLowerCase();
                  if (cRoom && lRoom && cRoom === lRoom) return true;
                  return false;
                });
              });

              if (trulyMissing.length > 0) {
                console.log(`📡 [Multi-Device Safe] Phát hiện ${trulyMissing.length} người bệnh từ thiết bị khác trên Cloud trong cùng workspace.`);
                syncedData = [...syncedData, ...trulyMissing];
                syncedData.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
              }
            }
          }
        }

        // 3. Bảo toàn 100% dữ liệu lịch sử - Không xóa dữ liệu cũ
        // Dữ liệu ngày cũ được giữ nguyên vẹn trên Cloud
      } catch (reconcileErr) {
        console.warn('Lỗi reconcile danh sách trên Cloud:', reconcileErr);
      }

      if (staleRefreshedCount > 0) {
        this._refreshLocalViewAfterStaleMerge();
      }

      if (deduplicatedRecords.length > 0 || options?.isFullReplace) {
        this._rolloverCheckedScopes.add(this._getFetchScopeKey(isoDate, isAllScope ? null : targetDoctor));
      }

      this.batchSyncLock = false;
      this.isSyncing = false;
      this.lastSyncedAt = new Date();
      this.notifyStateChange();

      if (this.pendingBatchQueue && this.pendingBatchQueue.size > 0) {
        const firstKey = this.pendingBatchQueue.keys().next().value;
        const nextBatch = this.pendingBatchQueue.get(firstKey);
        this.pendingBatchQueue.delete(firstKey);
        setTimeout(() => this.syncBatchPatients(nextBatch.array, nextBatch.date, nextBatch.options), 50);
      }

      return { data: syncedData, error: null };
    } catch (err) {
      this.lastSyncError = this._formatSyncError(err);
      console.warn('Lưu ý đồng bộ Cloud:', err?.message || err);
      patientsArray.forEach(p => { if (p?.id) this.markPendingSync(p.id); });
      this.batchSyncLock = false;
      this.isSyncing = false;
      this.notifyStateChange();

      if (this.pendingBatchQueue && this.pendingBatchQueue.size > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
        const firstKey = this.pendingBatchQueue.keys().next().value;
        const nextBatch = this.pendingBatchQueue.get(firstKey);
        this.pendingBatchQueue.delete(firstKey);
        setTimeout(() => this.syncBatchPatients(nextBatch.array, nextBatch.date, nextBatch.options), 300);
      } else if (this.pendingBatchQueue && this.pendingBatchQueue.size > 0) {
        // Đang offline: đánh dấu pendingSync cho các mẻ đang xếp hàng trước khi dọn queue để không mất dữ liệu
        this.pendingBatchQueue.forEach(batch => {
          (batch?.array || []).forEach(p => { if (p?.id) this.markPendingSync(p.id); });
        });
        this.pendingBatchQueue.clear();
      }

      return {
        data: patientsArray,
        error: err,
        offlineSaved: true,
        networkWarning: err?.message || 'Chờ kết nối mạng'
      };
    }
  }

  /**
   * Lấy bản ghi Cloud theo danh sách ID (chia nhỏ để tránh URL quá dài)
   */
  async _fetchPatientsByIds(ids) {
    if (!this.client || !Array.isArray(ids) || ids.length === 0) return [];
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const validIds = ids.filter(id => id && uuidRegex.test(id));
    const rows = [];
    for (let i = 0; i < validIds.length; i += 100) {
      const chunk = validIds.slice(i, i + 100);
      const { data, error } = await this.client.from('patients').select('*').in('id', chunk);
      if (error) throw error;
      if (Array.isArray(data)) rows.push(...data);
    }
    return rows;
  }

  /**
   * Cập nhật tại chỗ bản ghi trên máy bằng nội dung mới nhất từ Cloud (giữ ngày làm việc & thứ tự hiện tại)
   */
  _applyCloudRowToLocal(localP, cloudRow) {
    if (!localP || !cloudRow) return;
    const keepDate = localP.report_date;
    const keepOrder = localP.sort_order;
    const pc = window.patientController;
    const merged = (pc && typeof pc.mergeCloudPatientWithLocalClinicalDates === 'function')
      ? pc.mergeCloudPatientWithLocalClinicalDates(localP, { ...cloudRow })
      : { ...localP, ...cloudRow };
    Object.assign(localP, merged);
    if (keepDate) localP.report_date = keepDate;
    if (keepOrder !== undefined) localP.sort_order = keepOrder;
  }

  /**
   * Lưu cache & vẽ lại giao diện sau khi đã thay bản cũ bằng bản Cloud (không render khi đang gõ để không mất focus)
   */
  _refreshLocalViewAfterStaleMerge() {
    const pc = window.patientController;
    if (!pc) return;
    try { pc.saveLocalCache?.(); } catch (e) { }
    const activeEl = document.activeElement;
    const isTyping = activeEl && (activeEl.isContentEditable || activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
    const detailModal = document.getElementById('patientDetailModal');
    const isModalOpen = !!detailModal?.classList.contains('active');
    if (!isTyping && !isModalOpen) {
      try { pc.render?.(); } catch (e) { }
    }
  }

  /**
   * Xóa toàn bộ danh sách bệnh nhân trên Cloud theo ngày & phạm vi Bác sĩ (Soft delete an toàn)
   */
  async clearAllPatients(targetDate = null, targetDoctor = null, isAll = undefined) {
    const isoDate = this.formatDateToISO(targetDate || this.getCurrentWorkDate());
    const doctor = targetDoctor || window.patientController?.getEffectiveDoctor?.()?.doctor || null;
    const clearAllScope = isAll !== undefined ? !!isAll : !!window.patientController?.getEffectiveDoctor?.()?.isAll;

    try {
      localStorage.setItem(this._getClearedDateKey(doctor, clearAllScope), isoDate);
    } catch (e) { }

    const markLocalScopedDeleted = () => {
      const localList = window.patientController?.patientList || [];
      localList.forEach(p => {
        if (!p?.id) return;
        if (clearAllScope || !doctor || this.matchesDoctorWorkspace(p, doctor)) {
          this.clearPendingSync(p.id);
          this.markPendingDelete(p.id);
          this.markDeletedTombstone(p.id);
        }
      });
    };

    if (!this.isCloudEnabled || !this.client) {
      markLocalScopedDeleted();
      this.lastSyncedAt = new Date();
      this.notifyStateChange();
      return { success: true, offlineSaved: true };
    }

    try {
      await this.ensureSession();
      const { data: cloudList, error: fetchErr } = await this.client
        .from('patients')
        .select('id, doctor_id, user_id, handover_by_id, doctor_name, handover_by')
        .eq('report_date', isoDate)
        .eq('is_deleted', false);

      if (fetchErr) throw fetchErr;

      const scopedIds = (cloudList || [])
        .filter(p => (clearAllScope || !doctor) ? true : this.matchesDoctorWorkspace(p, doctor))
        .map(p => p.id);

      if (scopedIds.length > 0) {
        const nowIso = new Date().toISOString();
        const { error } = await this.client
          .from('patients')
          .update({
            is_deleted: true,
            last_client_id: this.clientId,
            client_updated_at: nowIso,
            updated_at: nowIso
          })
          .in('id', scopedIds);

        if (error) {
          console.warn('Lỗi xóa toàn bộ trên cloud:', error);
          scopedIds.forEach(id => {
            this.clearPendingSync(id);
            this.markPendingDelete(id);
            this.markDeletedTombstone(id);
          });
          return { success: false, error };
        }

        scopedIds.forEach(id => {
          this.clearPendingSync(id);
          this.clearPendingDelete(id);
          this.markDeletedTombstone(id);
        });
      }

      this.lastSyncedAt = new Date();
      this.notifyStateChange();
      console.log(`🧹 Đã xóa (${scopedIds.length} ca) trong workspace ngày ${isoDate} trên Supabase Cloud.`);
      return { success: true };
    } catch (err) {
      console.warn('Lỗi xóa toàn bộ bệnh nhân trên cloud:', err);
      markLocalScopedDeleted();
      return { success: false, error: err };
    }
  }

  /**
   * Xóa bệnh nhân: Soft delete (is_deleted = true) chống hồi sinh Zombie record trên đa thiết bị
   */
  async deletePatient(patientId) {
    if (!patientId) return { success: false };
    const nowTs = Date.now();
    this.recentlyDeletedPatientIds.set(patientId, nowTs);
    if (this.recentlyDeletedPatientIds.size > 200) {
      for (const [k, ts] of this.recentlyDeletedPatientIds.entries()) {
        if (nowTs - ts > 60000) this.recentlyDeletedPatientIds.delete(k);
      }
    }
    this.clearPendingSync(patientId);
    this.markDeletedTombstone(patientId);

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(patientId)) {
      return { success: true };
    }

    if (!this.isCloudEnabled || !this.client) {
      this.markPendingDelete(patientId);
      return { success: true, offlineSaved: true };
    }

    try {
      await this.ensureSession();
      const nowIso = new Date().toISOString();
      const { error } = await this.client
        .from('patients')
        .update({
          is_deleted: true,
          last_client_id: this.clientId,
          client_updated_at: nowIso,
          updated_at: nowIso
        })
        .eq('id', patientId);

      if (error) {
        console.warn('Lỗi xóa bệnh nhân trên cloud:', error);
        this.markPendingDelete(patientId);
        return { success: false, error, offlineSaved: true };
      }

      this.clearPendingDelete(patientId);
      this.lastSyncedAt = new Date();
      this.notifyStateChange();
      return { success: true };
    } catch (err) {
      console.warn('Lỗi xóa bệnh nhân trên cloud:', err);
      this.markPendingDelete(patientId);
      return { success: false, error: err, offlineSaved: true };
    }
  }

  // ================= WORK_DAYS MANAGEMENT =================

  async getActiveWorkDate() {
    if (!this.isCloudEnabled || !this.client) {
      return this.getCurrentWorkDate();
    }
    try {
      await this.ensureSession();
      const { data } = await this.client
        .from('work_days')
        .select('*')
        .eq('status', 'active')
        .order('report_date', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data && data.report_date) {
        return data.report_date;
      }
    } catch (e) { }
    return this.getCurrentWorkDate();
  }

  async setWorkDayStatus(dateStr, status = 'active', totalPatients = 0) {
    if (!this.isCloudEnabled || !this.client) return;
    const isoDate = this.formatDateToISO(dateStr);
    const activeDoc = window.authController?.getActiveDoctor?.();
    const dept = activeDoc?.department || 'Khoa Nhiễm';
    try {
      await this.ensureSession();
      await this.client.from('work_days').upsert({
        report_date: isoDate,
        department: dept,
        status: status,
        total_patients: totalPatients,
        updated_at: new Date().toISOString()
      });
    } catch (e) {
      console.warn('Lỗi cập nhật work_day:', e);
    }
  }

  // ================= DỌN DỮ LIỆU CŨ TRÊN SUPABASE (GIỮ HÔM NAY & 1 NGÀY TRƯỚC) =================

  /**
   * Đọc cấu hình lưu giữ dữ liệu Supabase từ localStorage
   * Mặc định: Tự động dọn dữ liệu cũ hơn 1 ngày trước (chỉ giữ Hôm nay & Hôm qua)
   */
  getRetentionConfig() {
    const defaultKeepDays = (typeof CONFIG !== 'undefined' && Number.isFinite(CONFIG.CLOUD_RETENTION_KEEP_DAYS))
      ? CONFIG.CLOUD_RETENTION_KEEP_DAYS
      : 1;
    const defaults = {
      autoPurgeEnabled: true,
      keepPreviousDays: defaultKeepDays,
      cleanLocalCache: true,
      lastAutoPurgeDate: null,
      lastPurgeAt: null,
      lastPurgeSummary: null
    };
    const key = (typeof CONFIG !== 'undefined' && CONFIG.STORAGE_KEYS?.CLOUD_RETENTION)
      ? CONFIG.STORAGE_KEYS.CLOUD_RETENTION
      : 'medward_cloud_retention_v2';
    const saved = this._readStorageJson(key, null);
    if (!saved || typeof saved !== 'object') return defaults;
    const keepDays = Number.isFinite(Number(saved.keepPreviousDays))
      ? Math.max(0, Math.min(365, parseInt(saved.keepPreviousDays, 10)))
      : defaultKeepDays;
    return {
      ...defaults,
      ...saved,
      autoPurgeEnabled: saved.autoPurgeEnabled !== false,
      cleanLocalCache: saved.cleanLocalCache !== false,
      keepPreviousDays: keepDays
    };
  }

  setRetentionConfig(patch = {}) {
    const key = (typeof CONFIG !== 'undefined' && CONFIG.STORAGE_KEYS?.CLOUD_RETENTION)
      ? CONFIG.STORAGE_KEYS.CLOUD_RETENTION
      : 'medward_cloud_retention_v2';
    const current = this.getRetentionConfig();
    const next = { ...current, ...patch };
    if (next.keepPreviousDays !== undefined) {
      next.keepPreviousDays = Math.max(0, Math.min(365, parseInt(next.keepPreviousDays, 10) || 0));
    }
    this._writeStorageJson(key, next);
    return next;
  }

  /**
   * Tính mốc ngày giữ lại dữ liệu theo ngày địa phương:
   * VD: Hôm nay 17/12, keepPreviousDays = 1
   *  -> Giữ lại: 17/12 và 16/12 (report_date >= '2026-12-16')
   *  -> Xóa: từ 15/12 trở về trước (report_date < '2026-12-16')
   */
  getRetentionCutoffDate(keepPreviousDays = null, baseDate = null) {
    const cfg = this.getRetentionConfig();
    const days = (keepPreviousDays !== null && keepPreviousDays !== undefined && Number.isFinite(Number(keepPreviousDays)))
      ? Math.max(0, parseInt(keepPreviousDays, 10))
      : cfg.keepPreviousDays;
    const now = (baseDate instanceof Date && !isNaN(baseDate.getTime())) ? baseDate : new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
    const deleteUpTo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days - 1);
    const toDMY = (dt) => `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
    return {
      todayIso: this.formatDateToISO(today),
      todayDMY: toDMY(today),
      cutoffIso: this.formatDateToISO(cutoff),
      cutoffDMY: toDMY(cutoff),
      deleteUpToIso: this.formatDateToISO(deleteUpTo),
      deleteUpToDMY: toDMY(deleteUpTo),
      keepPreviousDays: days
    };
  }

  _isMissingTableError(err) {
    if (!err) return false;
    const msg = String(err.message || err.details || '').toLowerCase();
    return err.code === '42P01' || err.code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
  }

  _formatIsoToDMY(isoStr) {
    if (!isoStr || typeof isoStr !== 'string') return String(isoStr || '');
    const m = isoStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return isoStr;
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  /**
   * Tính danh sách bản ghi bệnh nhân cũ (< cutoffIso) đủ điều kiện dọn an toàn theo chuỗi patient_uid:
   * - Xóa snapshot ngày cũ hơn bản ghi mới nhất của cùng patient_uid (đã rollover sang ngày mới hơn)
   * - Xóa toàn bộ chuỗi lịch sử nếu bản ghi mới nhất đã xóa mềm / đã ra viện và nằm trước cutoffIso
   * - Giữ nguyên bản ghi mới nhất của ca đang điều trị nằm trước cutoffIso (chưa rollover)
   */
  _selectPurgeablePatientRows(rows, cutoffIso) {
    if (!Array.isArray(rows) || rows.length === 0 || !cutoffIso) return [];
    const latestByUid = new Map();
    for (const row of rows) {
      if (!row || !row.id) continue;
      const uidKey = String(row.patient_uid || row.id).toLowerCase();
      const rowDate = row.report_date ? this.formatDateToISO(row.report_date) : '';
      const rowUpdated = String(row.updated_at || '');
      const prev = latestByUid.get(uidKey);
      if (!prev ||
          rowDate > prev.latestDate ||
          (rowDate === prev.latestDate && rowUpdated > prev.latestUpdated) ||
          (rowDate === prev.latestDate && rowUpdated === prev.latestUpdated && String(row.id) > String(prev.latestId))) {
        const isClosed = row.is_deleted === true ||
                         row.is_discharged === true ||
                         String(row.handover_status || '').toLowerCase() === 'discharged';
        latestByUid.set(uidKey, {
          latestDate: rowDate,
          latestUpdated: rowUpdated,
          latestId: row.id,
          isClosed
        });
      }
    }
    return rows.filter(row => {
      if (!row || !row.id) return false;
      const rowDate = row.report_date ? this.formatDateToISO(row.report_date) : '';
      if (!rowDate || rowDate >= cutoffIso) return false;
      const uidKey = String(row.patient_uid || row.id).toLowerCase();
      const latest = latestByUid.get(uidKey);
      if (!latest) return false;
      return rowDate < latest.latestDate || latest.isClosed;
    });
  }

  /**
   * Kiểm tra (chỉ đọc) số lượng dữ liệu cũ trên Supabase trước mốc cutoffIso
   */
  async inspectOldCloudData(keepPreviousDays = null) {
    const cutoffInfo = this.getRetentionCutoffDate(keepPreviousDays);
    if (!this.isCloudEnabled || !this.client) {
      return {
        success: false,
        offline: true,
        cutoffInfo,
        error: new Error('Chưa kết nối Supabase Cloud')
      };
    }

    try {
      await this.ensureSession();

      const [patRes, logRes, dayRes] = await Promise.all([
        this.client
          .from('patients')
          .select('id, patient_uid, report_date, is_deleted, is_discharged, handover_status, updated_at')
          .order('report_date', { ascending: false })
          .limit(2000),
        this.client
          .from('handover_logs')
          .select('report_date', { count: 'exact' })
          .lt('report_date', cutoffInfo.cutoffIso)
          .order('report_date', { ascending: false })
          .limit(500),
        this.client
          .from('work_days')
          .select('report_date', { count: 'exact' })
          .lt('report_date', cutoffInfo.cutoffIso)
          .order('report_date', { ascending: false })
          .limit(500)
      ]);

      let patRows = patRes.data || [];
      let patErr = patRes.error;
      if (patErr && this.isMissingColumnError(patErr, 'patient_uid')) {
        this.supportsPatientUidCol = false;
        const fbPat = await this.client
          .from('patients')
          .select('id, report_date, is_deleted, is_discharged, handover_status, updated_at')
          .order('report_date', { ascending: false })
          .limit(2000);
        patRows = fbPat.data || [];
        patErr = fbPat.error;
      }

      if (patErr) throw patErr;
      if (logRes.error && !this._isMissingTableError(logRes.error)) throw logRes.error;
      if (dayRes.error && !this._isMissingTableError(dayRes.error)) throw dayRes.error;

      const purgeablePatRows = this._selectPurgeablePatientRows(patRows, cutoffInfo.cutoffIso);
      const patientsCount = purgeablePatRows.length;
      const handoverLogsCount = (!logRes.error)
        ? (typeof logRes.count === 'number' ? logRes.count : (logRes.data?.length || 0))
        : 0;
      const workDaysCount = (!dayRes.error)
        ? (typeof dayRes.count === 'number' ? dayRes.count : (dayRes.data?.length || 0))
        : 0;

      const dateSet = new Set();
      purgeablePatRows.forEach(r => { if (r?.report_date) dateSet.add(r.report_date); });
      (!logRes.error ? (logRes.data || []) : []).forEach(r => { if (r?.report_date) dateSet.add(r.report_date); });
      (!dayRes.error ? (dayRes.data || []) : []).forEach(r => { if (r?.report_date) dateSet.add(r.report_date); });

      const oldDatesIso = Array.from(dateSet).sort((a, b) => b.localeCompare(a));
      const oldDatesDMY = oldDatesIso.map(d => this._formatIsoToDMY(d));
      const totalCount = patientsCount + handoverLogsCount + workDaysCount;

      return {
        success: true,
        cutoffInfo,
        counts: {
          patients: patientsCount,
          handoverLogs: handoverLogsCount,
          workDays: workDaysCount,
          total: totalCount
        },
        oldDatesIso,
        oldDatesDMY
      };
    } catch (err) {
      console.warn('Lỗi kiểm tra dữ liệu cũ trên Supabase:', err);
      return {
        success: false,
        cutoffInfo,
        error: err
      };
    }
  }

  /**
   * Xóa dữ liệu cũ trên Supabase trước mốc cutoffIso (mặc định giữ lại Hôm nay & Hôm qua)
   * VD: Hôm nay 17/12 -> Chỉ giữ 17/12 và 16/12, xóa toàn bộ dữ liệu có report_date < '2026-12-16'
   */
  async purgeOldData(options = {}) {
    if (this._isPurgingOldData) {
      return { success: false, busy: true, message: 'Đang thực hiện dọn dữ liệu cũ...' };
    }

    const cfg = this.getRetentionConfig();
    const keepDays = (options.keepPreviousDays !== undefined && options.keepPreviousDays !== null)
      ? options.keepPreviousDays
      : cfg.keepPreviousDays;
    const cleanLocal = options.cleanLocalCache !== undefined ? !!options.cleanLocalCache : cfg.cleanLocalCache;
    const cutoffInfo = this.getRetentionCutoffDate(keepDays);

    if (!this.isCloudEnabled || !this.client) {
      return {
        success: false,
        offline: true,
        cutoffInfo,
        message: 'Chưa kết nối Supabase Cloud để xóa dữ liệu cũ.'
      };
    }

    // Kiểm tra an toàn tuyệt đối: Không bao giờ xóa dữ liệu ngày hôm nay
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffInfo.cutoffIso) || cutoffInfo.cutoffIso > cutoffInfo.todayIso) {
      return {
        success: false,
        cutoffInfo,
        message: 'Mốc ngày xóa không hợp lệ, đã hủy thao tác để bảo vệ dữ liệu.'
      };
    }

    this._isPurgingOldData = true;
    this.isSyncing = true;
    this.notifyStateChange();

    try {
      await this.ensureSession();

      let deletedLogs = 0;
      let deletedPatients = 0;
      let deletedWorkDays = 0;
      let usedServerRpc = false;

      // Ưu tiên gọi RPC purge_old_medical_data trên server (dùng giờ Postgres Asia/Ho_Chi_Minh, miễn nhiễm lệch đồng hồ máy client)
      if (typeof this.client.rpc === 'function') {
        try {
          const rpcRes = await this.client.rpc('purge_old_medical_data', {
            keep_previous_days: cutoffInfo.keepPreviousDays
          });
          if (!rpcRes.error && rpcRes.data) {
            usedServerRpc = true;
            deletedLogs = Number(rpcRes.data.handover_logs_deleted || 0);
            deletedPatients = Number(rpcRes.data.patients_deleted || 0);
            deletedWorkDays = Number(rpcRes.data.work_days_deleted || 0);
          } else if (rpcRes.error && !this._isMissingRpcError(rpcRes.error)) {
            throw rpcRes.error;
          }
        } catch (rpcErr) {
          if (!this._isMissingRpcError(rpcErr)) throw rpcErr;
        }
      }

      if (!usedServerRpc) {
        // Fallback nếu DB chưa cài RPC purge_old_medical_data
        const logRes = await this.client
          .from('handover_logs')
          .delete({ count: 'exact' })
          .lt('report_date', cutoffInfo.cutoffIso);
        if (logRes.error && !this._isMissingTableError(logRes.error)) {
          throw logRes.error;
        }
        deletedLogs = typeof logRes.count === 'number' ? logRes.count : 0;

        // Chọn bản ghi cần xóa theo chuỗi patient_uid (đồng nhất với RPC purge_old_medical_data, chống hồi sinh Zombie)
        let allPatRes = await this.client
          .from('patients')
          .select('id, patient_uid, report_date, is_deleted, is_discharged, handover_status, updated_at')
          .order('report_date', { ascending: false })
          .limit(5000);
        if (allPatRes.error && this.isMissingColumnError(allPatRes.error, 'patient_uid')) {
          this.supportsPatientUidCol = false;
          allPatRes = await this.client
            .from('patients')
            .select('id, report_date, is_deleted, is_discharged, handover_status, updated_at')
            .order('report_date', { ascending: false })
            .limit(5000);
        }
        if (allPatRes.error) {
          throw allPatRes.error;
        }
        const purgeableIds = this._selectPurgeablePatientRows(allPatRes.data || [], cutoffInfo.cutoffIso)
          .map(r => r.id)
          .filter(Boolean);
        deletedPatients = 0;
        for (let i = 0; i < purgeableIds.length; i += 100) {
          const chunk = purgeableIds.slice(i, i + 100);
          const patRes = await this.client
            .from('patients')
            .delete({ count: 'exact' })
            .in('id', chunk);
          if (patRes.error) {
            throw patRes.error;
          }
          deletedPatients += typeof patRes.count === 'number' ? patRes.count : chunk.length;
        }

        const dayRes = await this.client
          .from('work_days')
          .delete({ count: 'exact' })
          .lt('report_date', cutoffInfo.cutoffIso);
        if (dayRes.error && !this._isMissingTableError(dayRes.error)) {
          throw dayRes.error;
        }
        deletedWorkDays = typeof dayRes.count === 'number' ? dayRes.count : 0;
      }

      // 4. Dọn cache ngày cũ trên thiết bị (chỉ xóa các ngày < cutoffIso, giữ nguyên Hôm nay & Hôm qua)
      let deletedLocalKeys = 0;
      if (cleanLocal) {
        if (window.patientController && typeof window.patientController.cleanupOldLocalDateCache === 'function') {
          deletedLocalKeys = window.patientController.cleanupOldLocalDateCache(cutoffInfo.cutoffIso) || 0;
        }
        try {
          const logsKey = CONFIG.STORAGE_KEYS.HANDOVER_LOGS;
          const localLogs = JSON.parse(localStorage.getItem(logsKey) || '[]');
          if (Array.isArray(localLogs) && localLogs.length > 0) {
            const keptLogs = localLogs.filter(l => {
              const dRaw = l?.report_date || l?.created_at || '';
              if (!dRaw) return true;
              const iso = this.formatDateToISO(dRaw);
              return iso >= cutoffInfo.cutoffIso;
            });
            if (keptLogs.length !== localLogs.length) {
              localStorage.setItem(logsKey, JSON.stringify(keptLogs));
            }
          }
        } catch (e) { }
      }

      const totalDeleted = deletedPatients + deletedLogs + deletedWorkDays;
      const summary = {
        patients: deletedPatients,
        handoverLogs: deletedLogs,
        workDays: deletedWorkDays,
        total: totalDeleted,
        localKeys: deletedLocalKeys,
        cutoffIso: cutoffInfo.cutoffIso,
        cutoffDMY: cutoffInfo.cutoffDMY,
        deleteUpToDMY: cutoffInfo.deleteUpToDMY,
        isAuto: !!options.isAuto
      };

      this.setRetentionConfig({
        lastPurgeAt: new Date().toISOString(),
        lastAutoPurgeDate: cutoffInfo.todayIso,
        lastPurgeSummary: summary
      });

      this.lastSyncedAt = new Date();
      console.log(
        `🧹 [Supabase Retention] Đã dọn dữ liệu cũ (< ${cutoffInfo.cutoffDMY}): ${deletedPatients} ca bệnh, ${deletedLogs} nhật ký bàn giao, ${deletedWorkDays} ngày làm việc.`
      );

      // Nếu bác sĩ đang xem một ngày lịch sử đã bị xóa, tự động đưa về ngày Hôm nay
      if (window.patientController?.currentDate) {
        const curViewingIso = this.formatDateToISO(window.patientController.currentDate);
        if (curViewingIso < cutoffInfo.cutoffIso && typeof window.patientController.goToToday === 'function') {
          window.patientController.goToToday().catch(() => { });
        }
      }

      return {
        success: true,
        cutoffInfo,
        deleted: summary,
        message: totalDeleted > 0
          ? `Đã xóa ${deletedPatients} ca đã ra viện/đã xóa, ${deletedLogs} nhật ký bàn giao và ${deletedWorkDays} ngày làm việc cũ (từ ${cutoffInfo.deleteUpToDMY} trở về trước). Ca đang điều trị được giữ nguyên.`
          : `Không có dữ liệu cũ nào trước ngày ${cutoffInfo.cutoffDMY} trên Supabase.`
      };
    } catch (err) {
      console.warn('Lỗi xóa dữ liệu cũ trên Supabase:', err);
      return {
        success: false,
        cutoffInfo,
        error: err,
        message: 'Lỗi khi xóa dữ liệu cũ trên Supabase: ' + (err?.message || err)
      };
    } finally {
      this._isPurgingOldData = false;
      this.isSyncing = false;
      this.notifyStateChange();
    }
  }

  /**
   * Tự động dọn dữ liệu cũ trên Supabase mỗi ngày 1 lần (chỉ chạy khi đã đăng nhập & đã bật tự động)
   */
  async maybeAutoPurgeOldData() {
    if (!this.isCloudEnabled || !this.client) return null;
    if (window.authController && !window.authController.isLoggedIn) return null;
    // Chỉ Quản trị viên mới chạy tự động dọn dữ liệu toàn khoa trên Cloud
    if (window.authController?.isDongAdmin && !window.authController.isDongAdmin()) return null;

    const cfg = this.getRetentionConfig();
    if (!cfg.autoPurgeEnabled) return null;

    const cutoffInfo = this.getRetentionCutoffDate(cfg.keepPreviousDays);
    if (cfg.lastAutoPurgeDate === cutoffInfo.todayIso) {
      return null; // Đã tự động dọn hôm nay rồi
    }

    const res = await this.purgeOldData({
      keepPreviousDays: cfg.keepPreviousDays,
      cleanLocalCache: cfg.cleanLocalCache,
      isAuto: true,
      silent: true
    });

    if (res?.success && res.deleted?.total > 0 && window.showToast) {
      window.showToast({
        title: '🧹 TỰ ĐỘNG DỌN DỮ LIỆU CŨ SUPABASE',
        message: `Đã xóa ${res.deleted.patients} ca đã ra viện/đã xóa và ${res.deleted.handoverLogs} nhật ký cũ (≤ ${cutoffInfo.deleteUpToDMY}). Ca đang điều trị được giữ nguyên.`,
        type: 'normal',
        icon: '☁️',
        duration: 5000
      });
    }
    return res;
  }
}

window.supabaseService = new SupabaseService();
