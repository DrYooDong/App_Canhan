// ==============================================================================
// CLS RECOGNITION & CLINICAL SCORING ENGINE v1.0 - MEDWARD PRO
// Bộ nhận diện Cận lâm sàng thông minh (Tiếng Việt / Tiếng Anh / HIS)
// & Tự động tính chỉ số, thang điểm lâm sàng (ΔHct, ΔPLT, ΔWBC, qSOFA, SOFA,
// SIRS, CURB-65, NEWS2, MAP/PP, P/F, eGFR, Na+/Ca2+ hiệu chỉnh, Anion Gap)
// ==============================================================================

(function (globalScope) {
  'use strict';

  const CUSTOM_CLS_STORAGE_KEY = 'medward_custom_cls_aliases_v1';

  // Bỏ dấu tiếng Việt 1-1 trên chuỗi NFC để bảo toàn vị trí ký tự
  function foldVietnamese(str) {
    if (!str) return '';
    return String(str)
      .normalize('NFC')
      .replace(/[àáạảãâầấậẩẫăằắặẳẵ]/g, 'a')
      .replace(/[ÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴ]/g, 'A')
      .replace(/[èéẹẻẽêềếệểễ]/g, 'e')
      .replace(/[ÈÉẸẺẼÊỀẾỆỂỄ]/g, 'E')
      .replace(/[ìíịỉĩ]/g, 'i')
      .replace(/[ÌÍỊỈĨ]/g, 'I')
      .replace(/[òóọỏõôồốộổỗơờớợởỡ]/g, 'o')
      .replace(/[ÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠ]/g, 'O')
      .replace(/[ùúụủũưừứựửữ]/g, 'u')
      .replace(/[ÙÚỤỦŨƯỪỨỰỬỮ]/g, 'U')
      .replace(/[ỳýỵỷỹ]/g, 'y')
      .replace(/[ỲÝỴỶỸ]/g, 'Y')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();
  }

  function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function stripHtmlPreserveNumbers(html) {
    if (!html) return '';
    return String(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:div|p|li|tr)>/gi, '\n')
      .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, '')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/\r\n/g, '\n');
  }

  // ============================================================================
  // 1. TỪ ĐIỂN CHUẨN NHẬN DIỆN CẬN LÂM SÀNG (34 CHỈ SỐ CHÍNH)
  // ============================================================================
  const CLS_DICTIONARY = {
    // --- HUYẾT HỌC (HEMATOLOGY) ---
    plt: {
      key: 'plt',
      code: 'PLT',
      viName: 'Số lượng tiểu cầu',
      group: 'Huyết học',
      unit: 'K/uL',
      min: 1,
      max: 2500,
      thousandsPossible: true,
      aliases: [
        'so luong tieu cau', 'sl tieu cau', 'tieu cau', 'sltc', 'tc',
        'plt-i', 'plt-o', 'plt-f', 'plt', 'platelets', 'platelet', 'thrombocyte'
      ]
    },
    wbc: {
      key: 'wbc',
      code: 'WBC',
      viName: 'Số lượng bạch cầu',
      group: 'Huyết học',
      unit: 'G/L',
      min: 0.1,
      max: 350,
      thousandsPossible: true,
      aliases: [
        'so luong bach cau', 'sl bach cau', 'bach cau', 'slbc', 'bc',
        'wbc', 'white blood cells', 'white blood cell', 'leukocyte', 'leukocytes'
      ]
    },
    hct: {
      key: 'hct',
      code: 'HCT',
      viName: 'Dung tích hồng cầu (Hematocrit)',
      group: 'Huyết học',
      unit: '%',
      min: 10,
      max: 80,
      aliases: [
        'dung tich hong cau', 'ty le the tich hong cau', 'the tich khoi hong cau',
        'hematocrit', 'haematocrit', 'hct', 'pcv'
      ]
    },
    hb: {
      key: 'hb',
      code: 'HB',
      viName: 'Huyết sắc tố (Hemoglobin)',
      group: 'Huyết học',
      unit: 'g/dL',
      min: 2,
      max: 25,
      aliases: [
        'nong do huyet sac to', 'huyet sac to', 'hst',
        'hemoglobin', 'haemoglobin', 'hgb', 'hb'
      ]
    },
    rbc: {
      key: 'rbc',
      code: 'RBC',
      viName: 'Số lượng hồng cầu',
      group: 'Huyết học',
      unit: 'T/L',
      min: 0.5,
      max: 10,
      aliases: [
        'so luong hong cau', 'sl hong cau', 'hong cau', 'slhc', 'hc',
        'rbc', 'red blood cell', 'erythrocyte'
      ]
    },
    neu: {
      key: 'neu',
      code: 'NEU',
      viName: 'Bạch cầu đa nhân trung tính',
      group: 'Huyết học',
      unit: '%',
      min: 0,
      max: 100,
      aliases: [
        'bach cau da nhan trung tinh', 'bach cau trung tinh', 'bc trung tinh',
        'bcdntt', 'dntt', 'trung tinh', 'neutrophil', 'neut%', 'neu%', 'neut', 'neu'
      ]
    },
    lym: {
      key: 'lym',
      code: 'LYM',
      viName: 'Bạch cầu Lympho',
      group: 'Huyết học',
      unit: '%',
      min: 0,
      max: 100,
      aliases: [
        'bach cau lympho', 'bc lympho', 'lymphocyte', 'lympho', 'lymph%', 'lym%', 'lymph', 'lym'
      ]
    },

    // --- SINH HÓA GAN - THẬN (BIOCHEMISTRY) ---
    cre: {
      key: 'cre',
      code: 'Cre',
      viName: 'Creatinin máu',
      group: 'Sinh hóa',
      unit: 'µmol/L',
      min: 10,
      max: 3000,
      aliases: [
        'dinh luong creatinin', 'creatinin huyet thanh', 'creatinin mau',
        'creatinine', 'creatinin', 'scr', 'crea', 'cre'
      ]
    },
    ure: {
      key: 'ure',
      code: 'Ure',
      viName: 'Ure máu / BUN',
      group: 'Sinh hóa',
      unit: 'mmol/L',
      min: 0.5,
      max: 120,
      aliases: [
        'dinh luong ure', 'ure huyet thanh', 'ure mau', 'urea', 'ure', 'bun'
      ]
    },
    bili_tp: {
      key: 'bili_tp',
      code: 'Bili TP',
      viName: 'Bilirubin toàn phần',
      group: 'Sinh hóa',
      unit: 'µmol/L',
      min: 1,
      max: 1200,
      aliases: [
        'dinh luong bilirubin toan phan', 'dinh luong bilirubin tp',
        'bilirubin toan phan', 'bili toan phan', 'bilirubin tp', 'bili tp',
        'total bilirubin', 't-bil', 't.bili', 'tbil', 'bilirubin', 'bili'
      ]
    },
    bili_tt: {
      key: 'bili_tt',
      code: 'Bili TT',
      viName: 'Bilirubin trực tiếp',
      group: 'Sinh hóa',
      unit: 'µmol/L',
      min: 0.1,
      max: 1000,
      aliases: [
        'dinh luong bilirubin truc tiep', 'bilirubin truc tiep', 'bili truc tiep',
        'bilirubin tt', 'bili tt', 'direct bilirubin', 'd-bil', 'd.bili', 'dbil'
      ]
    },
    ast: {
      key: 'ast',
      code: 'AST',
      viName: 'Men gan AST (GOT)',
      group: 'Sinh hóa',
      unit: 'U/L',
      min: 1,
      max: 25000,
      thousandsPossible: true,
      aliases: [
        'dinh luong ast', 'ast (got)', 'ast/got', 'sgot', 'ast', 'got'
      ]
    },
    alt: {
      key: 'alt',
      code: 'ALT',
      viName: 'Men gan ALT (GPT)',
      group: 'Sinh hóa',
      unit: 'U/L',
      min: 1,
      max: 25000,
      thousandsPossible: true,
      aliases: [
        'dinh luong alt', 'alt (gpt)', 'alt/gpt', 'sgpt', 'alt', 'gpt'
      ]
    },
    ggt: {
      key: 'ggt',
      code: 'GGT',
      viName: 'Men gan GGT',
      group: 'Sinh hóa',
      unit: 'U/L',
      min: 1,
      max: 10000,
      thousandsPossible: true,
      aliases: ['dinh luong ggt', 'gamma-gt', 'gamma gt', 'ggt']
    },
    alb: {
      key: 'alb',
      code: 'Alb',
      viName: 'Albumin huyết thanh',
      group: 'Sinh hóa',
      unit: 'g/L',
      min: 8,
      max: 75,
      aliases: [
        'dinh luong albumin', 'albumin huyet thanh', 'albumin mau', 'albumin', 'alb'
      ]
    },
    glu: {
      key: 'glu',
      code: 'Glu',
      viName: 'Đường huyết (Glucose)',
      group: 'Sinh hóa',
      unit: 'mmol/L',
      min: 1,
      max: 90,
      aliases: [
        'duong huyet mao mach', 'dinh luong glucose', 'duong huyet', 'duong mau',
        'dhmm', 'glucose', 'glycemia', 'glu'
      ]
    },

    // --- ĐIỆN GIẢI & KHÍ MÁU (ELECTROLYTES & ABG) ---
    na: {
      key: 'na',
      code: 'Na+',
      viName: 'Natri máu',
      group: 'Điện giải & KMĐM',
      unit: 'mmol/L',
      min: 90,
      max: 195,
      aliases: ['natri mau', 'natri', 'sodium', 'na+', 'na']
    },
    k: {
      key: 'k',
      code: 'K+',
      viName: 'Kali máu',
      group: 'Điện giải & KMĐM',
      unit: 'mmol/L',
      min: 1.5,
      max: 9.5,
      strictShort: true,
      aliases: ['kali mau', 'kali', 'potassium', 'k+', 'k']
    },
    cl: {
      key: 'cl',
      code: 'Cl-',
      viName: 'Clo máu',
      group: 'Điện giải & KMĐM',
      unit: 'mmol/L',
      min: 60,
      max: 150,
      aliases: ['clo mau', 'clorid', 'chloride', 'clor', 'clo', 'cl-', 'cl']
    },
    ca: {
      key: 'ca',
      code: 'Ca2+',
      viName: 'Calci toàn phần',
      group: 'Điện giải & KMĐM',
      unit: 'mmol/L',
      min: 0.8,
      max: 5.0,
      strictShort: true,
      aliases: [
        'calci toan phan', 'canxi toan phan', 'calci tp', 'calci mau',
        'calci', 'canxi', 'calcium', 'ca2+', 'ca++', 'ca tp', 'ca'
      ]
    },
    hco3: {
      key: 'hco3',
      code: 'HCO3-',
      viName: 'Bicarbonate (HCO3-)',
      group: 'Điện giải & KMĐM',
      unit: 'mmol/L',
      min: 2,
      max: 60,
      aliases: ['bicarbonate', 'bicarbonat', 'hco3-', 'hco3']
    },
    ph: {
      key: 'ph',
      code: 'pH',
      viName: 'pH máu động mạch',
      group: 'Điện giải & KMĐM',
      unit: '',
      min: 6.5,
      max: 7.9,
      aliases: ['ph mau', 'ph dm', 'ph']
    },
    pao2: {
      key: 'pao2',
      code: 'PaO2',
      viName: 'Áp suất riêng phần Oxy (PaO2)',
      group: 'Điện giải & KMĐM',
      unit: 'mmHg',
      min: 20,
      max: 650,
      aliases: ['pao2', 'po2']
    },
    paco2: {
      key: 'paco2',
      code: 'PaCO2',
      viName: 'Áp suất riêng phần CO2 (PaCO2)',
      group: 'Điện giải & KMĐM',
      unit: 'mmHg',
      min: 10,
      max: 150,
      aliases: ['paco2', 'pco2']
    },
    fio2: {
      key: 'fio2',
      code: 'FiO2',
      viName: 'Phân suất Oxy hít vào (FiO2)',
      group: 'Điện giải & KMĐM',
      unit: '%',
      min: 21,
      max: 100,
      aliases: ['fio2']
    },
    pf: {
      key: 'pf',
      code: 'P/F',
      viName: 'Chỉ số oxy hóa PaO2/FiO2',
      group: 'Điện giải & KMĐM',
      unit: 'mmHg',
      min: 20,
      max: 750,
      aliases: ['chi so p/f', 'pao2/fio2', 'p/f ratio', 'p/f']
    },

    // --- VIÊM, NHIỄM TRÙNG & ĐÔNG MÁU ---
    crp: {
      key: 'crp',
      code: 'CRP',
      viName: 'Protein phản ứng C (CRP)',
      group: 'Viêm & Đông máu',
      unit: 'mg/L',
      min: 0,
      max: 1000,
      aliases: [
        'protein phan ung c', 'dinh luong crp', 'crp dinh luong',
        'crp-hs', 'hs-crp', 'c-reactive protein', 'crp'
      ]
    },
    pct: {
      key: 'pct',
      code: 'PCT',
      viName: 'Procalcitonin',
      group: 'Viêm & Đông máu',
      unit: 'ng/mL',
      min: 0,
      max: 500,
      aliases: ['dinh luong procalcitonin', 'dinh luong pct', 'procalcitonin', 'pct']
    },
    lactate: {
      key: 'lactate',
      code: 'Lactate',
      viName: 'Acid Lactic (Lactate máu)',
      group: 'Viêm & Đông máu',
      unit: 'mmol/L',
      min: 0.1,
      max: 35,
      aliases: ['dinh luong lactate', 'acid lactic', 'lactate', 'lactat', 'lactic', 'lac']
    },
    inr: {
      key: 'inr',
      code: 'INR',
      viName: 'Chỉ số đông máu INR',
      group: 'Viêm & Đông máu',
      unit: '',
      min: 0.5,
      max: 15,
      aliases: ['pt-inr', 'inr']
    },
    pt: {
      key: 'pt',
      code: 'PT%',
      viName: 'Tỷ lệ Prothrombin (PT%)',
      group: 'Viêm & Đông máu',
      unit: '%',
      min: 5,
      max: 160,
      strictShort: true,
      aliases: ['ty le prothrombin', 'prothrombin', 'pt%', 'pt', 'tq']
    },
    aptt: {
      key: 'aptt',
      code: 'aPTT',
      viName: 'Thời gian Thromboplastin (aPTT)',
      group: 'Viêm & Đông máu',
      unit: 's',
      min: 10,
      max: 250,
      aliases: ['aptt', 'tck']
    },
    ddimer: {
      key: 'ddimer',
      code: 'D-dimer',
      viName: 'D-dimer',
      group: 'Viêm & Đông máu',
      unit: 'ng/mL',
      min: 0,
      max: 100000,
      thousandsPossible: true,
      aliases: ['d-dimer', 'd dimer', 'ddimer']
    },
    ferritin: {
      key: 'ferritin',
      code: 'Ferritin',
      viName: 'Ferritin huyết thanh',
      group: 'Viêm & Đông máu',
      unit: 'ng/mL',
      min: 1,
      max: 100000,
      thousandsPossible: true,
      aliases: ['dinh luong ferritin', 'ferritin']
    }
  };

  // Các mẫu cặp / bộ ba thường viết gộp bằng dấu "/"
  const COMPOSITE_PATTERNS = [
    { aliases: ['men gan ast/alt', 'ast/alt', 'got/gpt'], keys: ['ast', 'alt'] },
    { aliases: ['bilirubin toan phan/truc tiep', 'bilirubin tp/tt', 'bili tp/tt'], keys: ['bili_tp', 'bili_tt'] },
    { aliases: ['ure/creatinin', 'ure/cre', 'bun/cre'], keys: ['ure', 'cre'] },
    { aliases: ['dien giai do', 'ion do', 'na/k/cl', 'dgd'], keys: ['na', 'k', 'cl'], requireSlashCount: 2 },
    { aliases: ['na/k'], keys: ['na', 'k'] },
    { aliases: ['hb/hct', 'hgb/hct'], keys: ['hb', 'hct'] },
    { aliases: ['hct/plt', 'hct/tc'], keys: ['hct', 'plt'] },
    { aliases: ['pt/inr'], keys: ['pt', 'inr'] }
  ];

  // ============================================================================
  // 2. QUẢN LÝ ALIAS TÙY CHỈNH CỦA BÁC SĨ (LOCALSTORAGE)
  // ============================================================================
  let customAliases = []; // [{ alias: 'tc-m', key: 'plt' }]

  function loadCustomAliases() {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(CUSTOM_CLS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            customAliases = parsed.filter(x => x && x.alias && x.key && CLS_DICTIONARY[x.key]);
          }
        }
      }
    } catch {
      // Bỏ qua lỗi đọc localStorage
    }
    rebuildLookupIndex();
    return customAliases;
  }

  function saveCustomAliases(list) {
    customAliases = Array.isArray(list)
      ? list.filter(x => x && x.alias && x.key && CLS_DICTIONARY[x.key])
      : [];
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CUSTOM_CLS_STORAGE_KEY, JSON.stringify(customAliases));
      }
    } catch {
      // Bỏ qua lỗi ghi localStorage
    }
    rebuildLookupIndex();
    return customAliases;
  }

  function addCustomAlias(alias, key) {
    const cleanAlias = foldVietnamese(String(alias || '').trim());
    if (!cleanAlias || !CLS_DICTIONARY[key]) return false;
    const next = customAliases.filter(x => foldVietnamese(x.alias) !== cleanAlias);
    next.push({ alias: String(alias).trim(), key });
    saveCustomAliases(next);
    return true;
  }

  function removeCustomAlias(alias) {
    const cleanAlias = foldVietnamese(String(alias || '').trim());
    const next = customAliases.filter(x => foldVietnamese(x.alias) !== cleanAlias);
    saveCustomAliases(next);
    return true;
  }

  // Bảng tra cứu nhanh alias (đã bỏ dấu) → canonical key, sắp xếp dài nhất trước
  let aliasToKeyMap = {};
  let sortedAllAliases = [];
  let combinedInlineRegex = null;

  function rebuildLookupIndex() {
    aliasToKeyMap = {};
    const allEntries = [];

    for (const [key, def] of Object.entries(CLS_DICTIONARY)) {
      for (const al of def.aliases) {
        const norm = foldVietnamese(al).trim();
        if (!norm) continue;
        aliasToKeyMap[norm] = key;
        allEntries.push({ alias: norm, key, isComposite: false });
      }
    }

    for (const comp of COMPOSITE_PATTERNS) {
      for (const al of comp.aliases) {
        const norm = foldVietnamese(al).trim();
        if (!norm) continue;
        allEntries.push({ alias: norm, composite: comp, isComposite: true });
      }
    }

    for (const item of customAliases) {
      const norm = foldVietnamese(item.alias).trim();
      if (!norm || !CLS_DICTIONARY[item.key]) continue;
      aliasToKeyMap[norm] = item.key;
      allEntries.push({ alias: norm, key: item.key, isComposite: false, custom: true });
    }

    // Sắp xếp dài nhất trước để tránh khớp nhầm chuỗi con (VD: "so luong tieu cau" trước "tieu cau", "ast/alt" trước "ast")
    const seen = new Set();
    sortedAllAliases = allEntries
      .sort((a, b) => b.alias.length - a.alias.length || (a.isComposite ? -1 : 1))
      .filter(e => {
        const id = `${e.isComposite ? 'C' : 'S'}:${e.alias}`;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });

    const patternParts = sortedAllAliases.map(e => {
      const esc = escapeRegExp(e.alias);
      return e.isComposite ? esc.replace(/\\\//g, '\\s*\\/\\s*') : esc;
    });
    // Khớp ranh giới trái không phải chữ/số (tránh khớp "65k" thành "k" hay "nacl" thành "na")
    combinedInlineRegex = new RegExp(
      `(?:^|[^a-z0-9])(${patternParts.join('|')})(?=$|[^a-z0-9]|\\s*[:=])`,
      'gi'
    );
  }

  // Khởi tạo index
  loadCustomAliases();

  // ============================================================================
  // 3. CHUẨN HÓA SỐ & ĐƠN VỊ XÉT NGHIỆM (UNIT NORMALIZATION)
  // ============================================================================
  function parseRawNumber(numStr, key, unitStr = '') {
    if (!numStr) return null;
    const trimmed = String(numStr).trim();
    const def = CLS_DICTIONARY[key];
    const u = foldVietnamese(unitStr || '').replace(/\s+/g, '');

    // Tránh hiểu nhầm số 3 chữ số thập phân (VD "12.500 G/L", "120.500 K/uL", "12.500 U/L") là dấu phân cách hàng nghìn
    const isScaledUnit = /^k$|^k\/|g\/l|10\^?9|10\^?3/.test(u);
    const isDecimalEnzyme = (key === 'ast' || key === 'alt') && /u\/l|ui\/l|iu\/l/.test(u) && /^\d{1,2}\.\d{3}$/.test(trimmed);

    // Xử lý dấu ngăn cách hàng nghìn: VD "85.000", "120,000", "14.500", "1.200.000"
    if (def?.thousandsPossible && !isScaledUnit && !isDecimalEnzyme && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(trimmed)) {
      const val = parseFloat(trimmed.replace(/[.,]/g, ''));
      return Number.isFinite(val) ? val : null;
    }

    // Dấu phẩy thập phân chuẩn Việt Nam: "14,5" -> 14.5
    const val = parseFloat(trimmed.replace(',', '.'));
    return Number.isFinite(val) ? val : null;
  }

  function normalizeLabValue(key, rawVal, unitStr = '', matchedAlias = '') {
    if (rawVal === null || !Number.isFinite(rawVal)) return null;
    const u = foldVietnamese(unitStr || '').replace(/\s+/g, '').replace(/μ/g, 'µ');
    const al = foldVietnamese(matchedAlias || '').replace(/\s*\/\s*/g, '/');
    let val = rawVal;
    let isMgDl = /mg\/d?l/.test(u);

    switch (key) {
      case 'plt': {
        const explicitK = /^k$|^k\/|g\/l|10\^?9|10\^?3/.test(u);
        const explicitPerUl = /^\/?(?:mm3|ul|µl|tb\/mm3)$/.test(u);
        if (!explicitK && (explicitPerUl || val >= 2000)) {
          val = val / 1000;
        }
        val = Math.round(val * 10) / 10;
        break;
      }
      case 'wbc': {
        const explicitG = /^k$|^k\/|g\/l|10\^?9|10\^?3/.test(u);
        const explicitPerUl = /^\/?(?:mm3|ul|µl|tb\/mm3)$/.test(u);
        if (!explicitG && (explicitPerUl || val >= 500)) {
          val = val / 1000;
        }
        val = Math.round(val * 100) / 100;
        break;
      }
      case 'hct': {
        if (/l\/l/.test(u) || (val >= 0.1 && val <= 0.8)) {
          val = val * 100;
        }
        val = Math.round(val * 10) / 10;
        break;
      }
      case 'hb': {
        if (/^g\/l$/.test(u) || val >= 35) {
          val = val / 10;
        }
        val = Math.round(val * 10) / 10;
        break;
      }
      case 'cre': {
        // Chuẩn hóa về µmol/L nhưng lưu cờ isMgDl nếu đầu vào là mg/dL
        if (isMgDl || (!/umol|µmol/.test(u) && val > 0.1 && val < 15)) {
          isMgDl = true;
          val = Math.round(val * 88.4 * 10) / 10;
        } else {
          val = Math.round(val * 10) / 10;
        }
        break;
      }
      case 'ure': {
        if (al === 'bun' || al.startsWith('bun/')) {
          // BUN mg/dL -> Ure mmol/L (chia 2.8)
          if (isMgDl || (!/mmol/.test(u) && val > 5)) {
            val = Math.round((val / 2.8) * 10) / 10;
          }
        } else if (isMgDl) {
          // Ure mg/dL -> mmol/L (chia 6.006)
          val = Math.round((val / 6.006) * 10) / 10;
        } else {
          val = Math.round(val * 10) / 10;
        }
        break;
      }
      case 'bili_tp':
      case 'bili_tt': {
        if (isMgDl) {
          val = Math.round(val * 17.1 * 10) / 10;
        } else {
          val = Math.round(val * 10) / 10;
        }
        break;
      }
      case 'alb': {
        if (/g\/dl/.test(u) || (val >= 0.8 && val < 10)) {
          val = Math.round(val * 10 * 10) / 10;
        } else {
          val = Math.round(val * 10) / 10;
        }
        break;
      }
      case 'glu': {
        if (isMgDl || (!/mmol/.test(u) && val >= 45)) {
          val = Math.round((val / 18.018) * 10) / 10;
        } else {
          val = Math.round(val * 10) / 10;
        }
        break;
      }
      case 'ca': {
        if (isMgDl || (!/mmol/.test(u) && val >= 5 && val <= 20)) {
          val = Math.round((val / 4) * 100) / 100;
        } else {
          val = Math.round(val * 100) / 100;
        }
        break;
      }
      case 'fio2': {
        if (val >= 0.21 && val <= 1.0) {
          val = Math.round(val * 100);
        } else {
          val = Math.round(val);
        }
        break;
      }
      default:
        val = Math.round(val * 100) / 100;
        break;
    }

    const def = CLS_DICTIONARY[key];
    if (def && (val < def.min || val > def.max)) {
      return null;
    }

    return { val, rawVal, isMgDl };
  }

  // ============================================================================
  // 4. NHẬN DIỆN TÊN CHỈ SỐ ĐƠN LẺ (CANONICAL KEY & LABEL)
  // ============================================================================
  function canonicalClsKey(rawLabel) {
    if (!rawLabel) return '';
    // Thử giữ nguyên rồi mới bỏ chú thích ngoặc (để nhận diện "AST (GOT)" hoặc "Số lượng tiểu cầu (PLT)")
    const strippedPrefix = String(rawLabel).replace(/^[-•*\s]+/, '').trim();
    const withoutParen = strippedPrefix.replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').trim();
    const foldedFull = foldVietnamese(strippedPrefix).replace(/\s+/g, ' ').trim();
    const foldedBase = foldVietnamese(withoutParen).replace(/\s+/g, ' ').trim();

    if (aliasToKeyMap[foldedFull]) return aliasToKeyMap[foldedFull];
    if (aliasToKeyMap[foldedBase]) return aliasToKeyMap[foldedBase];

    // Kiểm tra xem bên trong ngoặc có chứa mã chuẩn không (VD: "Số lượng tiểu cầu (PLT)")
    const parenMatch = strippedPrefix.match(/\(([^)]+)\)/);
    if (parenMatch) {
      const inParen = foldVietnamese(parenMatch[1]).trim();
      if (aliasToKeyMap[inParen]) return aliasToKeyMap[inParen];
    }

    // Kiểm tra composite
    for (const comp of COMPOSITE_PATTERNS) {
      for (const al of comp.aliases) {
        if (foldedBase === al || foldedFull === al) {
          return comp.keys[0];
        }
      }
    }

    // Prefix match cho nhãn dài kiểu "Tiểu cầu lần 2" hoặc "Bạch cầu máu"
    for (const entry of sortedAllAliases) {
      if (entry.isComposite) continue;
      if (entry.alias.length >= 3 && foldedBase.startsWith(entry.alias + ' ')) {
        return entry.key;
      }
    }

    return foldedBase;
  }

  function getClsInfo(rawLabelOrKey) {
    if (!rawLabelOrKey) return null;
    if (CLS_DICTIONARY[rawLabelOrKey]) return CLS_DICTIONARY[rawLabelOrKey];
    const key = canonicalClsKey(rawLabelOrKey);
    return CLS_DICTIONARY[key] || null;
  }

  // ============================================================================
  // 5. TRÍCH XUẤT CHUỖI DIỄN TIẾN CLS TỪ VĂN BẢN TỰ DO / HIS / ĐA DÒNG
  // ============================================================================
  const UNIT_TOKEN_PATTERN = '(?:k\\/[uµμ]l|g\\/l|g\\/dl|mg\\/dl|mg\\/l|ng\\/ml|pg\\/ml|u\\/l|ui\\/l|iu\\/l|[µμu]mol\\/l|mmol\\/l|meq\\/l|mmhg|l\\/l|t\\/l|\\/(?:mm3|[uµμ]l)|tb\\/mm3|10\\^?[39]\\/(?:l|[uµμ]l)|%|k(?![+:=\\s]*[0-9])(?![a-zA-ZÀ-ỹ0-9])|s(?![a-zA-ZÀ-ỹ0-9]))';
  const UNIT_ONLY_RE = new RegExp(`^(${UNIT_TOKEN_PATTERN})$`, 'i');
  const ARROW_SPLIT_RE = /\s*(?:=>|->|>>|>|→)\s*/;
  const PAREN_NOTE_PATTERN = '(?:\\s*\\([^)]{1,24}\\))?';

  function parseSingleSeriesFromSnippet(snippet, key, matchedAlias = '', labelUnit = '') {
    if (!snippet) return { items: [], consumedLength: 0 };
    const results = [];
    // Hỗ trợ dấu vượt ngưỡng (<, >, <=, >=, ≤, ≥), chú thích ngoặc trước hoặc sau đơn vị & khoảng tham chiếu tách bằng tab
    const singleSeg = `(?:[<>≤≥]=?\\s*)?[0-9]+(?:[.,][0-9]+)*(?:\\s*(?:${UNIT_TOKEN_PATTERN}))?${PAREN_NOTE_PATTERN}(?:\\s*(?:${UNIT_TOKEN_PATTERN}))?`;
    const chainRe = new RegExp(
      `^(${singleSeg})(?:\\s*(?:=>|->|>>|>|→)\\s*${singleSeg})*`,
      'i'
    );
    const match = snippet.match(chainRe);
    if (!match) return { items: [], consumedLength: 0 };

    const chainStr = match[0];
    // Tìm đơn vị ở cuối chuỗi (trước hoặc sau ngoặc) hoặc sau tab khoảng tham chiếu (VD "2.5\t0.2-1.2\tmg/dL")
    const afterChain = snippet.slice(chainStr.length);
    const tabUnitMatch = afterChain.match(/^\s*\t[^\t\n]{1,24}\t\s*([^\t\n]{1,18})/);
    const tabUnit = (tabUnitMatch && UNIT_ONLY_RE.test(tabUnitMatch[1].trim())) ? tabUnitMatch[1].trim() : '';

    const tailUnitAfterParen = chainStr.match(new RegExp(`(${UNIT_TOKEN_PATTERN})\\s*$`, 'i'));
    const chainWithoutTailParen = chainStr.replace(/\s*\([^)]{1,24}\)\s*$/, '');
    const tailUnitBeforeParen = chainWithoutTailParen.match(new RegExp(`(${UNIT_TOKEN_PATTERN})\\s*$`, 'i'));
    const sharedUnit = (tailUnitAfterParen ? tailUnitAfterParen[1] : '') || (tailUnitBeforeParen ? tailUnitBeforeParen[1] : '') || tabUnit || labelUnit;

    const segments = chainStr.split(ARROW_SPLIT_RE);
    for (const seg of segments) {
      const trimmedSeg = seg.trim();
      const postParenUnitM = trimmedSeg.match(new RegExp(`\\)\\s*(${UNIT_TOKEN_PATTERN})\\s*$`, 'i'));
      const cleanSeg = trimmedSeg.replace(/\s*\([^)]{1,24}\)\s*(?:[a-zA-Z0-9/%µμ^]+)?$/, '').trim();
      const m = cleanSeg.match(new RegExp(`^(?:[<>≤≥]=?\\s*)?([0-9]+(?:[.,][0-9]+)*)(?:\\s*(${UNIT_TOKEN_PATTERN}))?`, 'i'));
      if (!m) continue;
      const unitForVal = m[2] || (postParenUnitM ? postParenUnitM[1] : '') || sharedUnit;
      // Tránh nhận nhầm số bạch cầu trung tính tuyệt đối (G/L, K/uL) thành % NEU
      if (key === 'neu' && /g\/l|k\/|10\^?9|\/mm3/i.test(unitForVal)) continue;
      const rawVal = parseRawNumber(m[1], key, unitForVal);
      const norm = normalizeLabValue(key, rawVal, unitForVal, matchedAlias);
      if (norm) results.push(norm);
    }
    return { items: results, consumedLength: chainStr.length };
  }

  function parseCompositeSeriesFromSnippet(snippet, keys, matchedAlias = '', labelUnit = '') {
    if (!snippet || !keys || keys.length < 2) return null;
    const count = keys.length;
    const itemPart = `[0-9]+(?:[.,][0-9]+)*(?:\\s*(?:%|k\\/[uµμ]l|g\\/l|u\\/l))?`;
    const tupleRegexPart = Array(count).fill(itemPart).join('\\s*\\/\\s*');
    const singleTupleSeg = `(?:${tupleRegexPart})(?:\\s*(?:${UNIT_TOKEN_PATTERN}))?${PAREN_NOTE_PATTERN}(?:\\s*(?:${UNIT_TOKEN_PATTERN}))?`;
    const chainRe = new RegExp(
      `^(${singleTupleSeg})(?:\\s*(?:=>|->|>>|>|→)\\s*${singleTupleSeg})*`,
      'i'
    );
    const match = snippet.match(chainRe);
    if (!match) return null;

    const chainStr = match[0];
    const tailUnitAfterParen = chainStr.match(new RegExp(`(${UNIT_TOKEN_PATTERN})\\s*$`, 'i'));
    const chainWithoutTailParen = chainStr.replace(/\s*\([^)]{1,24}\)\s*$/, '');
    const tailUnitBeforeParen = chainWithoutTailParen.match(new RegExp(`(${UNIT_TOKEN_PATTERN})\\s*$`, 'i'));
    const sharedUnit = (tailUnitAfterParen ? tailUnitAfterParen[1] : '') || (tailUnitBeforeParen ? tailUnitBeforeParen[1] : '') || labelUnit;
    const segments = chainStr.split(ARROW_SPLIT_RE);

    const out = {};
    keys.forEach(k => { out[k] = []; });

    for (const seg of segments) {
      const trimmedSeg = seg.trim();
      const postParenUnitM = trimmedSeg.match(new RegExp(`\\)\\s*(${UNIT_TOKEN_PATTERN})\\s*$`, 'i'));
      const cleanSeg = trimmedSeg.replace(/\s*\([^)]{1,24}\)\s*(?:[a-zA-Z0-9/%µμ^]+)?$/, '').trim();
      const m = cleanSeg.match(new RegExp(`^(${tupleRegexPart})(?:\\s*(${UNIT_TOKEN_PATTERN}))?`, 'i'));
      if (!m) continue;
      const parts = m[1].split(/\s*\/\s*/);
      const unitForVal = m[2] || (postParenUnitM ? postParenUnitM[1] : '') || sharedUnit;
      parts.forEach((pStr, idx) => {
        const k = keys[idx];
        const pm = pStr.trim().match(/^([0-9]+(?:[.,][0-9]+)*)(?:\s*(.*))?$/);
        if (!pm) return;
        const itemUnit = (pm[2] && pm[2].trim()) || unitForVal;
        const rawVal = parseRawNumber(pm[1], k, itemUnit);
        const norm = normalizeLabValue(k, rawVal, itemUnit, matchedAlias);
        if (norm) out[k].push(norm);
      });
    }

    const hasAny = keys.some(k => out[k].length > 0);
    return hasAny ? { data: out, consumedLength: chainStr.length } : null;
  }

  function extractClsSeries(clsText, options = {}) {
    const plain = stripHtmlPreserveNumbers(clsText || '').normalize('NFC');
    const series = {};
    const meta = {}; // key -> { vals: [], rawVals: [], isMgDl: false }

    const pushNorm = (key, normObj) => {
      if (!normObj) return;
      if (!meta[key]) meta[key] = { vals: [], rawVals: [], isMgDl: false };
      meta[key].vals.push(normObj.val);
      meta[key].rawVals.push(normObj.rawVal);
      if (normObj.isMgDl) meta[key].isMgDl = true;
    };

    if (plain.trim()) {
      const lines = plain.split('\n');

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || /^[-–—]{3,}$/.test(line)) continue;

        // Bỏ qua dòng xét nghiệm nước tiểu / dịch não tủy / kết quả tính toán niệu để không ghi đè chỉ số máu
        const foldedLine = foldVietnamese(line);
        if (/^(?:[-•*+]\s*)?(?:tptnt|nuoc tieu|tong phan tich nuoc tieu|dich nao tuy|dnt|fena\b|feure\b|feurea\b|ttkg\b|urine\s+k|urine\s+anion|uag\b|danh gia kali nieu)/i.test(foldedLine)) {
          continue;
        }

        // Dùng scanner toàn dòng để bắt CẢ dạng "Label: val" lẫn dạng nhiều chỉ số trên 1 dòng ("CTM: BC 14.5k, Tiểu cầu 65k, Hct 44%, AST/ALT 85/92")
        combinedInlineRegex.lastIndex = 0;
        let m;
        let lastConsumedEnd = -1;

        while ((m = combinedInlineRegex.exec(foldedLine)) !== null) {
          const fullMatchStart = m.index;
          const aliasText = m[1];
          const aliasStart = foldedLine.indexOf(aliasText, fullMatchStart);
          const aliasEnd = aliasStart + aliasText.length;

          // Không quét đè lên vùng giá trị vừa tiêu thụ
          if (aliasStart < lastConsumedEnd) continue;

          // Chống nhận nhầm chỉ số nước tiểu dạng U_Na, U_K, U_Cl, U_Cr, U_Ure, U-Na...
          const beforeAliasFolded = foldedLine.slice(Math.max(0, aliasStart - 6), aliasStart);
          if (/(?:^|[^a-z0-9])u[_-]$/.test(beforeAliasFolded)) continue;

          // Chống nhận nhầm từ tiếng Việt có dấu bị bỏ dấu trùng mã XN ("bùn"->bun, "nếu"->neu, "lắc"->lac)
          const origAliasSlice = line.slice(aliasStart, aliasEnd).toLowerCase();
          if (['bùn', 'nếu', 'lắc', 'lạc'].includes(origAliasSlice)) continue;

          // Chống nhận nhầm chỉ số nước tiểu / dịch màng bụng / dịch não tủy kiểu "Na niệu: 105", "K nước tiểu: 8.5", "Cre niệu: 12"
          const afterAliasFolded = foldedLine.slice(aliasEnd);
          if (/^\s+(?:nieu|nuoc\s+tieu|urine|dich\s+nao\s+tuy|dnt|dich\s+mang\s+(?:bung|phoi)|dmb|dmp)\b/.test(afterAliasFolded)) {
            continue;
          }

          // Kiểm tra ký tự trước alias (không phải chữ/số) và sau alias
          const afterAliasOrig = line.slice(aliasEnd);
          // Cho phép chú thích ngoặc ngắn ngay sau tên chỉ số: VD "Số lượng tiểu cầu (PLT): 65" hoặc "Bili TP (mg/dL): 2.5"
          const afterCleanedMatch = afterAliasOrig.match(/^(?:\s*\(([^)]{1,24})\))?(?:\s*\[[^\]]{1,18}\])?\s*(?:[:=]\s*|\s+)/);
          if (!afterCleanedMatch) continue;

          const parenContent = (afterCleanedMatch[1] || '').trim();
          const labelUnit = (parenContent && UNIT_ONLY_RE.test(parenContent)) ? parenContent : '';

          const hasExplicitSep = /[:=]/.test(afterCleanedMatch[0]);
          const snippetStart = aliasEnd + afterCleanedMatch[0].length;
          const snippet = line.slice(snippetStart);
          if (!snippet || !/^(?:[<>≤≥]=?\s*)?[0-9]/.test(snippet)) continue;

          // 1. Thử khớp Composite trước (VD: AST/ALT 85/92, Na/K/Cl 135/3.5/100, Ure / Cre 8.5 / 145)
          const normalizedCompAlias = aliasText.replace(/\s*\/\s*/g, '/').toLowerCase();
          const compEntry = sortedAllAliases.find(e => e.isComposite && e.alias === normalizedCompAlias);
          if (compEntry) {
            const compParsed = parseCompositeSeriesFromSnippet(snippet, compEntry.composite.keys, normalizedCompAlias, labelUnit);
            if (compParsed) {
              let maxLen = 0;
              for (const [ck, arr] of Object.entries(compParsed.data)) {
                arr.forEach(item => pushNorm(ck, item));
                if (arr.length > maxLen) maxLen = arr.length;
              }
              if (maxLen > 0) {
                lastConsumedEnd = snippetStart + Math.max(1, compParsed.consumedLength);
                continue;
              }
            }
          }

          // 2. Khớp đơn lẻ
          const key = aliasToKeyMap[aliasText.toLowerCase()];
          if (!key) continue;
          const def = CLS_DICTIONARY[key];

          // Chống nhận nhầm "TC: 2 lần" (tiêu chảy / triệu chứng) hoặc "PT: 12h" (phẫu thuật lúc 12h)
          if (key === 'plt' && aliasText.toLowerCase() === 'tc' && /^[0-9]+\s*(?:lần|lan)\b/i.test(snippet)) continue;
          if (key === 'pt' && aliasText.toLowerCase() === 'pt' && /^[0-9]{1,2}\s*(?:h|g|giờ|gio)\b/i.test(snippet)) continue;

          // Chống nhận nhầm với từ ngắn 1-2 chữ (VD "ca 1" = ca bệnh 1, "k 2" không có dấu : hoặc thập phân/đơn vị)
          if (def?.strictShort && aliasText.length <= 2 && !/[+-]/.test(aliasText) && !hasExplicitSep) {
            // Yêu cầu có số thập phân (VD "K 3.5", "Ca 2.15") hoặc đơn vị rõ ràng (VD "PT 75%")
            if (!/^[0-9]+[.,][0-9]+|^[0-9]+\s*(?:%|mmol|mg\/dl|meq|s(?![a-zA-ZÀ-ỹ0-9]))/i.test(snippet)) {
              continue;
            }
          }

          // Chống nhận nhầm "NaCl 0.9%" (nếu alias là "na" nhưng ngay sau là "cl")
          if (key === 'na' && /^cl/i.test(line.slice(aliasEnd))) continue;

          const parsedRes = parseSingleSeriesFromSnippet(snippet, key, aliasText, labelUnit);
          if (parsedRes.items.length > 0) {
            parsedRes.items.forEach(item => pushNorm(key, item));
            lastConsumedEnd = snippetStart + Math.max(1, parsedRes.consumedLength);
          }
        }
      }
    }

    // Tích hợp dengue_trends nếu truyền vào (và CLS text có ít mốc hơn)
    if (Array.isArray(options.dengueTrends) && options.dengueTrends.length > 0) {
      const dtHct = options.dengueTrends.map(t => parseFloat(t?.hct)).filter(v => Number.isFinite(v) && v >= 10 && v <= 80);
      const dtTc = options.dengueTrends.map(t => parseFloat(t?.tc)).filter(v => Number.isFinite(v) && v >= 1 && v <= 2000);
      if (dtHct.length > (meta.hct?.vals?.length || 0)) {
        meta.hct = { vals: dtHct, rawVals: dtHct, isMgDl: false };
      }
      if (dtTc.length > (meta.plt?.vals?.length || 0)) {
        meta.plt = { vals: dtTc, rawVals: dtTc, isMgDl: false };
      }
    }

    // Tự động tính P/F nếu có cả PaO2 và FiO2 mà chưa ghi P/F tường minh
    if (!meta.pf && meta.pao2?.vals?.length && meta.fio2?.vals?.length) {
      const pao2 = meta.pao2.vals[meta.pao2.vals.length - 1];
      const fio2 = meta.fio2.vals[meta.fio2.vals.length - 1];
      if (fio2 >= 21) {
        const pfVal = Math.round(pao2 / (fio2 / 100));
        meta.pf = { vals: [pfVal], rawVals: [pfVal], isMgDl: false, derived: true };
      }
    }

    // Xây dựng đối tượng series tương thích ngược 100% với patient_service.js & clinical_hub.js
    const recognized = [];
    for (const [key, data] of Object.entries(meta)) {
      if (!data.vals || data.vals.length === 0) continue;
      const def = CLS_DICTIONARY[key];

      if (key === 'bili_tp') {
        // Giữ tương thích ngược `series.bili = { vals, isMgDl }` (đã chuẩn hóa µmol/L nên isMgDl = false)
        series.bili = { vals: [...data.vals], rawVals: [...data.rawVals], isMgDl: false, sourceWasMgDl: data.isMgDl };
        series.bili_tp = [...data.vals];
      } else if (key === 'cre') {
        series.cre = { vals: [...data.vals], rawVals: [...data.rawVals], isMgDl: false, sourceWasMgDl: data.isMgDl };
      } else {
        series[key] = [...data.vals];
      }

      if (def) {
        recognized.push({
          key,
          code: def.code,
          viName: def.viName,
          group: def.group,
          unit: def.unit,
          values: [...data.vals],
          latest: data.vals[data.vals.length - 1],
          derived: !!data.derived
        });
      }
    }

    series._recognized = recognized;
    return series;
  }

  // ============================================================================
  // 6. TRÍCH XUẤT SINH HIỆU & LÂM SÀNG TỪ HỒ SƠ NGƯỜI BỆNH
  // ============================================================================
  function parseAgeNumber(ageStr) {
    if (!ageStr) return null;
    const paren = String(ageStr).match(/\((\d{1,3})\s*(?:t|tuổi|tuoi)?\)/i);
    if (paren) {
      const a = parseInt(paren[1], 10);
      if (a >= 0 && a <= 125) return a;
    }
    const year = String(ageStr).match(/\b(19\d{2}|20\d{2})\b/);
    if (year) {
      const a = new Date().getFullYear() - parseInt(year[1], 10);
      if (a >= 0 && a <= 125) return a;
    }
    const num = String(ageStr).match(/\b(\d{1,3})\b/);
    if (num) {
      const a = parseInt(num[1], 10);
      if (a >= 0 && a <= 125) return a;
    }
    return null;
  }

  function parseVitalsFromText(patient) {
    const ls = stripHtmlPreserveNumbers(patient?.kham_lam_sang || '');
    const s = stripHtmlPreserveNumbers(patient?.trieu_chung || '');
    const cls = stripHtmlPreserveNumbers(patient?.cls_hien_co || '');
    const orders = stripHtmlPreserveNumbers(patient?.y_lenh || '');
    const combined = `${ls}\n${s}`;
    const combinedAll = `${combined}\n${cls}`;
    const vitals = {};

    // Huyết áp (lấy mốc MỚI NHẤT trong ghi chú diễn tiến: HA: 110/70, BP: 90/60)
    for (const bpMatch of combined.matchAll(/(?:^|[^a-zA-ZÀ-ỹ])(?:ha|huyết\s*áp|huyet\s*ap|bp)\s*[:=]?\s*(\d{2,3})\s*\/\s*(\d{2,3})/gi)) {
      const sbp = parseInt(bpMatch[1], 10);
      const dbp = parseInt(bpMatch[2], 10);
      if (sbp >= 50 && sbp <= 260 && dbp >= 20 && dbp < sbp) {
        vitals.sbp = sbp;
        vitals.dbp = dbp;
      }
    }

    // Mạch / Nhịp tim (M: 80 lần/phút, M 80 l/p, Mạch 108, HR 112) — lấy mốc mới nhất
    for (const hrMatch of combined.matchAll(/(?:^|[^a-zA-ZÀ-ỹ])(?:mạch|mach|nhịp\s*tim|nhip\s*tim|hr)\s*[:=]?\s*(\d{2,3})\b|(?:^|[^a-zA-ZÀ-ỹ])m\s*[:=]\s*(\d{2,3})\b|(?:^|[^a-zA-ZÀ-ỹ])m\s+(\d{2,3})\s*(?:l\/p|l\/ph|lần|lan|ck\/p|bpm)/gi)) {
      const hr = parseInt(hrMatch[1] || hrMatch[2] || hrMatch[3], 10);
      if (hr >= 30 && hr <= 240) vitals.hr = hr;
    }

    // Nhịp thở (NT: 18 lần/phút, Nhịp thở 26 l/p, RR: 22) — tránh nhận nhầm "NT: 35 ml/h" (nước tiểu) hoặc "sốt NT 6" (ngày thứ)
    for (const rrMatch of combined.matchAll(/(?:^|[^a-zA-ZÀ-ỹ])(nt|nhịp\s*thở|nhip\s*tho|ts\s*thở|rr)\s*[:=]?\s*(\d{1,2})\b(?:\s*([a-zA-ZÀ-ỹ\/]+))?/gi)) {
      const lbl = (rrMatch[1] || '').toLowerCase();
      const tailUnit = (rrMatch[3] || '').toLowerCase();
      const prevCtx = combined.slice(Math.max(0, rrMatch.index - 12), rrMatch.index).toLowerCase();
      if (lbl === 'nt' && (/^(?:ml|lít|lit|cc|ngày|ngay)\b/.test(tailUnit) || /(?:sốt|sot|bệnh|benh|nước\s*tiểu|nuoc\s*tieu)\s*$/.test(prevCtx))) {
        continue;
      }
      const rr = parseInt(rrMatch[2], 10);
      if (rr >= 6 && rr <= 60) vitals.rr = rr;
    }

    // Nhiệt độ (+ T: 37 độ C, T°: 38.8°C, Nhiệt độ 38.5, Temp 39, sốt 39.5°C) — lấy mốc mới nhất
    for (const tempMatch of combined.matchAll(/(?:^|[^a-zA-ZÀ-ỹ])(?:t\s*[°º]|nhiệt\s*độ|nhiet\s*do|nhiệt|nhiet|temp|t\s*[:=])\s*[:=]?\s*(3[4-9]|4[0-2])(?:[.,](\d))?(?:\s*(?:[°º]\s*c?|độ\s*c?))?|(?:sốt(?:\s*cao)?)\s*(3[7-9]|4[0-2])(?:[.,](\d))?\s*(?:[°º]\s*c?|độ)/gi)) {
      const intPart = tempMatch[1] || tempMatch[3];
      const decPart = tempMatch[2] || tempMatch[4] || '0';
      const tVal = parseFloat(`${intPart}.${decPart}`);
      if (tVal >= 34.0 && tVal <= 42.5) vitals.temp = tVal;
    }

    // SpO2 (SpO2: 98%/KT, SpO2 95% khí trời, SpO2 94%/O2 3 l/p) — lấy mốc mới nhất
    for (const spo2Match of combinedAll.matchAll(/\bspo2\s*[:=]?\s*(\d{2,3})\s*%?/gi)) {
      const spo2 = parseInt(spo2Match[1], 10);
      if (spo2 >= 50 && spo2 <= 100) vitals.spo2 = spo2;
    }

    // Kiểm tra Khí trời (/KT, khí trời) vs Hỗ trợ Oxy (có chống phủ định "không thở oxy", "ngưng oxy" & ưu tiên mốc sau cùng)
    const oxySource = `${combined}\n${orders}`;
    const hasNegatedOxy = /(?:không|khong|chưa|chua|ngưng|ngung|cai)\s*(?:cần\s*)?(?:thở\s*)?(?:oxy|o2)\b/i.test(oxySource);
    const roomAirMatches = [...ls.matchAll(/spo2[^\n]{0,18}(?:\/\s*kt\b|khí\s*trời|khi\s*troi|room\s*air)|\bthở\s*khí\s*trời\b/gi)];
    const oxyMatches = [...oxySource.matchAll(/(?:thở\s*oxy|oxy\s*kính|oxy\s*canula|cannula|oxy\s*mask|mask\s*túi|hfnc|thở\s*máy|đặt\s*nkq|nội\s*khí\s*quản|\/\s*o2\b|oxy\s*\d+\s*l)/gi)]
      .filter(m => !/(?:không|khong|chưa|chua|ngưng|ngung|cai)\s*(?:cần\s*)?$/i.test(oxySource.slice(Math.max(0, m.index - 20), m.index)));
    const lastRoomAirIdx = roomAirMatches.length ? roomAirMatches[roomAirMatches.length - 1].index : -1;
    const lastOxyIdx = oxyMatches.length ? oxyMatches[oxyMatches.length - 1].index : -1;

    if (lastOxyIdx > lastRoomAirIdx && !hasNegatedOxy) {
      vitals.onOxygen = true;
      const o2FlowMatches = [...oxySource.matchAll(/(?:oxy|o2|cannula|canula|mask)[^\n]{0,16}?(\d+(?:[.,]\d)?)\s*(?:l\/p|l\/ph|lít\/phút|lit\/phut|l(?![a-zA-ZÀ-ỹ]))/gi)];
      if (o2FlowMatches.length) {
        const flow = parseFloat(o2FlowMatches[o2FlowMatches.length - 1][1].replace(',', '.'));
        if (flow > 0 && flow <= 60) vitals.o2Flow = flow;
      }
    } else if (lastRoomAirIdx >= 0 || hasNegatedOxy) {
      vitals.onOxygen = false;
    }

    // Glasgow (GCS: 13, GCS: 10T, Glasgow (GCS) = 12/15) — lấy mốc mới nhất
    for (const gcsMatch of combined.matchAll(/\b(?:glasgow\s*\(\s*gcs\s*\)|gcs|glasgow)\s*[:=]?\s*(\d{1,2})\s*(?:t\b|\/\s*15\b|\b)/gi)) {
      const gcs = parseInt(gcsMatch[1], 10);
      if (gcs >= 3 && gcs <= 15) vitals.gcs = gcs;
    }

    // Rối loạn tri giác & AVPU (có kiểm tra phủ định: "không lơ mơ", "không hôn mê", "không vật vã", "không RL tri giác")
    const hasPositiveMentalMatch = (re) => {
      for (const m of combined.matchAll(re)) {
        const prefix = combined.slice(Math.max(0, m.index - 24), m.index + 1).toLowerCase();
        if (/(?:không|khong|chưa|chua|hết|het|giảm|giam|k\s*$|-\s*$)\s*(?:còn\s*|có\s*|dấu\s*)?$/i.test(prefix.trim())) {
          continue;
        }
        return true;
      }
      return false;
    };
    const isComa = hasPositiveMentalMatch(/(?:^|[\s,;:.(\[-])(hôn\s*mê|hon\s*me)(?=$|[\s,;:.\/)\]-])/gi);
    const isConfused = hasPositiveMentalMatch(/(?:^|[\s,;:.(\[-])(lơ\s*mơ|lo\s*mo|lú\s*lẫn|lu\s*lan|vật\s*vã|li\s*bì|bứt\s*rứt|rối\s*loạn\s*tri\s*giác|tri\s*giác\s*giảm)(?=$|[\s,;:.\/)\]-])/gi);

    if (isComa || (vitals.gcs && vitals.gcs <= 8)) {
      vitals.alteredMental = true;
      vitals.avpu = 'U';
    } else if ((vitals.gcs && vitals.gcs < 15) || isConfused) {
      vitals.alteredMental = true;
      vitals.avpu = 'C';
    } else if (/(?:^|[\s,;:.(\[-])(tỉnh|tinh|tiếp\s*xúc\s*tốt)(?=$|[\s,;:.\/)\]-])/i.test(combined)) {
      vitals.alteredMental = false;
      vitals.avpu = 'A';
    }

    // Cân nặng & Chiều cao (CN: 60kg, cân nặng 58, nặng 58 kg — đòi hỏi 'kg' sau "nặng" và 'cm' sau "cao" để tránh "sốt nặng 39.5°C" / "HA cao 180/100")
    const weightMatch = combined.match(/(?:^|[^a-zA-ZÀ-ỹ])(?:(?:cn|cân\s*nặng|can\s*nang)\s*[:=]?\s*(\d{2,3}(?:[.,]\d)?)\s*(?:kg)?|nặng\s*[:=]?\s*(\d{2,3}(?:[.,]\d)?)\s*kg)/i);
    if (weightMatch) {
      const w = parseFloat((weightMatch[1] || weightMatch[2]).replace(',', '.'));
      if (w >= 10 && w <= 250) vitals.weight = w;
    }
    const heightMatch = combined.match(/(?:^|[^a-zA-ZÀ-ỹ])(?:(?:cc|chiều\s*cao|chieu\s*cao)\s*[:=]?\s*(\d{3})\s*(?:cm)?|cao\s*[:=]?\s*(\d{3})\s*cm)/i);
    if (heightMatch) {
      const h = parseInt(heightMatch[1] || heightMatch[2], 10);
      if (h >= 100 && h <= 220) vitals.height = h;
    }

    // Vận mạch trong y lệnh
    if (/\b(noradrenalin|norepinephrine|dopamin|dobutamin|adrenalin|epinephrine|vasopressin)\b/i.test(orders)) {
      vitals.hasVasopressor = true;
    }

    return vitals;
  }

  function extractVitals(patient) {
    const vitals = parseVitalsFromText(patient);

    // Hợp nhất sinh hiệu có cấu trúc (lưu trong patient.vitals hoặc patient.clinical_dates.vitals)
    const structured = (patient?.vitals && typeof patient.vitals === 'object')
      ? patient.vitals
      : ((patient?.clinical_dates?.vitals && typeof patient.clinical_dates.vitals === 'object')
        ? patient.clinical_dates.vitals
        : null);

    if (structured) {
      const numOrNull = (val, min, max) => {
        if (val === null || val === undefined || val === '') return null;
        const n = Number(String(val).replace(',', '.'));
        return Number.isFinite(n) && n >= min && n <= max ? n : null;
      };
      const hr = numOrNull(structured.hr, 30, 240);
      const sbp = numOrNull(structured.sbp, 50, 260);
      const dbp = numOrNull(structured.dbp, 20, 200);
      const rr = numOrNull(structured.rr, 6, 60);
      const temp = numOrNull(structured.temp, 34, 42.5);
      const spo2 = numOrNull(structured.spo2, 50, 100);
      const gcs = numOrNull(structured.gcs, 3, 15);
      const weight = numOrNull(structured.weight, 2, 300);
      const height = numOrNull(structured.height, 100, 220);
      const o2Flow = numOrNull(structured.o2Flow, 0.5, 60);

      if (hr !== null) vitals.hr = Math.round(hr);
      if (sbp !== null && dbp !== null && dbp < sbp) {
        vitals.sbp = Math.round(sbp);
        vitals.dbp = Math.round(dbp);
      } else if (sbp !== null && vitals.sbp === undefined) {
        vitals.sbp = Math.round(sbp);
      }
      if (rr !== null) vitals.rr = Math.round(rr);
      if (temp !== null) vitals.temp = Math.round(temp * 10) / 10;
      if (spo2 !== null) vitals.spo2 = Math.round(spo2);
      if (typeof structured.onOxygen === 'boolean') {
        vitals.onOxygen = structured.onOxygen;
      }
      if (vitals.onOxygen && o2Flow !== null) {
        vitals.o2Flow = o2Flow;
      }
      if (gcs !== null) vitals.gcs = Math.round(gcs);
      if (structured.avpu && ['A', 'C', 'V', 'P', 'U'].includes(String(structured.avpu).toUpperCase())) {
        const avpu = String(structured.avpu).toUpperCase();
        vitals.avpu = avpu;
        vitals.alteredMental = avpu !== 'A' || (vitals.gcs !== undefined && vitals.gcs < 15);
      } else if (vitals.gcs !== undefined) {
        vitals.alteredMental = vitals.gcs < 15;
      }
      if (weight !== null) vitals.weight = weight;
      if (height !== null) vitals.height = Math.round(height);
    }

    // Ưu tiên cân nặng (CN) từ cột Hành Chính (patient.can_nang / clinical_dates.can_nang)
    const rawAdminWeight = patient?.can_nang !== undefined
      ? patient.can_nang
      : patient?.clinical_dates?.can_nang;
    if (rawAdminWeight !== null && rawAdminWeight !== undefined && rawAdminWeight !== '') {
      const aw = Number(String(rawAdminWeight).replace(',', '.'));
      if (Number.isFinite(aw) && aw >= 2 && aw <= 300) {
        vitals.weight = Math.round(aw * 10) / 10;
      }
    }

    // Tính các chỉ số dẫn xuất từ sinh hiệu
    if (vitals.sbp !== undefined && vitals.dbp !== undefined && vitals.dbp < vitals.sbp) {
      vitals.map = Math.round((vitals.sbp + 2 * vitals.dbp) / 3);
      vitals.pp = vitals.sbp - vitals.dbp;
    }
    if (vitals.hr !== undefined && vitals.sbp !== undefined && vitals.sbp > 0) {
      vitals.si = Math.round((vitals.hr / vitals.sbp) * 100) / 100;
    }
    if (vitals.hr !== undefined && vitals.map !== undefined && vitals.map > 0) {
      vitals.msi = Math.round((vitals.hr / vitals.map) * 100) / 100;
    }
    if (vitals.weight !== undefined && vitals.height !== undefined && vitals.height > 0) {
      const hM = vitals.height / 100;
      vitals.bmi = Math.round((vitals.weight / (hM * hM)) * 10) / 10;
    }

    return vitals;
  }

  // ============================================================================
  // 7. TỰ ĐỘNG TÍNH TOÁN CHỈ SỐ & THANG ĐIỂM LÂM SÀNG
  // ============================================================================
  function computeSofaBreakdown(series, vitals) {
    let total = 0;
    let measured = 0;
    const details = [];
    const organs = {
      resp: { score: 0, measured: false, source: '' },
      coag: { score: 0, measured: false, source: '' },
      liver: { score: 0, measured: false, source: '' },
      cv: { score: 0, measured: false, source: '' },
      cns: { score: 0, measured: false, source: '' },
      renal: { score: 0, measured: false, source: '' }
    };

    // 1. Hô hấp (PaO2/FiO2 hoặc SpO2 ước lượng)
    if (series.pf?.length) {
      const pf = series.pf[series.pf.length - 1];
      const pts = pf < 100 ? 4 : pf < 200 ? 3 : pf < 300 ? 2 : pf < 400 ? 1 : 0;
      organs.resp = { score: pts, measured: true, source: `P/F ${pf} mmHg` };
      measured++;
      total += pts;
      if (pts > 0) details.push(`HH:${pts}`);
    } else if (vitals.spo2 !== undefined && vitals.spo2 < 94) {
      const pts = vitals.spo2 < 90 ? 2 : 1;
      organs.resp = { score: pts, measured: true, source: `SpO2 ${vitals.spo2}%` };
      measured++;
      total += pts;
      details.push(`HH:${pts}`);
    }

    // 2. Đông máu (Tiểu cầu PLT)
    if (series.plt?.length) {
      const plt = series.plt[series.plt.length - 1];
      const pts = plt < 20 ? 4 : plt < 50 ? 3 : plt < 100 ? 2 : plt < 150 ? 1 : 0;
      organs.coag = { score: pts, measured: true, source: `PLT ${plt} K/uL` };
      measured++;
      total += pts;
      if (pts > 0) details.push(`TC:${pts}`);
    }

    // 3. Gan (Bilirubin toàn phần µmol/L)
    if (series.bili?.vals?.length) {
      const b = series.bili.vals[series.bili.vals.length - 1];
      const pts = b >= 204 ? 4 : b >= 102 ? 3 : b >= 33 ? 2 : b >= 20 ? 1 : 0;
      organs.liver = { score: pts, measured: true, source: `Bili TP ${b} µmol/L` };
      measured++;
      total += pts;
      if (pts > 0) details.push(`Gan:${pts}`);
    }

    // 4. Tim mạch (MAP / Vận mạch)
    if (vitals.hasVasopressor) {
      organs.cv = { score: 3, measured: true, source: 'Đang dùng vận mạch' };
      measured++;
      total += 3;
      details.push('TM:3');
    } else if (vitals.map !== undefined) {
      const pts = vitals.map < 70 ? 1 : 0;
      organs.cv = { score: pts, measured: true, source: `MAP ${vitals.map} mmHg` };
      measured++;
      total += pts;
      if (pts > 0) details.push(`TM:${pts}`);
    }

    // 5. Thần kinh (GCS)
    if (vitals.gcs !== undefined) {
      const g = vitals.gcs;
      const pts = g < 6 ? 4 : g <= 9 ? 3 : g <= 12 ? 2 : g <= 14 ? 1 : 0;
      organs.cns = { score: pts, measured: true, source: `GCS ${g}` };
      measured++;
      total += pts;
      if (pts > 0) details.push(`TK:${pts}`);
    }

    // 6. Thận (Creatinin µmol/L)
    if (series.cre?.vals?.length) {
      const c = series.cre.vals[series.cre.vals.length - 1];
      const pts = c >= 440 ? 4 : c >= 300 ? 3 : c >= 171 ? 2 : c >= 110 ? 1 : 0;
      organs.renal = { score: pts, measured: true, source: `Cre ${c} µmol/L` };
      measured++;
      total += pts;
      if (pts > 0) details.push(`Thận:${pts}`);
    }

    return { total, measured, details, organs };
  }

  function computeNews2FromVitals(vitals) {
    let measured = 0;
    let total = 0;
    let hasSingle3 = false;
    const selections = { rr: 'rr0', spo2Scale: 1, spo2: 's0', o2: 'o0', sbp: 'bp0', hr: 'hr0', avpu: 'a0', temp: 't0' };
    const sources = [];

    const addPts = (pts) => {
      total += pts;
      if (pts >= 3) hasSingle3 = true;
    };

    if (vitals.rr !== undefined) {
      measured++;
      sources.push(`NT ${vitals.rr}`);
      if (vitals.rr <= 8) { selections.rr = 'rr3l'; addPts(3); }
      else if (vitals.rr <= 11) { selections.rr = 'rr1'; addPts(1); }
      else if (vitals.rr <= 20) { selections.rr = 'rr0'; }
      else if (vitals.rr <= 24) { selections.rr = 'rr2'; addPts(2); }
      else { selections.rr = 'rr3h'; addPts(3); }
    }

    if (vitals.spo2 !== undefined) {
      measured++;
      sources.push(`SpO2 ${vitals.spo2}%`);
      if (vitals.spo2 <= 91) { selections.spo2 = 's3'; addPts(3); }
      else if (vitals.spo2 <= 93) { selections.spo2 = 's2'; addPts(2); }
      else if (vitals.spo2 <= 95) { selections.spo2 = 's1'; addPts(1); }
      else { selections.spo2 = 's0'; }
    }

    if (vitals.onOxygen) {
      measured++;
      sources.push('Thở O2');
      selections.o2 = 'o2';
      addPts(2);
    }

    if (vitals.sbp !== undefined) {
      measured++;
      sources.push(`HATT ${vitals.sbp}`);
      if (vitals.sbp <= 90) { selections.sbp = 'bp3l'; addPts(3); }
      else if (vitals.sbp <= 100) { selections.sbp = 'bp2'; addPts(2); }
      else if (vitals.sbp <= 110) { selections.sbp = 'bp1'; addPts(1); }
      else if (vitals.sbp <= 219) { selections.sbp = 'bp0'; }
      else { selections.sbp = 'bp3h'; addPts(3); }
    }

    if (vitals.hr !== undefined) {
      measured++;
      sources.push(`Mạch ${vitals.hr}`);
      if (vitals.hr <= 40) { selections.hr = 'hr3l'; addPts(3); }
      else if (vitals.hr <= 50) { selections.hr = 'hr1l'; addPts(1); }
      else if (vitals.hr <= 90) { selections.hr = 'hr0'; }
      else if (vitals.hr <= 110) { selections.hr = 'hr1h'; addPts(1); }
      else if (vitals.hr <= 130) { selections.hr = 'hr2'; addPts(2); }
      else { selections.hr = 'hr3h'; addPts(3); }
    }

    if (vitals.alteredMental !== undefined) {
      measured++;
      if (vitals.alteredMental) {
        sources.push('RL tri giác');
        selections.avpu = 'a3';
        addPts(3);
      } else {
        selections.avpu = 'a0';
      }
    }

    if (vitals.temp !== undefined) {
      measured++;
      sources.push(`T° ${vitals.temp}°C`);
      if (vitals.temp <= 35.0) { selections.temp = 't3'; addPts(3); }
      else if (vitals.temp <= 36.0) { selections.temp = 't1l'; addPts(1); }
      else if (vitals.temp <= 38.0) { selections.temp = 't0'; }
      else if (vitals.temp <= 39.0) { selections.temp = 't1h'; addPts(1); }
      else { selections.temp = 't2'; addPts(2); }
    }

    return { total, measured, hasSingle3, selections, sources };
  }

  function getDengueDayNumber(patient) {
    if (!patient) return null;
    const onsetIso = String(patient.dengue_onset_date || patient.clinical_dates?.dengue_onset_date || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(onsetIso)) {
      let refIso = '';
      if (typeof window !== 'undefined' && window.patientController?.currentDate) {
        const rawRef = String(window.patientController.currentDate).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(rawRef)) refIso = rawRef;
      }
      if (!refIso) {
        const now = new Date();
        refIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      }
      const [y1, m1, d1] = onsetIso.split('-').map(Number);
      const [y2, m2, d2] = refIso.split('-').map(Number);
      const t1 = Date.UTC(y1, m1 - 1, d1);
      const t2 = Date.UTC(y2, m2 - 1, d2);
      const diff = Math.round((t2 - t1) / 86400000) + 1;
      if (Number.isFinite(diff) && diff >= 1) return diff;
    }

    const rawDiag = stripHtmlPreserveNumbers(patient.chan_doan || '');
    if (!rawDiag) return null;
    if (typeof window !== 'undefined' && window.DiagnosisEngine?.parseDiagnosis) {
      const parsed = window.DiagnosisEngine.parseDiagnosis(rawDiag);
      if (parsed?.dengueEntry?.dengue?.dayNum >= 1) {
        return parsed.dengueEntry.dengue.dayNum;
      }
    }
    const diagFolded = foldVietnamese(rawDiag);
    if (/sot xuat huyet|dengue|\bsxhd?\b/.test(diagFolded)) {
      const m = rawDiag.match(/(?:(?:đ[aầ]u|gi[uữ]a|cu[oố]i)\s+)?\b(?:N|ng[aà]y)\s*(\d{1,2})\b/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n >= 1 && n <= 30) return n;
      }
    }
    return null;
  }

  function computeMetrics(patient) {
    if (!patient) return [];
    const series = extractClsSeries(patient.cls_hien_co || '', {
      dengueTrends: Array.isArray(patient.dengue_trends) ? patient.dengue_trends : []
    });
    const vitals = extractVitals(patient);
    const age = parseAgeNumber(patient.nam_sinh_tuoi || '');
    const diagFolded = foldVietnamese(patient.chan_doan || '');
    const metrics = [];

    // 0. DDIS (Dengue Dual Infection Score — See et al., 2013) cho SXH Dengue từ N5 trở đi
    const isDengueDiag = Boolean(patient.dengue_onset_date || patient.clinical_dates?.dengue_onset_date) ||
      /sot xuat huyet|dengue|\bsxhd?\b/.test(diagFolded);
    const dengueDayNum = isDengueDiag ? getDengueDayNumber(patient) : null;
    if (isDengueDiag && dengueDayNum !== null && dengueDayNum >= 5) {
      const dHr = vitals.hr;
      const dWbc = series.wbc?.length ? series.wbc[series.wbc.length - 1] : undefined;
      const dHct = series.hct?.length ? series.hct[series.hct.length - 1] : undefined;
      const dNa = series.na?.length ? series.na[series.na.length - 1] : undefined;
      const dUre = series.ure?.length ? series.ure[series.ure.length - 1] : undefined;

      let measured = 0;
      let ddisScore = 0;
      const hits = [];
      const missing = [];

      if (dHr !== undefined) { measured++; if (dHr >= 90) { ddisScore++; hits.push(`Mạch ${dHr}`); } } else missing.push('Mạch');
      if (dWbc !== undefined) { measured++; if (dWbc >= 6) { ddisScore++; hits.push(`WBC ${dWbc}`); } } else missing.push('WBC');
      if (dHct !== undefined) { measured++; if (dHct < 40) { ddisScore++; hits.push(`Hct ${dHct}%`); } } else missing.push('Hct');
      if (dNa !== undefined) { measured++; if (dNa < 135) { ddisScore++; hits.push(`Na ${dNa}`); } } else missing.push('Na');
      if (dUre !== undefined) { measured++; if (dUre >= 5) { ddisScore++; hits.push(`Ure ${dUre}`); } } else missing.push('Ure');

      if (measured >= 3) {
        const level = ddisScore >= 4 ? 'danger' : (ddisScore === 3 ? 'warn' : 'ok');
        const partialMark = measured < 5 ? '*' : '';
        const riskText = ddisScore >= 4
          ? 'Nguy cơ cao đồng nhiễm vi khuẩn (Sp ~94–95%)'
          : (ddisScore === 3
            ? 'Lưu ý đồng nhiễm vi khuẩn (Sn 61%, Sp 83%)'
            : 'Nguy cơ đồng nhiễm vi khuẩn thấp');
        metrics.push({
          key: 'ddis',
          toolId: 'tool_ddis',
          short: `DDIS ${ddisScore}/5${partialMark}`,
          note: `DDIS ${ddisScore}/5${partialMark} (N${dengueDayNum}${hits.length ? `: ${hits.join(', ')}` : ''})`,
          level,
          tooltip: `Dengue Dual Infection Score (See et al.) — SXHD N${dengueDayNum}: ${ddisScore}/5 điểm (${measured}/5 thông số). ${riskText}.${hits.length ? ` Tiêu chí (+): ${hits.join(', ')}.` : ''}${missing.length ? ` Thiếu: ${missing.join(', ')}.` : ''}`
        });
      }
    }

    // 1. ΔHct (Cô đặc máu Dengue hoặc cảnh báo tụt Hct xuất huyết nội)
    if (series.hct && series.hct.length >= 2) {
      const first = series.hct[0];
      const prev = series.hct[series.hct.length - 2];
      const latest = series.hct[series.hct.length - 1];
      const minVal = Math.min(...series.hct);
      const maxVal = Math.max(...series.hct);
      const isDropping = latest < prev;
      const refVal = isDropping ? maxVal : minVal;
      if (refVal > 0) {
        const deltaPct = ((latest - refVal) / refVal) * 100;
        const deltaPrev = latest - prev;
        const sign = deltaPct >= 0 ? '+' : '';
        const prevSign = deltaPrev >= 0 ? '+' : '';
        const level = isDropping
          ? (deltaPct <= -15 ? 'danger' : (deltaPct <= -10 ? 'warn' : 'ok'))
          : (deltaPct >= 20 ? 'danger' : (deltaPct >= 10 ? 'warn' : 'ok'));
        metrics.push({
          key: 'delta_hct',
          toolId: 'tool_hct_concentrate',
          short: `ΔHct ${sign}${deltaPct.toFixed(1)}%`,
          note: `ΔHct ${sign}${deltaPct.toFixed(1)}% (${refVal}→${latest}%)`,
          level,
          tooltip: isDropping
            ? `Hct giảm từ đỉnh ${refVal}% → ${latest}% (${deltaPct.toFixed(1)}%, cảnh giác xuất huyết nếu kèm mạch nhanh/tụt HA; so với lần trước ${prevSign}${deltaPrev.toFixed(1)}%)`
            : `Cô đặc máu từ đáy ${refVal}% → ${latest}% (mốc đầu ${first}%, so với lần trước ${prevSign}${deltaPrev.toFixed(1)}%)`
        });
      }
    }

    // 2. ΔPLT (Xu hướng Tiểu cầu — giảm/hồi phục)
    if (series.plt && series.plt.length >= 2) {
      const first = series.plt[0];
      const prev = series.plt[series.plt.length - 2];
      const latest = series.plt[series.plt.length - 1];
      const maxVal = Math.max(...series.plt);
      const minVal = Math.min(...series.plt);
      // So với đỉnh nếu đang giảm, so với đáy nếu đang hồi phục tăng
      const isDropping = latest <= prev;
      const refVal = isDropping ? (maxVal > 0 ? maxVal : first) : (minVal > 0 ? minVal : prev);
      if (refVal > 0) {
        const deltaPct = ((latest - refVal) / refVal) * 100;
        const deltaAbs = Math.round((latest - prev) * 10) / 10;
        const sign = deltaPct >= 0 ? '+' : '';
        const absSign = deltaAbs >= 0 ? '+' : '';
        let level = 'ok';
        if (latest < 50 || deltaPct <= -50) level = 'danger';
        else if (latest < 100 || deltaPct <= -25) level = 'warn';
        else if (deltaPct > 0 && latest > prev) level = 'ok';

        metrics.push({
          key: 'delta_plt',
          toolId: 'tool_delta_plt',
          short: `ΔPLT ${sign}${deltaPct.toFixed(0)}%`,
          note: `ΔPLT ${sign}${deltaPct.toFixed(1)}% (${refVal}→${latest} K/uL)`,
          level,
          tooltip: `Tiểu cầu ${isDropping ? `từ đỉnh ${refVal}` : `từ đáy ${refVal}`} → ${latest} K/uL (${sign}${deltaPct.toFixed(1)}%, so với lần trước ${absSign}${deltaAbs} K/uL)`
        });
      }
    }

    // 3. qSOFA (0-3)
    const hasQsofaInput = vitals.sbp !== undefined || vitals.rr !== undefined || vitals.alteredMental !== undefined;
    if (hasQsofaInput) {
      let qScore = 0;
      const qParts = [];
      if (vitals.rr !== undefined && vitals.rr >= 22) { qScore++; qParts.push(`NT ${vitals.rr}`); }
      if (vitals.sbp !== undefined && vitals.sbp <= 100) { qScore++; qParts.push(`HATT ${vitals.sbp}`); }
      if (vitals.alteredMental === true) { qScore++; qParts.push(vitals.gcs ? `GCS ${vitals.gcs}` : 'RL tri giác'); }
      const level = qScore >= 2 ? 'danger' : (qScore === 1 ? 'warn' : 'ok');
      metrics.push({
        key: 'qsofa',
        toolId: 'tool_qsofa',
        short: `qSOFA ${qScore}/3`,
        note: `qSOFA ${qScore}/3${qParts.length ? ` (${qParts.join(', ')})` : ''}`,
        level,
        tooltip: qParts.length ? `qSOFA ${qScore}/3: ${qParts.join(', ')}` : 'qSOFA 0/3 (chưa có tiêu chí nguy cơ)'
      });
    }

    // 4. SOFA (6 cơ quan)
    const sofa = computeSofaBreakdown(series, vitals);
    if (sofa.measured > 0) {
      const level = sofa.total >= 2 ? 'danger' : (sofa.total === 1 ? 'warn' : 'ok');
      const detStr = sofa.details.length ? ` (${sofa.details.join(', ')})` : '';
      metrics.push({
        key: 'sofa',
        toolId: 'tool_sofa',
        short: `SOFA ${sofa.total}đ`,
        note: `SOFA ${sofa.total}đ${detStr}`,
        level,
        tooltip: `SOFA ước tính ${sofa.total}đ từ ${sofa.measured} cơ quan${detStr} — Nhấn để mở bảng chấm đủ 6 cơ quan`
      });
    }

    // 5. SIRS (0-4: T°, Mạch, Nhịp thở/PaCO2, WBC)
    const latestWbc = series.wbc?.length ? series.wbc[series.wbc.length - 1] : undefined;
    const latestPaco2 = series.paco2?.length ? series.paco2[series.paco2.length - 1] : undefined;
    const sirsMeasured = [
      vitals.temp !== undefined,
      vitals.hr !== undefined,
      vitals.rr !== undefined || latestPaco2 !== undefined,
      latestWbc !== undefined
    ].filter(Boolean).length;

    if (sirsMeasured >= 2 || (latestWbc !== undefined && (latestWbc > 12 || latestWbc < 4))) {
      let sirsScore = 0;
      const sirsParts = [];
      if (vitals.temp !== undefined && (vitals.temp > 38 || vitals.temp < 36)) {
        sirsScore++; sirsParts.push(`T° ${vitals.temp}°C`);
      }
      if (vitals.hr !== undefined && vitals.hr > 90) {
        sirsScore++; sirsParts.push(`Mạch ${vitals.hr}`);
      }
      if ((vitals.rr !== undefined && vitals.rr > 20) || (latestPaco2 !== undefined && latestPaco2 < 32)) {
        sirsScore++; sirsParts.push(vitals.rr > 20 ? `NT ${vitals.rr}` : `PaCO2 ${latestPaco2}`);
      }
      if (latestWbc !== undefined && (latestWbc > 12 || latestWbc < 4)) {
        sirsScore++; sirsParts.push(`WBC ${latestWbc}`);
      }
      if (sirsScore >= 2) {
        const level = sirsScore >= 3 ? 'danger' : 'warn';
        metrics.push({
          key: 'sirs',
          toolId: 'tool_sirs',
          short: `SIRS ${sirsScore}/4`,
          note: `SIRS ${sirsScore}/4 (${sirsParts.join(', ')})`,
          level,
          tooltip: `Đáp ứng viêm hệ thống SIRS ${sirsScore}/4: ${sirsParts.join(', ')}`
        });
      }
    }

    // 6. ΔWBC (Xu hướng bạch cầu khi có ≥ 2 mốc)
    if (series.wbc && series.wbc.length >= 2) {
      const prev = series.wbc[series.wbc.length - 2];
      const latest = series.wbc[series.wbc.length - 1];
      if (prev > 0) {
        const pct = ((latest - prev) / prev) * 100;
        if (Math.abs(pct) >= 20 || latest >= 15 || latest < 3.5) {
          const sign = pct >= 0 ? '+' : '';
          const level = (latest >= 15 || latest < 3 || (pct >= 30 && latest > 11))
            ? 'danger'
            : ((pct < -15 && latest <= 11 && latest >= 4) ? 'ok' : 'warn');
          metrics.push({
            key: 'delta_wbc',
            toolId: 'tool_sirs',
            short: `ΔWBC ${sign}${pct.toFixed(0)}%`,
            note: `ΔWBC ${sign}${pct.toFixed(0)}% (${prev}→${latest} G/L)`,
            level,
            tooltip: `Bạch cầu thay đổi từ ${prev} → ${latest} G/L (${sign}${pct.toFixed(1)}%)`
          });
        }
      }
    }

    // 7. CURB-65 (khi chẩn đoán viêm phổi hoặc có Ure > 7 / điểm ≥ 2 — chỉ khớp CAP viết hoa, tránh chữ "cấp" bỏ dấu)
    const isPneumonia = /viem phoi|pneumonia|\bvp\b|vpcd/.test(diagFolded) || /\bCAP\b/.test(patient.chan_doan || '');
    const latestUre = series.ure?.length ? series.ure[series.ure.length - 1] : undefined;
    if (isPneumonia || latestUre !== undefined) {
      let cScore = 0;
      const cParts = [];
      if (vitals.alteredMental === true) { cScore++; cParts.push('Lú lẫn'); }
      if (latestUre !== undefined && latestUre > 7) { cScore++; cParts.push(`Ure ${latestUre}`); }
      if (vitals.rr !== undefined && vitals.rr >= 30) { cScore++; cParts.push(`NT ${vitals.rr}`); }
      if ((vitals.sbp !== undefined && vitals.sbp < 90) || (vitals.dbp !== undefined && vitals.dbp <= 60)) {
        cScore++; cParts.push(`HA ${vitals.sbp || '?'}/${vitals.dbp || '?'}`);
      }
      if (age !== null && age >= 65) { cScore++; cParts.push(`${age}t`); }

      if (isPneumonia || cScore >= 2) {
        const level = cScore >= 3 ? 'danger' : (cScore === 2 ? 'warn' : 'ok');
        metrics.push({
          key: 'curb65',
          toolId: 'tool_curb65',
          short: `CURB-65 ${cScore}/5`,
          note: `CURB-65 ${cScore}/5${cParts.length ? ` (${cParts.join(', ')})` : ''}`,
          level,
          tooltip: `Thang điểm viêm phổi CURB-65: ${cScore}/5${cParts.length ? ` (${cParts.join(', ')})` : ''}`
        });
      }
    }

    // 8. NEWS2 (luôn hiển thị khi đo đủ ≥ 3 sinh hiệu để bác sĩ theo dõi trực tiếp)
    const news2 = computeNews2FromVitals(vitals);
    if (news2.measured >= 3) {
      const level = news2.total >= 7 ? 'danger' : ((news2.total >= 5 || news2.hasSingle3) ? 'warn' : 'ok');
      metrics.push({
        key: 'news2',
        toolId: 'tool_news2',
        short: `NEWS2 ${news2.total}đ`,
        note: `NEWS2 ${news2.total}đ${news2.hasSingle3 && news2.total < 5 ? ' (có mục 3đ)' : ''}`,
        level,
        tooltip: `Cảnh báo sớm NEWS2 = ${news2.total}đ (${news2.sources.join(', ')})`
      });
    }

    // 9. MAP, Hiệu áp (HA kẹp) & Shock Index (SI = Mạch / HATT)
    if (vitals.map !== undefined && (vitals.map < 70 || vitals.pp <= 25)) {
      if (vitals.pp <= 25) {
        metrics.push({
          key: 'pp',
          toolId: 'tool_map_pf',
          short: `Hiệu áp ${vitals.pp}`,
          note: `Hiệu áp ${vitals.pp} mmHg (MAP ${vitals.map})`,
          level: vitals.pp <= 20 ? 'danger' : 'warn',
          tooltip: `Huyết áp ${vitals.sbp}/${vitals.dbp} mmHg — ${vitals.pp <= 20 ? 'KẸP HUYẾT ÁP!' : 'Hiệu áp hẹp'}`
        });
      } else {
        metrics.push({
          key: 'map',
          toolId: 'tool_map_pf',
          short: `MAP ${vitals.map}`,
          note: `MAP ${vitals.map} mmHg`,
          level: vitals.map < 65 ? 'danger' : 'warn',
          tooltip: `Huyết áp trung bình từ ${vitals.sbp}/${vitals.dbp} mmHg`
        });
      }
    }

    if (vitals.si !== undefined && vitals.si >= 0.8) {
      const level = vitals.si >= 1.0 ? 'danger' : 'warn';
      metrics.push({
        key: 'shock_index',
        toolId: 'tool_map_pf',
        short: `SI ${vitals.si.toFixed(2)}`,
        note: `Shock Index ${vitals.si.toFixed(2)} (M ${vitals.hr}/HATT ${vitals.sbp})`,
        level,
        tooltip: `Chỉ số sốc (Shock Index = Mạch/HATT) = ${vitals.si.toFixed(2)} — ${vitals.si >= 1.0 ? 'Nguy cơ sốc/thiếu dịch nặng (≥1.0)!' : 'Cảnh báo tiền sốc / giảm thể tích (0.8–0.99)'}`
      });
    }

    // 10. P/F Ratio (ARDS)
    if (series.pf?.length) {
      const pf = series.pf[series.pf.length - 1];
      if (pf <= 300) {
        const level = pf <= 100 ? 'danger' : (pf <= 200 ? 'danger' : 'warn');
        const stage = pf <= 100 ? 'ARDS nặng' : (pf <= 200 ? 'ARDS TB' : 'ARDS nhẹ');
        metrics.push({
          key: 'pf',
          toolId: 'tool_map_pf',
          short: `P/F ${pf}`,
          note: `P/F ${pf} (${stage})`,
          level,
          tooltip: `Chỉ số PaO2/FiO2 = ${pf} mmHg (${stage})`
        });
      }
    }

    // 11. eGFR ước tính nhanh (CKD-EPI 2021)
    if (series.cre?.vals?.length && age !== null && age >= 18) {
      const creUmol = series.cre.vals[series.cre.vals.length - 1];
      const creMg = creUmol / 88.4;
      if (creMg > 0.2) {
        const k = 0.8;
        const minR = Math.min(creMg / k, 1);
        const maxR = Math.max(creMg / k, 1);
        const egfr = Math.round(142 * Math.pow(minR, -0.27) * Math.pow(maxR, -1.2) * Math.pow(0.9938, age));
        if (egfr < 90) {
          const level = egfr < 30 ? 'danger' : (egfr < 60 ? 'warn' : 'ok');
          metrics.push({
            key: 'egfr',
            toolId: 'tool_egfr',
            short: `eGFR ~${egfr}`,
            note: `eGFR ~${egfr} ml/ph`,
            level,
            tooltip: `Ước tính eGFR từ Cre ${creUmol} µmol/L & tuổi (${age}t) — Nhấn mở máy tính CKD-EPI`
          });
        }
      }
    }

    // 12. Na+ hiệu chỉnh theo Glucose (khi Glucose >= 11.1 mmol/L)
    if (series.na?.length && series.glu?.length) {
      const na = series.na[series.na.length - 1];
      const gluMmol = series.glu[series.glu.length - 1];
      if (gluMmol >= 11.1) {
        const gluMg = gluMmol * 18.018;
        const factor = gluMg > 400 ? 2.4 : 1.6;
        const naCorr = Math.round((na + factor * ((gluMg - 100) / 100)) * 10) / 10;
        const level = (naCorr < 125 || naCorr > 150) ? 'danger' : ((naCorr < 135 || naCorr > 145) ? 'warn' : 'ok');
        metrics.push({
          key: 'na_corr',
          toolId: 'tool_electrolytes',
          short: `Na* ${naCorr}`,
          note: `Na+ hiệu chỉnh ${naCorr} mmol/L`,
          level,
          tooltip: `Na+ đo ${na} + Glucose ${gluMmol} mmol/L → Na+ hiệu chỉnh = ${naCorr} mmol/L`
        });
      }
    }

    // 13. Ca2+ hiệu chỉnh theo Albumin (khi Alb < 35 g/L)
    if (series.ca?.length && series.alb?.length) {
      const ca = series.ca[series.ca.length - 1];
      const alb = series.alb[series.alb.length - 1];
      if (alb < 35) {
        const caCorr = Math.round((ca + 0.02 * (40 - alb)) * 100) / 100;
        const level = (caCorr < 1.9 || caCorr > 2.8) ? 'danger' : ((caCorr < 2.1 || caCorr > 2.6) ? 'warn' : 'ok');
        metrics.push({
          key: 'ca_corr',
          toolId: 'tool_electrolytes',
          short: `Ca* ${caCorr}`,
          note: `Ca2+ hiệu chỉnh ${caCorr} mmol/L`,
          level,
          tooltip: `Ca2+ đo ${ca} mmol/L + Albumin ${alb} g/L → Ca2+ hiệu chỉnh = ${caCorr} mmol/L`
        });
      }
    }

    // 14. Anion Gap (khi có Na, Cl, HCO3)
    let computedAgEff = null;
    if (series.na?.length && series.cl?.length && series.hco3?.length) {
      const na = series.na[series.na.length - 1];
      const cl = series.cl[series.cl.length - 1];
      const hco3 = series.hco3[series.hco3.length - 1];
      const alb = series.alb?.length ? series.alb[series.alb.length - 1] : null;
      const ag = Math.round((na - (cl + hco3)) * 10) / 10;
      const agEff = alb !== null ? Math.round((ag + 0.25 * (40 - alb)) * 10) / 10 : ag;
      computedAgEff = agEff;
      if (agEff > 12 || agEff < 8) {
        const level = agEff > 16 ? 'danger' : (agEff > 12 ? 'warn' : 'ok');
        metrics.push({
          key: 'anion_gap',
          toolId: 'tool_anion_gap',
          short: `AG ${agEff}`,
          note: `AG${alb !== null ? '*' : ''} ${agEff} mmol/L`,
          level,
          tooltip: `Anion Gap = ${ag}${alb !== null ? ` (hiệu chỉnh Alb ${alb} g/L: ${agEff})` : ''} mmol/L`
        });
      }
    }

    // 15. CrCl (Cockcroft-Gault) tự động khi có Cân nặng (CN) + Tuổi + Creatinin
    if (series.cre?.vals?.length && age !== null && age >= 16 && vitals.weight !== undefined && vitals.weight > 0) {
      const creUmol = series.cre.vals[series.cre.vals.length - 1];
      const creMg = creUmol / 88.4;
      if (creMg > 0.2) {
        const crclMale = ((140 - age) * vitals.weight) / (72 * creMg);
        const crclRounded = Math.round(crclMale);
        const crclFemale = Math.round(crclMale * 0.85);
        const level = crclRounded < 30 ? 'danger' : (crclRounded < 60 ? 'warn' : 'ok');
        metrics.push({
          key: 'crcl',
          toolId: 'tool_crcl',
          short: `CrCl ${crclRounded}`,
          note: `CrCl ${crclRounded} ml/ph (CN ${vitals.weight}kg)`,
          level,
          tooltip: `Cockcroft-Gault CrCl: Nam ~${crclRounded} / Nữ ~${crclFemale} mL/phút (Tuổi ${age}, CN ${vitals.weight}kg, Cre ${creUmol} µmol/L) — Nhấn mở máy tính chỉnh liều KS`
        });
      }
    }

    // 16. AKI (KDIGO) / ΔCreatinin (khi có ≥ 2 mốc Creatinin)
    if (series.cre?.vals?.length >= 2) {
      const vals = series.cre.vals;
      const latest = vals[vals.length - 1];
      const prev = vals[vals.length - 2];
      const minVal = Math.min(...vals);
      const maxVal = Math.max(...vals);
      const isRising = latest >= prev;
      if (isRising && minVal > 0) {
        const ratio = latest / minVal;
        const deltaAbs = Math.round((latest - minVal) * 10) / 10;
        if (ratio >= 3 || latest >= 353.6) {
          metrics.push({
            key: 'aki_kdigo',
            toolId: 'tool_kdigo_aki',
            short: `AKI 3 (Cre ${latest})`,
            note: `AKI độ 3 (Cre ${minVal}→${latest} µmol/L, ×${ratio.toFixed(1)})`,
            level: 'danger',
            tooltip: `Phân độ AKI KDIGO độ 3: Cre tăng từ ${minVal} → ${latest} µmol/L (+${deltaAbs}, ×${ratio.toFixed(2)}) — Cảnh báo suy thận cấp nặng`
          });
        } else if (ratio >= 2) {
          metrics.push({
            key: 'aki_kdigo',
            toolId: 'tool_kdigo_aki',
            short: `AKI 2 (×${ratio.toFixed(1)})`,
            note: `AKI độ 2 (Cre ${minVal}→${latest} µmol/L)`,
            level: 'danger',
            tooltip: `Phân độ AKI KDIGO độ 2: Cre tăng từ ${minVal} → ${latest} µmol/L (+${deltaAbs}, ×${ratio.toFixed(2)})`
          });
        } else if (ratio >= 1.5 || deltaAbs >= 26.5) {
          metrics.push({
            key: 'aki_kdigo',
            toolId: 'tool_kdigo_aki',
            short: `AKI 1 (+${Math.round(deltaAbs)})`,
            note: `AKI độ 1 (Cre ${minVal}→${latest} µmol/L)`,
            level: 'warn',
            tooltip: `Phân độ AKI KDIGO độ 1: Cre tăng từ ${minVal} → ${latest} µmol/L (+${deltaAbs} µmol/L, ×${ratio.toFixed(2)})`
          });
        }
      } else if (!isRising && maxVal > 0) {
        const dropPct = ((latest - maxVal) / maxVal) * 100;
        if (dropPct <= -20) {
          metrics.push({
            key: 'aki_kdigo',
            toolId: 'tool_kdigo_aki',
            short: `ΔCre ${dropPct.toFixed(0)}%`,
            note: `Cre giảm ${dropPct.toFixed(0)}% (${maxVal}→${latest} µmol/L)`,
            level: 'ok',
            tooltip: `Creatinin cải thiện từ đỉnh ${maxVal} → ${latest} µmol/L (${dropPct.toFixed(1)}%)`
          });
        }
      }
    }

    // 17. ΔHb (Xu hướng Hemoglobin — cảnh báo tụt Hb xuất huyết cấp)
    if (series.hb?.length >= 2) {
      const prev = series.hb[series.hb.length - 2];
      const latest = series.hb[series.hb.length - 1];
      const maxVal = Math.max(...series.hb);
      if (latest < prev && maxVal > 0) {
        const dropAbs = Math.round((maxVal - latest) * 10) / 10;
        const dropPct = ((latest - maxVal) / maxVal) * 100;
        if (dropAbs >= 1.5 || dropPct <= -12 || latest < 7) {
          const level = (dropAbs >= 2 || dropPct <= -15 || latest < 7) ? 'danger' : 'warn';
          metrics.push({
            key: 'delta_hb',
            toolId: 'tool_gbs',
            short: `ΔHb -${dropAbs}`,
            note: `Hb giảm ${dropAbs} g/dL (${maxVal}→${latest})`,
            level,
            tooltip: `Hemoglobin tụt từ đỉnh ${maxVal} → ${latest} g/dL (-${dropAbs} g/dL, ${dropPct.toFixed(1)}%) — Cảnh giác xuất huyết cấp`
          });
        }
      }
    }

    // 18. ΔPCT & ΔCRP (Độ thanh thải dấu ấn viêm — đánh giá đáp ứng kháng sinh)
    if (series.pct?.length >= 2) {
      const prev = series.pct[series.pct.length - 2];
      const latest = series.pct[series.pct.length - 1];
      const maxVal = Math.max(...series.pct);
      const ref = latest < prev ? maxVal : prev;
      if (ref > 0 && Math.max(latest, maxVal) >= 0.5) {
        const deltaPct = ((latest - ref) / ref) * 100;
        const sign = deltaPct >= 0 ? '+' : '';
        const level = deltaPct >= 25 ? (latest >= 2 ? 'danger' : 'warn') : (deltaPct <= -50 || latest < 0.5 ? 'ok' : 'warn');
        metrics.push({
          key: 'delta_pct',
          toolId: 'tool_sofa',
          short: `ΔPCT ${sign}${deltaPct.toFixed(0)}%`,
          note: `ΔPCT ${sign}${deltaPct.toFixed(0)}% (${ref}→${latest} ng/mL)`,
          level,
          tooltip: `Procalcitonin ${ref} → ${latest} ng/mL (${sign}${deltaPct.toFixed(1)}%)${deltaPct <= -80 || latest < 0.5 ? ' — Đáp ứng tốt, cân nhắc xuống thang/ngưng KS' : (deltaPct >= 25 ? ' — Tăng tiến triển, đánh giá lại phác đồ KS' : '')}`
        });
      }
    }
    if (series.crp?.length >= 2) {
      const prev = series.crp[series.crp.length - 2];
      const latest = series.crp[series.crp.length - 1];
      const maxVal = Math.max(...series.crp);
      const ref = latest < prev ? maxVal : prev;
      if (ref > 0 && Math.max(latest, maxVal) >= 15) {
        const deltaPct = ((latest - ref) / ref) * 100;
        if (Math.abs(deltaPct) >= 25) {
          const sign = deltaPct >= 0 ? '+' : '';
          const level = deltaPct >= 30 ? 'warn' : 'ok';
          metrics.push({
            key: 'delta_crp',
            toolId: 'tool_sirs',
            short: `ΔCRP ${sign}${deltaPct.toFixed(0)}%`,
            note: `ΔCRP ${sign}${deltaPct.toFixed(0)}% (${ref}→${latest} mg/L)`,
            level,
            tooltip: `CRP ${ref} → ${latest} mg/L (${sign}${deltaPct.toFixed(1)}%)`
          });
        }
      }
    }

    // 19. ΔLactate (Lactate Clearance)
    if (series.lactate?.length >= 2) {
      const prev = series.lactate[series.lactate.length - 2];
      const latest = series.lactate[series.lactate.length - 1];
      if (prev > 0 && Math.max(prev, latest) >= 2.0) {
        const clearance = ((prev - latest) / prev) * 100;
        const level = (latest >= 4 || clearance < 0) ? 'danger' : (clearance < 10 ? 'warn' : 'ok');
        metrics.push({
          key: 'delta_lactate',
          toolId: 'tool_sofa',
          short: `Lac Clr ${clearance >= 0 ? '' : ''}${clearance.toFixed(0)}%`,
          note: `Thanh thải Lactate ${clearance.toFixed(0)}% (${prev}→${latest} mmol/L)`,
          level,
          tooltip: `Lactate ${prev} → ${latest} mmol/L · Thanh thải = ${clearance.toFixed(1)}%${clearance < 10 ? ' (<10%: cảnh báo giảm tưới máu mô chưa hồi phục)' : ' (đáp ứng hồi sức tốt)'}`
        });
      }
    }

    // 20. Tỷ số BUN / Creatinin (Ure/Cre quy đổi mg/dL — phân biệt suy thận trước thận / XHTH trên)
    if (series.ure?.length && series.cre?.vals?.length) {
      const ure = series.ure[series.ure.length - 1];
      const creUmol = series.cre.vals[series.cre.vals.length - 1];
      if (creUmol > 15 && (ure > 7 || creUmol > 110)) {
        const bunCr = Math.round(((ure * 2.801) / (creUmol / 88.42)) * 10) / 10;
        if (bunCr >= 20) {
          const level = bunCr >= 30 ? 'warn' : 'ok';
          metrics.push({
            key: 'bun_cr',
            toolId: 'tool_aki_urine',
            short: `BUN/Cr ${bunCr}`,
            note: `BUN/Cr ${bunCr} (trước thận / XHTH)`,
            level,
            tooltip: `Tỷ số BUN/Creatinin = ${bunCr} (Ure ${ure} mmol/L, Cre ${creUmol} µmol/L) — >20 gợi ý thiếu dịch/AKI trước thận hoặc XHTH trên. Nhấn để tính FENa/FEUre.`
          });
        }
      }
    }

    // 21. Tỷ số De Ritis (AST / ALT) khi có tăng men gan
    if (series.ast?.length && series.alt?.length) {
      const ast = series.ast[series.ast.length - 1];
      const alt = series.alt[series.alt.length - 1];
      const maxTrans = Math.max(ast, alt);
      if (alt > 0 && maxTrans >= 80) {
        const ratio = Math.round((ast / alt) * 100) / 100;
        const level = maxTrans >= 1000 ? 'danger' : (maxTrans >= 400 || ratio >= 2 ? 'warn' : 'ok');
        metrics.push({
          key: 'ast_alt',
          toolId: 'tool_liver_score',
          short: `AST/ALT ${ratio.toFixed(1)}`,
          note: `De Ritis ${ratio.toFixed(2)} (AST ${ast}, ALT ${alt})`,
          level,
          tooltip: `Tỷ số De Ritis AST/ALT = ${ratio.toFixed(2)} (AST ${ast} / ALT ${alt} U/L)${maxTrans >= 1000 ? ' — Tổn thương gan nặng (≥1000 U/L)' : (ratio >= 2 ? ' — >2 gợi ý viêm gan do rượu/xơ gan' : '')}`
        });
      }
    }

    // 22. Áp lực thẩm thấu máu ước tính (Posm = 2*Na + Glu + Ure & Tonicity = 2*Na + Glu)
    if (series.na?.length && series.glu?.length && series.ure?.length) {
      const na = series.na[series.na.length - 1];
      const glu = series.glu[series.glu.length - 1];
      const ure = series.ure[series.ure.length - 1];
      const osm = Math.round(2 * na + glu + ure);
      const tonicity = Math.round(2 * na + glu);
      if (osm >= 295 || osm < 275 || tonicity >= 300) {
        const level = (tonicity >= 320 || osm >= 320 || osm < 260) ? 'danger' : 'warn';
        metrics.push({
          key: 'osmolality',
          toolId: 'tool_posm',
          short: `Posm ${osm}`,
          note: `Posm ${osm} (Tonicity ${tonicity}) mOsm/kg`,
          level,
          tooltip: `Posm ước tính = 2×Na(${na}) + Glu(${glu}) + Ure(${ure}) = ${osm} mOsm/kg · Tonicity (2Na+Glu) = ${tonicity} mOsm/kg (BT 275–295${(tonicity >= 320 || osm >= 320) ? ' · ≥320: cảnh báo HHS' : ''})`
        });
      }
    }

    // 24. Công thức Winter & Delta-Delta (Toan chuyển hóa hỗn hợp)
    if (series.hco3?.length) {
      const hco3 = series.hco3[series.hco3.length - 1];
      if (hco3 < 22) {
        if (series.paco2?.length) {
          const paco2 = series.paco2[series.paco2.length - 1];
          const expected = Math.round((1.5 * hco3 + 8) * 10) / 10;
          if (paco2 > expected + 2) {
            metrics.push({
              key: 'winter',
              toolId: 'tool_anion_gap',
              short: `Winter +Toan HH`,
              note: `PaCO2 ${paco2} > dự đoán ${expected}±2 (Toan HH kèm theo)`,
              level: paco2 > expected + 6 ? 'danger' : 'warn',
              tooltip: `Công thức Winter: PaCO2 dự đoán = 1.5×${hco3}+8 = ${expected}±2 mmHg, thực đo ${paco2} → Toan hô hấp phối hợp`
            });
          } else if (paco2 < expected - 2) {
            metrics.push({
              key: 'winter',
              toolId: 'tool_anion_gap',
              short: `Winter +Kiềm HH`,
              note: `PaCO2 ${paco2} < dự đoán ${expected}±2 (Kiềm HH kèm theo)`,
              level: 'warn',
              tooltip: `Công thức Winter: PaCO2 dự đoán = 1.5×${hco3}+8 = ${expected}±2 mmHg, thực đo ${paco2} → Kiềm hô hấp phối hợp`
            });
          }
        }
        if (computedAgEff !== null && computedAgEff > 12) {
          const deltaRatio = Math.round(((computedAgEff - 12) / (24 - hco3)) * 100) / 100;
          if (deltaRatio < 0.8 || deltaRatio > 2.0) {
            metrics.push({
              key: 'delta_delta',
              toolId: 'tool_anion_gap',
              short: `Δ/Δ ${deltaRatio.toFixed(1)}`,
              note: `Delta-Delta ${deltaRatio.toFixed(2)} (${deltaRatio < 0.8 ? 'Kèm toan CH AG bình thường' : 'Kèm kiềm CH / toan HH mạn'})`,
              level: 'warn',
              tooltip: `Delta-Delta (ΔAG/ΔHCO3) = ${deltaRatio.toFixed(2)}: ${deltaRatio < 0.8 ? '<0.8 gợi ý toan chuyển hóa hỗn hợp (tăng AG + AG bình thường)' : '>2.0 gợi ý kiềm chuyển hóa hoặc bù toan hô hấp mạn đi kèm'}`
            });
          }
        }
      }
    }

    // 25. S/F Ratio (SpO2/FiO2) & ROX Index (theo dõi suy hô hấp / HFNC khi chưa có ABG)
    if (vitals.spo2 !== undefined && vitals.spo2 > 0) {
      let fio2Pct = series.fio2?.length ? series.fio2[series.fio2.length - 1] : null;
      if (fio2Pct === null) {
        if (vitals.onOxygen && vitals.o2Flow) {
          fio2Pct = Math.min(85, Math.round(21 + 4 * vitals.o2Flow));
        } else if (vitals.onOxygen) {
          fio2Pct = 36;
        } else {
          fio2Pct = 21;
        }
      }
      if (fio2Pct >= 21) {
        const sf = Math.round(vitals.spo2 / (fio2Pct / 100));
        if (!series.pf?.length && sf < 315) {
          const level = sf < 235 ? 'danger' : 'warn';
          metrics.push({
            key: 'sf_ratio',
            toolId: 'tool_map_pf',
            short: `S/F ${sf}`,
            note: `S/F ${sf} (SpO2 ${vitals.spo2}% / FiO2 ${fio2Pct}%)`,
            level,
            tooltip: `Tỷ số SpO2/FiO2 = ${sf} (SpO2 ${vitals.spo2}%, FiO2 ước tính ${fio2Pct}%) — <315 tương đương P/F <300, <235 tương đương P/F <200`
          });
        }
        if (vitals.onOxygen && vitals.rr !== undefined && vitals.rr > 0) {
          const rox = Math.round((sf / vitals.rr) * 100) / 100;
          if (rox < 4.88) {
            const level = rox < 3.85 ? 'danger' : 'warn';
            metrics.push({
              key: 'rox_index',
              toolId: 'tool_map_pf',
              short: `ROX ${rox.toFixed(1)}`,
              note: `ROX Index ${rox.toFixed(2)} (S/F ${sf} / NT ${vitals.rr})`,
              level,
              tooltip: `ROX Index = (SpO2/FiO2)/NT = ${rox.toFixed(2)} — <3.85 cảnh báo nguy cơ cao thất bại thở oxy/HFNC, cân nhắc đặt NKQ`
            });
          }
        }
      }
    }

    // 26. MELD / MELD-Na (khi có Bili TP, INR, Creatinin và có dấu hiệu suy gan/bất thường)
    if (series.bili?.vals?.length && series.inr?.length && series.cre?.vals?.length) {
      const biliMg = Math.max(1, series.bili.vals[series.bili.vals.length - 1] / 17.1);
      const inr = Math.max(1, series.inr[series.inr.length - 1]);
      const creMg = Math.min(4, Math.max(1, series.cre.vals[series.cre.vals.length - 1] / 88.4));
      const hasLiverSignal = (series.bili.vals[series.bili.vals.length - 1] > 25) || (series.inr[series.inr.length - 1] > 1.25) || /xo gan|suy gan|viem gan/.test(diagFolded);
      if (hasLiverSignal) {
        const meldRaw = 3.78 * Math.log(biliMg) + 11.2 * Math.log(inr) + 9.57 * Math.log(creMg) + 6.43;
        const meld = Math.max(6, Math.min(40, Math.round(meldRaw)));
        let meldNa = meld;
        if (series.na?.length && meld > 11) {
          const naClamped = Math.max(125, Math.min(137, series.na[series.na.length - 1]));
          meldNa = Math.max(6, Math.min(40, Math.round(meld + 1.32 * (137 - naClamped) - (0.033 * meld * (137 - naClamped)))));
        }
        const level = meldNa >= 20 ? 'danger' : (meldNa >= 12 ? 'warn' : 'ok');
        metrics.push({
          key: 'meld',
          toolId: 'tool_liver_score',
          short: `MELD${series.na?.length ? '-Na' : ''} ${meldNa}`,
          note: `MELD${series.na?.length ? '-Na' : ''} ${meldNa} điểm`,
          level,
          tooltip: `MELD = ${meld}${series.na?.length ? `, MELD-Na = ${meldNa}` : ''} (Bili ${(biliMg * 17.1).toFixed(0)} µmol/L, INR ${inr}, Cre ${(creMg * 88.4).toFixed(0)} µmol/L)`
        });
      }
    }

    // 27. FIB-4 (Đánh giá xơ hóa gan không xâm lấn)
    if (age !== null && age >= 18 && series.ast?.length && series.alt?.length && series.plt?.length) {
      const ast = series.ast[series.ast.length - 1];
      const alt = series.alt[series.alt.length - 1];
      const plt = series.plt[series.plt.length - 1];
      const hasHepaticFlag = ast > 45 || alt > 45 || /xo gan|viem gan|gan/.test(diagFolded);
      if (hasHepaticFlag && alt > 0 && plt > 0) {
        const fib4 = Math.round(((age * ast) / (plt * Math.sqrt(alt))) * 100) / 100;
        if (fib4 >= 2.67) {
          const level = fib4 >= 3.25 ? 'danger' : 'warn';
          metrics.push({
            key: 'fib4',
            toolId: 'tool_liver_score',
            short: `FIB-4 ${fib4.toFixed(1)}`,
            note: `FIB-4 ${fib4.toFixed(2)} (${fib4 >= 3.25 ? 'Xơ hóa gan nặng' : 'Nguy cơ xơ hóa'})`,
            level,
            tooltip: `FIB-4 = ${fib4.toFixed(2)} (Tuổi ${age}, AST ${ast}, ALT ${alt}, PLT ${plt}) — >3.25 gợi ý xơ hóa gan tiến triển (F3–F4)`
          });
        }
      }
    }

    // 28. Modified Shock Index (MSI = HR / MAP)
    if (vitals.msi !== undefined && (vitals.msi >= 1.3 || vitals.msi < 0.7)) {
      const level = vitals.msi >= 1.4 ? 'danger' : 'warn';
      metrics.push({
        key: 'msi',
        toolId: 'tool_map_pf',
        short: `MSI ${vitals.msi}`,
        note: `Modified Shock Index ${vitals.msi} (HR/MAP)`,
        level,
        tooltip: `Modified Shock Index = HR(${vitals.hr}) / MAP(${vitals.map}) = ${vitals.msi} (BT 0.7–1.3; ≥1.3 nhạy hơn SI trong cảnh báo sốc sớm ở người cao tuổi)`
      });
    }

    // 29. Tỷ số Neutrophil / Lymphocyte (NLR)
    if (series.neu?.length && series.lym?.length) {
      const neu = series.neu[series.neu.length - 1];
      const lym = series.lym[series.lym.length - 1];
      // Chặn trường hợp vô lý khi tổng % vượt 105% (lệch đơn vị hoặc bóc tách nhiễu)
      const unitConsistent = !(neu + lym > 105 && ((neu > 50 && lym < 10) || (lym > 50 && neu < 10)));
      if (neu > 0 && lym > 0 && unitConsistent) {
        const nlr = Math.round((neu / lym) * 100) / 100;
        if (nlr >= 6.0) {
          const level = nlr >= 9.0 ? 'danger' : 'warn';
          const stage = nlr >= 18 ? 'Rất nặng (cảnh báo Sepsis)' : (nlr >= 9 ? 'Nhiễm khuẩn nặng' : 'Viêm/nhiễm khuẩn vừa');
          metrics.push({
            key: 'nlr',
            toolId: 'tool_nlr_car',
            short: `NLR ${nlr.toFixed(1)}`,
            note: `NLR ${nlr.toFixed(2)} (${stage})`,
            level,
            tooltip: `Tỷ số Neutrophil/Lymphocyte = ${neu}/${lym} = ${nlr.toFixed(2)} (${stage}) — Nhấn mở công cụ NLR & CAR`
          });
        }
      }
    }

    // 30. Tỷ số CRP / Albumin (CAR = CRP [mg/L] / Albumin [g/L])
    if (series.crp?.length && series.alb?.length) {
      const crp = series.crp[series.crp.length - 1];
      const alb = series.alb[series.alb.length - 1];
      if (crp >= 0 && alb > 0) {
        const car = Math.round((crp / alb) * 100) / 100;
        if (car >= 0.5) {
          const level = car >= 2.0 ? 'danger' : 'warn';
          const stage = car >= 5.0 ? 'Rất cao (tiên lượng nặng)' : (car >= 2.0 ? 'Cao (nguy cơ diễn tiến nặng)' : 'Trung bình (viêm hệ thống)');
          metrics.push({
            key: 'car',
            toolId: 'tool_nlr_car',
            short: `CAR ${car.toFixed(2)}`,
            note: `CRP/Albumin ${car.toFixed(2)} (${stage})`,
            level,
            tooltip: `Tỷ số CRP/Albumin = ${crp} mg/L / ${alb} g/L = ${car.toFixed(2)} (${stage}) — Nhấn mở công cụ NLR & CAR`
          });
        }
      }
    }

    // 31. PSI / PORT ước tính nhanh cho NB Viêm phổi cộng đồng (từ tuổi, sinh hiệu & CLS sẵn có)
    if (age !== null && age >= 18 && isPneumonia) {
      let psiEst = age;
      const psiParts = [`Tuổi ${age}`];
      if (vitals.alteredMental) { psiEst += 20; psiParts.push('RL tri giác +20'); }
      if (vitals.rr !== undefined && vitals.rr >= 30) { psiEst += 20; psiParts.push('NT≥30 +20'); }
      if (vitals.sbp !== undefined && vitals.sbp < 90) { psiEst += 20; psiParts.push('HATT<90 +20'); }
      if (vitals.temp !== undefined && (vitals.temp < 35 || vitals.temp >= 40)) { psiEst += 15; psiParts.push('T° +15'); }
      if (vitals.hr !== undefined && vitals.hr >= 125) { psiEst += 10; psiParts.push('M≥125 +10'); }
      if (series.ure?.length && series.ure[series.ure.length - 1] >= 11) { psiEst += 20; psiParts.push('Ure≥11 +20'); }
      if (series.na?.length && series.na[series.na.length - 1] < 130) { psiEst += 20; psiParts.push('Na<130 +20'); }
      if (series.glu?.length && series.glu[series.glu.length - 1] >= 14) { psiEst += 10; psiParts.push('Glu≥14 +10'); }
      if (series.hct?.length && series.hct[series.hct.length - 1] < 30) { psiEst += 10; psiParts.push('Hct<30% +10'); }
      if ((series.pao2?.length && series.pao2[series.pao2.length - 1] < 60) || (vitals.spo2 !== undefined && vitals.spo2 < 90)) {
        psiEst += 10; psiParts.push('Giảm O₂ +10');
      }
      if (psiEst > 70) {
        const cls = psiEst > 130 ? 'V' : (psiEst > 90 ? 'IV' : 'III');
        const level = psiEst > 90 ? 'danger' : 'warn';
        metrics.push({
          key: 'psi_port',
          toolId: 'tool_psi_port',
          short: `PSI ≥${psiEst} (${cls})`,
          note: `PSI/PORT ước tính ≥${psiEst}đ (Class ${cls})`,
          level,
          tooltip: `Ước tính PSI/PORT từ sinh hiệu & CLS (${psiParts.join(', ')}) — Nhấn mở PSI/PORT để bổ sung giới tính, bệnh nền & X-quang`
        });
      }
    }

    return metrics;
  }

  /**
   * Gợi ý các chỉ số & thang điểm lâm sàng liên quan trực tiếp đến Chẩn đoán (A)
   * Tự động loại bỏ những công cụ đã được tính ra số liệu cụ thể trong computeMetrics() để không trùng lặp
   */
  function suggestToolsForDiagnosis(patient, computedMetrics = null) {
    if (!patient) return [];
    const rawDiag = stripHtmlPreserveNumbers(patient.chan_doan || '');
    const diagFolded = foldVietnamese(rawDiag);
    const hasDengueDate = Boolean(patient.dengue_onset_date || patient.clinical_dates?.dengue_onset_date);

    if (!diagFolded && !hasDengueDate) return [];

    const existing = Array.isArray(computedMetrics) ? computedMetrics : computeMetrics(patient);
    const coveredTools = new Set();
    const coveredKeys = new Set();

    existing.forEach((m) => {
      if (!m) return;
      if (m.key) coveredKeys.add(m.key);
      if (m.toolId) coveredTools.add(m.toolId);
      if (m.toolId === 'tool_delta_plt') coveredTools.add('tool_hct_concentrate');
      if (m.key === 'na_corr') coveredTools.add('tool_na_corr');
      if (m.key === 'ca_corr') coveredTools.add('tool_ca_corr');
    });

    const suggestions = [];
    const addedTools = new Set();
    const MAX_SUGGESTIONS = 6;

    const addSuggestion = (toolId, short, tooltip, extraCoveredKeys = []) => {
      if (suggestions.length >= MAX_SUGGESTIONS) return;
      if (addedTools.has(toolId) || coveredTools.has(toolId)) return;
      if (extraCoveredKeys.some((k) => coveredKeys.has(k))) return;
      addedTools.add(toolId);
      suggestions.push({
        key: `suggest_${toolId}`,
        toolId,
        short,
        level: 'suggest',
        isSuggestion: true,
        tooltip
      });
    };

    // 1. Viêm phổi cộng đồng / bệnh viện (CAP, HAP, VAP, VP, VPCD)
    const isPneumonia = /viem phoi|pneumonia|\bvpcd\b|\bvp\b/.test(diagFolded) || /\b(?:CAP|HAP|VAP)\b/.test(rawDiag);
    if (isPneumonia) {
      addSuggestion('tool_curb65', 'CURB-65', 'Gợi ý theo chẩn đoán Viêm phổi — Bấm mở & tự điền CURB-65 / CRB-65', ['curb65']);
      addSuggestion('tool_psi_port', 'PSI/PORT', 'Gợi ý theo chẩn đoán Viêm phổi — Bấm mở & tự điền thang điểm PSI/PORT (Class I–V)', ['psi_port']);
      addSuggestion('tool_news2', 'NEWS2', 'Gợi ý theo chẩn đoán Viêm phổi — Bấm mở thang điểm cảnh báo sớm NEWS2', ['news2']);
      addSuggestion('tool_nlr_car', 'NLR · CAR', 'Gợi ý theo chẩn đoán Viêm phổi — Bấm mở tỷ số viêm NLR & CRP/Albumin', ['nlr', 'car']);
    }

    // 2. Sốt xuất huyết Dengue (SXH)
    const isDengue = hasDengueDate || /sot xuat huyet|dengue|\bsxhd?\b/.test(diagFolded);
    if (isDengue) {
      const dengueDay = getDengueDayNumber(patient);
      if (dengueDay !== null && dengueDay >= 5) {
        addSuggestion(
          'tool_ddis',
          'DDIS (N≥5)',
          `SXH Dengue N${dengueDay} (≥ N5) — Bấm đánh giá thang điểm DDIS (See et al.) tầm soát đồng nhiễm vi khuẩn`,
          ['ddis']
        );
      }
      addSuggestion('tool_dengue_classify', 'Phân tầng SXH', 'Gợi ý theo chẩn đoán SXH Dengue — Bấm mở checklist phân tầng Bộ Y tế');
      addSuggestion('tool_hct_concentrate', 'ΔHct · ΔPLT', 'Gợi ý theo chẩn đoán SXH Dengue — Bấm mở công cụ tính cô đặc máu ΔHct & ΔPLT', ['delta_hct', 'delta_plt']);
      addSuggestion('tool_dengue_fluid', 'Bù dịch SXH', 'Gợi ý theo chẩn đoán SXH Dengue — Bấm mở tính tốc độ dịch truyền theo phác đồ BYT');
    }

    // 3. Viêm họng / Viêm amidan cấp (Liên cầu nhóm A - GAS)
    const isPharyngitis = /viem hong|viem amidan|viem a-mi-dan|amidan cap|pharyngitis|tonsillitis|lien cau nhom a/.test(diagFolded) || /\bGAS\b/.test(rawDiag);
    if (isPharyngitis) {
      addSuggestion('tool_centor', 'Centor', 'Gợi ý theo chẩn đoán Viêm họng/Amidan — Bấm mở thang điểm Centor (1981)');
      addSuggestion('tool_mcisaac', 'McIsaac', 'Gợi ý theo chẩn đoán Viêm họng/Amidan — Bấm mở thang điểm McIsaac (hiệu chỉnh tuổi)');
    }

    // 4. Nhiễm khuẩn huyết / Sepsis / Sốc nhiễm khuẩn
    const isSepsis = /nhiem khuan huyet|nhiem trung huyet|sepsis|soc nhiem khuan|soc nhiem trung|septic shock|nhiem khuan nang|nhiem trung nang|\bnkh\b/.test(diagFolded);
    if (isSepsis) {
      addSuggestion('tool_qsofa', 'qSOFA', 'Gợi ý theo chẩn đoán Nhiễm khuẩn huyết — Bấm mở tầm soát nhanh qSOFA', ['qsofa']);
      addSuggestion('tool_sofa', 'SOFA', 'Gợi ý theo chẩn đoán Nhiễm khuẩn huyết — Bấm mở thang điểm suy đa tạng SOFA (6 cơ quan)', ['sofa']);
      addSuggestion('tool_sirs', 'SIRS', 'Gợi ý theo chẩn đoán Nhiễm khuẩn huyết — Bấm mở tiêu chuẩn đáp ứng viêm hệ thống SIRS', ['sirs']);
      addSuggestion('tool_nlr_car', 'NLR · CAR', 'Gợi ý theo chẩn đoán Nhiễm khuẩn huyết — Bấm mở tỷ số NLR & CRP/Albumin', ['nlr', 'car']);
      addSuggestion('tool_news2', 'NEWS2', 'Gợi ý theo chẩn đoán Nhiễm khuẩn huyết — Bấm mở thang điểm cảnh báo sớm NEWS2', ['news2']);
    }

    // 5. Xơ gan / Suy gan / Viêm gan / Cổ trướng / Não gan
    const isLiver = /xo gan|suy gan|viem gan|co truong|nao gan|cirrhosis|hepatitis|liver failure|tang ap luc tinh mach cua|ap xe gan|\bhcc\b/.test(diagFolded);
    if (isLiver) {
      addSuggestion('tool_child_pugh', 'Child-Pugh', 'Gợi ý theo chẩn đoán bệnh lý Gan — Bấm mở phân độ Child-Pugh (Class A/B/C)');
      addSuggestion('tool_liver_score', 'MELD-Na · FIB-4', 'Gợi ý theo chẩn đoán bệnh lý Gan — Bấm mở MELD-Na, FIB-4 & tỷ số AST/ALT', ['meld', 'fib4', 'ast_alt']);
    }

    // 6. Tổn thương thận cấp / Suy thận cấp / AKI
    const isAki = /ton thuong than cap|suy than cap|\baki\b|thieu nieu|vo nieu|hoai tu ong than|\batn\b/.test(diagFolded);
    if (isAki) {
      addSuggestion('tool_kdigo_aki', 'KDIGO AKI', 'Gợi ý theo chẩn đoán AKI/Suy thận cấp — Bấm mở phân độ KDIGO AKI (Độ 1–3)', ['aki_kdigo']);
      addSuggestion('tool_aki_urine', 'FENa · FEUre', 'Gợi ý theo chẩn đoán AKI — Bấm mở FENa, FEUre & BUN/Cre phân biệt trước thận vs ATN', ['bun_cr']);
      addSuggestion('tool_crcl', 'CrCl', 'Gợi ý chỉnh liều kháng sinh theo chức năng thận — Bấm mở Cockcroft-Gault CrCl', ['crcl']);
    }

    // 7. Bệnh thận mạn / Suy thận mạn / CKD
    const isCkd = /benh than man|suy than man|\bckd\b|\bbtm\b|hoi chung than hu|viem cau than/.test(diagFolded) || (!isAki && /suy than/.test(diagFolded));
    if (isCkd) {
      addSuggestion('tool_egfr', 'eGFR', 'Gợi ý theo chẩn đoán Bệnh thận mạn — Bấm mở eGFR (CKD-EPI 2021) phân độ G1–G5', ['egfr']);
      addSuggestion('tool_crcl', 'CrCl', 'Gợi ý theo chẩn đoán Bệnh thận — Bấm mở Cockcroft-Gault CrCl chỉnh liều thuốc', ['crcl']);
    }

    // 8. Rung nhĩ / Cuồng nhĩ
    const isAf = /rung nhi|cuong nhi|atrial fibrillation|atrial flutter|loan nhip hoan toan/.test(diagFolded) || /\b(?:AF|AFib)\b/.test(rawDiag);
    if (isAf) {
      addSuggestion('tool_chadsvasc', 'CHA₂DS₂-VASc', 'Gợi ý theo chẩn đoán Rung nhĩ — Bấm mở thang điểm CHA₂DS₂-VASc đánh giá kháng đông');
    }

    // 9. Xuất huyết tiêu hóa trên (XHTH)
    const isGiBleed = /xuat huyet tieu hoa|\bxhth\b|gi bleed|ugib|non ra mau|non mau|tieu phan den|di cau phan den|vo gian tinh mach thuc quan|loet da day.*xuat huyet|xuat huyet.*da day/.test(diagFolded);
    if (isGiBleed) {
      addSuggestion('tool_gbs', 'Blatchford (GBS)', 'Gợi ý theo chẩn đoán Xuất huyết tiêu hóa — Bấm mở thang điểm Glasgow-Blatchford', ['delta_hb']);
    }

    // 10. Hạ / Tăng Natri máu
    const isSodiumDisorder = /ha natri|tang natri|ha na\b|tang na\b|hyponatremi|hypernatremi|roi loan natri/.test(diagFolded);
    if (isSodiumDisorder) {
      addSuggestion('tool_sodium_correct', 'Điều chỉnh Na⁺', 'Gợi ý theo chẩn đoán Rối loạn Natri — Bấm mở công thức Adrogue-Madias & FWD');
      addSuggestion('tool_posm', 'Posm · Tonicity', 'Gợi ý theo chẩn đoán Rối loạn Natri — Bấm mở Áp lực thẩm thấu máu & Tonicity', ['osmolality']);
      addSuggestion('tool_na_corr', 'Na⁺ hiệu chỉnh', 'Gợi ý theo chẩn đoán Hạ Natri máu — Bấm mở hiệu chỉnh Na⁺ theo Glucose', ['na_corr']);
    }

    // 11. Hạ / Tăng Kali máu
    const isPotassiumDisorder = /ha kali|tang kali|ha k\+|tang k\+|hypokalemi|hyperkalemi|roi loan kali/.test(diagFolded);
    if (isPotassiumDisorder) {
      addSuggestion('tool_urine_k_uag', 'K⁺/Cr · TTKG', 'Gợi ý theo chẩn đoán Rối loạn Kali máu — Bấm mở Urine K⁺/Cr & TTKG');
    }

    // 12. Toan hóa ống thận / NAGMA
    const isRta = /toan hoa ong than|\brta\b|\bnagma\b|toan chuyen hoa ag binh thuong|toan chuyen hoa tang clo/.test(diagFolded);
    if (isRta) {
      addSuggestion('tool_uag', 'UAG', 'Gợi ý theo chẩn đoán Toan hóa ống thận / NAGMA — Bấm mở Urine Anion Gap (UAG)');
    }

    // 13. Toan chuyển hóa / DKA / Toan lactic / Ngộ độc rượu-methanol
    const isAcidosis = /toan chuyen hoa|toan ceton|nhiem toan|toan lactic|acidosis|\bdka\b|toan kiem|kiem toan|ngo doc methanol|ngo doc ruou|ngo doc ethanol|ngo doc ethylene/.test(diagFolded);
    if (isAcidosis) {
      addSuggestion('tool_anion_gap', 'AG · Winter · Δ/Δ', 'Gợi ý theo chẩn đoán Toan chuyển hóa/DKA — Bấm mở Anion Gap, Winter & Delta-Delta', ['anion_gap', 'winter', 'delta_delta']);
      addSuggestion('tool_posm', 'Posm · Osm Gap', 'Gợi ý theo chẩn đoán Toan/Ngộ độc — Bấm mở ALTT máu & Khoảng trống thẩm thấu', ['osmolality']);
    }

    // 14. Tăng áp lực thẩm thấu (HHS) / ĐTĐ mất bù / Tăng đường huyết cấp
    const isHhs = /tang ap luc tham thau|\bhhs\b|hon me tang duong|tang duong huyet|dai thao duong.*mat bu|dtd.*mat bu/.test(diagFolded);
    if (isHhs) {
      addSuggestion('tool_posm', 'Posm · Tonicity', 'Gợi ý theo chẩn đoán Tăng đường huyết/HHS — Bấm mở Posm & Tonicity', ['osmolality']);
      addSuggestion('tool_na_corr', 'Na⁺ hiệu chỉnh', 'Gợi ý theo chẩn đoán Tăng đường huyết — Bấm mở Na⁺ hiệu chỉnh theo Glucose', ['na_corr']);
      addSuggestion('tool_anion_gap', 'AG · Winter', 'Gợi ý theo chẩn đoán ĐTĐ mất bù — Bấm mở Anion Gap tầm soát DKA phối hợp', ['anion_gap']);
    }

    // 15. Hạ / Tăng Calci máu & Rối loạn điện giải chung
    const isCalciumDisorder = /ha calci|tang calci|ha canxi|tang canxi|hypocalcemi|hypercalcemi/.test(diagFolded);
    if (isCalciumDisorder) {
      addSuggestion('tool_ca_corr', 'Ca²⁺ hiệu chỉnh', 'Gợi ý theo chẩn đoán Rối loạn Calci — Bấm mở Ca²⁺ hiệu chỉnh theo Albumin', ['ca_corr']);
    }
    if (!isSodiumDisorder && !isPotassiumDisorder && !isCalciumDisorder && /roi loan dien giai|\brldg\b/.test(diagFolded)) {
      addSuggestion('tool_na_corr', 'Na⁺ · Ca²⁺ hiệu chỉnh', 'Gợi ý theo chẩn đoán Rối loạn điện giải — Bấm mở hiệu chỉnh Na⁺ & Ca²⁺', ['na_corr', 'ca_corr']);
      addSuggestion('tool_posm', 'Posm · Tonicity', 'Gợi ý theo chẩn đoán Rối loạn điện giải — Bấm mở ALTT máu (Posm)', ['osmolality']);
    }

    // 16. Rối loạn tri giác / Hôn mê / Đột quỵ / Viêm màng não / CTSN
    const isNeuro = /hon me|roi loan tri giac|dot quy|tai bien mach mau nao|\btbmmn\b|nhoi mau nao|xuat huyet nao|chan thuong so nao|\bctsn\b|viem mang nao|viem nao|stroke|meningitis|encephalitis/.test(diagFolded);
    if (isNeuro) {
      addSuggestion('tool_glasgow', 'Glasgow (GCS)', 'Gợi ý theo chẩn đoán Thần kinh/Tri giác — Bấm mở thang điểm hôn mê Glasgow (GCS)');
      addSuggestion('tool_news2', 'NEWS2', 'Gợi ý theo dõi cảnh báo sớm — Bấm mở thang điểm NEWS2', ['news2']);
    }

    // 17. Suy hô hấp / ARDS / Đợt cấp COPD / Hen nặng / Phù phổi cấp
    const isRespFailure = /suy ho hap|\bards\b|dot cap copd|copd dot cap|hen phe quan nang|con hen ac tinh|phu phoi cap|\boap\b/.test(diagFolded);
    if (isRespFailure) {
      addSuggestion('tool_map_pf', 'MAP · P/F', 'Gợi ý theo chẩn đoán Suy hô hấp/ARDS — Bấm mở tính P/F Ratio & MAP', ['pf', 'sf_ratio', 'rox_index']);
      addSuggestion('tool_news2', 'NEWS2', 'Gợi ý theo chẩn đoán Suy hô hấp — Bấm mở thang điểm cảnh báo sớm NEWS2', ['news2']);
    }

    // 18. Sốc / Tụt huyết áp / Choáng
    const isShock = /(?:^|[\s,;:.(\/-])(?:soc|choang)\b|tut huyet ap|\bshock\b/.test(diagFolded);
    if (isShock) {
      addSuggestion('tool_map_pf', 'MAP · Hiệu áp', 'Gợi ý theo chẩn đoán Sốc/Tụt HA — Bấm mở tính MAP, Hiệu áp & Shock Index', ['map', 'pp', 'shock_index', 'msi']);
      addSuggestion('tool_sofa', 'SOFA', 'Gợi ý theo chẩn đoán Sốc — Bấm mở đánh giá suy đa tạng SOFA', ['sofa']);
      addSuggestion('tool_news2', 'NEWS2', 'Gợi ý theo dõi cảnh báo sớm — Bấm mở thang điểm NEWS2', ['news2']);
    }

    // 19. Nhiễm khuẩn khu trú / Viêm nặng khác (NKTN, viêm đường mật, viêm tụy cấp, viêm mô bào...)
    const isOtherInfection = /nhiem khuan tiet nieu|nhiem trung tiet nieu|\bnktn\b|\buti\b|viem be than|viem duong mat|nhiem trung duong mat|viem mo bao|viem mo te bao|viem tuy cap|viem phuc mac|viem mang trong tim|sot chua ro nguyen nhan/.test(diagFolded);
    if (isOtherInfection) {
      addSuggestion('tool_qsofa', 'qSOFA', 'Gợi ý tầm soát Sepsis cho bệnh lý nhiễm khuẩn — Bấm mở qSOFA', ['qsofa']);
      addSuggestion('tool_sirs', 'SIRS', 'Gợi ý đánh giá đáp ứng viêm hệ thống — Bấm mở SIRS', ['sirs']);
      addSuggestion('tool_nlr_car', 'NLR · CAR', 'Gợi ý đánh giá mức độ viêm nhiễm — Bấm mở tỷ số NLR & CRP/Albumin', ['nlr', 'car']);
    }

    return suggestions;
  }

  /**
   * Tổng hợp đầy đủ các thang điểm liên quan trực tiếp đến sinh hiệu (luôn hiện cả mức bình thường)
   * Dùng cho bảng Live Preview trong Popover Sinh hiệu & Modal Chi tiết
   */
  function computeVitalScoreSummary(patient) {
    if (!patient) return { vitals: {}, scores: [] };
    const vitals = extractVitals(patient);
    const series = extractClsSeries(patient.cls_hien_co || '', {
      dengueTrends: Array.isArray(patient.dengue_trends) ? patient.dengue_trends : []
    });
    const age = parseAgeNumber(patient.nam_sinh_tuoi || '');
    const scores = [];

    // 1. NEWS2
    const news2 = computeNews2FromVitals(vitals);
    if (news2.measured >= 2) {
      const lvl = news2.total >= 7 ? 'danger' : ((news2.total >= 5 || news2.hasSingle3) ? 'warn' : 'ok');
      const desc = news2.total >= 7 ? 'Nguy cơ cao' : (news2.total >= 5 ? 'Nguy cơ TB' : (news2.hasSingle3 ? 'Có mục 3đ' : 'Nguy cơ thấp'));
      scores.push({
        key: 'news2',
        toolId: 'tool_news2',
        label: `NEWS2 ${news2.total}đ`,
        sub: desc,
        level: lvl,
        tooltip: `NEWS2 = ${news2.total}đ (${desc}) từ ${news2.sources.join(', ')}`
      });
    }

    // 2. qSOFA
    if (vitals.sbp !== undefined || vitals.rr !== undefined || vitals.alteredMental !== undefined) {
      let q = 0;
      const parts = [];
      if (vitals.rr !== undefined && vitals.rr >= 22) { q++; parts.push(`NT ${vitals.rr}`); }
      if (vitals.sbp !== undefined && vitals.sbp <= 100) { q++; parts.push(`HATT ${vitals.sbp}`); }
      if (vitals.alteredMental === true) { q++; parts.push(vitals.gcs ? `GCS ${vitals.gcs}` : 'RL tri giác'); }
      scores.push({
        key: 'qsofa',
        toolId: 'tool_qsofa',
        label: `qSOFA ${q}/3`,
        sub: q >= 2 ? 'Nguy cơ sepsis' : (q === 1 ? 'Theo dõi' : 'Ổn định'),
        level: q >= 2 ? 'danger' : (q === 1 ? 'warn' : 'ok'),
        tooltip: parts.length ? `qSOFA ${q}/3: ${parts.join(', ')}` : 'qSOFA 0/3 (không có tiêu chí nguy cơ)'
      });
    }

    // 3. SIRS
    const latestWbc = series.wbc?.length ? series.wbc[series.wbc.length - 1] : undefined;
    const latestPaco2 = series.paco2?.length ? series.paco2[series.paco2.length - 1] : undefined;
    const sirsMeasured = [vitals.temp !== undefined, vitals.hr !== undefined, vitals.rr !== undefined || latestPaco2 !== undefined, latestWbc !== undefined].filter(Boolean).length;
    if (sirsMeasured >= 2) {
      let s = 0;
      const parts = [];
      if (vitals.temp !== undefined && (vitals.temp > 38 || vitals.temp < 36)) { s++; parts.push(`T° ${vitals.temp}`); }
      if (vitals.hr !== undefined && vitals.hr > 90) { s++; parts.push(`M ${vitals.hr}`); }
      if ((vitals.rr !== undefined && vitals.rr > 20) || (latestPaco2 !== undefined && latestPaco2 < 32)) { s++; parts.push(vitals.rr > 20 ? `NT ${vitals.rr}` : `PaCO2 ${latestPaco2}`); }
      if (latestWbc !== undefined && (latestWbc > 12 || latestWbc < 4)) { s++; parts.push(`WBC ${latestWbc}`); }
      scores.push({
        key: 'sirs',
        toolId: 'tool_sirs',
        label: `SIRS ${s}/4`,
        sub: s >= 2 ? 'Đủ tiêu chuẩn' : 'Chưa đủ',
        level: s >= 3 ? 'danger' : (s === 2 ? 'warn' : 'ok'),
        tooltip: parts.length ? `SIRS ${s}/4: ${parts.join(', ')}` : `SIRS 0/4 (${sirsMeasured} tiêu chí đã đo)`
      });
    }

    // 4. SOFA
    const sofa = computeSofaBreakdown(series, vitals);
    if (sofa.measured > 0) {
      scores.push({
        key: 'sofa',
        toolId: 'tool_sofa',
        label: `SOFA ${sofa.total}đ`,
        sub: `${sofa.measured} cơ quan`,
        level: sofa.total >= 2 ? 'danger' : (sofa.total === 1 ? 'warn' : 'ok'),
        tooltip: `SOFA ước tính ${sofa.total}đ từ ${sofa.measured} cơ quan${sofa.details.length ? ` (${sofa.details.join(', ')})` : ''}`
      });
    }

    // 5. MAP & Hiệu áp (PP)
    if (vitals.map !== undefined && vitals.pp !== undefined) {
      const ppDanger = vitals.pp <= 20;
      const ppWarn = vitals.pp <= 25;
      const mapDanger = vitals.map < 65;
      const mapWarn = vitals.map < 70;
      const lvl = (ppDanger || mapDanger) ? 'danger' : ((ppWarn || mapWarn) ? 'warn' : 'ok');
      scores.push({
        key: 'map_pp',
        toolId: 'tool_map_pf',
        label: `MAP ${vitals.map} · PP ${vitals.pp}`,
        sub: ppDanger ? 'KẸP HA!' : (mapDanger ? 'Tụt MAP' : 'Ổn định'),
        level: lvl,
        tooltip: `HA ${vitals.sbp}/${vitals.dbp} mmHg → MAP = ${vitals.map} mmHg, Hiệu áp (PP) = ${vitals.pp} mmHg`
      });
    }

    // 6. Shock Index (SI = HR / SBP)
    if (vitals.si !== undefined) {
      const lvl = vitals.si >= 1.0 ? 'danger' : (vitals.si >= 0.8 ? 'warn' : 'ok');
      scores.push({
        key: 'shock_index',
        toolId: 'tool_map_pf',
        label: `SI ${vitals.si.toFixed(2)}`,
        sub: vitals.si >= 1.0 ? 'Nguy cơ sốc' : (vitals.si >= 0.8 ? 'Tiền sốc' : 'Bình thường'),
        level: lvl,
        tooltip: `Shock Index = Mạch (${vitals.hr}) / HATT (${vitals.sbp}) = ${vitals.si.toFixed(2)} (BT: 0.5–0.7)`
      });
    }

    // 7. CURB-65 (khi có tuổi hoặc Ure hoặc HA/NT)
    const latestUre = series.ure?.length ? series.ure[series.ure.length - 1] : undefined;
    const isPneumonia = /viem phoi|pneumonia|\bvp\b|vpcd/.test(foldVietnamese(patient.chan_doan || '')) || /\bCAP\b/.test(patient.chan_doan || '');
    if (isPneumonia || latestUre !== undefined || (vitals.rr !== undefined && vitals.sbp !== undefined)) {
      let c = 0;
      const parts = [];
      if (vitals.alteredMental === true) { c++; parts.push('Lú lẫn'); }
      if (latestUre !== undefined && latestUre > 7) { c++; parts.push(`Ure ${latestUre}`); }
      if (vitals.rr !== undefined && vitals.rr >= 30) { c++; parts.push(`NT ${vitals.rr}`); }
      if ((vitals.sbp !== undefined && vitals.sbp < 90) || (vitals.dbp !== undefined && vitals.dbp <= 60)) {
        c++; parts.push(`HA ${vitals.sbp || '?'}/${vitals.dbp || '?'}`);
      }
      if (age !== null && age >= 65) { c++; parts.push(`${age}t`); }
      scores.push({
        key: 'curb65',
        toolId: 'tool_curb65',
        label: `CURB-65 ${c}/5`,
        sub: c >= 3 ? 'Nặng' : (c === 2 ? 'Nhập viện' : 'Nhẹ'),
        level: c >= 3 ? 'danger' : (c === 2 ? 'warn' : 'ok'),
        tooltip: `CURB-65 = ${c}/5${parts.length ? ` (${parts.join(', ')})` : ''}`
      });
    }

    // 8. BMI (khi có CN & CC)
    if (vitals.bmi !== undefined) {
      const lvl = (vitals.bmi < 18.5 || vitals.bmi >= 30) ? 'warn' : 'ok';
      scores.push({
        key: 'bmi',
        toolId: 'tool_bmi_ibw',
        label: `BMI ${vitals.bmi}`,
        sub: vitals.bmi < 18.5 ? 'Gầy' : (vitals.bmi < 23 ? 'BT' : (vitals.bmi < 25 ? 'Thừa cân' : 'Béo phì')),
        level: lvl,
        tooltip: `BMI = ${vitals.bmi} kg/m² (CN ${vitals.weight}kg, CC ${vitals.height}cm)`
      });
    }

    return { vitals, scores };
  }

  // Xuất API toàn cục + tương thích Node/ESM để kiểm thử tự động
  const CLSParser = {
    CLS_DICTIONARY,
    COMPOSITE_PATTERNS,
    CUSTOM_CLS_STORAGE_KEY,
    foldVietnamese,
    stripHtmlPreserveNumbers,
    canonicalClsKey,
    getClsInfo,
    parseAgeNumber,
    extractClsSeries,
    parseVitalsFromText,
    extractVitals,
    computeSofaBreakdown,
    computeNews2FromVitals,
    computeMetrics,
    getDengueDayNumber,
    suggestToolsForDiagnosis,
    computeVitalScoreSummary,
    getCustomAliases: () => [...customAliases],
    loadCustomAliases,
    saveCustomAliases,
    addCustomAlias,
    removeCustomAlias
  };

  if (typeof globalScope !== 'undefined') {
    globalScope.CLSParser = CLSParser;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CLSParser;
  }
})(typeof window !== 'undefined' ? window : globalThis);
