// ==============================================================================
// DIAGNOSIS ENGINE - MEDWARD PRO
// Phân tích, chuẩn hóa & hỗ trợ chẩn đoán lâm sàng thông minh cho cột (A)
// Quy tắc:
//  1) 03 phân loại chẩn đoán: Bệnh chính ([Chính]), Vấn đề cấp tính ([Cấp]),
//     Mạn tính / Bệnh kèm ([Kèm]) — 1 NB có thể có đủ cả 3 nhóm (>=1 mỗi nhóm)
//  2) Chẩn đoán "Theo dõi" / "T/d" / "TD" -> chưa xác định, không bắt buộc chi tiết
//  3) Chẩn đoán xác định:
//     - NT (Nhiễm trùng) / NTH (Nhiễm trùng huyết) -> cần rõ ngõ vào
//     - SXHD (Sốt xuất huyết Dengue) -> cần rõ ngày (N...) + phân độ:
//         + Không ghi gì -> không DHCB
//         + Có DHCB (+ tùy chọn dấu hiệu cảnh báo trong ngoặc)
//         + Nặng -> rõ thể (Thể sốc, Thể suy tạng [tạng gì?], Thể xuất huyết nặng)
//     - Liên kết tự động 2 chiều với ngày bệnh SXH Dengue (tự nhảy N... mỗi 0h)
// ==============================================================================

(function (global) {
  'use strict';

  const CATEGORY_META = {
    primary: {
      key: 'primary',
      tag: '[Chính]',
      shortLabel: 'Chính',
      fullLabel: 'Bệnh chính',
      cssClass: 'diag-cat-primary'
    },
    acute: {
      key: 'acute',
      tag: '[Cấp]',
      shortLabel: 'Cấp',
      fullLabel: 'Vấn đề cấp tính',
      cssClass: 'diag-cat-acute'
    },
    chronic: {
      key: 'chronic',
      tag: '[Kèm]',
      shortLabel: 'Kèm',
      fullLabel: 'Mạn tính / Bệnh kèm',
      cssClass: 'diag-cat-chronic'
    }
  };

  // Gợi ý ngõ vào thường gặp cho NT / NTH
  const INFECTION_SOURCES = [
    { id: 'tiet_nieu', label: 'Đường tiết niệu', text: 'đường tiết niệu' },
    { id: 'tieu_hoa', label: 'Đường tiêu hóa', text: 'đường tiêu hóa' },
    { id: 'ho_hap', label: 'Đường hô hấp', text: 'đường hô hấp' },
    { id: 'da_mo_mem', label: 'Da - mô mềm', text: 'da - mô mềm' },
    { id: 'duong_mat', label: 'Đường mật', text: 'đường mật' },
    { id: 'o_bung', label: 'Ổ bụng', text: 'ổ bụng' },
    { id: 'tktw', label: 'Thần kinh trung ương', text: 'thần kinh trung ương' },
    { id: 'tai_mui_hong', label: 'Tai mũi họng', text: 'tai mũi họng' },
    { id: 'chua_ro', label: 'Chưa rõ ngõ vào', text: 'chưa rõ ngõ vào', noPrefix: true }
  ];

  // Dấu hiệu cảnh báo SXH Dengue (Bộ Y tế)
  const DENGUE_WARNING_SIGNS = [
    'đau bụng vùng gan',
    'nôn ói nhiều',
    'xuất huyết niêm mạc',
    'gan to > 2cm',
    'Hct tăng, TC giảm nhanh',
    'lừ đừ / vật vã',
    'tiểu ít'
  ];

  // Các thể SXH Dengue nặng & tạng suy
  const DENGUE_SEVERE_TYPES = [
    { id: 'shock', label: 'Thể sốc', text: 'thể sốc' },
    { id: 'organ', label: 'Thể suy tạng', text: 'thể suy tạng' },
    { id: 'bleeding', label: 'Thể xuất huyết nặng', text: 'thể xuất huyết nặng' }
  ];

  const DENGUE_ORGAN_LIST = [
    'gan',
    'thận',
    'thần kinh',
    'tim',
    'hô hấp'
  ];

  // Danh mục gợi ý nhanh 1 chạm cho 7 bệnh lý trọng tâm Khoa Nhiễm & Nội khoa
  const CORE_DISEASE_OPTIONS = {
    pneumonia_type: {
      title: '🫁 Chọn phân loại Viêm phổi',
      placeholder: 'Hoặc gõ phân loại khác...',
      options: ['cộng đồng', 'bệnh viện', 'thở máy', 'hít']
    },
    pneumonia_severity: {
      title: '🫁 Chọn mức độ nặng Viêm phổi',
      placeholder: 'VD: mức độ nặng (CURB-65 = 3)...',
      options: ['mức độ nhẹ', 'mức độ trung bình', 'mức độ nặng']
    },
    hepatitis_etiology: {
      title: '🧬 Chọn căn nguyên Viêm gan cấp / Tổn thương gan cấp',
      placeholder: 'Hoặc gõ căn nguyên khác (VD: do Paracetamol)...',
      options: ['do siêu vi A', 'do siêu vi B', 'do siêu vi C', 'do siêu vi E', 'do thuốc (DILI)', 'do rượu', 'thiếu máu cục bộ', 'tự miễn', 'chưa rõ nguyên nhân']
    },
    cirrhosis_stage: {
      title: '🫀 Chọn giai đoạn / Child-Pugh Xơ gan',
      placeholder: 'VD: mất bù Child-Pugh B (8đ)...',
      options: ['còn bù (Child-Pugh A)', 'mất bù Child-Pugh B', 'mất bù Child-Pugh C', 'còn bù', 'mất bù']
    },
    cirrhosis_etiology: {
      title: '🫀 Chọn nguyên nhân Xơ gan',
      placeholder: 'Hoặc gõ nguyên nhân khác...',
      options: ['do VGB', 'do VGC', 'do rượu', 'do MASLD (gan nhiễm mỡ)', 'chưa rõ nguyên nhân']
    },
    meningitis_etiology: {
      title: '🧠 Chọn căn nguyên nghĩ do — Viêm màng não',
      placeholder: 'Hoặc gõ căn nguyên cụ thể...',
      options: ['nghĩ do vi khuẩn (mủ)', 'nghĩ do siêu vi', 'nghĩ do lao', 'nghĩ do nấm (Cryptococcus)', 'nghĩ do ký sinh trùng', 'chưa rõ căn nguyên']
    },
    cellulitis_site: {
      title: '🩹 Chọn vị trí giải phẫu — Viêm mô tế bào',
      placeholder: 'Hoặc gõ vị trí khác (VD: vùng mặt, đùi (P))...',
      options: ['cẳng chân (P)', 'cẳng chân (T)', 'bàn chân (P)', 'bàn chân (T)', 'cẳng tay (P)', 'cẳng tay (T)', 'bàn tay (P)', 'bàn tay (T)', 'vùng mặt', 'đùi (P)', 'đùi (T)']
    },
    copd_severity: {
      title: '🌬️ Chọn mức độ Đợt cấp COPD',
      placeholder: 'VD: mức độ nặng, có suy hô hấp...',
      options: ['mức độ nhẹ', 'mức độ trung bình', 'mức độ nặng', 'mức độ nguy kịch']
    },
    asthma_severity: {
      title: '🌬️ Chọn mức độ Cơn hen phế quản',
      placeholder: 'Hoặc gõ mức độ cụ thể...',
      options: ['mức độ nhẹ - trung bình', 'mức độ nặng', 'mức độ nguy kịch']
    },
    ckd_stage: {
      title: '🫘 Chọn giai đoạn Bệnh thận mạn (CKD)',
      placeholder: 'VD: G3b (eGFR 38 ml/phút)...',
      options: ['G2', 'G3a', 'G3b', 'G4', 'G5 (chưa lọc máu)', 'G5 (lọc máu chu kỳ)']
    },
    hf_class: {
      title: '❤️ Chọn phân độ NYHA / EF — Suy tim',
      placeholder: 'VD: NYHA III, EF 35%...',
      options: ['NYHA II', 'NYHA III', 'NYHA IV', 'EF giảm (HFrEF)', 'EF bảo tồn (HFpEF)', 'EF giảm nhẹ (HFmrEF)']
    },
    hbv_treatment: {
      title: '🧬 Tình trạng điều trị Viêm gan B mạn',
      placeholder: 'VD: đang điều trị TDF 2 năm...',
      options: ['đang điều trị TDF', 'đang điều trị TAF', 'đang điều trị ETV', 'chưa điều trị kháng virus', 'ngưng thuốc / không tuân thủ']
    },
    htn_crisis: {
      title: '🚨 Phân loại Cơn Tăng huyết áp',
      placeholder: 'VD: cấp cứu (xuất huyết não)...',
      options: ['khẩn cấp', 'cấp cứu (tổn thương não)', 'cấp cứu (phù phổi cấp / tim)', 'cấp cứu (tổn thương thận)', 'cấp cứu (bóc tách ĐMC)']
    },
    dm_acute_severity: {
      title: '🚨 Chọn mức độ Biến chứng cấp Đái tháo đường',
      placeholder: 'Hoặc gõ mức độ / diễn tiến...',
      options: ['mức độ nhẹ', 'mức độ trung bình', 'mức độ nặng']
    }
  };

  // ============================================================================
  // HELPER FUNCTIONS
  // ============================================================================

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripHtmlTags(str) {
    if (!str) return '';
    return String(str).replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, '');
  }

  function removeDiacritics(str) {
    if (!str) return '';
    return String(str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();
  }

  function isMetricsLine(line) {
    const plain = stripHtmlTags(line).trim();
    return /^[—\-–]\s*\[Chỉ số\]:/i.test(plain);
  }

  // Tách phần tiền tố số thứ tự / gạch đầu dòng (VD: "1. ", "- ") khỏi thân dòng
  function splitListPrefix(rawLine) {
    const m = rawLine.match(/^(\s*(?:(?:<b\s+class="med-(?:num|bullet)-prefix"[^>]*>[\s\S]*?<\/b>)|(?:\d{1,2}[.)]\s+)|(?:[-•]\s+)))([\s\S]*)$/i);
    if (m) {
      return { listPrefix: m[1], rest: m[2] };
    }
    return { listPrefix: '', rest: rawLine };
  }

  // Nhận diện tiền tố phân loại 3 nhóm: Chính / Cấp / Kèm
  function extractCategoryPrefix(text) {
    const trimmedStart = text.replace(/^\s+/, '');
    const leadingWs = text.slice(0, text.length - trimmedStart.length);

    // 1. Bệnh chính: [Chính], Chính:, BC:, C:, Bệnh chính:
    let m = trimmedStart.match(/^(?:\[\s*(?:ch[ií]nh|b[eệ]nh\s*ch[ií]nh)\s*\]|(?:b[eệ]nh\s*ch[ií]nh|ch[ií]nh|bc|c)\s*[:\-])\s*/i);
    if (m) {
      return {
        category: 'primary',
        explicit: true,
        rawPrefix: m[0],
        leadingWs,
        body: trimmedStart.slice(m[0].length)
      };
    }

    // 2. Vấn đề cấp tính: [Cấp], Cấp:, Cấp tính:, VĐ:, Vấn đề:, CT:, + (đầu dòng)
    m = trimmedStart.match(/^(?:\[\s*(?:c[aấ]p(?:\s*t[ií]nh)?|v[aấ]n\s*đ[eề](?:\s*c[aấ]p)?)\s*\]|(?:v[aấ]n\s*đ[eề]\s*c[aấ]p\s*t[ií]nh|v[aấ]n\s*đ[eề]|c[aấ]p\s*t[ií]nh|c[aấ]p|vd|vđ|ct)\s*[:\-]|\+\s+)/i);
    if (m) {
      return {
        category: 'acute',
        explicit: true,
        rawPrefix: m[0],
        leadingWs,
        body: trimmedStart.slice(m[0].length)
      };
    }

    // 3. Mạn tính / Bệnh kèm: [Kèm], [Mạn], Kèm:, Bệnh kèm:, BK:, Mạn:, Mạn tính:, MT:, Nền:, / (đầu dòng)
    m = trimmedStart.match(/^(?:\[\s*(?:k[eè]m|b[eệ]nh\s*k[eè]m|m[aạ]n(?:\s*t[ií]nh)?|n[eề]n)\s*\]|(?:b[eệ]nh\s*k[eè]m|m[aạ]n\s*t[ií]nh|b[eệ]nh\s*n[eề]n|k[eè]m|m[aạ]n|n[eề]n|bk|mt)\s*[:\-]|\/\s+)/i);
    if (m) {
      return {
        category: 'chronic',
        explicit: true,
        rawPrefix: m[0],
        leadingWs,
        body: trimmedStart.slice(m[0].length)
      };
    }

    return {
      category: 'primary',
      explicit: false,
      rawPrefix: '',
      leadingWs,
      body: trimmedStart
    };
  }

  // Nhận diện tiền tố "Theo dõi" / "T/d" / "TD"
  function extractSuspectedPrefix(body) {
    const m = body.match(/^(theo\s*d[oõ]i|t\/d|td)\b[\s:.\-]*/i);
    if (m) {
      return {
        isSuspected: true,
        rawPrefix: m[0],
        rest: body.slice(m[0].length)
      };
    }
    return {
      isSuspected: false,
      rawPrefix: '',
      rest: body
    };
  }

  // Kiểm tra 1 đoạn văn bản (đã bỏ HTML) có nêu ngõ vào nhiễm trùng hay chưa
  function detectInfectionInfo(plainBody) {
    const norm = removeDiacritics(plainBody);

    const isSepsis = /\b(?:nth|nhiem\s*(?:trung|khuan)\s*huyet|soc\s*nhiem\s*(?:trung|khuan)|sepsis)\b/i.test(norm);
    const isInfection = !isSepsis && /\b(?:nt|nhiem\s*(?:trung|khuan))\b/i.test(norm);

    if (!isSepsis && !isInfection) return null;

    // 1. Cụm từ đã tự mang sẵn ngõ vào trong tên bệnh
    const implicitSourceRegex = /\bnhiem\s*(?:trung|khuan)\s+(?:tieu|tiet\s*nieu|duong\s*tiet\s*nieu|duong\s*tieu|tieu\s*hoa|duong\s*tieu\s*hoa|ho\s*hap|duong\s*ho\s*hap|phoi|da|mo\s*mem|vet\s*mo|duong\s*mat|o\s*bung|than\s*kinh|tai\s*mui\s*hong|rang\s*ham\s*mat|phu\s*khoa|sinh\s*duc|khop|xuong|mang\s*nao|noi\s*tam\s*mac|catheter|ong\s*thong|huyet\s*(?:do|tu|nghi\s*tu|ngo\s*vao|duong\s*vao))/i;
    // 2. Cú pháp chỉ ngõ vào tường minh: "/ (nghĩ) từ ...", "nghĩ từ ...", "từ ...", "ngõ vào ...", "đường vào ...", "nguồn ...", "chưa rõ ngõ vào"
    const explicitSourceRegex = /(?:(?:\/\s*)?(?:\(?nghi\)?\s*)?(?:tu|ngo\s*vao|duong\s*vao|nguon)\s*(?:duong\s*)?[a-z]{2,}|chua\s*ro\s*(?:ngo\s*vao|duong\s*vao|nguon)|khong\s*ro\s*(?:ngo\s*vao|nguon))/i;

    const hasSource = implicitSourceRegex.test(norm) || explicitSourceRegex.test(norm);

    return {
      kind: isSepsis ? 'NTH' : 'NT',
      label: isSepsis ? 'Nhiễm trùng huyết' : 'Nhiễm trùng',
      hasSource
    };
  }

  // Phân tích chi tiết dòng SXH Dengue
  function detectDengueInfo(plainBody) {
    const norm = removeDiacritics(plainBody);
    const isDengue = /\b(?:sxhd|sxh\s*dengue|sot\s*xuat\s*huyet(?:\s*dengue)?)\b/i.test(norm);
    if (!isDengue) return null;

    // 1. Nhận diện ngày bệnh: (đầu|giữa|cuối)? (N|ngày) (\d{1,2})
    const dayRegex = /(?:(đ[aầ]u|gi[uữ]a|cu[oố]i)\s+)?\b(n|ng[aà]y)\s*(\d{1,2})\b/i;
    const dayMatch = plainBody.match(dayRegex);
    let dayNum = null;
    let dayModifier = ''; // 'đầu' | 'giữa' | 'cuối' | ''
    let dayToken = '';
    if (dayMatch) {
      const parsed = parseInt(dayMatch[3], 10);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 30) {
        dayNum = parsed;
        dayModifier = dayMatch[1] ? dayMatch[1].toLowerCase() : '';
        dayToken = dayMatch[0];
      }
    }

    // 2. Nhận diện phân độ:
    //    - Nặng: có chữ "nặng" hoặc nêu trực tiếp các thể nặng
    const hasShock = /\b(?:th[eể]\s*s[oố]c|s[oố]c\s*sxh|s[oố]c\s*dengue|s[oố]c\s*n[aặ]ng|s[oố]c)\b/i.test(plainBody) && !/\bkh[oô]ng\s*s[oố]c\b/i.test(plainBody);
    const hasOrganFailure = /\b(?:th[eể]\s*suy\s*t[aạ]ng|suy\s*t[aạ]ng|suy\s*đa\s*t[aạ]ng|t[oổ]n\s*th[uươ]ng\s*t[aạ]ng\s*n[aặ]ng)\b/i.test(plainBody);
    const hasSevereBleeding = /\b(?:th[eể]\s*xu[aấ]t\s*huy[eế]t\s*n[aặ]ng|xu[aấ]t\s*huy[eế]t\s*n[aặ]ng|xh\s*n[aặ]ng|xhth\s*n[aặ]ng)\b/i.test(plainBody);

    // Chú ý tránh nhầm "DHCB (sốc)" hoặc "xuất huyết nặng"
    const hasSevereWord = /\bn[aặ]ng\b/i.test(plainBody) && !/\bkh[oô]ng\s*n[aặ]ng\b/i.test(plainBody);
    const hasWarningWord = /(?:c[oó]\s*)?\b(?:dhcb|d[aấ]u\s*hi[eệ]u\s*c[aả]nh\s*b[aá]o)\b/i.test(plainBody) && !/\bkh[oô]ng\s*(?:c[oó]\s*)?(?:dhcb|d[aấ]u\s*hi[eệ]u\s*c[aả]nh\s*b[aá]o)\b/i.test(plainBody);

    const severeTypes = [];
    if (hasShock) severeTypes.push('shock');
    if (hasOrganFailure) severeTypes.push('organ');
    if (hasSevereBleeding) severeTypes.push('bleeding');

    let severity = 'no_warning'; // mặc định không ghi gì = không DHCB
    if (hasSevereWord || severeTypes.length > 0) {
      // Nếu ghi "có DHCB (sốc)" thì ưu tiên kiểm tra xem có ghi "nặng" không hay ghi rõ "thể sốc"
      if (hasWarningWord && !hasSevereWord && !/\bth[eể]\s*(?:s[oố]c|suy\s*t[aạ]ng|xu[aấ]t\s*huy[eế]t)/i.test(plainBody)) {
        severity = 'warning';
      } else {
        severity = 'severe';
      }
    } else if (hasWarningWord) {
      severity = 'warning';
    }

    // Chi tiết DHCB trong ngoặc (nếu có)
    let warningDetail = '';
    if (severity === 'warning') {
      const wm = plainBody.match(/(?:dhcb|d[aấ]u\s*hi[eệ]u\s*c[aả]nh\s*b[aá]o)\s*\(([^)]+)\)/i);
      if (wm) warningDetail = wm[1].trim();
    }

    // Chi tiết tạng suy trong ngoặc hoặc ngay sau "suy tạng"
    let organSpecified = false;
    let organDetail = '';
    if (hasOrganFailure) {
      const om = plainBody.match(/suy\s*(?:đa\s*)?t[aạ]ng\s*\(([^)]+)\)/i);
      if (om && om[1].trim()) {
        organSpecified = true;
        organDetail = om[1].trim();
      } else {
        // Kiểm tra xem có tên tạng đi kèm ngay trong câu (gan, thận, tim, não, thần kinh, hô hấp, phổi, đa tạng)
        const organKw = /\b(?:suy\s*t[aạ]ng[^,\n;]*(?:gan|th[aậ]n|tim|n[aã]o|th[aầ]n\s*kinh|h[oô]\s*h[aấ]p|ph[oổ]i|t[iế]t\s*ni[eệ]u)|suy\s*(?:gan|th[aậ]n|tim|h[oô]\s*h[aấ]p)\s*c[aấ]p|vi[eê]m\s*(?:n[aã]o|c[oơ]\s*tim))\b/i;
        if (organKw.test(plainBody)) {
          organSpecified = true;
        }
      }
    }

    return {
      dayNum,
      dayModifier,
      dayToken,
      severity, // 'no_warning' | 'warning' | 'severe'
      warningDetail,
      severeTypes,
      hasOrganFailure,
      organSpecified,
      organDetail,
      missingDay: dayNum === null,
      missingSevereType: severity === 'severe' && severeTypes.length === 0,
      missingOrganDetail: severity === 'severe' && hasOrganFailure && !organSpecified
    };
  }

  // Kiểm tra thiếu thành phần cho 7 bệnh lý trọng tâm Khoa Nhiễm & Nội khoa
  function detectCoreDiseaseIssues(plainBody, lineIndex) {
    const issues = [];
    const norm = removeDiacritics(plainBody);

    // 1. Viêm phổi (VP / VPCD / VPBV / VPTM)
    if (/\b(?:viem\s*phoi|vpcd|vpbv|vptm|vp)\b/i.test(norm)) {
      const hasType = /(?:cong\s*dong|benh\s*vien|tho\s*may|hit|lien\s*quan\s*y\s*te|vpcd|vpbv|vptm|\bcap\b|\bhap\b|\bvap\b|viem\s*phoi\s*(?:ke|nam|lao|sieu\s*vi|virus|mycoplasma))/i.test(norm);
      const hasSeverity = /(?:muc\s*do\s*(?:nhe|trung\s*binh|nang)|nhe|trung\s*binh|nang|nguy\s*kich|curb[\s\-]*65|psi\s*(?:class|do)?\s*[iv1-5])/i.test(norm);
      if (!hasType) {
        issues.push({
          type: 'pneumonia_type',
          lineIndex,
          level: 'warn',
          short: 'VP: rõ phân loại',
          tooltip: 'Viêm phổi xác định cần ghi rõ phân loại (cộng đồng / bệnh viện / thở máy / hít). Bấm để chọn nhanh.'
        });
      }
      if (!hasSeverity) {
        issues.push({
          type: 'pneumonia_severity',
          lineIndex,
          level: 'warn',
          short: 'VP: thiếu mức độ',
          tooltip: 'Viêm phổi xác định cần ghi rõ mức độ nặng (nhẹ / trung bình / nặng theo CURB-65). Bấm để chọn nhanh.'
        });
      }
    }

    // 2. Viêm gan cấp / Tổn thương gan cấp
    if (/\b(?:vgc|viem\s*gan\s*cap|ton\s*thuong\s*gan\s*cap|suy\s*gan\s*cap)\b/i.test(norm)) {
      const hasEtiology = /(?:do\s+[a-z]{2,}|sieu\s*vi\s*[a-e]|\b(?:hav|hbv|hcv|hev|vga|vgb|dili)\b|thuoc|paracetamol|ruou|tu\s*mien|thieu\s*mau|nhiem\s*doc|chua\s*ro\s*(?:nguyen\s*nhan|can\s*nguyen))/i.test(norm);
      if (!hasEtiology) {
        issues.push({
          type: 'hepatitis_etiology',
          lineIndex,
          level: 'warn',
          short: 'VGC: thiếu căn nguyên',
          tooltip: 'Viêm gan cấp / Tổn thương gan cấp cần ghi rõ căn nguyên (siêu vi A/B/C/E, thuốc, rượu, chưa rõ...). Bấm để chọn nhanh.'
        });
      }
    }

    // 3. Xơ gan
    if (/\b(?:xg|xo\s*gan)\b/i.test(norm)) {
      const hasStage = /(?:child[\s\-]*(?:pugh)?\s*[abc]|con\s*bu|mat\s*bu|giai\s*doan\s*[1-4])/i.test(norm);
      const hasEtiology = /(?:do\s+[a-z]{2,}|\b(?:vgb|vgc|hbv|hcv|masld|nash|nafld)\b|viem\s*gan\s*[bc]|ruou|gan\s*nhiem\s*mo|tu\s*mien|mat\s*nguyen\s*phat|chua\s*ro\s*(?:nguyen\s*nhan|can\s*nguyen))/i.test(norm);
      if (!hasStage) {
        issues.push({
          type: 'cirrhosis_stage',
          lineIndex,
          level: 'warn',
          short: 'Xơ gan: thiếu Child-Pugh',
          tooltip: 'Xơ gan cần ghi rõ giai đoạn (còn bù / mất bù / Child-Pugh A, B, C). Bấm để chọn nhanh.'
        });
      }
      if (!hasEtiology) {
        issues.push({
          type: 'cirrhosis_etiology',
          lineIndex,
          level: 'warn',
          short: 'Xơ gan: thiếu nguyên nhân',
          tooltip: 'Xơ gan cần ghi rõ nguyên nhân (VGB, VGC, rượu, gan nhiễm mỡ, chưa rõ...). Bấm để chọn nhanh.'
        });
      }
    }

    // 4. Viêm màng não
    if (/\b(?:vmn|viem\s*mang\s*nao)\b/i.test(norm)) {
      const hasEtiology = /(?:vi\s*khuan|\bmu\b|sieu\s*vi|virus|\blao\b|\bnam\b|cryptococcus|ky\s*sinh\s*trung|angiostrongylus|lien\s*cau|phe\s*cau|nao\s*mo\s*cau|do\s+[a-z]{2,}|chua\s*ro\s*(?:can\s*nguyen|nguyen\s*nhan))/i.test(norm);
      if (!hasEtiology) {
        issues.push({
          type: 'meningitis_etiology',
          lineIndex,
          level: 'danger',
          short: 'VMN: thiếu căn nguyên',
          tooltip: 'Viêm màng não xác định cần ghi rõ căn nguyên nghĩ do (vi khuẩn/mủ, siêu vi, lao, nấm, ký sinh trùng...). Bấm để chọn nhanh.'
        });
      }
    }

    // 5. Viêm mô tế bào
    if (/\b(?:vmtb|viem\s*mo\s*te\s*bao)\b/i.test(norm)) {
      const hasSite = /(?:cang\s*chan|ban\s*chan|co\s*chan|\bdui\b|\bgoi\b|cang\s*tay|ban\s*tay|canh\s*tay|co\s*tay|khuyu|\bngon\b|\bmat\b|mi\s*mat|\btai\b|\bco\b|\blung\b|\bbung\b|\bnguc\b|\bmong\b|\bben\b|tang\s*sinh\s*mon|vung\s+[a-z]{2,}|\(p\)|\(t\)|\bphai\b|\btrai\b|2\s*ben)/i.test(norm);
      if (!hasSite) {
        issues.push({
          type: 'cellulitis_site',
          lineIndex,
          level: 'warn',
          short: 'VMTB: thiếu vị trí',
          tooltip: 'Viêm mô tế bào cần ghi rõ vị trí giải phẫu (VD: cẳng chân (P), bàn chân (T)...). Bấm để chọn nhanh.'
        });
      }
    }

    // 6. COPD đợt cấp (chỉ nhắc khi là đợt cấp / kịch phát, KHÔNG nhắc COPD nền ổn định)
    if (/(?:\bcopd\b|benh\s*phoi\s*tac\s*nghen\s*man)/i.test(norm) && /(?:dot\s*cap|kich\s*phat)/i.test(norm)) {
      const hasSeverity = /(?:nhe|trung\s*binh|nang|nguy\s*kich|suy\s*ho\s*hap|anthonisen)/i.test(norm);
      if (!hasSeverity) {
        issues.push({
          type: 'copd_severity',
          lineIndex,
          level: 'warn',
          short: 'COPD đợt cấp: thiếu mức độ',
          tooltip: 'Đợt cấp COPD cần ghi rõ mức độ (nhẹ / trung bình / nặng / nguy kịch). Bấm để chọn nhanh.'
        });
      }
    }

    // 7. Cơn hen phế quản (chỉ nhắc khi là cơn hen / đợt cấp, KHÔNG nhắc hen nền ổn định)
    if (/\bhen(?:\s*phe\s*quan)?\b/i.test(norm) && /(?:con\s*hen|dot\s*cap|kich\s*phat|ac\s*tinh)/i.test(norm)) {
      const hasSeverity = /(?:nhe|trung\s*binh|nang|nguy\s*kich|ac\s*tinh|doa\s*ngung\s*tho)/i.test(norm);
      if (!hasSeverity) {
        issues.push({
          type: 'asthma_severity',
          lineIndex,
          level: 'warn',
          short: 'Cơn hen: thiếu mức độ',
          tooltip: 'Cơn hen phế quản cần ghi rõ mức độ (nhẹ - trung bình / nặng / nguy kịch). Bấm để chọn nhanh.'
        });
      }
    }

    // 8. Bệnh thận mạn (CKD) — cần rõ G1–G5 để chỉnh liều kháng sinh
    if (/\b(?:ckd|btm|benh\s*than\s*man|suy\s*than\s*man)\b/i.test(norm)) {
      const hasStage = /(?:\bg[1-5][ab]?\b|giai\s*doan\s*[1-5c]|do\s*[1-5]|giai\s*doan\s*cuoi|loc\s*mau|chay\s*than|\besrd\b)/i.test(norm);
      if (!hasStage) {
        issues.push({
          type: 'ckd_stage',
          lineIndex,
          level: 'warn',
          short: 'CKD: rõ G1–G5',
          tooltip: 'Bệnh thận mạn cần ghi rõ giai đoạn (G1–G5, có lọc máu chu kỳ hay không) để chỉnh liều thuốc/kháng sinh. Bấm chọn nhanh.'
        });
      }
    }

    // 9. Suy tim — cần rõ NYHA hoặc phân loại EF (quan trọng khi bù dịch)
    if (/\bsuy\s*tim\b/i.test(norm)) {
      const hasClass = /(?:\bnyha\b|do\s*[i1-4v]|hfref|hfpef|hfmref|\bef\b|phan\s*suat\s*tong\s*mau|ef\s*giam|ef\s*bao\s*ton)/i.test(norm);
      if (!hasClass) {
        issues.push({
          type: 'hf_class',
          lineIndex,
          level: 'warn',
          short: 'Suy tim: rõ NYHA/EF',
          tooltip: 'Suy tim cần ghi rõ NYHA (I–IV) hoặc phân loại EF (HFrEF / HFpEF) để lưu ý tốc độ dịch truyền. Bấm chọn nhanh.'
        });
      }
    }

    // 10. Viêm gan B mạn — cần rõ tình trạng điều trị kháng virus
    if (/\b(?:vgbm|vgb\s*man|viem\s*gan(?:\s*sieu\s*vi)?\s*b\s*man)\b/i.test(norm)) {
      const hasTx = /(?:dang\s*dieu\s*tri|chua\s*dieu\s*tri|khang\s*virus|ngung\s*thuoc|khong\s*tuan\s*thu|\b(?:tdf|taf|etv)\b|tenofovir|entecavir)/i.test(norm);
      if (!hasTx) {
        issues.push({
          type: 'hbv_treatment',
          lineIndex,
          level: 'warn',
          short: 'VGB mạn: rõ điều trị',
          tooltip: 'Viêm gan B mạn nên ghi rõ đang điều trị kháng virus (TDF/TAF/ETV) hay chưa điều trị. Bấm chọn nhanh.'
        });
      }
    }

    // 11. Cơn Tăng huyết áp (KHÔNG nhắc Tăng huyết áp nền ổn định)
    if (/(?:con\s*(?:tha|tang\s*huyet\s*ap)|tang\s*huyet\s*ap\s*(?:khan\s*cap|cap\s*cuu))/i.test(norm)) {
      const hasCrisisType = /(?:khan\s*cap|cap\s*cuu)/i.test(norm);
      if (!hasCrisisType) {
        issues.push({
          type: 'htn_crisis',
          lineIndex,
          level: 'danger',
          short: 'Cơn THA: khẩn cấp / cấp cứu?',
          tooltip: 'Cơn tăng huyết áp cần phân biệt rõ khẩn cấp hay cấp cứu (kèm tổn thương cơ quan đích). Bấm chọn nhanh.'
        });
      }
    }

    // 12. Biến chứng cấp Đái tháo đường: DKA / HHS / Hạ đường huyết (KHÔNG nhắc ĐTĐ nền ổn định)
    if (/(?:\bdka\b|\bhhs\b|toan\s*ceton|nhiem\s*toan\s*ceton|tang\s*ap\s*luc\s*tham\s*thau|ha\s*duong\s*huyet)/i.test(norm)) {
      const hasSeverity = /(?:nhe|trung\s*binh|nang|hon\s*me|muc\s*do\s*[1-3])/i.test(norm);
      if (!hasSeverity) {
        issues.push({
          type: 'dm_acute_severity',
          lineIndex,
          level: 'danger',
          short: 'Cấp cứu ĐTĐ: thiếu mức độ',
          tooltip: 'Biến chứng cấp Đái tháo đường (DKA / HHS / Hạ đường huyết) cần ghi rõ mức độ (nhẹ / trung bình / nặng). Bấm chọn nhanh.'
        });
      }
    }

    return issues;
  }

  // ============================================================================
  // CHUẨN HÓA VĂN BẢN CHẨN ĐOÁN KHI RỜI Ô (BLUR / SAVE)
  // ============================================================================

  function expandDiagnosisTokensInPlainSegment(segment) {
    if (!segment) return segment;
    let out = segment;

    // 1. SXHD -> Sốt xuất huyết Dengue (chống lặp nếu đã có chữ Dengue ngay sau)
    out = out.replace(/\bsxhd\b(?:\s*dengue\b)?/gi, 'Sốt xuất huyết Dengue');

    // 2. NTH -> Nhiễm trùng huyết
    out = out.replace(/\bnth\b/gi, 'Nhiễm trùng huyết');

    // 3. NT -> Nhiễm trùng (chỉ bung trong cột Chẩn đoán, tránh nhầm nhịp thở ở cột LS)
    //    Không bung nếu đi liền với dấu ":" kiểu "NT: 20"
    out = out.replace(/\bnt\b(?!\s*:\s*\d)/gi, 'Nhiễm trùng');

    // 4. Các viết tắt bệnh lý trọng tâm Khoa Nhiễm & Nội khoa
    out = out.replace(/\bvpcd\b/gi, 'Viêm phổi cộng đồng');
    out = out.replace(/\bvpbv\b/gi, 'Viêm phổi bệnh viện');
    out = out.replace(/\bvptm\b/gi, 'Viêm phổi thở máy');
    out = out.replace(/\bvgc\b/gi, 'Viêm gan cấp');
    out = out.replace(/\bxg\b/gi, 'Xơ gan');
    out = out.replace(/\bvmn\b/gi, 'Viêm màng não');
    out = out.replace(/\bvmtb\b/gi, 'Viêm mô tế bào');
    out = out.replace(/\bvgbm\b/gi, 'Viêm gan B mạn');
    out = out.replace(/\bvgcm\b/gi, 'Viêm gan C mạn');
    out = out.replace(/\brllm\b/gi, 'Rối loạn lipid máu');
    out = out.replace(/\bbttmcb\b/gi, 'Bệnh tim thiếu máu cục bộ');
    out = out.replace(/\bbtm\b/gi, 'Bệnh thận mạn');

    // 5. Chuẩn hóa viết hoa "DHCB"
    out = out.replace(/\bdhcb\b/gi, 'DHCB');

    return out;
  }

  function expandDiagnosisHtmlSafe(text) {
    if (!text) return '';
    if (/<[a-zA-Z\/][^>]*>/.test(text)) {
      return text.split(/(<[^>]+>)/g).map(part => {
        if (part.startsWith('<') && part.endsWith('>')) return part;
        return expandDiagnosisTokensInPlainSegment(part);
      }).join('');
    }
    return expandDiagnosisTokensInPlainSegment(text);
  }

  /**
   * Chuẩn hóa toàn bộ văn bản cột Chẩn đoán (idempotent — chạy nhiều lần ra đúng 1 kết quả)
   */
  function normalizeDiagnosisText(text) {
    if (!text || typeof text !== 'string') return text || '';

    const lines = text.split('\n');
    const normalizedLines = lines.map(rawLine => {
      if (!rawLine.trim() || isMetricsLine(rawLine)) return rawLine;

      const { listPrefix, rest } = splitListPrefix(rawLine);
      const cat = extractCategoryPrefix(rest);

      let prefixOut = listPrefix + cat.leadingWs;
      if (cat.explicit) {
        prefixOut += CATEGORY_META[cat.category].tag + ' ';
      }

      let body = cat.body;
      const susp = extractSuspectedPrefix(body);
      if (susp.isSuspected) {
        body = 'Theo dõi ' + susp.rest.replace(/^\s+/, '');
      }

      // Mở rộng từ viết tắt chuyên biệt cột Chẩn đoán (SXHD, NTH, NT, DHCB)
      body = expandDiagnosisHtmlSafe(body);

      // Chuẩn hóa khoảng trắng thừa trước dấu phẩy
      body = body.replace(/\s+,/g, ',').replace(/,\s*/g, ', ').replace(/\s{2,}/g, ' ').trim();

      // Chuẩn hóa N5 / cuối N5 gọn đẹp trong dòng SXH Dengue
      if (/\b(?:s[oố]t\s*xu[aấ]t\s*huy[eế]t|sxh\s*dengue)/i.test(stripHtmlTags(body))) {
        body = body.replace(/(?:(đ[aầ]u|gi[uữ]a|cu[oố]i)\s+)?\bn\s*(\d{1,2})\b/gi, (m, mod, num) => {
          return (mod ? `${mod.toLowerCase()} ` : '') + `N${num}`;
        });
      }

      return prefixOut + body;
    });

    return normalizedLines.join('\n');
  }

  // ============================================================================
  // PHÂN TÍCH CẤU TRÚC CHẨN ĐOÁN (PARSING & VALIDATION)
  // ============================================================================

  function parseDiagnosis(text) {
    const result = {
      entries: [],
      byCategory: { primary: [], acute: [], chronic: [] },
      warnings: [],
      dengueEntry: null,
      hasExplicitCategories: false
    };

    if (!text || typeof text !== 'string') return result;

    const lines = text.split('\n');
    lines.forEach((rawLine, lineIndex) => {
      const plainFull = stripHtmlTags(rawLine).trim();
      if (!plainFull || isMetricsLine(rawLine)) return;

      const { listPrefix, rest } = splitListPrefix(rawLine);
      const cat = extractCategoryPrefix(rest);
      if (cat.explicit) result.hasExplicitCategories = true;

      const bodyPlain = stripHtmlTags(cat.body).trim();
      if (!bodyPlain) return;

      const susp = extractSuspectedPrefix(bodyPlain);
      const cleanBodyPlain = susp.isSuspected ? susp.rest.trim() : bodyPlain;

      const infection = detectInfectionInfo(cleanBodyPlain);
      const dengue = detectDengueInfo(cleanBodyPlain);

      const entry = {
        lineIndex,
        rawLine,
        listPrefix,
        category: cat.category,
        explicitCategory: cat.explicit,
        isSuspected: susp.isSuspected,
        bodyPlain,
        cleanBodyPlain,
        infection,
        dengue,
        issues: []
      };

      // Chỉ kiểm tra thiếu chi tiết khi KHÔNG phải "Theo dõi"
      if (!entry.isSuspected) {
        if (infection && !infection.hasSource) {
          const issue = {
            type: 'infection_source',
            lineIndex,
            level: infection.kind === 'NTH' ? 'danger' : 'warn',
            kind: infection.kind,
            short: `${infection.kind}: thiếu ngõ vào`,
            tooltip: `${infection.label} xác định cần ghi rõ ngõ vào (VD: nghĩ từ đường tiết niệu). Bấm để chọn nhanh 1 chạm.`
          };
          entry.issues.push(issue);
          result.warnings.push(issue);
        }

        if (dengue) {
          if (dengue.missingDay) {
            const issue = {
              type: 'dengue_day',
              lineIndex,
              level: 'warn',
              short: 'SXHD: thiếu ngày (N...)',
              tooltip: 'Sốt xuất huyết Dengue xác định cần ghi rõ ngày bệnh (VD: N5, cuối N5) để tự động tính & nhảy ngày. Bấm để chọn nhanh.'
            };
            entry.issues.push(issue);
            result.warnings.push(issue);
          }

          if (dengue.missingSevereType) {
            const issue = {
              type: 'dengue_severe_type',
              lineIndex,
              level: 'danger',
              short: 'SXHD nặng: thiếu thể',
              tooltip: 'SXH Dengue nặng cần ghi rõ thể (Thể sốc, Thể suy tạng, Thể xuất huyết nặng — có thể nhiều thể). Bấm để chọn nhanh.'
            };
            entry.issues.push(issue);
            result.warnings.push(issue);
          } else if (dengue.missingOrganDetail) {
            const issue = {
              type: 'dengue_organ',
              lineIndex,
              level: 'danger',
              short: 'Suy tạng: rõ tạng gì?',
              tooltip: 'SXH Dengue thể suy tạng cần ghi rõ tạng suy (VD: gan, thận, thần kinh, tim...). Bấm để chọn nhanh.'
            };
            entry.issues.push(issue);
            result.warnings.push(issue);
          }
        }

        // Kiểm tra 7 bệnh lý trọng tâm Khoa Nhiễm & Nội khoa
        const coreIssues = detectCoreDiseaseIssues(cleanBodyPlain, lineIndex);
        if (coreIssues.length > 0) {
          coreIssues.forEach(issue => {
            entry.issues.push(issue);
            result.warnings.push(issue);
          });
        }
      }

      if (dengue && !result.dengueEntry) {
        result.dengueEntry = entry;
      }

      result.entries.push(entry);
      result.byCategory[entry.category].push(entry);
    });

    return result;
  }

  // ============================================================================
  // ĐỒNG BỘ 2 CHIỀU NGÀY BỆNH SXH DENGUE <-> TEXT CHẨN ĐOÁN
  // ============================================================================

  function shiftIsoDate(isoDate, deltaDays) {
    const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    d.setDate(d.getDate() + deltaDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  /**
   * Trích xuất thông tin ngày khởi phát SXH từ text chẩn đoán
   * Trả về { dayNum, dayModifier, onsetIso, suggestedSession, lineIndex } hoặc null
   */
  function extractDengueOnsetFromDiagnosis(text, refIso) {
    if (!text || !refIso) return null;
    const parsed = parseDiagnosis(text);
    const entry = parsed.dengueEntry;
    if (!entry || !entry.dengue || entry.dengue.dayNum === null) return null;

    const dayNum = entry.dengue.dayNum;
    const onsetIso = shiftIsoDate(refIso, -(dayNum - 1));
    let suggestedSession = '';
    if (entry.dengue.dayModifier === 'cuối') suggestedSession = 'sang';
    else if (entry.dengue.dayModifier === 'đầu') suggestedSession = 'toi';

    return {
      dayNum,
      dayModifier: entry.dengue.dayModifier,
      onsetIso,
      suggestedSession,
      lineIndex: entry.lineIndex
    };
  }

  /**
   * Cập nhật số N... trong text chẩn đoán theo ngày bệnh SXH mới (VD khi qua 0h hoặc đổi ngày khởi phát)
   * Trả về { changed: boolean, text: string }
   */
  function syncDengueDayInText(text, targetDayNum) {
    if (!text || !Number.isFinite(targetDayNum) || targetDayNum < 1) {
      return { changed: false, text: text || '' };
    }

    const lines = String(text).split('\n');
    let changed = false;

    const updated = lines.map(line => {
      const plain = stripHtmlTags(line);
      if (!/\b(?:sxhd|sxh\s*dengue|s[oố]t\s*xu[aấ]t\s*huy[eế]t(?:\s*dengue)?)\b/i.test(removeDiacritics(plain))) {
        return line;
      }

      // Thay thế số ngày ở phần ngoài thẻ HTML
      const replaceDayInSegment = (seg) => {
        return seg.replace(/(?:(đ[aầ]u|gi[uữ]a|cu[oố]i)\s+)?\b(N|ng[aà]y)\s*(\d{1,2})\b/i, (m, mod, unit, numStr) => {
          const oldNum = parseInt(numStr, 10);
          if (oldNum === targetDayNum) return m;
          changed = true;
          const modPart = mod ? `${mod} ` : '';
          const unitPart = /^n$/i.test(unit) ? 'N' : `${unit} `;
          return `${modPart}${unitPart}${targetDayNum}`;
        });
      };

      if (/<[a-zA-Z\/][^>]*>/.test(line)) {
        let replacedOnce = false;
        return line.split(/(<[^>]+>)/g).map(part => {
          if (replacedOnce || (part.startsWith('<') && part.endsWith('>'))) return part;
          const next = replaceDayInSegment(part);
          if (next !== part) replacedOnce = true;
          return next;
        }).join('');
      }
      return replaceDayInSegment(line);
    });

    return {
      changed,
      text: changed ? updated.join('\n') : text
    };
  }

  // ============================================================================
  // CHÈN / CẬP NHẬT NHANH 1 CHẠM TỪ POPOVER BỔ SUNG
  // ============================================================================

  function applyQuickFixToLine(text, lineIndex, fixType, payload) {
    const lines = String(text || '').split('\n');
    if (lineIndex < 0 || lineIndex >= lines.length) return text;

    let line = lines[lineIndex].trimEnd();

    if (fixType === 'infection_source') {
      const sourceText = String(payload?.sourceText || '').trim();
      const useSuspected = !!payload?.suspected;
      const noPrefix = !!payload?.noPrefix;
      if (!sourceText) return text;

      if (noPrefix) {
        line = `${line}, ${sourceText}`;
      } else {
        const connector = useSuspected ? 'nghĩ từ' : 'từ';
        line = `${line}, ${connector} ${sourceText}`;
      }
    } else if (fixType === 'dengue_day') {
      const dayNum = parseInt(payload?.dayNum, 10);
      const modifier = String(payload?.modifier || '').trim();
      if (!Number.isFinite(dayNum) || dayNum < 1) return text;

      const dayLabel = modifier ? `${modifier} N${dayNum}` : `N${dayNum}`;
      // Nếu đã có N... thì thay thế, chưa có thì chèn ngay sau "Sốt xuất huyết Dengue" / "SXH Dengue"
      if (/(?:(?:đ[aầ]u|gi[uữ]a|cu[oố]i)\s+)?\b(?:N|ng[aà]y)\s*\d{1,2}\b/i.test(stripHtmlTags(line))) {
        line = line.replace(/(?:(đ[aầ]u|gi[uữ]a|cu[oố]i)\s+)?\b(N|ng[aà]y)\s*\d{1,2}\b/i, dayLabel);
      } else {
        const dengueNameRe = /(s[oố]t\s*xu[aấ]t\s*huy[eế]t(?:\s*dengue)?|sxh\s*dengue|sxhd)/i;
        if (dengueNameRe.test(line)) {
          line = line.replace(dengueNameRe, `$1, ${dayLabel}`);
        } else {
          line = `${line}, ${dayLabel}`;
        }
      }
    } else if (fixType === 'dengue_severe_type') {
      const types = Array.isArray(payload?.types) ? payload.types : [];
      const organs = Array.isArray(payload?.organs) ? payload.organs.filter(Boolean) : [];
      if (types.length === 0) return text;

      const parts = types.map(t => {
        if (t === 'shock') return 'thể sốc';
        if (t === 'bleeding') return 'thể xuất huyết nặng';
        if (t === 'organ') {
          return organs.length > 0 ? `thể suy tạng (${organs.join(', ')})` : 'thể suy tạng';
        }
        return '';
      }).filter(Boolean);

      if (parts.length > 0) {
        const sep = /[,\s]$/.test(line) ? ' ' : ', ';
        line = `${line}${sep}${parts.join(', ')}`;
      }
    } else if (fixType === 'dengue_organ') {
      const organs = Array.isArray(payload?.organs) ? payload.organs.filter(Boolean) : [];
      if (organs.length === 0) return text;
      const organStr = `(${organs.join(', ')})`;
      if (/suy\s*(?:đa\s*)?t[aạ]ng\s*\([^)]*\)/i.test(line)) {
        line = line.replace(/(suy\s*(?:đa\s*)?t[aạ]ng)\s*\([^)]*\)/i, `$1 ${organStr}`);
      } else if (/suy\s*(?:đa\s*)?t[aạ]ng/i.test(line)) {
        line = line.replace(/(suy\s*(?:đa\s*)?t[aạ]ng)/i, `$1 ${organStr}`);
      } else {
        line = `${line} ${organStr}`;
      }
    } else if (fixType === 'dengue_warning_detail') {
      const signs = Array.isArray(payload?.signs) ? payload.signs.filter(Boolean) : [];
      if (signs.length === 0) return text;
      const detailStr = `(${signs.join(', ')})`;
      if (/(?:dhcb|d[aấ]u\s*hi[eệ]u\s*c[aả]nh\s*b[aá]o)\s*\([^)]*\)/i.test(line)) {
        line = line.replace(/(dhcb|d[aấ]u\s*hi[eệ]u\s*c[aả]nh\s*b[aá]o)\s*\([^)]*\)/i, `$1 ${detailStr}`);
      } else if (/(?:dhcb|d[aấ]u\s*hi[eệ]u\s*c[aả]nh\s*b[aá]o)/i.test(line)) {
        line = line.replace(/(dhcb|d[aấ]u\s*hi[eệ]u\s*c[aả]nh\s*b[aá]o)/i, `$1 ${detailStr}`);
      }
    } else if (CORE_DISEASE_OPTIONS[fixType]) {
      const val = String(payload?.value || '').trim();
      if (!val) return text;

      if (fixType === 'pneumonia_type' && /vi[eê]m\s*ph[oổ]i/i.test(line)) {
        line = line.replace(/(vi[eê]m\s*ph[oổ]i)/i, `$1 ${val}`);
      } else if (fixType === 'cellulitis_site' && /vi[eê]m\s*m[oô]\s*t[eế]\s*b[aà]o/i.test(line)) {
        line = line.replace(/(vi[eê]m\s*m[oô]\s*t[eế]\s*b[aà]o)/i, `$1 ${val}`);
      } else if (fixType === 'cirrhosis_stage' && /x[oơ]\s*gan/i.test(line)) {
        line = line.replace(/(x[oơ]\s*gan)/i, `$1 ${val}`);
      } else if (fixType === 'ckd_stage' && /(?:b[eệ]nh\s*th[aậ]n\s*m[aạ]n|suy\s*th[aậ]n\s*m[aạ]n|\bckd\b)/i.test(line)) {
        line = line.replace(/(b[eệ]nh\s*th[aậ]n\s*m[aạ]n|suy\s*th[aậ]n\s*m[aạ]n|\bckd\b)/i, `$1 ${val}`);
      } else if (fixType === 'htn_crisis' && /c[oơ]n\s*(?:tha|t[aă]ng\s*huy[eế]t\s*[aá]p)/i.test(line)) {
        line = line.replace(/(c[oơ]n\s*(?:tha|t[aă]ng\s*huy[eế]t\s*[aá]p))/i, `$1 ${val}`);
      } else {
        const sep = /[,\s]$/.test(line) ? ' ' : ', ';
        line = `${line}${sep}${val}`;
      }
    }

    lines[lineIndex] = line;
    return lines.join('\n');
  }

  // ============================================================================
  // ĐỊNH DẠNG HIỂN THỊ HTML ĐẸP CHO CỘT CHẨN ĐOÁN (BẢO TOÀN TEXT KHI EDIT)
  // ============================================================================

  /**
   * Định dạng 1 dòng đã sanitize HTML & formatListPrefixes
   * Mọi thẻ <span class="diag-..."> chỉ bọc text gốc, khi getClinicalCellContent đọc lại sẽ lột span sạch sẽ!
   */
  function formatDiagnosisHtmlLine(htmlLine) {
    if (!htmlLine || !htmlLine.trim() || isMetricsLine(htmlLine)) return htmlLine;

    // Tách tiền tố số thứ tự / gạch đầu dòng do formatListPrefixes tạo ra
    let lead = '';
    let body = htmlLine;
    const leadMatch = htmlLine.match(/^(\s*<b\s+class="med-(?:num|bullet)-prefix"[^>]*>[\s\S]*?<\/b>)/i);
    if (leadMatch) {
      lead = leadMatch[1];
      body = htmlLine.slice(lead.length);
    }

    // 1. Bọc nhãn phân loại [Chính] / [Cấp] / [Kèm] ở đầu dòng
    body = body.replace(/^(\s*)(\[(?:Chính|Cấp|Kèm)\])/i, (m, ws, tag) => {
      const lower = tag.toLowerCase();
      let cls = 'diag-cat-primary';
      if (lower.includes('cấp')) cls = 'diag-cat-acute';
      else if (lower.includes('kèm')) cls = 'diag-cat-chronic';
      return `${ws}<span class="diag-cat-tag ${cls}">${tag}</span>`;
    });

    // Bỏ qua highlight sâu bên trong nếu người dùng tự tô màu (<mark>) trên dòng đó để tránh vỡ thẻ
    if (/<mark\b/i.test(body)) {
      return lead + body;
    }

    // Hàm thay thế an toàn chỉ tác động lên phần chữ ngoài thẻ HTML
    const replaceOutsideTags = (str, regex, replacer) => {
      return str.split(/(<[^>]+>)/g).map(part => {
        if (part.startsWith('<') && part.endsWith('>')) return part;
        return part.replace(regex, replacer);
      }).join('');
    };

    // 2. Nhãn "Theo dõi"
    body = replaceOutsideTags(body, /\b(Theo\s*d[oõ]i)\b/g, '<span class="diag-suspected-tag">$1</span>');

    // 3. Nếu là dòng SXH Dengue -> làm nổi bật ngày N... & phân độ (có DHCB / nặng / thể...)
    const plainBody = stripHtmlTags(body);
    if (/\b(?:sxhd|sxh\s*dengue|s[oố]t\s*xu[aấ]t\s*huy[eế]t(?:\s*dengue)?)\b/i.test(removeDiacritics(plainBody))) {
      body = replaceOutsideTags(body, /((?:đ[aầ]u|gi[uữ]a|cu[oố]i)\s+)?\b(N\d{1,2}|ng[aà]y\s*\d{1,2})\b/gi, (m, mod, dayPart) => {
        const numMatch = dayPart.match(/\d{1,2}/);
        const n = numMatch ? parseInt(numMatch[0], 10) : 0;
        let lvl = 'febrile';
        if (n >= 4 && n <= 6) lvl = 'critical';
        else if (n >= 7) lvl = 'recovery';
        return `<span class="diag-dengue-day diag-day-${lvl}">${m}</span>`;
      });

      body = replaceOutsideTags(body, /((?:c[oó]\s*)?(?:DHCB|d[aấ]u\s*hi[eệ]u\s*c[aả]nh\s*b[aá]o))/gi, '<span class="diag-sev-warning">$1</span>');
      body = replaceOutsideTags(body, /\b(n[aặ]ng|th[eể]\s*s[oố]c|th[eể]\s*suy\s*(?:đa\s*)?t[aạ]ng|th[eể]\s*xu[aấ]t\s*huy[eế]t\s*n[aặ]ng)\b/gi, '<span class="diag-sev-danger">$1</span>');
    }

    // 4. Làm nổi bật cụm ngõ vào nhiễm trùng ("nghĩ từ ...", "từ đường ...")
    if (/\bnhi[eễ]m\s*(?:tr[uù]ng|khu[aẩ]n)\b/i.test(plainBody)) {
      body = replaceOutsideTags(body, /(\(?ngh[iĩ]\)?\s*t[uừ]\s+[^,;\n]+|\bt[uừ]\s+(?:đ[uườ]ng\s+)?[^,;\n]+)/gi, '<span class="diag-inf-source">$1</span>');
    }

    // 5. Làm nổi bật mức độ nặng / nguy kịch / Child-Pugh C / mất bù cho các bệnh lý trọng tâm
    body = replaceOutsideTags(body, /\b(m[uứ]c\s*đ[oộ]\s*(?:n[aặ]ng|nguy\s*k[iị]ch)|nguy\s*k[iị]ch|Child[\s\-]*Pugh\s*C|suy\s*gan\s*c[aấ]p)\b/gi, '<span class="diag-sev-danger">$1</span>');
    body = replaceOutsideTags(body, /\b(m[uứ]c\s*đ[oộ]\s*trung\s*b[iì]nh|Child[\s\-]*Pugh\s*B|m[aấ]t\s*b[uù])\b/gi, '<span class="diag-sev-warning">$1</span>');

    return lead + body;
  }

  /**
   * Render dải chip nhắc 1 chạm khi có chẩn đoán xác định thiếu thành phần
   */
  function renderValidationBarHtml(patient, isModal = false) {
    if (!patient) return '';
    const parsed = parseDiagnosis(patient.chan_doan || '');
    if (!parsed.warnings || parsed.warnings.length === 0) return '';

    const pid = escapeHtml(patient.id || '');
    const chipsHtml = parsed.warnings.map(w => {
      const levelCls = w.level === 'danger' ? 'diag-warn-danger' : 'diag-warn-amber';
      const icon = w.level === 'danger' ? '🚨' : '⚠️';
      return `
        <button type="button"
          class="diag-warn-chip ${levelCls}"
          title="${escapeHtml(w.tooltip)}"
          onclick="event.stopPropagation(); window.patientController.openDiagnosisFixPopover(this, '${pid}', ${w.lineIndex}, '${w.type}', ${isModal ? 'true' : 'false'})">
          <span class="diag-warn-icon" aria-hidden="true">${icon}</span>
          <span>${escapeHtml(w.short)}</span>
        </button>
      `;
    }).join('');

    return `<div class="med-diag-validation-bar no-print">${chipsHtml}</div>`;
  }

  // Export global API
  const DiagnosisEngine = {
    CATEGORY_META,
    INFECTION_SOURCES,
    DENGUE_WARNING_SIGNS,
    DENGUE_SEVERE_TYPES,
    DENGUE_ORGAN_LIST,
    CORE_DISEASE_OPTIONS,
    normalizeDiagnosisText,
    parseDiagnosis,
    extractDengueOnsetFromDiagnosis,
    syncDengueDayInText,
    applyQuickFixToLine,
    formatDiagnosisHtmlLine,
    renderValidationBarHtml
  };

  if (typeof global !== 'undefined') {
    global.DiagnosisEngine = DiagnosisEngine;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DiagnosisEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
