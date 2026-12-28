// ==============================================================================
// CONFIGURATION & CONSTANTS - MEDWARD PRO
// ==============================================================================

const CONFIG = {
  APP_NAME: 'MedWard Pro',
  APP_SUBTITLE: 'Quản Lý Bệnh Nhân Nội Trú & Bàn Giao Trực Lâm Sàng',
  VERSION: '2.0.0',

  // STORAGE KEYS
  STORAGE_KEYS: {
    PATIENT_DATA: 'medward_patients_v2',
    META_DATA: 'medward_meta_v2',
    SETTINGS: 'medward_settings_v2',
    AUTH_USER: 'medward_local_user_v2',
    SUPABASE_CONFIG: 'medward_supabase_config_v2',
    HANDOVER_LOGS: 'medward_handover_logs_v2',
    DOCTOR_WORKSPACES: 'medward_doctor_workspaces_v2',
    ACTIVE_WORKSPACE: 'medward_active_workspace_v2',
    DOCTOR_SPACE_PREFIX: 'medward_doc_space_',
    CUSTOM_ABBREVIATIONS: 'medward_custom_abbreviations_v2',
    CLS_TEMPLATES: 'medward_cls_templates_v1',
    AUTO_LOCK_MINUTES: 'medward_auto_lock_minutes_v2',
    CLOUD_RETENTION: 'medward_cloud_retention_v2'
  },

  // CHÍNH SÁCH GIỮ DỮ LIỆU TRÊN SUPABASE (MẶC ĐỊNH GIỮ HÔM NAY + 1 NGÀY TRƯỚC ĐÓ = 2 NGÀY)
  CLOUD_RETENTION_KEEP_DAYS: 1,

  // TỰ ĐỘNG KHÓA MÀN HÌNH KHI KHÔNG TƯƠNG TÁC (MẶC ĐỊNH 5 PHÚT)
  AUTO_LOCK_DEFAULT_MINUTES: 5,
  AUTO_LOCK_WARNING_SECONDS: 30,

  // DUNG LƯỢNG LƯU TRỮ CHO MỖI TÀI KHOẢN / ID (100MB SAVE SLOT)
  STORAGE_LIMIT_MB: 100,

  // CẤU HÌNH SUPABASE CLOUD CỐ ĐỊNH (PERMANENT REALTIME SYNC)
  DEFAULT_SUPABASE: {
    URL: 'https://xingzrhsdyaefjnyqpvs.supabase.co',
    KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpbmd6cmhzZHlhZWZqbnlxcHZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM1MzU5NTAsImV4cCI6MjEwOTExMTk1MH0.XrXj5-LFIhR1JjOA0-oXJ3kdInP7R9kcjQshXHmas1s'
  },

  // DEFAULT HOSPITAL META
  DEFAULT_META: {
    unit: 'SỞ Y TẾ TP. HỒ CHÍ MINH',
    hospital: 'BỆNH VIỆN ĐA KHOA KHU VỰC THỦ ĐỨC',
    department: 'KHOA NHIỄM',
    title: 'BẢNG THEO DÕI & Y LỆNH BỆNH NHÂN NỘI TRÚ',
    subTitle: '(Giao ban - Đi buồng - Theo dõi SOAP lâm sàng & Bàn giao trực)'
  },

  // DANH SÁCH BÁC SĨ MẶC ĐỊNH & KHÔNG GIAN BÁC SĨ (BS. ĐÔNG LÀ QUẢN TRỊ VIÊN "admin")
  DEFAULT_DEMO_DOCTOR: {
    id: 'doc_dongnh',
    email: '',
    username: 'dongnh',
    full_name: 'BS. Nguyễn Hữu Đông',
    title: 'Bác sĩ điều trị / Trưởng tua',
    department: 'Khoa Nhiễm',
    hospital: 'BV ĐKKV Thủ Đức',
    phone: '0988.765.432',
    role: 'admin',
    pin: '123456',
    storage_limit_mb: 100
  },

  DEFAULT_DOCTORS: [
    {
      id: 'doc_dongnh',
      email: '',
      username: 'dongnh',
      full_name: 'BS. Nguyễn Hữu Đông',
      title: 'Bác sĩ điều trị / Trưởng tua',
      department: 'Khoa Nhiễm',
      hospital: 'BV ĐKKV Thủ Đức',
      phone: '0988.765.432',
      role: 'admin',
      pin: '123456',
      storage_limit_mb: 100
    }
  ],

  // TRẠNG THÁI NGƯỜI BỆNH / BÀN GIAO (STATUS TYPES)
  HANDOVER_STATUS: {
    NONE: 'none',             // Ổn định
    WAITING_CLS: 'waiting_cls', // Chờ thực hiện (CLS & Thêm thuốc)
    NOTE: 'note',             // Lưu ý
    RESOLVED: 'resolved',     // Đã xong
    PENDING: 'pending',       // Cần bàn giao
    DISCHARGED: 'discharged', // Xuất viện
    CRITICAL: 'critical'      // Báo động đỏ (duy trì tương thích dữ liệu cũ)
  },

  // STATUS LABELS & STYLES
  STATUS_CONFIG: {
    none: {
      label: 'Ổn định',
      badgeClass: 'badge-stable',
      icon: '🟢'
    },
    waiting_cls: {
      label: 'Chờ thực hiện',
      badgeClass: 'badge-waiting-cls',
      icon: '⏳'
    },
    note: {
      label: 'Lưu ý',
      badgeClass: 'badge-note',
      icon: '📝'
    },
    resolved: {
      label: 'Đã xong',
      badgeClass: 'badge-resolved',
      icon: '✅'
    },
    pending: {
      label: 'Cần bàn giao',
      badgeClass: 'badge-pending',
      icon: '⏳'
    },
    discharged: {
      label: 'Xuất viện',
      badgeClass: 'badge-discharged',
      icon: '🏠'
    },
    critical: {
      label: 'Báo động đỏ (Nặng)',
      badgeClass: 'badge-critical',
      icon: '🚨'
    }
  },

  // BỘ TỪ ĐIỂN QUY CHUẨN VIẾT TẮT LÂM SÀNG THEO CHUYÊN MỤC
  ABBREVIATIONS_CATEGORIES: {
    'Chẩn đoán thường gặp': [
      { abbr: 'sxh', full: 'SXH Dengue', desc: 'Sốt xuất huyết Dengue' },
      { abbr: 'sxhd', full: 'Sốt xuất huyết Dengue', desc: 'Sốt xuất huyết Dengue' },
      { abbr: 'vp', full: 'Viêm phổi', desc: 'Viêm phổi' },
      { abbr: 'vpcd', full: 'Viêm phổi cộng đồng', desc: 'Viêm phổi mắc phải cộng đồng' },
      { abbr: 'vpbv', full: 'Viêm phổi bệnh viện', desc: 'Viêm phổi mắc phải bệnh viện' },
      { abbr: 'vptm', full: 'Viêm phổi thở máy', desc: 'Viêm phổi liên quan thở máy' },
      { abbr: 'vmn', full: 'Viêm màng não', desc: 'Viêm màng não' },
      { abbr: 'vmtb', full: 'Viêm mô tế bào', desc: 'Viêm mô tế bào' },
      { abbr: 'xg', full: 'Xơ gan', desc: 'Xơ gan' },
      { abbr: 'rllm', full: 'Rối loạn lipid máu', desc: 'Rối loạn lipid máu' },
      { abbr: 'bttmcb', full: 'Bệnh tim thiếu máu cục bộ', desc: 'Bệnh tim thiếu máu cục bộ' },
      { abbr: 'btm', full: 'Bệnh thận mạn', desc: 'Bệnh thận mạn (CKD)' },
      { abbr: 'vgbm', full: 'Viêm gan B mạn', desc: 'Viêm gan siêu vi B mạn' },
      { abbr: 'vgcm', full: 'Viêm gan C mạn', desc: 'Viêm gan siêu vi C mạn' },
      { abbr: 'dtd', full: 'ĐTĐ type 2', desc: 'Đái tháo đường type 2' },
      { abbr: 'dtđ', full: 'ĐTĐ type 2', desc: 'Đái tháo đường type 2' },
      { abbr: 'tha', full: 'Tăng huyết áp', desc: 'Tăng huyết áp' },
      { abbr: 'nth', full: 'Nhiễm trùng huyết', desc: 'Nhiễm trùng huyết (cần rõ ngõ vào)' },
      { abbr: 'nkh', full: 'Nhiễm khuẩn huyết', desc: 'Nhiễm trùng huyết' },
      { abbr: 'ntth', full: 'Nhiễm trùng tiêu hóa', desc: 'Nhiễm trùng tiêu hóa' },
      { abbr: 'ntt', full: 'Nhiễm trùng tiểu', desc: 'Nhiễm trùng tiết niệu' },
      { abbr: 'copd', full: 'COPD đợt cấp', desc: 'Bệnh phổi tắc nghẽn mạn tính' },
      { abbr: 'hen', full: 'Hen phế quản', desc: 'Hen phế quản' },
      { abbr: 'vtc', full: 'Viêm tụy cấp', desc: 'Viêm tụy cấp' },
      { abbr: 'vtq', full: 'Viêm tụy cấp', desc: 'Viêm tụy cấp' },
      { abbr: 'vgc', full: 'Viêm gan cấp', desc: 'Viêm gan cấp' },
      { abbr: 'vgb', full: 'Viêm gan B mạn', desc: 'Viêm gan siêu vi B mạn' },
      { abbr: 'vgvc', full: 'Viêm gan C mạn', desc: 'Viêm gan siêu vi C mạn' },
      { abbr: 'xhth', full: 'Xuất huyết tiêu hóa', desc: 'Xuất huyết tiêu hóa' }
    ],
    'Cận lâm sàng & Xét nghiệm': [
      { abbr: 'ctm', full: 'CTM', desc: 'Tổng phân tích tế bào máu ngoại vi' },
      { abbr: 'shm', full: 'Sinh hóa máu', desc: 'Sinh hóa máu toàn phần' },
      { abbr: 'dgd', full: 'Điện giải đồ', desc: 'Điện giải đồ (Na, K, Cl)' },
      { abbr: 'đgđ', full: 'Điện giải đồ', desc: 'Điện giải đồ (Na, K, Cl)' },
      { abbr: 'xq', full: 'X-Quang tim phổi', desc: 'Chụp X-quang tim phổi thẳng' },
      { abbr: 'ct', full: 'CT-Scanner', desc: 'Chụp cắt lớp vi tính' },
      { abbr: 'mri', full: 'MRI', desc: 'Chụp cộng hưởng từ' },
      { abbr: 'sa', full: 'Siêu âm', desc: 'Siêu âm chẩn đoán' },
      { abbr: 'saob', full: 'Siêu âm ổ bụng', desc: 'Siêu âm ổ bụng tổng quát' },
      { abbr: 'sat', full: 'Siêu âm tim', desc: 'Siêu âm tim Doppler' },
      { abbr: 'satt', full: 'Siêu âm tim', desc: 'Siêu âm tim Doppler' },
      { abbr: 'cm', full: 'Cấy máu', desc: 'Cấy máu tìm vi khuẩn' },
      { abbr: 'cđam', full: 'Cấy đàm', desc: 'Cấy đàm làm kháng sinh đồ' },
      { abbr: 'cntt', full: 'Cấy nước tiểu', desc: 'Cấy nước tiểu định danh' },
      { abbr: 'ecg', full: 'Điện tâm đồ', desc: 'Điện tâm đồ 12 chuyển đạo' },
      { abbr: 'tc', full: 'Tiểu cầu', desc: 'Số lượng tiểu cầu' },
      { abbr: 'bc', full: 'Bạch cầu', desc: 'Số lượng bạch cầu' },
      { abbr: 'hct', full: 'Hct', desc: 'Dung tích hồng cầu Hematocrit' },
      { abbr: 'hb', full: 'Hemoglobin', desc: 'Huyết sắc tố' },
      { abbr: 'dhmm', full: 'Đường huyết mao mạch', desc: 'Đường huyết mao mạch test nhanh' },
      { abbr: 'tptnt', full: 'Tổng phân tích nước tiểu', desc: 'Tổng phân tích nước tiểu 10 thông số' },
      { abbr: 'kmdm', full: 'Khí máu động mạch', desc: 'Khí máu động mạch' },
      { abbr: 'dnt', full: 'Dịch não tủy', desc: 'Xét nghiệm dịch não tủy' }
    ],
    'Y lệnh & Điều trị': [
      { abbr: 'ttm', full: 'TTM', desc: 'Truyền tĩnh mạch' },
      { abbr: 'iv', full: 'IV', desc: 'Tiêm tĩnh mạch' },
      { abbr: 'im', full: 'IM', desc: 'Tiêm bắp' },
      { abbr: 'sc', full: 'SC', desc: 'Tiêm dưới da' },
      { abbr: 'ks', full: 'Kháng sinh', desc: 'Kháng sinh điều trị' },
      { abbr: 'kd', full: 'Khí dung', desc: 'Thở khí dung' },
      { abbr: 'para', full: 'Paracetamol 500mg', desc: 'Hạ sốt, giảm đau' },
      { abbr: 'dhst', full: 'Dấu hiệu sinh tồn', desc: 'Theo dõi sinh tồn (M, HA, T°, SpO2)' },
      { abbr: 'sh', full: 'Sinh hiệu', desc: 'Sinh hiệu theo dõi' },
      { abbr: 'ha', full: 'Huyết áp', desc: 'Huyết áp động mạch' },
      { abbr: 'spo2', full: 'SpO2', desc: 'Độ bão hòa oxy máu mao mạch' },
      { abbr: 'rl', full: 'Ringer Lactate 500ml', desc: 'Dịch truyền Ringer Lactate' },
      { abbr: 'nacl', full: 'Natri Clorid 0.9% 500ml', desc: 'Dịch truyền Natri Clorid 0.9%' },
      { abbr: 'g5', full: 'Glucose 5% 500ml', desc: 'Dịch truyền Glucose 5%' },
      { abbr: 'ceftri', full: 'Ceftriaxone 2g IV', desc: 'Kháng sinh Ceftriaxone' },
      { abbr: 'cipro', full: 'Ciprofloxacin 400mg TTM', desc: 'Kháng sinh Ciprofloxacin' }
    ]
  },

  // DICTIONARY TỰ ĐỘNG TẠO TỪ DANH MỤC
  ABBREVIATIONS: {},

  // MEDICAL QUICK TAGS CHO MOBILE & MODAL (Bấm 1 chạm để điền nhanh)
  QUICK_TAGS: {
    DIAGNOSIS: [
      'SXH Dengue ngày 4',
      'Viêm phổi cộng đồng',
      'Nhiễm trùng tiêu hóa',
      'ĐTĐ type 2',
      'Tăng huyết áp',
      'Nhiễm khuẩn huyết',
      'COPD đợt cấp',
      'Sốt siêu vi'
    ],
    LABS: [
      'CTM: BC, TC, Hct',
      'Sinh hóa: Men gan, Ure, Creatinine',
      'X-Quang tim phổi thẳng',
      'Siêu âm ổ bụng tổng quát'
    ],
    LABS_HIEN_CO: [
      'CTM: BC 12k, TC 180k, Hct 38%',
      'Men gan AST/ALT 45/52 U/L',
      'CRP: 28 mg/L, PCT: 0.18',
      'X-Quang phổi: thâm nhiễm đáy phổi (P)',
      'Siêu âm bụng: Gan nhiễm mỡ độ 1',
      'Đường huyết MM: 7.2 mmol/L',
      'Dengue NS1 Ag dương tính'
    ],
    LABS_CAN_LAM: [
      'Lấy máu làm CTM, Sinh hóa sáng mai',
      'Cấy máu 2 vị trí trước khi dùng KS',
      'Chụp X-Quang tim phổi tại giường',
      'Làm lại Điện giải đồ (Na, K, Cl) lúc 16h',
      'Khí máu động mạch (ABG)',
      'Siêu âm ổ bụng tổng quát kiểm tra',
      'Siêu âm tim Doppler',
      'CT-Scanner lồng ngực có cản quang'
    ],
    ORDERS: [
      'Ringer Lactate 500ml TTM',
      'Natri Clorid 0.9% 500ml TTM',
      'Paracetamol 500mg (khi sốt >= 38.5°C)',
      'Ceftriaxone 2g IV/ngày',
      'Khí dung Salbutamol 5mg x 2 lần',
      'Theo dõi sinh hiệu mỗi 4h'
    ],
    THEM_THUOC: [
      'Thêm Paracetamol 500mg 1 viên uống khi sốt >= 38.5°C',
      'Thêm Ceftriaxone 1g x 2 lọ tiêm TMC (cữ 08h - 16h)',
      'Thêm Natri Clorid 0.9% 500ml TTM XL g/p',
      'Thêm Khí dung Ventolin 2.5mg + Pulmicort 0.5mg x 2 cữ',
      'Thêm Esomeprazole 40mg 1 lọ tiêm TMC sáng'
    ],
    ISSUES: [
      'Chưa có KQ cấy máu',
      'Sốt cao 39.5°C chưa hạ',
      'HA dao động',
      'Chờ hội chẩn Ngoại',
      'Chưa chụp xong CT scan',
      'Chờ KQ Men gan & ĐGĐ'
    ],
    ACTIONS: [
      'Theo dõi sinh hiệu mỗi 4h',
      'Hạ sốt nếu T° >= 38.5°C',
      'Tiếp tục kháng sinh cữ tối'
    ]
  },

  // HÀM TỰ ĐỘNG MỞ RỘNG TỪ VIẾT TẮT Y KHOA THÔNG MINH (SINGLE-PASS, IDEMPOTENT & HTML-SAFE)
  expandMedicalText(text) {
    if (!text || typeof text !== 'string') return text;

    // Khởi tạo map tra cứu nhanh
    const lookup = CONFIG.ABBREVIATIONS;
    if (!lookup || Object.keys(lookup).length === 0) return text;

    const expandSegment = (segment) => {
      return segment.replace(/([a-zA-Z0-9_À-ỹ]+(?:[\/\-_][a-zA-Z0-9_À-ỹ]+)*)/gu, (match, p1, offset, fullStr) => {
        const lower = match.toLowerCase();
        const replacement = lookup[lower];
        if (!replacement) return match;

        // Nếu từ gốc và từ thay thế tương đồng (ví dụ: 'ttm' -> 'TTM')
        if (replacement.toLowerCase() === lower) {
          return replacement;
        }

        // 1. Kiểm tra chống lặp vô hạn nếu từ này đã nằm trong cụm từ mở rộng
        const startWindow = Math.max(0, offset - replacement.length);
        const endWindow = Math.min(fullStr.length, offset + match.length + replacement.length);
        const windowText = fullStr.slice(startWindow, endWindow).toLowerCase();

        if (windowText.includes(replacement.toLowerCase())) {
          return match; // Đã nằm trong cụm đã mở rộng
        }

        // 2. Kiểm tra trùng lặp hậu tố (ví dụ: gõ 'dtđ type 2' -> không bị lặp thành 'ĐTĐ type 2 type 2')
        const rest = fullStr.slice(offset + match.length);
        const repWords = replacement.trim().split(/\s+/);
        if (repWords.length > 1) {
          for (let i = 1; i < repWords.length; i++) {
            const suffix = repWords.slice(i).join(' ');
            const regex = new RegExp(`^\\s*${suffix.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}`, 'i');
            if (regex.test(rest)) {
              // Phần sau đã có sẵn hậu tố, chỉ lấy phần trước của replacement
              return repWords.slice(0, i).join(' ');
            }
          }
        }

        return replacement;
      });
    };

    // Nếu có thẻ HTML (vd: <mark class="...">, <b>), chỉ mở rộng phần chữ ngoài thẻ
    if (/<[a-zA-Z\/][^>]*>/.test(text)) {
      return text.split(/(<[^>]+>)/g).map(part => {
        if (part.startsWith('<') && part.endsWith('>')) return part;
        return expandSegment(part);
      }).join('');
    }

    return expandSegment(text);
  },

  // HÀM TẠO UUID CHUẨN POSTGRESQL (RFC4122 v4)
  generateUUID() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      try { return crypto.randomUUID(); } catch (e) { }
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  },

  // HỆ MÀU QUY CHUẨN THƯỚC PHÂN LOẠI BUỒNG BỆNH (COLOR-CODED ROOMS PALETTE)
  ROOM_PALETTE: [
    { name: 'emerald', accent: '#059669', bg: '#ecfdf5', text: '#065f46', border: '#a7f3d0', darkBg: 'rgba(6, 78, 59, 0.35)', darkText: '#6ee7b7', darkBorder: '#059669' },
    { name: 'cerulean', accent: '#0284c7', bg: '#f0f9ff', text: '#0369a1', border: '#bae6fd', darkBg: 'rgba(12, 74, 110, 0.35)', darkText: '#7dd3fc', darkBorder: '#0284c7' },
    { name: 'indigo', accent: '#4f46e5', bg: '#eef2ff', text: '#3730a3', border: '#c7d2fe', darkBg: 'rgba(49, 46, 129, 0.35)', darkText: '#a5b4fc', darkBorder: '#4f46e5' },
    { name: 'purple', accent: '#7c3aed', bg: '#f5f3ff', text: '#5b21b6', border: '#ddd6fe', darkBg: 'rgba(76, 29, 149, 0.35)', darkText: '#c4b5fd', darkBorder: '#7c3aed' },
    { name: 'rose', accent: '#e11d48', bg: '#fff1f2', text: '#9f1239', border: '#fecdd3', darkBg: 'rgba(136, 19, 55, 0.35)', darkText: '#fda4af', darkBorder: '#e11d48' },
    { name: 'amber', accent: '#d97706', bg: '#fffbeb', text: '#92400e', border: '#fde68a', darkBg: 'rgba(120, 53, 15, 0.35)', darkText: '#fcd34d', darkBorder: '#d97706' },
    { name: 'teal', accent: '#0d9488', bg: '#f0fdfa', text: '#115e59', border: '#99f6e4', darkBg: 'rgba(19, 78, 74, 0.35)', darkText: '#5eead4', darkBorder: '#0d9488' },
    { name: 'orange', accent: '#ea580c', bg: '#fff7ed', text: '#9a3412', border: '#fed7aa', darkBg: 'rgba(124, 45, 18, 0.35)', darkText: '#fdba74', darkBorder: '#ea580c' },
    { name: 'cyan', accent: '#0891b2', bg: '#ecfeff', text: '#155e75', border: '#a5f3fc', darkBg: 'rgba(22, 78, 99, 0.35)', darkText: '#67e8f9', darkBorder: '#0891b2' },
    { name: 'pink', accent: '#db2777', bg: '#fdf2f8', text: '#9d174d', border: '#fbcfe8', darkBg: 'rgba(131, 24, 67, 0.35)', darkText: '#f472b6', darkBorder: '#db2777' },
    { name: 'lime', accent: '#65a30d', bg: '#f7fee7', text: '#3f6212', border: '#d9f99d', darkBg: 'rgba(54, 83, 20, 0.35)', darkText: '#bef264', darkBorder: '#65a30d' },
    { name: 'slate', accent: '#475569', bg: '#f8fafc', text: '#1e293b', border: '#cbd5e1', darkBg: 'rgba(30, 41, 59, 0.35)', darkText: '#cbd5e1', darkBorder: '#475569' }
  ],

  // HÀM LẤY BỘ MÀU PHÂN LOẠI BUỒNG THEO MÃ BUỒNG (DETERMINISTIC ROOM COLOR)
  getRoomColorTheme(roomCode) {
    if (!roomCode || roomCode === 'Chưa xếp phòng') {
      return this.ROOM_PALETTE[11]; // slate
    }
    const clean = String(roomCode).trim().toUpperCase();
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
      hash = (hash * 31 + clean.charCodeAt(i)) & 0xffffffff;
    }
    const index = Math.abs(hash) % this.ROOM_PALETTE.length;
    return this.ROOM_PALETTE[index];
  },

  // DEFAULT SAMPLE DATA BAN ĐẦU
  SAMPLE_PATIENTS: [
    {
      id: '00000000-0000-4000-8000-000000000001',
      phong_giuong: 'D1.12-1',
      ten: 'NGUYỄN HÀ TRỊNH THỊNH',
      nam_sinh_tuoi: '2003 (23)',
      trieu_chung: 'Sốt cao liên tục N4, đau đầu, đau mỏi cơ toàn thân, buồn nôn, đau tức hạ sườn phải.',
      kham_lam_sang: 'Bệnh tỉnh, tiếp xúc tốt. Da niêm hồng, có vài chấm xuất huyết dưới da cẳng tay 2 bên.\nM: 88 l/p, HA: 115/75 mmHg, T°: 38.8°C, SpO2: 98%.\nBụng mềm, ấn đau tức hạ sườn (P), gan to 1cm dưới bờ sườn. Dấu véo da (-).',
      chan_doan: 'SXH Dengue ngày 4 có dấu hiệu cảnh báo',
      cls: '[Hiện có]: Tiểu cầu 65k, Hct 44%, AST/ALT 85/92 U/L\n[Cần làm]: Làm lại CTM + Hct lúc 16h và 22h, Siêu âm bụng',
      cls_hien_co: 'Tiểu cầu 65k, Hct 44%, AST/ALT 85/92 U/L',
      cls_can_lam: 'Làm lại CTM + Hct lúc 16h và 22h, Siêu âm bụng',
      dengue_trends: [
        { id: 'dt-1', date: '21/09', time: '06:00', hct: 39, tc: 110, note: 'Nhập viện' },
        { id: 'dt-2', date: '21/09', time: '12:00', hct: 41, tc: 85, note: 'Sốt cao N4' },
        { id: 'dt-3', date: '21/09', time: '16:00', hct: 44, tc: 65, note: 'Cô đặc máu' }
      ],
      y_lenh: 'Ringer Lactate 500ml x 2 chai TTM 80 giọt/phút.',
      them_thuoc: 'Paracetamol 500mg 1 viên uống khi sốt >= 38.5°C.',
      handover_status: 'critical',
      handover_issues: 'Tiểu cầu có xu hướng tụt nhanh, sốt cao liên tục ngày 4, đau bụng vùng gan.',
      handover_actions: 'Theo dõi sinh hiệu + Hct mỗi 4h. Nếu Hct > 46% hoặc đau bụng tăng báo ngay BS trực.',
      handover_by: 'BS. Nguyễn Hữu Đông',
      doctor_name: 'BS. Nguyễn Hữu Đông',
      doctor_id: 'doc_dongnh',
      handover_at: '2026-09-21T17:00:00Z',
      sort_order: 0,
      created_at: '2026-09-21T08:00:00.000Z',
      updated_at: '2026-09-21T08:00:00.000Z'
    },
    {
      id: '00000000-0000-4000-8000-000000000002',
      phong_giuong: 'D1.12-2',
      ten: 'TRẦN VĂN HOÀNG',
      nam_sinh_tuoi: '1988 (38)',
      trieu_chung: 'Ho đàm vàng đục, sốt lạnh run N3, đau tức ngực phải khi hít sâu, khó thở nhẹ khi vận động.',
      kham_lam_sang: 'Tỉnh, thở co kéo cơ liên sườn nhẹ. Da nóng, môi khô, lưỡi bẩn.\nM: 96 l/p, HA: 125/80 mmHg, NT: 22 l/p, T°: 38.2°C, SpO2: 95% khí trời.\nPhổi (P) giảm thông khí đáy, ran nổ rải rác. Tim đều, T1 T2 rõ.',
      chan_doan: 'Viêm phổi cộng đồng mức độ trung bình',
      cls: '[Hiện có]: X-Quang ngực: thâm nhiễm đáy phổi (P), BC 14.5k\n[Cần làm]: Lấy mẫu đàm cấy KSĐ sáng mai, Khí máu động mạch nếu SpO2 < 93%',
      cls_hien_co: 'X-Quang ngực: thâm nhiễm đáy phổi (P), BC 14.5k',
      cls_can_lam: 'Lấy mẫu đàm cấy KSĐ sáng mai, Khí máu động mạch nếu SpO2 < 93%',
      y_lenh: 'Ceftriaxone 2g IV/ngày, Khí dung Salbutamol 5mg x 2 lần.',
      them_thuoc: 'Thêm Khí dung Ventolin 2.5mg + Pulmicort 0.5mg lúc 14h và 21h',
      handover_status: 'pending',
      handover_issues: 'Còn sốt nhẹ 38°C, đang chờ kết quả cấy đàm kháng sinh đồ trả về.',
      handover_actions: 'Kiểm tra SpO2 lúc 22h (duy trì > 95%), nếu khó thở cho thở Oxy kính 2-3 L/p.',
      handover_by: 'BS. Nguyễn Hữu Đông',
      doctor_name: 'BS. Nguyễn Hữu Đông',
      doctor_id: 'doc_dongnh',
      handover_at: '2026-09-21T17:00:00Z',
      sort_order: 1,
      created_at: '2026-09-21T08:00:00.000Z',
      updated_at: '2026-09-21T08:00:00.000Z'
    },
    {
      id: '00000000-0000-4000-8000-000000000003',
      phong_giuong: 'D1.14-1',
      ten: 'LÊ THỊ MAI',
      nam_sinh_tuoi: '1965 (61)',
      trieu_chung: 'Tiêu phân lỏng tóe nước 5-6 lần/ngày, đau quặn bụng quanh rốn từng cơn, buồn nôn, mệt lả.',
      kham_lam_sang: 'Tỉnh, mệt mỏi, mắt trũng nhẹ, niêm mạc lưỡi khô. Mắt không vàng.\nM: 82 l/p, HA: 130/80 mmHg, T°: 37.3°C, SpO2: 98%.\nBụng mềm, tăng nhu động ruột, ấn đau mơ hồ quanh rốn, không phản ứng thành bụng.',
      chan_doan: 'Nhiễm trùng tiêu hóa / ĐTĐ type 2',
      cls: '[Hiện có]: Đường huyết mao mạch 8.2 mmol/L, Ion đồ ổn định\n[Cần làm]: Đo ĐHMM trước ăn chiều lúc 17h',
      cls_hien_co: 'Đường huyết mao mạch 8.2 mmol/L, Ion đồ ổn định',
      cls_can_lam: 'Đo ĐHMM trước ăn chiều lúc 17h',
      y_lenh: 'Ciprofloxacin 400mg TTM cữ tối, Oresol uống rải rác.',
      them_thuoc: 'Thêm Spasfon 40mg 1 ống tiêm bắp khi đau quặn bụng',
      handover_status: 'none',
      handover_issues: '',
      handover_actions: '',
      handover_by: 'BS. Nguyễn Hữu Đông',
      doctor_name: 'BS. Nguyễn Hữu Đông',
      doctor_id: 'doc_dongnh',
      handover_at: null,
      sort_order: 2,
      created_at: '2026-09-21T08:00:00.000Z',
      updated_at: '2026-09-21T08:00:00.000Z'
    }
  ]
};

// ==============================================================================
// QUẢN LÝ TỪ ĐIỂN VIẾT TẮT CÁ NHÂN & ĐỒNG BỘ LOCALSTORAGE
// ==============================================================================
CONFIG.CUSTOM_ABBREVIATIONS = [];

CONFIG.rebuildAbbreviationsMap = function () {
  CONFIG.ABBREVIATIONS = {};

  // 1. Nạp từ điển chuẩn hệ thống (Chẩn đoán, Y lệnh, Cận lâm sàng)
  if (CONFIG.ABBREVIATIONS_CATEGORIES) {
    for (const [categoryName, list] of Object.entries(CONFIG.ABBREVIATIONS_CATEGORIES)) {
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item.abbr && item.full) {
            CONFIG.ABBREVIATIONS[item.abbr.toLowerCase().trim()] = item.full.trim();
          }
        }
      }
    }
  }

  // 2. Nạp đè / bổ sung từ điển cá nhân của bác sĩ
  if (Array.isArray(CONFIG.CUSTOM_ABBREVIATIONS)) {
    for (const item of CONFIG.CUSTOM_ABBREVIATIONS) {
      if (item.abbr && item.full) {
        CONFIG.ABBREVIATIONS[item.abbr.toLowerCase().trim()] = item.full.trim();
      }
    }
  }
};

CONFIG.loadCustomAbbreviations = function () {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.CUSTOM_ABBREVIATIONS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          CONFIG.CUSTOM_ABBREVIATIONS = parsed;
        }
      }
    }
  } catch (e) {
    console.warn('Không thể đọc từ điển viết tắt cá nhân từ localStorage:', e);
  }
  CONFIG.rebuildAbbreviationsMap();
  return CONFIG.CUSTOM_ABBREVIATIONS;
};

CONFIG.saveCustomAbbreviations = function (list) {
  try {
    if (!Array.isArray(list)) list = [];
    CONFIG.CUSTOM_ABBREVIATIONS = list;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONFIG.STORAGE_KEYS.CUSTOM_ABBREVIATIONS, JSON.stringify(list));
    }
    CONFIG.rebuildAbbreviationsMap();
    return true;
  } catch (e) {
    console.error('Lỗi lưu từ điển viết tắt cá nhân:', e);
    return false;
  }
};

// Khởi tạo nạp từ điển khi tải script
CONFIG.loadCustomAbbreviations();

// ==============================================================================
// MẪU CLS THEO NHÓM BỆNH (BIỂU MẪU ĐIỀN KHUYẾT THÔNG MINH)
// ==============================================================================
CONFIG.DEFAULT_CLS_TEMPLATES = [
  {
    id: 'tpl_sxhd',
    name: 'SXH Dengue',
    icon: '🦟',
    keywords: ['sxh', 'sxhd', 'dengue', 'sot xuat huyet', 'sốt xuất huyết'],
    lines: [
      'WBC:  K/uL',
      'HCT:  %',
      'PLT:  K/uL',
      'NS1Ag: ',
      'AST/ALT:  U/L'
    ]
  },
  {
    id: 'tpl_vp',
    name: 'Viêm phổi',
    icon: '🫁',
    keywords: ['viem phoi', 'viêm phổi', 'vpcd', 'vp ', 'ho hap', 'copd', 'viem phe quan'],
    lines: [
      'WBC:  K/uL (Neu:  %)',
      'CRP:  mg/L',
      'PCT:  ng/mL',
      'XQ phổi: '
    ]
  },
  {
    id: 'tpl_nkh',
    name: 'Nhiễm khuẩn huyết',
    icon: '🦠',
    keywords: ['nhiem khuan huyet', 'nhiễm khuẩn huyết', 'nhiem trung huyet', 'sepsis', 'nkh', 'soc nhiem khuan'],
    lines: [
      'WBC:  K/uL (Neu:  %)',
      'PLT:  K/uL',
      'CRP:  mg/L',
      'PCT:  ng/mL',
      'Lactate:  mmol/L',
      'Creatinin:  umol/L',
      'Bilirubin TP:  umol/L',
      'Cấy máu: '
    ]
  },
  {
    id: 'tpl_ntt',
    name: 'Nhiễm trùng tiểu',
    icon: '🚽',
    keywords: ['nhiem trung tieu', 'nhiễm trùng tiểu', 'ntt', 'tiet nieu', 'viem dai be than', 'uti'],
    lines: [
      'WBC:  K/uL',
      'CRP:  mg/L',
      'Ure/Creatinin:  ',
      'TPTNT (BC/Nitrit): ',
      'SA bụng: '
    ]
  },
  {
    id: 'tpl_gan',
    name: 'Viêm gan / Tiêu hóa',
    icon: '🧬',
    keywords: ['viem gan', 'viêm gan', 'vgc', 'vgb', 'xo gan', 'viem tuy', 'tieu hoa', 'ntth', 'dau bung'],
    lines: [
      'WBC:  K/uL',
      'AST/ALT:  U/L',
      'Bilirubin TP/TT:  umol/L',
      'GGT:  U/L',
      'HBsAg / Anti-HCV: ',
      'SA bụng: '
    ]
  },
  {
    id: 'tpl_basic',
    name: 'Cơ bản nhập viện',
    icon: '🩸',
    keywords: ['nhap vien', 'co ban', 'sot sieu vi', 'sốt siêu vi', 'dtd', 'tha'],
    lines: [
      'WBC:  K/uL',
      'Hb:  g/dL',
      'HCT:  %',
      'PLT:  K/uL',
      'Glucose:  mmol/L',
      'Ure/Creatinin:  ',
      'AST/ALT:  U/L',
      'Na/K/Cl:  mmol/L',
      'XQ phổi: '
    ]
  }
];

CONFIG.CLS_TEMPLATES = [];

CONFIG.loadClsTemplates = function () {
  const defaults = CONFIG.DEFAULT_CLS_TEMPLATES.map(t => ({
    ...t,
    keywords: [...(t.keywords || [])],
    lines: [...(t.lines || [])],
    isDefault: true
  }));

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CONFIG.STORAGE_KEYS.CLS_TEMPLATES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          CONFIG.CLS_TEMPLATES = parsed.filter(t => t && t.id && t.name && Array.isArray(t.lines));
          return CONFIG.CLS_TEMPLATES;
        }
      }
    }
  } catch (e) {
    console.warn('Không thể đọc Mẫu CLS từ localStorage:', e);
  }

  CONFIG.CLS_TEMPLATES = defaults;
  return CONFIG.CLS_TEMPLATES;
};

CONFIG.saveClsTemplates = function (list) {
  try {
    if (!Array.isArray(list)) list = [];
    CONFIG.CLS_TEMPLATES = list;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONFIG.STORAGE_KEYS.CLS_TEMPLATES, JSON.stringify(list));
    }
    return true;
  } catch (e) {
    console.error('Lỗi lưu Mẫu CLS:', e);
    return false;
  }
};

CONFIG.resetClsTemplates = function () {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CONFIG.STORAGE_KEYS.CLS_TEMPLATES);
    }
  } catch (e) {
    console.warn('Lỗi khôi phục Mẫu CLS mặc định:', e);
  }
  return CONFIG.loadClsTemplates();
};

CONFIG.loadClsTemplates();

if (typeof window !== 'undefined') {
  window.CONFIG = CONFIG;
}


