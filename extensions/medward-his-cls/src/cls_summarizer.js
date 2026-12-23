// ==============================================================================
// MEDWARD PRO - HIS ISOFH CLS SUMMARIZER ENGINE v1.0
// Làm sạch tên dịch vụ BHYT, phát hiện bất thường 2 lớp (CSS HIS + Tham chiếu),
// nối chuỗi diễn tiến theo mốc thời gian (→) & trích xuất biểu đồ Hct/PLT SXH.
// Tương thích 100% với window.CLSParser của MedWard Pro (App_Canhan).
// ==============================================================================

(function (globalScope) {
  'use strict';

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

  // Các dòng thủ thuật / không phải kết quả xét nghiệm cần bỏ qua
  const NOISE_SERVICE_PATTERNS = [
    /^lay mau\b/,
    /^cong lay mau\b/,
    /^lay benh pham\b/,
    /^bom kim tiem\b/,
    /^ong nghiem\b/,
    /^tong phan tich te bao mau ngoai vi$/,
    /^dien giai do\s*\(na,\s*k,\s*cl\)$/,
    /^thoi gian prothrombin$/,
    /^thoi gian thromboplastin mot phan hoat hoa$/
  ];

  // Từ điển chuẩn hóa chỉ số xét nghiệm từ HIS ISOFH
  const LAB_DEFS = [
    // --- MIỄN DỊCH / TEST NHANH ---
    { key: 'dengue_ns1', label: 'Dengue NS1', cat: 'mien_dich', core: true, qualitative: true,
      patterns: [/dengue.*ns1/, /\bns1\s*ag\b/, /\bns1\b/] },
    { key: 'dengue_igm_igg', label: 'Dengue IgM/IgG', cat: 'mien_dich', core: true, qualitative: true,
      patterns: [/dengue.*igm.*igg/, /dengue.*igg.*igm/] },
    { key: 'dengue_igm', label: 'Dengue IgM', cat: 'mien_dich', core: true, qualitative: true,
      patterns: [/dengue.*\bigm\b/] },
    { key: 'dengue_igg', label: 'Dengue IgG', cat: 'mien_dich', core: true, qualitative: true,
      patterns: [/dengue.*\bigg\b/] },
    { key: 'flu', label: 'Cúm A/B', cat: 'mien_dich', core: true, qualitative: true,
      patterns: [/cum\s*a\s*[\/,-]?\s*b/, /influenza/] },
    { key: 'covid', label: 'SARS-CoV-2', cat: 'mien_dich', core: true, qualitative: true,
      patterns: [/sars-?cov-?2/, /covid/] },
    { key: 'hbsag', label: 'HBsAg', cat: 'mien_dich', core: false, qualitative: true,
      patterns: [/\bhbsag\b/] },
    { key: 'anti_hcv', label: 'Anti-HCV', cat: 'mien_dich', core: false, qualitative: true,
      patterns: [/anti-?\s*hcv/, /\bhcv\s*ab\b/] },
    { key: 'hiv', label: 'HIV', cat: 'mien_dich', core: false, qualitative: true,
      patterns: [/\bhiv\b/] },

    // --- HUYẾT HỌC (CTM) ---
    { key: 'wbc', label: 'WBC', cat: 'huyet_hoc', core: true, trendable: true, unit: 'G/L',
      patterns: [/\bwbc\b/, /so luong bach cau(?!.*(trung tinh|lympho|mono|eo|baso))/, /^bach cau$/] },
    { key: 'neu_pct', label: 'NEU', cat: 'huyet_hoc', core: true, trendable: false, unit: '%', suffix: '%',
      patterns: [/\bneu\s*%/, /%\s*neu\b/, /\bneut\s*%/, /ty le.*trung tinh/, /trung tinh.*%/, /%\s*bach cau.*trung tinh/] },
    { key: 'neu_abs', label: 'NEU#', cat: 'huyet_hoc', core: false, trendable: false, unit: 'G/L',
      patterns: [/\bneu\s*#/, /#\s*neu\b/, /\bneut\s*#/, /so luong.*trung tinh/] },
    { key: 'lym_pct', label: 'LYM', cat: 'huyet_hoc', core: false, trendable: false, unit: '%', suffix: '%',
      patterns: [/\blym\s*%/, /%\s*lym\b/, /\blymph\s*%/, /ty le.*lympho/, /lympho.*%/] },
    { key: 'lym_abs', label: 'LYM#', cat: 'huyet_hoc', core: false, trendable: false, unit: 'G/L',
      patterns: [/\blym\s*#/, /#\s*lym\b/, /so luong.*lympho/] },
    { key: 'rbc', label: 'RBC', cat: 'huyet_hoc', core: false, trendable: false, unit: 'T/L',
      patterns: [/\brbc\b/, /so luong hong cau/, /^hong cau$/] },
    { key: 'hb', label: 'Hb', cat: 'huyet_hoc', core: true, trendable: true, unit: 'g/dL',
      patterns: [/\bhgb\b/, /\bhb\b(?!\s*a1c)/, /huyet sac to/, /hemoglobin/] },
    { key: 'hct', label: 'Hct', cat: 'huyet_hoc', core: true, trendable: true, unit: '%', suffix: '%',
      patterns: [/\bhct\b/, /hematocrit/, /dung tich hong cau/, /the tich khoi hong cau/, /ty le the tich hong cau/] },
    { key: 'mcv', label: 'MCV', cat: 'huyet_hoc', core: false, unit: 'fL', patterns: [/\bmcv\b/] },
    { key: 'mch', label: 'MCH', cat: 'huyet_hoc', core: false, unit: 'pg', patterns: [/\bmch\b(?!c)/] },
    { key: 'mchc', label: 'MCHC', cat: 'huyet_hoc', core: false, unit: 'g/L', patterns: [/\bmchc\b/] },
    { key: 'plt', label: 'PLT', cat: 'huyet_hoc', core: true, trendable: true, unit: 'K/uL',
      patterns: [/\bplt\b/, /plt-[iof]\b/, /so luong tieu cau/, /^tieu cau$/] },
    { key: 'mpv', label: 'MPV', cat: 'huyet_hoc', core: false, unit: 'fL', patterns: [/\bmpv\b/] },
    { key: 'pct_cbc', label: 'Plateletcrit', cat: 'huyet_hoc', core: false, onlyInCbc: true, unit: '%',
      patterns: [/\bpct\b/, /the tich khoi tieu cau/] },

    // --- SINH HÓA ---
    { key: 'crp', label: 'CRP', cat: 'hoa_sinh', core: true, trendable: true, unit: 'mg/L',
      patterns: [/\bcrp\b/, /c-reactive protein/, /protein phan ung c/] },
    { key: 'pct', label: 'PCT', cat: 'hoa_sinh', core: true, trendable: true, excludeInCbc: true, unit: 'ng/mL',
      patterns: [/procalcitonin/, /\bpct\b/] },
    { key: 'lactate', label: 'Lactate', cat: 'hoa_sinh', core: true, trendable: true, unit: 'mmol/L',
      patterns: [/lactat/, /acid lactic/] },
    { key: 'ast', label: 'AST', cat: 'hoa_sinh', core: true, trendable: true, unit: 'U/L',
      patterns: [/\bast\b/, /\bsgot\b/, /\bgot\b/] },
    { key: 'alt', label: 'ALT', cat: 'hoa_sinh', core: true, trendable: true, unit: 'U/L',
      patterns: [/\balt\b/, /\bsgpt\b/, /\bgpt\b/] },
    { key: 'ggt', label: 'GGT', cat: 'hoa_sinh', core: false, trendable: false, unit: 'U/L',
      patterns: [/\bggt\b/, /gamma-?\s*gt/] },
    { key: 'bili_tp', label: 'Bili TP', cat: 'hoa_sinh', core: true, trendable: true, unit: 'µmol/L',
      patterns: [/bilirubin\s*(toan phan|tp)/, /\bt-?bil\b/, /total bilirubin/] },
    { key: 'bili_tt', label: 'Bili TT', cat: 'hoa_sinh', core: false, trendable: false, unit: 'µmol/L',
      patterns: [/bilirubin\s*(truc tiep|tt)/, /\bd-?bil\b/, /direct bilirubin/] },
    { key: 'ure', label: 'Ure', cat: 'hoa_sinh', core: true, trendable: false, unit: 'mmol/L',
      patterns: [/\bure\b/, /\burea\b/, /\bbun\b/] },
    { key: 'cre', label: 'Cre', cat: 'hoa_sinh', core: true, trendable: true, unit: 'µmol/L',
      patterns: [/creatinin/, /\bcrea?\b/] },
    { key: 'egfr', label: 'eGFR', cat: 'hoa_sinh', core: false, trendable: false, unit: 'mL/ph',
      patterns: [/\begfr\b/, /\bmdrd\b/, /ckd-?epi/, /muc loc cau than/] },
    { key: 'alb', label: 'Alb', cat: 'hoa_sinh', core: true, trendable: false, unit: 'g/L',
      patterns: [/albumin/, /\balb\b/] },
    { key: 'glu', label: 'Glu', cat: 'hoa_sinh', core: true, trendable: true, unit: 'mmol/L',
      patterns: [/glucose/, /duong huyet/, /duong mau/, /\bglu\b/] },
    { key: 'hba1c', label: 'HbA1c', cat: 'hoa_sinh', core: false, unit: '%', patterns: [/hba1c/] },
    { key: 'ferritin', label: 'Ferritin', cat: 'hoa_sinh', core: false, unit: 'ng/mL', patterns: [/ferritin/] },
    { key: 'troponin', label: 'Troponin', cat: 'hoa_sinh', core: true, trendable: true,
      patterns: [/troponin/] },
    { key: 'ntprobnp', label: 'NT-proBNP', cat: 'hoa_sinh', core: true,
      patterns: [/nt-?\s*pro\s*bnp/, /\bbnp\b/] },
    { key: 'amylase', label: 'Amylase', cat: 'hoa_sinh', core: false, patterns: [/amylase/] },
    { key: 'lipase', label: 'Lipase', cat: 'hoa_sinh', core: false, patterns: [/lipase/] },
    { key: 'ldh', label: 'LDH', cat: 'hoa_sinh', core: false, patterns: [/\bldh\b/] },
    { key: 'acid_uric', label: 'Acid Uric', cat: 'hoa_sinh', core: false, patterns: [/acid uric/, /\buric\b/] },

    // --- ĐIỆN GIẢI & KHÍ MÁU ---
    { key: 'na', label: 'Na', cat: 'dien_giai', core: true, trendable: true, unit: 'mmol/L',
      patterns: [/\bna\+?(\s|$)/, /\bnatri\b/, /\bsodium\b/] },
    { key: 'k', label: 'K', cat: 'dien_giai', core: true, trendable: true, unit: 'mmol/L',
      patterns: [/\bk\+?(\s|$)/, /\bkali\b/, /\bpotassium\b/] },
    { key: 'cl', label: 'Cl', cat: 'dien_giai', core: true, trendable: false, unit: 'mmol/L',
      patterns: [/\bcl-?(\s|$)/, /\bclo\b/, /clorid/, /chloride/] },
    { key: 'ca', label: 'Ca', cat: 'dien_giai', core: false, trendable: false, unit: 'mmol/L',
      patterns: [/calci\s*(toan phan|tp|mau)?/, /canxi/, /\bca2?\+?\b/] },
    { key: 'ph', label: 'pH', cat: 'dien_giai', core: true, trendable: true,
      patterns: [/^ph\b/, /\bph\s*mau/, /\bph\s*dm/] },
    { key: 'pao2', label: 'PaO2', cat: 'dien_giai', core: true, trendable: true, patterns: [/\bpao2\b/, /\bpo2\b/] },
    { key: 'paco2', label: 'PaCO2', cat: 'dien_giai', core: true, trendable: true, patterns: [/\bpaco2\b/, /\bpco2\b/] },
    { key: 'hco3', label: 'HCO3-', cat: 'dien_giai', core: true, trendable: true, patterns: [/\bhco3/, /bicarbonat/] },

    // --- ĐÔNG MÁU ---
    { key: 'pt_pct', label: 'PT%', cat: 'dong_mau', core: true, trendable: true, unit: '%', suffix: '%',
      patterns: [/ty le prothrombin/, /prothrombin.*%/, /\bpt\s*%/, /\btq\s*%/] },
    { key: 'inr', label: 'INR', cat: 'dong_mau', core: true, trendable: true,
      patterns: [/\binr\b/, /pt-?inr/] },
    { key: 'pt_s', label: 'PT(s)', cat: 'dong_mau', core: false, trendable: false, unit: 's',
      patterns: [/thoi gian prothrombin.*\(s\)/, /\bpt\s*\(s\)/, /^pt\s*giay/, /^tq\s*\(s\)/] },
    { key: 'aptt', label: 'aPTT', cat: 'dong_mau', core: true, trendable: false, unit: 's',
      patterns: [/\baptt\b/, /\btck\b/, /thromboplastin/] },
    { key: 'fib', label: 'Fib', cat: 'dong_mau', core: false, unit: 'g/L', patterns: [/fibrinogen/] },
    { key: 'ddimer', label: 'D-dimer', cat: 'dong_mau', core: true, unit: 'ng/mL', patterns: [/d-?\s*dimer/] }
  ];

  // Làm sạch tên dịch vụ HIS ISOFH (gỡ ghi chú BHYT trong [...], cụm máy móc dư thừa)
  function cleanServiceName(rawName) {
    if (!rawName) return '';
    return String(rawName)
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\(bằng\s+máy[^)]*\)/gi, ' ')
      .replace(/bằng\s+máy\s+(?:đếm\s+laser|tự\s+động|bán\s+tự\s+động)/gi, ' ')
      .replace(/\(\s*các\s+tên\s+khác\s*:[^)]*\)/gi, ' ')
      .replace(/\(\s*tên\s+khác\s*:[^)]*\)/gi, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\s*,\s*$/, '')
      .trim();
  }

  function isNoiseService(rawName, cleanedName) {
    const f1 = foldVietnamese(rawName || '').trim();
    const f2 = foldVietnamese(cleanedName || '').trim();
    if (!f2) return true;
    return NOISE_SERVICE_PATTERNS.some(re => re.test(f1) || re.test(f2));
  }

  function normalizeGroupCategory(groupName, parentName) {
    const f = foldVietnamese(`${groupName || ''} ${parentName || ''}`);
    if (/mien dich|huyet thanh|vi sinh|test nhanh/.test(f)) return 'mien_dich';
    if (/huyet hoc|te bao mau|cong thuc mau/.test(f)) return 'huyet_hoc';
    if (/dong mau|prothrombin|thromboplastin/.test(f)) return 'dong_mau';
    if (/dien giai|khi mau|ion do/.test(f)) return 'dien_giai';
    if (/hoa sinh|sinh hoa/.test(f)) return 'hoa_sinh';
    if (/nuoc tieu/.test(f)) return 'nuoc_tieu';
    return 'khac';
  }

  function isInsideCbcContext(groupName, parentName, unit) {
    const f = foldVietnamese(`${groupName || ''} ${parentName || ''}`);
    const u = foldVietnamese(unit || '').trim();
    if (/tong phan tich te bao mau|cong thuc mau|huyet hoc/.test(f)) return true;
    if (u === '%' && /tieu cau/.test(f)) return true;
    return false;
  }

  function identifyLabDef(serviceName, groupName, parentName, unit) {
    const cleaned = cleanServiceName(serviceName);
    const foldedClean = foldVietnamese(cleaned);
    const foldedRaw = foldVietnamese(serviceName || '');
    const inCbc = isInsideCbcContext(groupName, parentName, unit);

    for (const def of LAB_DEFS) {
      if (def.onlyInCbc && !inCbc) continue;
      if (def.excludeInCbc && inCbc) continue;
      if (def.patterns.some(re => re.test(foldedClean) || re.test(foldedRaw))) {
        return { def, cleanedName: cleaned };
      }
    }

    // Fallback: tạo định danh chung cho các xét nghiệm ngoài từ điển để không bỏ sót
    const fallbackCat = normalizeGroupCategory(groupName, parentName);
    const shortLabel = cleaned
      .replace(/^Định\s+lượng\s+/i, '')
      .replace(/^Đo\s+hoạt\s+độ\s+/i, '')
      .replace(/^Xét\s+nghiệm\s+/i, '')
      .replace(/^Test\s+nhanh\s+/i, '')
      .trim() || cleaned;

    return {
      def: {
        key: 'other_' + foldVietnamese(shortLabel).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32),
        label: shortLabel.length > 28 ? shortLabel.slice(0, 26).trim() + '…' : shortLabel,
        cat: fallbackCat,
        core: fallbackCat === 'mien_dich',
        trendable: false,
        qualitative: fallbackCat === 'mien_dich',
        isGeneric: true
      },
      cleanedName: cleaned
    };
  }

  // Parse cột Giá trị tham chiếu ISOFH: VD `["< 1"]`, `["( 0.63 - 2.44 )"]`, `["5-37"]`, `["2.8-7.2"]`
  function parseRefRange(refRaw) {
    if (!refRaw) return null;
    let text = String(refRaw).trim();
    if (!text) return null;

    // Bóc JSON array string như `["( 0.63 - 2.44 )"]`
    if (text.startsWith('[') && text.endsWith(']')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          text = parsed.filter(Boolean).join('; ').trim();
        }
      } catch {
        text = text.replace(/^\[\s*"?/, '').replace(/"?\s*\]$/, '').trim();
      }
    }
    text = text.replace(/^["'()\s]+|["'()\s]+$/g, '').trim();
    if (!text) return null;

    // Khoảng a - b (VD: "0.63 - 2.44", "5-37", "2.8 – 7.2")
    const rangeMatch = text.match(/([0-9]+(?:[.,][0-9]+)?)\s*[-–—~]\s*([0-9]+(?:[.,][0-9]+)?)/);
    if (rangeMatch) {
      const min = parseFloat(rangeMatch[1].replace(',', '.'));
      const max = parseFloat(rangeMatch[2].replace(',', '.'));
      if (Number.isFinite(min) && Number.isFinite(max) && max >= min) {
        return { min, max, raw: text };
      }
    }

    // Ngưỡng trên: "< 1", "<= 5", "≤ 40"
    const ltMatch = text.match(/^(?:<|<=|≤)\s*([0-9]+(?:[.,][0-9]+)?)/);
    if (ltMatch) {
      const max = parseFloat(ltMatch[1].replace(',', '.'));
      if (Number.isFinite(max)) return { min: null, max, raw: text };
    }

    // Ngưỡng dưới: "> 60", ">= 70", "≥ 60"
    const gtMatch = text.match(/^(?:>|>=|≥)\s*([0-9]+(?:[.,][0-9]+)?)/);
    if (gtMatch) {
      const min = parseFloat(gtMatch[1].replace(',', '.'));
      if (Number.isFinite(min)) return { min, max: null, raw: text };
    }

    return { min: null, max: null, raw: text };
  }

  function parseNumericValue(rawStr) {
    if (rawStr === null || rawStr === undefined) return null;
    const s = String(rawStr).trim();
    if (!s) return null;
    // Chỉ nhận chuỗi số đơn thuần (có thể kèm dấu <, >, <=, >=)
    const m = s.match(/^(?:[<>≤≥]=?\s*)?(-?[0-9]+(?:[.,][0-9]+)*)$/);
    if (!m) return null;
    let numPart = m[1];
    // Dấu chấm hàng nghìn (VD "85.000", "120,000")
    if (/^[1-9]\d{0,2}([.,]\d{3})+$/.test(numPart)) {
      numPart = numPart.replace(/[.,]/g, '');
    } else {
      numPart = numPart.replace(',', '.');
    }
    const val = parseFloat(numPart);
    return Number.isFinite(val) ? val : null;
  }

  function normalizeNumericForKey(key, val, unit) {
    if (val === null || !Number.isFinite(val)) return null;
    const u = foldVietnamese(unit || '').replace(/\s+/g, '');
    if (key === 'plt') {
      if (val >= 2000 || /^\/?(mm3|ul|µl)$/.test(u)) {
        return Math.round((val / 1000) * 10) / 10;
      }
      return Math.round(val * 10) / 10;
    }
    if (key === 'wbc') {
      if (val >= 500 || /^\/?(mm3|ul|µl)$/.test(u)) {
        return Math.round((val / 1000) * 100) / 100;
      }
      return Math.round(val * 100) / 100;
    }
    if (key === 'hct') {
      if (/l\/l/.test(u) || (val >= 0.1 && val <= 0.8)) {
        return Math.round(val * 1000) / 10;
      }
      return Math.round(val * 10) / 10;
    }
    if (key === 'hb') {
      if (/^g\/l$/.test(u) || val >= 35) {
        return Math.round((val / 10) * 10) / 10;
      }
      return Math.round(val * 10) / 10;
    }
    return val;
  }

  function formatCompactQualitative(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const f = foldVietnamese(s);
    if (f === 'am tinh' || f === 'negative' || f === 'non-reactive' || f === 'nonreactive') return '(-)';
    if (f === 'duong tinh' || f === 'positive' || f === 'reactive') return '(+)';
    return s
      .replace(/ÂM\s*TÍNH/gi, '(-)')
      .replace(/DƯƠNG\s*TÍNH/gi, '(+)')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function evaluateAbnormality(rawStr, numVal, refRange, cssAbnormal, cssDirection) {
    const s = String(rawStr || '').trim();
    const f = foldVietnamese(s);

    // 1. Định tính dương tính (VD "DƯƠNG TÍNH", "IgM(-), IgG(+)", "Positive")
    if (numVal === null) {
      const hasPositive = /duong tinh|positive|\(\+\)|reactive(?!.*non)/.test(f) && !/non-?reactive/.test(f);
      if (hasPositive) {
        return { abnormal: true, direction: 'pos' };
      }
      if (cssAbnormal) {
        return { abnormal: true, direction: cssDirection || 'pos' };
      }
      return { abnormal: false, direction: '' };
    }

    // 2. Đối chiếu số học với Giá trị tham chiếu
    if (refRange) {
      if (refRange.max !== null && numVal > refRange.max) {
        return { abnormal: true, direction: 'high' };
      }
      if (refRange.min !== null && numVal < refRange.min) {
        return { abnormal: true, direction: 'low' };
      }
      // Nếu nằm hoàn toàn trong khoảng tham chiếu nhưng HIS vẫn tô màu thì giữ cờ HIS
      if (cssAbnormal) {
        return { abnormal: true, direction: cssDirection || 'abn' };
      }
      return { abnormal: false, direction: '' };
    }

    // 3. Fallback khi thiếu cột tham chiếu: dùng cờ CSS từ HIS
    if (cssAbnormal) {
      return { abnormal: true, direction: cssDirection || 'abn' };
    }
    return { abnormal: false, direction: '' };
  }

  function formatNumberDisplay(val, def) {
    if (val === null || val === undefined) return '';
    // Giữ số gọn đẹp (VD: 94.0 -> 94, 103.7 -> 103.7, 3.56 -> 3.56)
    const rounded = Math.round(val * 100) / 100;
    const str = String(rounded);
    return def?.suffix ? `${str}${def.suffix}` : str;
  }

  function dirArrow(direction) {
    if (direction === 'high') return '↑';
    if (direction === 'low') return '↓';
    return '';
  }

  function parseDateToSortKey(dateStr, timeStr) {
    const dm = String(dateStr || '').match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/);
    let y = '0000', m = '00', d = '00';
    if (dm) {
      d = dm[1].padStart(2, '0');
      m = dm[2].padStart(2, '0');
      y = dm[3].length === 2 ? '20' + dm[3] : dm[3];
    }
    const tm = String(timeStr || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    let hh = '00', mm = '00', ss = '00';
    if (tm) {
      hh = tm[1].padStart(2, '0');
      mm = tm[2].padStart(2, '0');
      ss = (tm[3] || '00').padStart(2, '0');
    }
    return `${y}${m}${d}${hh}${mm}${ss}`;
  }

  function shortDateLabel(dateStr) {
    const dm = String(dateStr || '').match(/(\d{1,2})[\/-](\d{1,2})/);
    if (!dm) return dateStr || '';
    return `${dm[1].padStart(2, '0')}/${dm[2].padStart(2, '0')}`;
  }

  function shortTimeLabel(timeStr) {
    const tm = String(timeStr || '').match(/(\d{1,2}):(\d{2})/);
    if (!tm) return '';
    return `${tm[1].padStart(2, '0')}:${tm[2]}`;
  }

  // ============================================================================
  // HÀM CHÍNH: CHUẨN HÓA MA TRẬN & TẠO 3 CHẾ ĐỘ TÓM TẮT + MẢNG DENGUE TRENDS
  // ============================================================================
  function summarizeHisMatrix(matrix, options = {}) {
    const opts = {
      mode: options.mode || 'compact', // 'compact' | 'full' | 'abnormal'
      includeDates: options.includeDates !== false,
      todayDate: options.todayDate || '', // 'DD/MM/YYYY'
      maxTrendPoints: options.maxTrendPoints || 4
    };

    const rawCols = Array.isArray(matrix?.timeColumns) ? matrix.timeColumns : [];
    const normalizedCols = rawCols.map((c, idx) => {
      const date = c.date || '';
      const time = c.time || '';
      return {
        origIndex: idx,
        date,
        shortDate: c.shortDate || shortDateLabel(date),
        time,
        shortTime: c.shortTime || shortTimeLabel(time),
        sortKey: c.sortKey || parseDateToSortKey(date, time)
      };
    });

    // Sắp xếp cột thời gian tăng dần (cũ → mới)
    const sortedCols = [...normalizedCols].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    const latestDate = sortedCols.length ? sortedCols[sortedCols.length - 1].date : opts.todayDate;
    const referenceDate = opts.todayDate || latestDate;

    const itemsByKey = new Map();
    const orderedItems = [];

    const rawRows = Array.isArray(matrix?.rows) ? matrix.rows : [];
    for (const row of rawRows) {
      if (!row || row.isParentContainer) continue;
      const cleanedName = cleanServiceName(row.serviceName);
      const rawVals = Array.isArray(row.values) ? row.values : [];
      const nonEmptyVals = rawVals.filter(v => v && String(v.raw || '').trim() !== '');
      if (nonEmptyVals.length === 0) continue;
      if (isNoiseService(row.serviceName, cleanedName)) continue;

      const { def } = identifyLabDef(row.serviceName, row.group, row.parentName, row.unit);
      const refRange = parseRefRange(row.refRaw);

      // Map giá trị theo thứ tự thời gian đã sắp xếp
      const valByOrigCol = new Map();
      for (const v of nonEmptyVals) {
        valByOrigCol.set(v.colIndex, v);
      }

      const points = [];
      for (const col of sortedCols) {
        const cell = valByOrigCol.get(col.origIndex);
        if (!cell) continue;
        const rawText = String(cell.raw || '').trim();
        if (!rawText) continue;
        const rawNum = parseNumericValue(rawText);
        const normNum = rawNum !== null ? normalizeNumericForKey(def.key, rawNum, row.unit) : null;
        // Lưu ý: đối chiếu tham chiếu bằng rawNum (cùng đơn vị với cột tham chiếu của HIS)
        const evalRes = evaluateAbnormality(rawText, rawNum, refRange, !!cell.cssAbnormal, cell.cssDirection || '');
        const displayVal = normNum !== null
          ? formatNumberDisplay(normNum, def)
          : formatCompactQualitative(rawText);

        points.push({
          colIndex: col.origIndex,
          date: col.date,
          shortDate: col.shortDate,
          time: col.shortTime,
          sortKey: col.sortKey,
          raw: rawText,
          rawNum,
          val: normNum,
          display: displayVal,
          abnormal: evalRes.abnormal,
          direction: evalRes.direction
        });
      }

      if (points.length === 0) continue;

      if (itemsByKey.has(def.key)) {
        // Gộp nếu cùng chỉ số xuất hiện nhiều dòng (theo sortKey không trùng)
        const existing = itemsByKey.get(def.key);
        const seenKeys = new Set(existing.points.map(p => p.sortKey));
        for (const pt of points) {
          if (!seenKeys.has(pt.sortKey)) {
            existing.points.push(pt);
            seenKeys.add(pt.sortKey);
          }
        }
        existing.points.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
        existing.latest = existing.points[existing.points.length - 1];
        existing.anyAbnormal = existing.points.some(p => p.abnormal);
      } else {
        const entry = {
          key: def.key,
          label: def.label,
          cat: def.cat,
          core: !!def.core,
          trendable: !!def.trendable,
          qualitative: !!def.qualitative,
          isGeneric: !!def.isGeneric,
          unit: row.unit || def.unit || '',
          refRange,
          points,
          latest: points[points.length - 1],
          anyAbnormal: points.some(p => p.abnormal)
        };
        itemsByKey.set(def.key, entry);
        orderedItems.push(entry);
      }
    }

    // Format 1 item thành chuỗi hiển thị
    function formatItemString(item, modeForItem = opts.mode) {
      const pts = item.points;
      const latest = item.latest;
      const arrow = dirArrow(latest.direction);
      const showSeries = pts.length >= 2 && (item.trendable || item.anyAbnormal || modeForItem === 'full');

      let valText = '';
      let dateTag = '';

      if (showSeries) {
        const slicePts = (modeForItem === 'full' || pts.length <= opts.maxTrendPoints)
          ? pts
          : [pts[0], ...pts.slice(-(opts.maxTrendPoints - 1))];
        valText = slicePts.map(p => p.display).join(' → ');
        if (arrow) valText += ` ${arrow}`;

        if (opts.includeDates) {
          const firstDate = slicePts[0].shortDate;
          const lastDate = slicePts[slicePts.length - 1].shortDate;
          if (firstDate && lastDate) {
            if (firstDate !== lastDate) {
              dateTag = ` (${firstDate}→${lastDate})`;
            } else if (slicePts[slicePts.length - 1].date !== referenceDate) {
              dateTag = ` (${lastDate})`;
            }
          }
        }
      } else {
        valText = latest.display + (arrow ? ` ${arrow}` : '');
        if (opts.includeDates && latest.shortDate && latest.date && latest.date !== referenceDate) {
          dateTag = ` (${latest.shortDate})`;
        }
      }

      return `${item.label} ${valText}${dateTag}`.trim();
    }

    // Gộp cặp quen thuộc nếu cùng 1 mốc (VD AST/ALT: 103.7/94.0 ↑ (22/12), Na/K/Cl: 136/3.8/101)
    function tryFormatPair(keys, pairLabel, usedSet, allowNormal = true) {
      const items = keys.map(k => itemsByKey.get(k)).filter(Boolean);
      if (items.length !== keys.length) return null;
      if (items.some(it => usedSet.has(it.key))) return null;
      // Chỉ gộp cặp khi mỗi chỉ số chỉ có 1 mốc và cùng ngày
      if (items.some(it => it.points.length > 1)) return null;
      const firstDate = items[0].latest.date;
      if (items.some(it => it.latest.date !== firstDate)) return null;
      const anyAbn = items.some(it => it.latest.abnormal);
      if (!allowNormal && !anyAbn) return null;

      items.forEach(it => usedSet.add(it.key));
      const vals = items.map(it => it.latest.display).join('/');
      const arrows = [...new Set(items.map(it => dirArrow(it.latest.direction)).filter(Boolean))].join('');
      const dateTag = (opts.includeDates && items[0].latest.shortDate && firstDate && firstDate !== referenceDate)
        ? ` (${items[0].latest.shortDate})`
        : '';
      return {
        text: `${pairLabel} ${vals}${arrows ? ' ' + arrows : ''}${dateTag}`,
        abnormal: anyAbn
      };
    }

    // Tạo bản tóm tắt cho 1 chế độ cụ thể
    function buildSummaryForMode(mode) {
      const lines = [];
      const used = new Set();

      // 1. MIỄN DỊCH / TEST NHANH
      const immuneItems = orderedItems.filter(it => it.cat === 'mien_dich');
      if (immuneItems.length > 0) {
        const filteredImmune = mode === 'abnormal'
          ? immuneItems.filter(it => it.anyAbnormal || /dengue/.test(it.key))
          : immuneItems;
        if (filteredImmune.length > 0) {
          filteredImmune.forEach(it => used.add(it.key));
          // Gom gọn Dengue NS1 + IgM/IgG nếu cùng ngày
          const parts = filteredImmune.map(it => formatItemString(it, mode));
          lines.push(`Miễn dịch: ${parts.join(', ')}`);
        }
      }

      if (mode === 'full') {
        // CHẾ ĐỘ ĐẦY ĐỦ: Tách rõ từng nhóm
        const groupOrder = [
          { cat: 'huyet_hoc', title: 'CTM' },
          { cat: 'hoa_sinh', title: 'Sinh hóa' },
          { cat: 'dien_giai', title: 'Điện giải/KMĐM' },
          { cat: 'dong_mau', title: 'Đông máu' },
          { cat: 'nuoc_tieu', title: 'Nước tiểu' },
          { cat: 'khac', title: 'Khác' }
        ];
        for (const g of groupOrder) {
          const gItems = orderedItems.filter(it => it.cat === g.cat && !used.has(it.key));
          if (gItems.length === 0) continue;
          const parts = [];
          if (g.cat === 'hoa_sinh') {
            const astAlt = tryFormatPair(['ast', 'alt'], 'AST/ALT', used, true);
            if (astAlt) parts.push(astAlt.text);
            const bili = tryFormatPair(['bili_tp', 'bili_tt'], 'Bili TP/TT', used, true);
            if (bili) parts.push(bili.text);
            const ureCre = tryFormatPair(['ure', 'cre'], 'Ure/Cre', used, true);
            if (ureCre) parts.push(ureCre.text);
          } else if (g.cat === 'dien_giai') {
            const dgd = tryFormatPair(['na', 'k', 'cl'], 'Na/K/Cl', used, true);
            if (dgd) parts.push(dgd.text);
          } else if (g.cat === 'dong_mau') {
            const ptInr = tryFormatPair(['pt_pct', 'inr'], 'PT/INR', used, true);
            if (ptInr) parts.push(ptInr.text);
          }
          for (const it of gItems) {
            if (used.has(it.key)) continue;
            used.add(it.key);
            parts.push(formatItemString(it, 'full'));
          }
          if (parts.length) lines.push(`${g.title}: ${parts.join(', ')}`);
        }
        return lines.join('\n');
      }

      // 2. HUYẾT HỌC (CTM)
      const cbcOrder = ['wbc', 'neu_pct', 'hb', 'hct', 'plt'];
      const cbcItems = orderedItems.filter(it => it.cat === 'huyet_hoc');
      if (cbcItems.length > 0) {
        const cbcParts = [];
        for (const key of cbcOrder) {
          const it = itemsByKey.get(key);
          if (!it) continue;
          if (mode === 'abnormal' && !it.anyAbnormal && !(it.points.length >= 2 && (key === 'hct' || key === 'plt' || key === 'wbc'))) {
            continue;
          }
          used.add(it.key);
          cbcParts.push(formatItemString(it, mode));
        }
        // Thêm các chỉ số CTM khác nếu bất thường
        for (const it of cbcItems) {
          if (used.has(it.key)) continue;
          if (it.anyAbnormal) {
            used.add(it.key);
            cbcParts.push(formatItemString(it, mode));
          }
        }
        if (cbcParts.length > 0) {
          lines.push(`CTM: ${cbcParts.join(', ')}`);
        }
      }

      // 3. BẤT THƯỜNG NỔI BẬT (Sinh hóa, Điện giải, Đông máu, Khác)
      const abnParts = [];
      const normParts = [];

      // Cặp ưu tiên AST/ALT, Bili TP/TT, Ure/Cre, Na/K/Cl, PT/INR
      const pairDefs = [
        { keys: ['ast', 'alt'], label: 'AST/ALT' },
        { keys: ['bili_tp', 'bili_tt'], label: 'Bili TP/TT' },
        { keys: ['ure', 'cre'], label: 'Ure/Cre' },
        { keys: ['na', 'k', 'cl'], label: 'Na/K/Cl' },
        { keys: ['pt_pct', 'inr'], label: 'PT/INR' }
      ];
      for (const pd of pairDefs) {
        const res = tryFormatPair(pd.keys, pd.label, used, true);
        if (!res) continue;
        if (res.abnormal) {
          abnParts.push(res.text);
        } else if (mode === 'compact') {
          normParts.push(res.text);
        }
      }

      const restItems = orderedItems.filter(it => it.cat !== 'mien_dich' && it.cat !== 'huyet_hoc' && !used.has(it.key));
      for (const it of restItems) {
        used.add(it.key);
        if (it.anyAbnormal || (mode === 'abnormal' && it.points.length >= 2 && it.trendable)) {
          abnParts.push(formatItemString(it, mode));
        } else if (mode === 'compact' && (it.core || it.points.length >= 2)) {
          normParts.push(formatItemString(it, mode));
        }
      }

      if (abnParts.length > 0) {
        lines.push(`Bất thường: ${abnParts.join(', ')}`);
      }
      if (mode === 'compact' && normParts.length > 0) {
        lines.push(`Bình thường: ${normParts.join(', ')}`);
      }

      return lines.join('\n');
    }

    // Trích xuất chuỗi mốc Hct & PLT cho Biểu đồ SXH Dengue (dengue_trends)
    const dengueTrends = [];
    const hctItem = itemsByKey.get('hct');
    const pltItem = itemsByKey.get('plt');
    if (hctItem && pltItem) {
      const hctByCol = new Map(hctItem.points.map(p => [p.colIndex, p]));
      const pltByCol = new Map(pltItem.points.map(p => [p.colIndex, p]));
      for (const col of sortedCols) {
        const hp = hctByCol.get(col.origIndex);
        const pp = pltByCol.get(col.origIndex);
        if (hp && pp && hp.val !== null && pp.val !== null) {
          dengueTrends.push({
            date: col.date || referenceDate || '',
            time: col.shortTime || '08:00',
            hct: hp.val,
            tc: pp.val,
            note: 'HIS F4'
          });
        }
      }
    }

    const summaries = {
      compact: buildSummaryForMode('compact'),
      full: buildSummaryForMode('full'),
      abnormal: buildSummaryForMode('abnormal')
    };

    const abnormalCount = orderedItems.filter(it => it.anyAbnormal).length;

    return {
      maNb: String(matrix?.maNb || '').trim(),
      patientName: String(matrix?.patientName || '').trim(),
      sourceUrl: String(matrix?.sourceUrl || '').trim(),
      capturedAt: matrix?.capturedAt || new Date().toISOString(),
      latestDate,
      timeColumnsCount: sortedCols.length,
      totalLabs: orderedItems.length,
      abnormalCount,
      summary: summaries[opts.mode] || summaries.compact,
      summaries,
      dengueTrends,
      items: orderedItems
    };
  }

  const HisClsSummarizer = {
    foldVietnamese,
    cleanServiceName,
    parseRefRange,
    parseNumericValue,
    summarizeHisMatrix
  };

  if (typeof globalScope !== 'undefined') {
    globalScope.HisClsSummarizer = HisClsSummarizer;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = HisClsSummarizer;
  }
})(typeof window !== 'undefined' ? window : globalThis);
