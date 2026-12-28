// ==============================================================================
// TREATMENT ENGINE - MEDWARD PRO
// Phân tích cột (P) Y lệnh & Điều trị:
//  1) Tự động nhận diện Kháng sinh + Ngày dùng kháng sinh (từ y_lenh, them_thuoc
//     & đồng bộ 2 chiều với antibiotic_courses)
//  2) Sinh cảnh báo "Lưu ý" lâm sàng (dưới mục Bổ sung):
//     - Độc tính / Tác dụng phụ của kháng sinh & tương tác phối hợp độc tính
//     - Tương quan giữa Cận lâm sàng (O) và Thuốc điều trị (P)
// ==============================================================================

(function (globalScope) {
  'use strict';

  function foldVi(str) {
    if (!str) return '';
    if (globalScope.CLSParser?.foldVietnamese) {
      return globalScope.CLSParser.foldVietnamese(String(str));
    }
    return String(str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D');
  }

  function stripHtml(text) {
    if (!text) return '';
    return String(text)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(div|p|li)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>');
  }

  function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // ============================================================================
  // 1. DANH MỤC KHÁNG SINH CHUẨN LÂM SÀNG (KHOA NHIỄM & NỘI KHOA)
  // ============================================================================
  const ANTIBIOTIC_CATALOG = [
    // --- Cephalosporin ---
    {
      id: 'cefoperazone_sulbactam',
      name: 'Cefoperazone/Sulbactam',
      shortName: 'Cefoperazone/Sulb',
      group: 'Cephalosporin 3 + BLI',
      aliases: ['cefoperazone/sulbactam', 'cefoperazone sulbactam', 'cefoperazon/sulbactam', 'sulperazon', 'cefoperazone', 'cefoperazon', 'cefop'],
      renalAdjust: true,
      renalThreshold: 30,
      coagRisk: true,
      toxicityShort: 'Rối loạn đông máu (↓Vit K), phản ứng Disulfiram',
      toxicityDetail: 'Cefoperazone/Sulbactam: nguy cơ kéo dài PT/INR do giảm tổng hợp Vitamin K (đặc biệt BN suy dinh dưỡng, suy gan, dùng kéo dài >7 ngày — cân nhắc bổ sung Vit K1); tránh rượu (phản ứng Disulfiram).'
    },
    {
      id: 'ceftazidime_avibactam',
      name: 'Ceftazidime/Avibactam',
      shortName: 'Ceftazidime/Avi',
      group: 'Cephalosporin 3 + BLI',
      aliases: ['ceftazidime/avibactam', 'ceftazidime avibactam', 'zavicefta'],
      renalAdjust: true,
      renalThreshold: 50,
      toxicityShort: 'Chỉnh liều thận, độc TKTW nếu quá liều',
      toxicityDetail: 'Ceftazidime/Avibactam: thải trừ qua thận — bắt buộc chỉnh liều khi CrCl ≤50 mL/phút để tránh quá liều gây bệnh não/co giật.'
    },
    {
      id: 'ceftriaxone',
      name: 'Ceftriaxone',
      shortName: 'Ceftriaxone',
      group: 'Cephalosporin 3',
      aliases: ['ceftriaxone', 'ceftriaxon', 'ceftri', 'rocephin', 'triaxone', 'cefaxon'],
      renalAdjust: false,
      hepaticCaution: true,
      toxicityShort: 'Cặn bùn mật, không pha chung Calci',
      toxicityDetail: 'Ceftriaxone: nguy cơ tạo cặn bùn/sỏi mật giả khi dùng liều cao kéo dài; không truyền chung đường truyền chứa Calci (nguy cơ kết tủa); theo dõi tiêu chảy do C. difficile.'
    },
    {
      id: 'cefotaxime',
      name: 'Cefotaxime',
      shortName: 'Cefotaxime',
      group: 'Cephalosporin 3',
      aliases: ['cefotaxime', 'cefotaxim', 'claforan'],
      renalAdjust: true,
      renalThreshold: 50,
      toxicityShort: 'Chỉnh liều thận (CrCl <50), phản ứng dị ứng',
      toxicityDetail: 'Cefotaxime: giảm liều khi CrCl <50 mL/phút; lưu ý dị ứng chéo Beta-lactam, tiêu chảy do C. difficile.'
    },
    {
      id: 'ceftazidime',
      name: 'Ceftazidime',
      shortName: 'Ceftazidime',
      group: 'Cephalosporin 3',
      aliases: ['ceftazidime', 'ceftazidim', 'fortum'],
      renalAdjust: true,
      renalThreshold: 50,
      toxicityShort: 'Độc TKTW/co giật khi suy thận chưa chỉnh liều',
      toxicityDetail: 'Ceftazidime: thải chủ yếu qua thận — tích lũy khi CrCl <50 mL/phút dễ gây bệnh não, rung giật cơ, co giật.'
    },
    {
      id: 'cefepime',
      name: 'Cefepime',
      shortName: 'Cefepime',
      group: 'Cephalosporin 4',
      aliases: ['cefepime', 'cefepim', 'maxipime'],
      renalAdjust: true,
      renalThreshold: 60,
      toxicityShort: 'Độc thần kinh (bệnh não, co giật) khi suy thận',
      toxicityDetail: 'Cefepime: nguy cơ cao gây bệnh não, lú lẫn, rung giật cơ, trạng thái động kinh không co giật nếu suy thận (CrCl <60 mL/phút) mà không chỉnh liều.'
    },
    {
      id: 'cefuroxime',
      name: 'Cefuroxime',
      shortName: 'Cefuroxime',
      group: 'Cephalosporin 2',
      aliases: ['cefuroxime', 'cefuroxim', 'zinnat', 'zinacef'],
      renalAdjust: true,
      renalThreshold: 30,
      toxicityShort: 'Rối loạn tiêu hóa, chỉnh liều khi CrCl <30',
      toxicityDetail: 'Cefuroxime: chỉnh liều khi CrCl <30 mL/phút; lưu ý tiêu chảy, dị ứng Beta-lactam.'
    },
    {
      id: 'cefazolin',
      name: 'Cefazolin',
      shortName: 'Cefazolin',
      group: 'Cephalosporin 1',
      aliases: ['cefazolin', 'kefzol'],
      renalAdjust: true,
      renalThreshold: 50,
      toxicityShort: 'Chỉnh liều thận (CrCl <50), tăng men gan nhẹ',
      toxicityDetail: 'Cefazolin: thải qua thận — giãn khoảng cách liều khi CrCl <50 mL/phút.'
    },

    // --- Carbapenem ---
    {
      id: 'imipenem',
      name: 'Imipenem/Cilastatin',
      shortName: 'Imipenem',
      group: 'Carbapenem',
      aliases: ['imipenem/cilastatin', 'imipenem cilastatin', 'imipenem', 'tienam', 'cilastatin'],
      renalAdjust: true,
      renalThreshold: 60,
      carbapenem: true,
      toxicityShort: 'Hạ ngưỡng co giật (suy thận/TKTW), ↓Valproate',
      toxicityDetail: 'Imipenem/Cilastatin: nguy cơ co giật cao nhất nhóm Carbapenem (nhất là BN suy thận, tiền sử động kinh, tổn thương TKTW); tương tác làm giảm sâu nồng độ Valproate.'
    },
    {
      id: 'meropenem',
      name: 'Meropenem',
      shortName: 'Meropenem',
      group: 'Carbapenem',
      aliases: ['meropenem', 'meronem', 'meropenemum'],
      renalAdjust: true,
      renalThreshold: 50,
      carbapenem: true,
      toxicityShort: 'Chỉnh liều thận (CrCl <50), giảm sâu Valproate',
      toxicityDetail: 'Meropenem: bắt buộc chỉnh liều khi CrCl ≤50 mL/phút; tương tác làm giảm nhanh nồng độ Acid Valproic (tránh phối hợp); theo dõi tiêu chảy C. difficile.'
    },
    {
      id: 'ertapenem',
      name: 'Ertapenem',
      shortName: 'Ertapenem',
      group: 'Carbapenem',
      aliases: ['ertapenem', 'invanz'],
      renalAdjust: true,
      renalThreshold: 30,
      carbapenem: true,
      toxicityShort: 'Chỉnh liều thận (CrCl ≤30), ↓Valproate, co giật',
      toxicityDetail: 'Ertapenem: giảm liều còn 500mg/ngày khi CrCl ≤30 mL/phút; giảm nồng độ Valproate; không phủ Pseudomonas/Acinetobacter.'
    },

    // --- Penicillin & Beta-lactam / BLI ---
    {
      id: 'piptazo',
      name: 'Piperacillin/Tazobactam',
      shortName: 'Pip/Tazo',
      group: 'Penicillin + BLI',
      aliases: ['piperacillin/tazobactam', 'piperacillin tazobactam', 'pip/tazo', 'piptazo', 'pip-tazo', 'tazocin', 'tazopip', 'zobacta', 'piperacillin', 'tazobactam'],
      renalAdjust: true,
      renalThreshold: 40,
      hypokalemiaRisk: true,
      toxicityShort: 'Tăng AKI khi phối hợp Vancomycin, hạ K+, tải Na+',
      toxicityDetail: 'Piperacillin/Tazobactam (Zobacta/Tazocin): phối hợp với Vancomycin làm tăng rõ nguy cơ AKI; gây hạ Kali máu và tải Natri cao (thận trọng suy tim/xơ gan); chỉnh liều khi CrCl ≤40 mL/phút.'
    },
    {
      id: 'ticarcillin_clav',
      name: 'Ticarcillin/Acid clavulanic',
      shortName: 'Ticarcillin/Clav',
      group: 'Penicillin + BLI',
      aliases: ['ticarcillin/acid clavulanic', 'ticarcilin/acid clavulanic', 'ticarcillin/clavulanate', 'ticarcillin clavulanate', 'ticarcilin/clavulanic', 'ticarcillin', 'ticarcilin', 'viticalat', 'ticarlinat', 'timentin'],
      renalAdjust: true,
      renalThreshold: 60,
      hypokalemiaRisk: true,
      coagRisk: true,
      toxicityShort: 'Tải Na+ cao (suy tim/xơ gan), hạ K+, RL tiểu cầu khi suy thận',
      toxicityDetail: 'Ticarcillin/Acid clavulanic (Viticalat/Ticarlinat): hàm lượng Natri cao (thận trọng suy tim, xơ gan, phù), dễ gây hạ Kali máu và rối loạn chức năng tiểu cầu/chảy máu khi liều cao ở BN suy thận; chỉnh liều khi CrCl <60 mL/phút.'
    },
    {
      id: 'amox_clav',
      name: 'Amoxicillin/Acid clavulanic',
      shortName: 'Amox/Clav',
      group: 'Penicillin + BLI',
      aliases: ['amoxicillin/acid clavulanic', 'amoxicillin acid clavulanic', 'amoxicillin/clavulanate', 'amoxicillin clavulanate', 'amox/clav', 'amoxiclav', 'augmentin', 'klamentin', 'claminat', 'axuka', 'curam', 'amoxicillin'],
      renalAdjust: true,
      renalThreshold: 30,
      hepaticCaution: true,
      toxicityShort: 'Tổn thương gan ứ mật, tiêu chảy',
      toxicityDetail: 'Amoxicillin/Acid clavulanic (Axuka/Claminat/Augmentin): nguy cơ tổn thương gan ứ mật (theo dõi AST/ALT, Bilirubin), tiêu chảy / C. difficile; chỉnh liều khi CrCl <30 mL/phút.'
    },
    {
      id: 'ampi_sulbactam',
      name: 'Ampicillin/Sulbactam',
      shortName: 'Ampi/Sulbactam',
      group: 'Penicillin + BLI',
      aliases: ['ampicillin/sulbactam', 'ampicillin sulbactam', 'ampi/sulbactam', 'unasyn', 'ampicillin'],
      renalAdjust: true,
      renalThreshold: 30,
      toxicityShort: 'Dị ứng da, chỉnh liều thận (CrCl <30)',
      toxicityDetail: 'Ampicillin/Sulbactam: giãn khoảng cách liều khi CrCl <30 mL/phút; phát ban da, tiêu chảy.'
    },
    {
      id: 'oxacillin',
      name: 'Oxacillin',
      shortName: 'Oxacillin',
      group: 'Penicillin kháng tụ cầu',
      aliases: ['oxacillin', 'cloxacillin', 'nafcillin'],
      renalAdjust: false,
      hepaticCaution: true,
      toxicityShort: 'Tăng men gan, viêm thận kẽ, giảm BC hạt',
      toxicityDetail: 'Oxacillin/Cloxacillin: theo dõi men gan (AST/ALT), công thức máu (giảm bạch cầu hạt nếu dùng >2 tuần) và viêm thận kẽ dị ứng.'
    },

    // --- Fluoroquinolone ---
    {
      id: 'levofloxacin',
      name: 'Levofloxacin',
      shortName: 'Levofloxacin',
      group: 'Fluoroquinolone',
      aliases: ['levofloxacin', 'levoflox', 'tavanic', 'cravit'],
      renalAdjust: true,
      renalThreshold: 50,
      qtRisk: true,
      glucoseRisk: true,
      coagRisk: true,
      toxicityShort: 'Kéo dài QTc, rối loạn ĐH, viêm gân, lú lẫn',
      toxicityDetail: 'Levofloxacin: kéo dài QTc (nguy cơ xoắn đỉnh, đặc biệt khi hạ K+/Mg2+); hạ hoặc tăng đường huyết; viêm/đứt gân Achilles (cao tuổi, dùng Corticoid); lú lẫn người già; chỉnh liều khi CrCl <50 mL/phút.'
    },
    {
      id: 'ciprofloxacin',
      name: 'Ciprofloxacin',
      shortName: 'Ciprofloxacin',
      group: 'Fluoroquinolone',
      aliases: ['ciprofloxacin', 'ciproflox', 'ciprobay', 'cipro'],
      renalAdjust: true,
      renalThreshold: 50,
      qtRisk: true,
      glucoseRisk: true,
      coagRisk: true,
      toxicityShort: 'Kéo dài QTc, rối loạn ĐH, viêm gân, ức chế CYP1A2',
      toxicityDetail: 'Ciprofloxacin: kéo dài QTc, rối loạn đường huyết, viêm/đứt gân Achilles (cao tuổi, Corticoid); chỉnh liều khi CrCl <50 mL/phút; giảm hấp thu nếu uống chung Antacid/Sắt/Calci.'
    },
    {
      id: 'moxifloxacin',
      name: 'Moxifloxacin',
      shortName: 'Moxifloxacin',
      group: 'Fluoroquinolone',
      aliases: ['moxifloxacin', 'moxiflox', 'avelox'],
      renalAdjust: false,
      qtRisk: true,
      glucoseRisk: true,
      hepaticCaution: true,
      toxicityShort: 'Kéo dài QTc rõ nhất nhóm FQ, rối loạn ĐH, viêm gân',
      toxicityDetail: 'Moxifloxacin: nguy cơ kéo dài QTc cao nhất nhóm Fluoroquinolone (tránh khi hạ K+ hoặc phối hợp thuốc kéo dài QT); rối loạn đường huyết; không cần chỉnh liều thận nhưng thận trọng suy gan nặng.'
    },

    // --- Glycopeptide & Anti-MRSA ---
    {
      id: 'vancomycin',
      name: 'Vancomycin',
      shortName: 'Vancomycin',
      group: 'Glycopeptide',
      aliases: ['vancomycin', 'vancomycine', 'vanco'],
      renalAdjust: true,
      renalThreshold: 60,
      nephrotoxic: true,
      toxicityShort: 'Độc thận (TDM đáy, Cre/ngày), Hội chứng người đỏ',
      toxicityDetail: 'Vancomycin: độc thận rõ (đặc biệt khi phối hợp Pip/Tazo hoặc Aminoglycoside — theo dõi Creatinin mỗi 1–2 ngày & nồng độ đáy/AUC); truyền chậm ≥1–2 giờ tránh Hội chứng người đỏ; độc tai nếu nồng độ cao.'
    },
    {
      id: 'teicoplanin',
      name: 'Teicoplanin',
      shortName: 'Teicoplanin',
      group: 'Glycopeptide',
      aliases: ['teicoplanin', 'targocid'],
      renalAdjust: true,
      renalThreshold: 50,
      nephrotoxic: true,
      toxicityShort: 'Ít độc thận hơn Vanco nhưng vẫn cần chỉnh liều CrCl',
      toxicityDetail: 'Teicoplanin: cần liều nạp đầy đủ 3 liều đầu, chỉnh liều duy trì từ ngày 4 nếu suy thận; theo dõi Creatinin, tiểu cầu và men gan.'
    },
    {
      id: 'linezolid',
      name: 'Linezolid',
      shortName: 'Linezolid',
      group: 'Oxazolidinone',
      aliases: ['linezolid', 'zyvox'],
      renalAdjust: false,
      marrowToxic: true,
      toxicityShort: 'Giảm tiểu cầu/ức chế tủy (>10–14N), toan lactic, Serotonin',
      toxicityDetail: 'Linezolid: gây giảm tiểu cầu và thiếu máu (rõ khi dùng >10–14 ngày — theo dõi CTM hàng tuần); nguy cơ toan lactic, bệnh thần kinh thị giác/ngoại biên; hội chứng Serotonin nếu dùng chung SSRI/SNRI.'
    },

    // --- Aminoglycoside ---
    {
      id: 'amikacin',
      name: 'Amikacin',
      shortName: 'Amikacin',
      group: 'Aminoglycoside',
      aliases: ['amikacin', 'amikin', 'amika'],
      renalAdjust: true,
      renalThreshold: 60,
      nephrotoxic: true,
      toxicityShort: 'Độc thận & độc tai (không hồi phục) — theo dõi Cre sát',
      toxicityDetail: 'Amikacin: độc thận (hoại tử ống thận cấp) & độc tai tiền đình/ốc tai không hồi phục — theo dõi Creatinin & lượng nước tiểu sát, ưu tiên liều 1 lần/ngày nếu chức năng thận cho phép, chỉnh liều theo CrCl.'
    },
    {
      id: 'gentamicin',
      name: 'Gentamicin',
      shortName: 'Gentamicin',
      group: 'Aminoglycoside',
      aliases: ['gentamicin', 'gentamycin', 'genta'],
      renalAdjust: true,
      renalThreshold: 60,
      nephrotoxic: true,
      toxicityShort: 'Độc thận & độc tiền đình/ốc tai — theo dõi Cre sát',
      toxicityDetail: 'Gentamicin: độc thận & độc tai cao — theo dõi Creatinin/nước tiểu mỗi 1–2 ngày, tránh dùng kéo dài >5–7 ngày nếu không bắt buộc, chỉnh liều theo CrCl.'
    },

    // --- Polymyxin ---
    {
      id: 'colistin',
      name: 'Colistin',
      shortName: 'Colistin',
      group: 'Polymyxin',
      aliases: ['colistin', 'colistimethate', 'polymyxin e'],
      renalAdjust: true,
      renalThreshold: 60,
      nephrotoxic: true,
      toxicityShort: 'Độc thận rất cao & độc thần kinh (dị cảm, yếu cơ)',
      toxicityDetail: 'Colistin: tỷ lệ AKI rất cao (theo dõi Creatinin hàng ngày, tránh phối hợp thêm thuốc độc thận); độc thần kinh (dị cảm quanh miệng/chi, yếu cơ hô hấp); bắt buộc chỉnh liều duy trì theo CrCl.'
    },

    // --- Macrolide & Lincosamide ---
    {
      id: 'azithromycin',
      name: 'Azithromycin',
      shortName: 'Azithromycin',
      group: 'Macrolide',
      aliases: ['azithromycin', 'azitromicin', 'zithromax', 'azithro'],
      renalAdjust: false,
      qtRisk: true,
      hepaticCaution: true,
      toxicityShort: 'Kéo dài QTc, rối loạn tiêu hóa, tăng men gan',
      toxicityDetail: 'Azithromycin: nguy cơ kéo dài QTc (nhất là BN tim mạch, hạ K+/Mg2+ hoặc phối hợp Fluoroquinolone); buồn nôn/tiêu chảy; thận trọng suy gan nặng.'
    },
    {
      id: 'clarithromycin',
      name: 'Clarithromycin',
      shortName: 'Clarithromycin',
      group: 'Macrolide',
      aliases: ['clarithromycin', 'klacid', 'clarithro'],
      renalAdjust: true,
      renalThreshold: 30,
      qtRisk: true,
      hepaticCaution: true,
      coagRisk: true,
      toxicityShort: 'Kéo dài QTc, ức chế CYP3A4 mạnh (tương tác Statin/NOAC)',
      toxicityDetail: 'Clarithromycin: kéo dài QTc; ức chế CYP3A4 rất mạnh (tăng độc tính Statin gây tiêu cơ vân, tăng nồng độ thuốc chống đông/CCBs); giảm 50% liều khi CrCl <30 mL/phút.'
    },
    {
      id: 'clindamycin',
      name: 'Clindamycin',
      shortName: 'Clindamycin',
      group: 'Lincosamide',
      aliases: ['clindamycin', 'dalacin', 'clinda'],
      renalAdjust: false,
      hepaticCaution: true,
      toxicityShort: 'Nguy cơ cao tiêu chảy / viêm đại tràng C. difficile',
      toxicityDetail: 'Clindamycin: một trong các KS có nguy cơ cao nhất gây tiêu chảy và viêm đại tràng giả mạc do C. difficile — ngưng ngay nếu tiêu chảy nặng/có máu.'
    },

    // --- Tetracycline ---
    {
      id: 'doxycycline',
      name: 'Doxycycline',
      shortName: 'Doxycycline',
      group: 'Tetracycline',
      aliases: ['doxycycline', 'doxycyclin', 'doxy'],
      renalAdjust: false,
      toxicityShort: 'Loét thực quản (uống nhiều nước, không nằm ngay), nhạy sáng',
      toxicityDetail: 'Doxycycline: uống với nhiều nước và giữ tư thế ngồi/đứng ≥30 phút để tránh viêm loét thực quản; nhạy cảm ánh sáng; tránh uống cùng Sắt/Calci/Antacid.'
    },
    {
      id: 'tigecycline',
      name: 'Tigecycline',
      shortName: 'Tigecycline',
      group: 'Glycylcycline',
      aliases: ['tigecycline', 'tygacil'],
      renalAdjust: false,
      hepaticCaution: true,
      coagRisk: true,
      toxicityShort: 'Buồn nôn mạnh, giảm Fibrinogen, viêm tụy, chỉnh liều suy gan',
      toxicityDetail: 'Tigecycline: gây buồn nôn/nôn nhiều; giảm Fibrinogen (theo dõi đông máu nếu dùng kéo dài); giảm liều duy trì 50% khi suy gan nặng Child-Pugh C.'
    },

    // --- Nitroimidazole & Cotrimoxazole ---
    {
      id: 'metronidazole',
      name: 'Metronidazole',
      shortName: 'Metronidazole',
      group: 'Nitroimidazole',
      aliases: ['metronidazole', 'metronidazol', 'flagyl', 'klion'],
      renalAdjust: false,
      hepaticCaution: true,
      coagRisk: true,
      toxicityShort: 'Vị kim loại, độc TK ngoại biên (kéo dài), ↑Warfarin',
      toxicityDetail: 'Metronidazole: rối loạn tiêu hóa/vị kim loại; độc thần kinh ngoại biên hoặc bệnh não nếu dùng kéo dài; tăng tác dụng Warfarin; giảm 50% liều ở suy gan nặng; tránh rượu.'
    },
    {
      id: 'tmpsmx',
      name: 'TMP/SMX (Cotrimoxazole)',
      shortName: 'TMP/SMX',
      group: 'Sulfonamide',
      aliases: ['trimethoprim/sulfamethoxazole', 'cotrimoxazole', 'cotrim', 'bactrim', 'biseptol', 'tmp/smx', 'tmp-smx', 'sulfamethoxazole'],
      renalAdjust: true,
      renalThreshold: 30,
      hyperkalemiaRisk: true,
      coagRisk: true,
      toxicityShort: 'Tăng K+ máu, ↑giả Creatinin, dị ứng nặng (SJS), ức chế tủy',
      toxicityDetail: 'TMP/SMX: gây tăng Kali máu (đặc biệt khi phối hợp ACEi/ARB/Spironolactone hoặc suy thận); tăng giả Creatinin (ức chế bài tiết ống thận); nguy cơ phát ban nặng SJS/TEN và giảm tế bào máu; giảm liều khi CrCl 15–30 mL/phút.'
    },

    // --- Kháng virus / Kháng nấm phổ biến Khoa Nhiễm ---
    {
      id: 'acyclovir',
      name: 'Acyclovir',
      shortName: 'Acyclovir',
      group: 'Kháng virus',
      aliases: ['acyclovir', 'aciclovir', 'zovirax'],
      renalAdjust: true,
      renalThreshold: 50,
      nephrotoxic: true,
      toxicityShort: 'Độc thận do kết tinh ống thận (truyền đủ dịch), độc TKTW',
      toxicityDetail: 'Acyclovir (đặc biệt đường IV): dễ kết tinh ống thận gây AKI — cần truyền chậm ≥1 giờ kèm bù đủ dịch và bắt buộc chỉnh liều theo CrCl; tích lũy gây lú lẫn/ảo giác.'
    },
    {
      id: 'oseltamivir',
      name: 'Oseltamivir',
      shortName: 'Oseltamivir',
      group: 'Kháng virus',
      aliases: ['oseltamivir', 'tamiflu'],
      renalAdjust: true,
      renalThreshold: 60,
      toxicityShort: 'Buồn nôn, chỉnh liều khi CrCl <60 mL/phút',
      toxicityDetail: 'Oseltamivir: rối loạn tiêu hóa (uống cùng thức ăn để giảm buồn nôn); giảm liều khi CrCl <60 mL/phút.'
    },
    {
      id: 'fluconazole',
      name: 'Fluconazole',
      shortName: 'Fluconazole',
      group: 'Kháng nấm Azole',
      aliases: ['fluconazole', 'diflucan'],
      renalAdjust: true,
      renalThreshold: 50,
      qtRisk: true,
      hepaticCaution: true,
      toxicityShort: 'Tăng men gan, kéo dài QTc, chỉnh liều khi CrCl ≤50',
      toxicityDetail: 'Fluconazole: giảm 50% liều duy trì khi CrCl ≤50 mL/phút; tăng men gan; kéo dài QTc; ức chế CYP2C9/3A4 (tương tác Warfarin, Statin).'
    },
    {
      id: 'amphotericin_b',
      name: 'Amphotericin B',
      shortName: 'Amphotericin B',
      group: 'Kháng nấm Polyene',
      aliases: ['amphotericin b', 'amphotericin', 'ambisome', 'fungizone'],
      renalAdjust: false,
      nephrotoxic: true,
      hypokalemiaRisk: true,
      toxicityShort: 'Độc thận nặng, hạ K+ & Mg2+ máu, sốt rét run khi truyền',
      toxicityDetail: 'Amphotericin B: độc thận rất mạnh, gây hạ Kali và Magie máu nặng — theo dõi Creatinin và Điện giải đồ hàng ngày, bù dịch muối sinh lý trước truyền nếu không chống chỉ định.'
    }
  ];

  // ============================================================================
  // 2. TIỆN ÍCH TÍNH NGÀY KHÁNG SINH TỪ VĂN BẢN Y LỆNH
  // ============================================================================
  function parseIsoDate(iso) {
    if (!iso || typeof iso !== 'string') return null;
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function toIsoDate(d) {
    if (!d || Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatShortDMY(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    return `${m[3]}/${m[2]}`;
  }

  function formatFullDMY(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  function calcDayNumber(startIso, refIso) {
    const s = parseIsoDate(startIso);
    const r = parseIsoDate(refIso) || new Date();
    if (!s) return null;
    const sUtc = Date.UTC(s.getFullYear(), s.getMonth(), s.getDate());
    const rUtc = Date.UTC(r.getFullYear(), r.getMonth(), r.getDate());
    return Math.floor((rUtc - sUtc) / 86400000) + 1;
  }

  function inferStartIsoFromDay(dayNum, refIso) {
    if (!dayNum || dayNum < 1) return '';
    const r = parseIsoDate(refIso) || new Date();
    const d = new Date(r.getFullYear(), r.getMonth(), r.getDate() - (dayNum - 1));
    return toIsoDate(d);
  }

  /**
   * Trích xuất số ngày dùng KS (VD: "N3", "ngày 4", "ngày thứ 5", "D2")
   * hoặc ngày bắt đầu (VD: "từ 12/10", "BĐ 12/10", "(12/10)") trong cùng dòng/ngữ cảnh gần tên KS.
   */
  function extractDayFromSegment(segment, refIso) {
    if (!segment) return null;
    const norm = foldVi(segment);

    // 1. Dạng "N3", "N 3", "ngày 3", "ngay thu 3", "D3", "(N3)"
    // Tránh nhầm với "Na", "NS1", "NT", "Nacl", "mg", "ml", "100ml"
    const dayMatch = norm.match(/(?:^|[\s(,;:\-\/\[])(?:ngay\s*(?:thu\s*)?|n|d)\s*(\d{1,2})(?=$|[\s),;:\-\/\].])/i);
    if (dayMatch) {
      const n = parseInt(dayMatch[1], 10);
      if (n >= 1 && n <= 60) {
        return {
          dayNum: n,
          startIso: inferStartIsoFromDay(n, refIso),
          source: 'text_day'
        };
      }
    }

    // 2. Dạng ngày bắt đầu: "từ 12/10", "bd 12/10", "bat dau 12/10", "(12/10)"
    const dateMatch = norm.match(/(?:tu|bd|bat\s*dau|ngay\s*bd)?\s*\(?\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\)?/i);
    if (dateMatch) {
      const dd = parseInt(dateMatch[1], 10);
      const mm = parseInt(dateMatch[2], 10);
      if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
        const refDate = parseIsoDate(refIso) || new Date();
        let yyyy = refDate.getFullYear();
        if (dateMatch[3]) {
          yyyy = dateMatch[3].length === 2 ? 2000 + parseInt(dateMatch[3], 10) : parseInt(dateMatch[3], 10);
        }
        let candidate = new Date(yyyy, mm - 1, dd);
        // Nếu ngày không có năm mà rơi vào tương lai quá 60 ngày, lùi về năm trước
        if (!dateMatch[3] && (candidate.getTime() - refDate.getTime()) > 60 * 86400000) {
          candidate = new Date(yyyy - 1, mm - 1, dd);
        }
        const startIso = toIsoDate(candidate);
        const dayNum = calcDayNumber(startIso, refIso);
        if (dayNum !== null && dayNum >= 0 && dayNum <= 90) {
          return {
            dayNum,
            startIso,
            source: 'text_date'
          };
        }
      }
    }

    return null;
  }

  function matchCatalogAntibiotic(text) {
    const folded = foldVi(text).toLowerCase();
    for (const item of ANTIBIOTIC_CATALOG) {
      for (const alias of item.aliases) {
        const foldedAlias = foldVi(alias).toLowerCase();
        const rx = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(foldedAlias)}(?=$|[^a-z0-9])`, 'i');
        if (rx.test(folded)) {
          return item;
        }
      }
    }
    return null;
  }

  function getAbxLevel(dayNum) {
    if (dayNum === null || dayNum === undefined) return 'untracked';
    if (dayNum <= 0) return 'neutral';
    if (dayNum >= 14) return 'danger';
    if (dayNum >= 7) return 'warn';
    return 'normal';
  }

  function getAbxDurationNote(dayNum) {
    if (dayNum === null || dayNum === undefined) return 'Chưa có ngày bắt đầu — bấm để chọn ngày theo dõi tự động';
    if (dayNum <= 0) return 'Dự kiến bắt đầu';
    if (dayNum >= 14) return 'KS kéo dài ≥14 ngày — cân nhắc đánh giá ngưng/hội chẩn';
    if (dayNum >= 7) return 'KS ≥7 ngày — nhắc đánh giá đáp ứng / xuống thang';
    return '';
  }

  /**
   * Nhận diện tất cả kháng sinh đang dùng từ:
   *  - patient.antibiotic_courses (đã ghim ngày thủ công)
   *  - patient.y_lenh & patient.them_thuoc (tự động quét tên KS + số ngày/ngày bắt đầu)
   */
  function detectAntibiotics(patient, refIso) {
    if (!patient) return [];
    const todayIso = refIso || toIsoDate(new Date());
    const todayDMY = formatFullDMY(todayIso);
    const resultMap = new Map(); // key = catalog.id hoặc normalized manual name

    // 1. Nạp danh sách đã ghim thủ công (ưu tiên ngày bắt đầu chính xác)
    const manualList = Array.isArray(patient.antibiotic_courses)
      ? patient.antibiotic_courses
      : (Array.isArray(patient.clinical_dates?.antibiotic_courses) ? patient.clinical_dates.antibiotic_courses : []);

    for (const c of manualList) {
      const startIso = (c?.start_date || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';
      const rawName = String(c?.name || '').trim();
      if (!startIso && !rawName) continue;

      const catalog = rawName ? matchCatalogAntibiotic(rawName) : null;
      const key = catalog ? catalog.id : `manual_${foldVi(rawName || startIso).toLowerCase()}`;
      const dayNum = startIso ? calcDayNumber(startIso, todayIso) : null;
      const level = getAbxLevel(dayNum);
      const durationNote = getAbxDurationNote(dayNum);
      const displayName = rawName || catalog?.name || 'KS';
      const shortName = catalog?.shortName || displayName;
      const startDMY = formatFullDMY(startIso);
      const startShort = formatShortDMY(startIso);
      const dayText = (dayNum !== null && dayNum >= 1) ? `N${dayNum}` : (startShort ? `(${startShort})` : '+ngày');

      const tooltip = (dayNum !== null && dayNum >= 1)
        ? `Kháng sinh: ${displayName} · Bắt đầu: ${startDMY} → Hôm nay (${todayDMY}): Ngày ${dayNum}${durationNote ? ` · ${durationNote}` : ''} (Tự động nhảy ngày · Bấm để chỉnh)`
        : `Kháng sinh: ${displayName}${startDMY ? ` · Dự kiến: ${startDMY}` : ''} (Bấm để chỉnh)`;

      resultMap.set(key, {
        key,
        id: c.id || `abx_${key}`,
        catalog,
        name: displayName,
        displayName,
        shortName,
        startIso,
        startDMY,
        startShort,
        dayNum,
        dayText,
        level,
        source: 'tracked',
        tooltip
      });
    }

    // 2. Quét tự động trong y_lenh & them_thuoc theo từng dòng/vế
    const combinedRaw = [
      stripHtml(patient.y_lenh || ''),
      stripHtml(patient.them_thuoc || '')
    ].filter(Boolean).join('\n');

    if (combinedRaw.trim()) {
      const lines = combinedRaw.split(/[\n;]+/).map(s => s.trim()).filter(Boolean);
      for (const line of lines) {
        const foldedLine = foldVi(line).toLowerCase();
        for (const item of ANTIBIOTIC_CATALOG) {
          let matched = false;
          let matchIndex = -1;
          let matchLen = 0;

          for (const alias of item.aliases) {
            const foldedAlias = foldVi(alias).toLowerCase();
            const rx = new RegExp(`(?:^|[^a-z0-9])(${escapeRegex(foldedAlias)})(?=$|[^a-z0-9])`, 'i');
            const m = rx.exec(foldedLine);
            if (m) {
              matched = true;
              matchIndex = m.index + (m[0].length - m[1].length);
              matchLen = m[1].length;
              break;
            }
          }

          if (!matched) continue;

          // Trích ngữ cảnh quanh tên KS để lấy đúng ngày của KS đó (tránh lấy nhầm ngày của KS khác trên cùng dòng)
          const afterText = line.slice(Math.max(0, matchIndex + matchLen), Math.min(line.length, matchIndex + matchLen + 48));
          const localDay = extractDayFromSegment(afterText, todayIso) || extractDayFromSegment(line, todayIso);

          if (resultMap.has(item.id)) {
            const existing = resultMap.get(item.id);
            existing.inOrdersText = true;
            // Nếu bản thủ công chưa có ngày mà văn bản có ngày thì bổ sung
            if (existing.dayNum === null && localDay && localDay.dayNum !== null) {
              existing.dayNum = localDay.dayNum;
              existing.startIso = localDay.startIso || '';
              existing.startShort = formatShortDMY(existing.startIso);
              existing.startDMY = formatFullDMY(existing.startIso);
              existing.dayText = `N${localDay.dayNum}`;
              existing.level = getAbxLevel(localDay.dayNum);
            }
            continue;
          }

          const dayNum = localDay ? localDay.dayNum : null;
          const startIso = localDay ? (localDay.startIso || '') : '';
          const startShort = formatShortDMY(startIso);
          const startDMY = formatFullDMY(startIso);
          const level = getAbxLevel(dayNum);
          const durationNote = getAbxDurationNote(dayNum);
          const dayText = (dayNum !== null && dayNum >= 1) ? `N${dayNum}` : '+ngày';

          const tooltip = (dayNum !== null && dayNum >= 1)
            ? `Tự nhận diện KS: ${item.name} (${item.group}) · Ngày ${dayNum}${startDMY ? ` (ước tính từ ${startDMY})` : ''}${durationNote ? ` · ${durationNote}` : ''} · Bấm để ghim ngày tự động nhảy`
            : `Tự nhận diện KS: ${item.name} (${item.group}) · Chưa ghi ngày dùng · Bấm để chọn ngày bắt đầu`;

          resultMap.set(item.id, {
            key: item.id,
            id: `auto_${item.id}`,
            catalog: item,
            name: item.name,
            displayName: item.name,
            shortName: item.shortName,
            startIso,
            startDMY,
            startShort,
            dayNum,
            dayText,
            level,
            source: 'auto',
            inOrdersText: true,
            tooltip
          });
        }
      }
    }

    return Array.from(resultMap.values());
  }

  // ============================================================================
  // 3. NHẬN DIỆN NHÓM THUỐC KHÁC TRONG Y LỆNH ĐỂ ĐỐI CHIẾU CẬN LÂM SÀNG
  // ============================================================================
  function detectNonAbxDrugGroups(text) {
    const folded = foldVi(stripHtml(text || '')).toLowerCase();
    if (!folded.trim()) return {};

    const hasAny = (patterns) => patterns.some(p => {
      const rx = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(p)}(?=$|[^a-z0-9])`, 'i');
      return rx.test(folded);
    });

    return {
      paracetamol: hasAny(['paracetamol', 'acetaminophen', 'hapacol', 'efferalgan', 'panadol', 'perfalgan', 'para']),
      nsaid: hasAny(['ibuprofen', 'diclofenac', 'voltaren', 'meloxicam', 'mobic', 'ketorolac', 'celecoxib', 'etoricoxib', 'piroxicam', 'naproxen', 'nsaid', 'nsaids']),
      antiplateletOrAnticoag: hasAny(['aspirin', 'clopidogrel', 'plavix', 'ticagrelor', 'heparin', 'enoxaparin', 'lovenox', 'warfarin', 'sintrom', 'acenocoumarol', 'rivaroxaban', 'xarelto', 'apixaban', 'dabigatran']),
      metformin: hasAny(['metformin', 'glucophage', 'panfor']),
      insulin: hasAny(['insulin', 'lantus', 'novorapid', 'humalog', 'mixtard', 'actrapid', 'levemir', 'glargine']),
      corticoid: hasAny(['methylprednisolone', 'solumedrol', 'medrol', 'dexamethasone', 'dexa', 'prednisolone', 'prednisone', 'hydrocortisone', 'corticoid']),
      loopDiuretic: hasAny(['furosemide', 'furosemid', 'lasix', 'torsemide']),
      spironolactone: hasAny(['spironolactone', 'aldactone', 'verospiron']),
      aceiArb: hasAny(['losartan', 'valsartan', 'telmisartan', 'irbesartan', 'candesartan', 'perindopril', 'coversyl', 'enalapril', 'lisinopril', 'captopril', 'ramipril']),
      potassiumSupp: hasAny(['kali clorid', 'kcl', 'kaleorid', 'kalium', 'panangin']),
      statin: hasAny(['atorvastatin', 'lipitor', 'rosuvastatin', 'crestor', 'simvastatin', 'pravastatin', 'pitavastatin']),
      valproate: hasAny(['valproate', 'valproic', 'depakine', 'encorate']),
      glucoseIv: hasAny(['glucose 5%', 'glucose 10%', 'glucose 20%', 'glucose 30%', 'dextrose']),
      imInjection: hasAny(['tiem bap', 'im']),
      ivFluid: hasAny(['ringer lactate', 'ringer', 'nacl 0.9%', 'natri clorid 0.9%', 'ttm'])
    };
  }

  // ============================================================================
  // 4. PHÂN TÍCH "LƯU Ý" LÂM SÀNG (ĐỘC TÍNH KS + TƯƠNG QUAN CLS ↔ THUỐC)
  // ============================================================================
  function getLatestVal(series, key) {
    if (!series || !key) return null;
    const entry = series[key];
    if (Array.isArray(entry) && entry.length > 0) {
      const last = entry[entry.length - 1];
      if (typeof last === 'number' && !Number.isNaN(last)) return last;
      if (last && typeof last.val === 'number' && !Number.isNaN(last.val)) return last.val;
    } else if (entry && Array.isArray(entry.vals) && entry.vals.length > 0) {
      const last = entry.vals[entry.vals.length - 1];
      if (typeof last === 'number' && !Number.isNaN(last)) return last;
    }
    if (Array.isArray(series._recognized)) {
      const rec = series._recognized.find(r => r && r.key === key);
      if (rec && typeof rec.latest === 'number' && !Number.isNaN(rec.latest)) return rec.latest;
    }
    return null;
  }

  function extractEgfrOrCrCl(patient, series) {
    // 1. Thử lấy từ CLSParser.computeMetrics nếu có
    let egfr = null;
    let crcl = null;
    if (globalScope.CLSParser?.computeMetrics) {
      try {
        const metrics = globalScope.CLSParser.computeMetrics(patient) || [];
        for (const m of metrics) {
          if (m.key === 'egfr' && typeof m.value === 'number') egfr = m.value;
          if (m.key === 'crcl' && typeof m.value === 'number') crcl = m.value;
          if (m.key === 'egfr' && egfr === null && m.short) {
            const num = parseFloat(String(m.short).replace(/[^0-9.]/g, ''));
            if (!Number.isNaN(num)) egfr = num;
          }
          if (m.key === 'crcl' && crcl === null && m.short) {
            const num = parseFloat(String(m.short).replace(/[^0-9.]/g, ''));
            if (!Number.isNaN(num)) crcl = num;
          }
        }
      } catch (e) { /* ignore */ }
    }
    // 2. Hoặc đọc trực tiếp từ series nếu BN có ghi sẵn eGFR trong CLS
    if (egfr === null) {
      const directEgfr = getLatestVal(series, 'egfr');
      if (directEgfr !== null) egfr = directEgfr;
    }
    return { egfr, crcl, bestGfr: crcl !== null ? crcl : egfr };
  }

  function analyzeTreatmentAlerts(patient, refIso) {
    if (!patient) return { antibiotics: [], alerts: [], toxicityAlerts: [], clsAlerts: [] };

    const antibiotics = detectAntibiotics(patient, refIso);
    const combinedOrders = `${patient.y_lenh || ''}\n${patient.them_thuoc || ''}`;
    const drugs = detectNonAbxDrugGroups(combinedOrders);

    const clsSeries = globalScope.CLSParser?.extractClsSeries
      ? globalScope.CLSParser.extractClsSeries(patient.cls_hien_co || '')
      : {};

    const cre = getLatestVal(clsSeries, 'cre'); // thường µmol/L (VN) hoặc mg/dL
    const creUmol = (cre !== null && cre < 20) ? cre * 88.4 : cre;
    const { egfr, crcl, bestGfr } = extractEgfrOrCrCl(patient, clsSeries);
    const ast = getLatestVal(clsSeries, 'ast');
    const alt = getLatestVal(clsSeries, 'alt');
    const maxTransaminase = Math.max(ast || 0, alt || 0) || null;
    const bili = getLatestVal(clsSeries, 'bili_t') ?? getLatestVal(clsSeries, 'bili');
    const plt = getLatestVal(clsSeries, 'plt');
    const hct = getLatestVal(clsSeries, 'hct');
    const kVal = getLatestVal(clsSeries, 'k');
    const glu = getLatestVal(clsSeries, 'glu');
    const inr = getLatestVal(clsSeries, 'inr');
    const wbc = getLatestVal(clsSeries, 'wbc');
    const crp = getLatestVal(clsSeries, 'crp');
    const pct = getLatestVal(clsSeries, 'pct');

    const clsAlerts = [];
    const toxicityAlerts = [];
    const seenIds = new Set();

    const pushAlert = (arr, alert) => {
      if (!alert || !alert.id || seenIds.has(alert.id)) return;
      seenIds.add(alert.id);
      arr.push(alert);
    };

    const abxCatalogs = antibiotics.map(a => a.catalog).filter(Boolean);
    const abxIds = new Set(abxCatalogs.map(c => c.id));

    // ========================================================================
    // PHẦN A: TƯƠNG QUAN CẬN LÂM SÀNG ↔ THUỐC ĐIỀU TRỊ
    // ========================================================================

    // A1. Chức năng thận (eGFR/CrCl < 60 hoặc Creatinin > 120 µmol/L)
    const hasRenalImpairment = (bestGfr !== null && bestGfr < 60) || (creUmol !== null && creUmol >= 120);
    if (hasRenalImpairment) {
      const renalLabel = crcl !== null
        ? `CrCl ${Math.round(crcl)}`
        : (egfr !== null ? `eGFR ${Math.round(egfr)}` : `Cre ${Math.round(creUmol)} µmol/L`);

      const needAdjustAbx = abxCatalogs.filter(c => {
        if (!c.renalAdjust) return false;
        if (bestGfr !== null && c.renalThreshold) {
          return bestGfr <= c.renalThreshold;
        }
        return true;
      });

      if (needAdjustAbx.length > 0) {
        const names = needAdjustAbx.map(c => c.shortName).join(', ');
        const isSevere = (bestGfr !== null && bestGfr < 30) || (creUmol !== null && creUmol >= 200);
        pushAlert(clsAlerts, {
          id: 'cls_renal_abx',
          category: 'cls',
          severity: isSevere ? 'danger' : 'warn',
          short: `${renalLabel} · Chỉnh liều ${names}`,
          detail: `Tương quan CLS–Thuốc: Chức năng thận giảm (${renalLabel}). Cần kiểm tra & chỉnh liều theo CrCl cho: ${needAdjustAbx.map(c => c.name).join(', ')} để tránh tích lũy gây độc thận/thần kinh.`
        });
      }

      const nephroAbx = abxCatalogs.filter(c => c.nephrotoxic);
      if (nephroAbx.length > 0) {
        const names = nephroAbx.map(c => c.shortName).join(', ');
        pushAlert(clsAlerts, {
          id: 'cls_renal_nephro_abx',
          category: 'cls',
          severity: 'danger',
          short: `${renalLabel} + ${names} (độc thận)`,
          detail: `Cảnh báo CLS–Thuốc: Đang có suy giảm chức năng thận (${renalLabel}) nhưng dùng KS độc thận (${nephroAbx.map(c => c.name).join(', ')}). Theo dõi Creatinin/nước tiểu hàng ngày hoặc cân nhắc đổi phác đồ ít độc thận hơn.`
        });
      }

      if (drugs.metformin && ((bestGfr !== null && bestGfr < 45) || (creUmol !== null && creUmol >= 150))) {
        const contra = (bestGfr !== null && bestGfr < 30) || (creUmol !== null && creUmol >= 200);
        pushAlert(clsAlerts, {
          id: 'cls_renal_metformin',
          category: 'cls',
          severity: contra ? 'danger' : 'warn',
          short: `${renalLabel} · ${contra ? 'Ngưng' : 'Thận trọng'} Metformin`,
          detail: `Tương quan CLS–Thuốc: ${renalLabel}. Metformin chống chỉ định khi eGFR <30 mL/phút (nguy cơ toan lactic) và cần giảm liều/thận trọng khi eGFR 30–45 mL/phút.`
        });
      }

      if (drugs.nsaid) {
        pushAlert(clsAlerts, {
          id: 'cls_renal_nsaid',
          category: 'cls',
          severity: 'danger',
          short: `${renalLabel} · Tránh NSAID (nặng AKI)`,
          detail: `Cảnh báo CLS–Thuốc: Chức năng thận giảm (${renalLabel}) — tránh dùng NSAID vì gây co tiểu động mạch đến, làm nặng thêm tổn thương thận cấp (AKI).`
        });
      }
    }

    // A2. Chức năng gan (AST/ALT >= 120 U/L hoặc Bilirubin >= 35 µmol/L)
    const hasLiverInjury = (maxTransaminase !== null && maxTransaminase >= 120) || (bili !== null && bili >= 35);
    if (hasLiverInjury) {
      const liverLabel = maxTransaminase !== null
        ? `AST/ALT ${ast ?? '—'}/${alt ?? '—'}`
        : `Bili ${bili}`;
      const isSevereLiver = (maxTransaminase !== null && maxTransaminase >= 300) || (bili !== null && bili >= 80);

      if (drugs.paracetamol) {
        pushAlert(clsAlerts, {
          id: 'cls_liver_para',
          category: 'cls',
          severity: isSevereLiver ? 'danger' : 'warn',
          short: `${liverLabel} · Giảm liều/tránh Paracetamol`,
          detail: `Tương quan CLS–Thuốc: Men gan tăng (${liverLabel}). Thận trọng với Paracetamol (giới hạn ≤2g/ngày hoặc tránh dùng nếu tổn thương gan nặng / men gan tăng rất cao).`
        });
      }

      const hepAbx = abxCatalogs.filter(c => c.hepaticCaution);
      if (hepAbx.length > 0) {
        const names = hepAbx.map(c => c.shortName).join(', ');
        pushAlert(clsAlerts, {
          id: 'cls_liver_abx',
          category: 'cls',
          severity: isSevereLiver ? 'danger' : 'warn',
          short: `${liverLabel} · Theo dõi gan khi dùng ${names}`,
          detail: `Tương quan CLS–Thuốc: Đang có tăng men gan/Bilirubin (${liverLabel}) khi dùng ${hepAbx.map(c => c.name).join(', ')}. Theo dõi sát AST/ALT, Bilirubin và cân nhắc chỉnh liều suy gan.`
        });
      }

      if (drugs.statin && maxTransaminase !== null && maxTransaminase >= 120) {
        pushAlert(clsAlerts, {
          id: 'cls_liver_statin',
          category: 'cls',
          severity: 'warn',
          short: `${liverLabel} · Cân nhắc tạm ngưng Statin`,
          detail: `Tương quan CLS–Thuốc: Men gan ≥3× ULN (${liverLabel}) — cân nhắc tạm ngưng Statin và theo dõi lại men gan.`
        });
      }
    }

    // A3. Tiểu cầu giảm (PLT < 100 K/µL — đặc biệt quan trọng ở SXH Dengue / Nhiễm khuẩn huyết)
    if (plt !== null && plt < 100) {
      const pltLabel = `TC ${plt}k`;
      const isCriticalPlt = plt < 50;

      if (drugs.nsaid || drugs.antiplateletOrAnticoag) {
        pushAlert(clsAlerts, {
          id: 'cls_plt_bleed',
          category: 'cls',
          severity: 'danger',
          short: `${pltLabel} · Nguy cơ XH (NSAID/Chống đông)`,
          detail: `Cảnh báo đỏ CLS–Thuốc: Tiểu cầu giảm (${pltLabel}) trong khi y lệnh có NSAID hoặc thuốc chống đông/kháng kết tập tiểu cầu — nguy cơ xuất huyết nặng, cân nhắc ngưng ngay!`
        });
      }

      if (drugs.imInjection && isCriticalPlt) {
        pushAlert(clsAlerts, {
          id: 'cls_plt_im',
          category: 'cls',
          severity: 'danger',
          short: `${pltLabel} · Tránh tiêm bắp (IM)`,
          detail: `Cảnh báo CLS–Thuốc: Tiểu cầu <50k (${pltLabel}) — tránh tiêm bắp (IM) vì nguy cơ tụ máu cơ lớn.`
        });
      }

      if (abxIds.has('linezolid')) {
        pushAlert(clsAlerts, {
          id: 'cls_plt_linezolid',
          category: 'cls',
          severity: 'danger',
          short: `${pltLabel} + Linezolid (ức chế tủy)`,
          detail: `Cảnh báo CLS–Thuốc: Tiểu cầu đã giảm (${pltLabel}) và đang dùng Linezolid (nguy cơ làm tụt tiểu cầu nặng thêm) — theo dõi CTM sát hoặc cân nhắc đổi kháng sinh.`
        });
      }

      if (abxIds.has('cefoperazone_sulbactam')) {
        pushAlert(clsAlerts, {
          id: 'cls_plt_cefop',
          category: 'cls',
          severity: 'warn',
          short: `${pltLabel} + Cefop/Sulb (nguy cơ chảy máu)`,
          detail: `Tương quan CLS–Thuốc: Tiểu cầu giảm (${pltLabel}) kèm Cefoperazone/Sulbactam (dễ giảm Vitamin K/kéo dài INR) — kiểm tra đông máu và cân nhắc bổ sung Vitamin K1.`
        });
      }
    }

    // A4. Điện giải đồ — Kali máu (K+)
    if (kVal !== null && kVal < 3.5) {
      const kLabel = `K+ ${kVal}`;
      const qtAbx = abxCatalogs.filter(c => c.qtRisk);
      if (qtAbx.length > 0) {
        pushAlert(clsAlerts, {
          id: 'cls_hypok_qt',
          category: 'cls',
          severity: kVal < 3.0 ? 'danger' : 'warn',
          short: `Hạ ${kLabel} + ${qtAbx.map(c => c.shortName).join(', ')} (QTc)`,
          detail: `Cảnh báo CLS–Thuốc: Hạ Kali máu (${kLabel} mmol/L) phối hợp ${qtAbx.map(c => c.name).join(', ')} làm tăng mạnh nguy cơ kéo dài QTc / xoắn đỉnh — cần bù Kali ngay và theo dõi ECG!`
        });
      }
      const hypokDrugs = [];
      if (drugs.loopDiuretic) hypokDrugs.push('Furosemide');
      if (drugs.insulin) hypokDrugs.push('Insulin');
      abxCatalogs.filter(c => c.hypokalemiaRisk).forEach(c => hypokDrugs.push(c.shortName));
      if (hypokDrugs.length > 0) {
        pushAlert(clsAlerts, {
          id: 'cls_hypok_drugs',
          category: 'cls',
          severity: kVal < 3.0 ? 'danger' : 'warn',
          short: `Hạ ${kLabel} · Lưu ý bù K+ (${hypokDrugs.join(', ')})`,
          detail: `Tương quan CLS–Thuốc: Đang hạ Kali (${kLabel} mmol/L) trong khi dùng ${hypokDrugs.join(', ')} (gây mất/hạ K+) — theo dõi ĐGĐ và bù Kali đầy đủ.`
        });
      }
    } else if (kVal !== null && kVal > 5.0) {
      const kLabel = `K+ ${kVal}`;
      const hyperkDrugs = [];
      if (abxIds.has('tmpsmx')) hyperkDrugs.push('TMP/SMX');
      if (drugs.spironolactone) hyperkDrugs.push('Spironolactone');
      if (drugs.aceiArb) hyperkDrugs.push('ACEi/ARB');
      if (drugs.potassiumSupp) hyperkDrugs.push('KCl/bù Kali');
      if (hyperkDrugs.length > 0) {
        pushAlert(clsAlerts, {
          id: 'cls_hyperk_drugs',
          category: 'cls',
          severity: kVal >= 5.5 ? 'danger' : 'warn',
          short: `Tăng ${kLabel} · Lưu ý ${hyperkDrugs.join(', ')}`,
          detail: `Cảnh báo CLS–Thuốc: Kali máu tăng (${kLabel} mmol/L) trong khi dùng ${hyperkDrugs.join(', ')} — nguy cơ tăng Kali máu nặng / rối loạn nhịp, cân nhắc ngưng/chỉnh thuốc và làm ECG.`
        });
      }
    }

    // A5. Đường huyết (Glucose < 4.0 hoặc >= 11.1 mmol/L)
    if (glu !== null && (glu < 4.0 || glu >= 11.1)) {
      const gluLabel = `ĐH ${glu}`;
      const fqAbx = abxCatalogs.filter(c => c.glucoseRisk);
      if (fqAbx.length > 0) {
        pushAlert(clsAlerts, {
          id: 'cls_glu_fq',
          category: 'cls',
          severity: glu < 4.0 ? 'danger' : 'warn',
          short: `${gluLabel} + ${fqAbx.map(c => c.shortName).join(', ')} (RL ĐH)`,
          detail: `Tương quan CLS–Thuốc: Đường huyết bất thường (${gluLabel} mmol/L) khi dùng Fluoroquinolone (${fqAbx.map(c => c.name).join(', ')}) — nhóm này có thể gây hạ hoặc tăng ĐH nặng, cần theo dõi ĐHMM sát.`
        });
      }
      if (glu >= 11.1 && (drugs.corticoid || drugs.glucoseIv)) {
        const culprits = [drugs.corticoid ? 'Corticoid' : '', drugs.glucoseIv ? 'Dịch Glucose' : ''].filter(Boolean).join(', ');
        pushAlert(clsAlerts, {
          id: 'cls_glu_high_steroid',
          category: 'cls',
          severity: glu >= 16 ? 'danger' : 'warn',
          short: `${gluLabel} · Đang dùng ${culprits}`,
          detail: `Tương quan CLS–Thuốc: Đường huyết tăng cao (${gluLabel} mmol/L) khi đang dùng ${culprits} — theo dõi ĐHMM mỗi 6h và điều chỉnh phác đồ Insulin.`
        });
      }
    }

    // A6. Đông máu (INR >= 1.5)
    if (inr !== null && inr >= 1.5) {
      const coagAbx = abxCatalogs.filter(c => c.coagRisk);
      if (coagAbx.length > 0 || drugs.antiplateletOrAnticoag) {
        const names = [
          ...coagAbx.map(c => c.shortName),
          drugs.antiplateletOrAnticoag ? 'Chống đông' : ''
        ].filter(Boolean).join(', ');
        pushAlert(clsAlerts, {
          id: 'cls_inr_risk',
          category: 'cls',
          severity: inr >= 2.5 ? 'danger' : 'warn',
          short: `INR ${inr} · Lưu ý xuất huyết (${names})`,
          detail: `Tương quan CLS–Thuốc: INR kéo dài (${inr}) trong khi dùng ${names} — tăng nguy cơ chảy máu, cần kiểm tra lại đông máu & cân nhắc Vitamin K1 nếu dùng Cefoperazone/Warfarin.`
        });
      }
    }

    // A7. Cô đặc máu (Hct >= 45%) & Dịch truyền
    if (hct !== null && hct >= 45 && drugs.ivFluid) {
      pushAlert(clsAlerts, {
        id: 'cls_hct_fluid',
        category: 'cls',
        severity: hct >= 48 ? 'danger' : 'info',
        short: `Hct ${hct}% · Theo dõi Hct chỉnh tốc độ dịch`,
        detail: `Tương quan CLS–Thuốc: Hct cao (${hct}%) đang truyền dịch — nhắc kiểm tra lại Hct mỗi 4–6h và lượng nước tiểu để điều chỉnh tốc độ truyền dịch phù hợp.`
      });
    }

    // A8. Đánh giá đáp ứng KS theo CLS viêm (WBC/CRP/PCT) khi dùng KS >= 3 ngày
    const longestAbx = antibiotics.reduce((max, a) => (a.dayNum && a.dayNum > (max?.dayNum || 0) ? a : max), null);
    if (longestAbx && longestAbx.dayNum >= 3 && ((wbc !== null && wbc >= 15) || (crp !== null && crp >= 50) || (pct !== null && pct >= 0.5))) {
      const markers = [];
      if (wbc !== null && wbc >= 15) markers.push(`BC ${wbc}k`);
      if (crp !== null && crp >= 50) markers.push(`CRP ${crp}`);
      if (pct !== null && pct >= 0.5) markers.push(`PCT ${pct}`);
      pushAlert(clsAlerts, {
        id: 'cls_infection_response',
        category: 'cls',
        severity: longestAbx.dayNum >= 5 ? 'warn' : 'info',
        short: `${markers.join(', ')} (KS N${longestAbx.dayNum}) · Đánh giá đáp ứng/KSĐ`,
        detail: `Tương quan CLS–Thuốc: Chỉ số viêm còn cao (${markers.join(', ')}) ở ngày thứ ${longestAbx.dayNum} dùng ${longestAbx.name}. Nhắc kiểm tra kết quả cấy/kháng sinh đồ để đánh giá đáp ứng, đổi hoặc xuống thang KS.`
      });
    }

    // ========================================================================
    // PHẦN B: ĐỘC TÍNH / TÁC DỤNG PHỤ KHÁNG SINH & PHỐI HỢP NGUY HIỂM
    // ========================================================================

    // B1. Cảnh báo phối hợp thuốc độc tính cao (Drug–Drug Interactions)
    if (abxIds.has('vancomycin') && abxIds.has('piptazo')) {
      pushAlert(toxicityAlerts, {
        id: 'tox_vanco_piptazo',
        category: 'toxicity',
        severity: 'danger',
        short: 'Vanco + Pip/Tazo: ↑↑ nguy cơ AKI',
        detail: 'Tương tác độc tính: Phối hợp Vancomycin + Piperacillin/Tazobactam làm tăng rõ tỷ lệ tổn thương thận cấp (AKI). Theo dõi Creatinin hàng ngày hoặc cân nhắc thay Pip/Tazo bằng Cefepime/Meropenem.'
      });
    }

    if (abxIds.has('vancomycin') && (abxIds.has('amikacin') || abxIds.has('gentamicin') || abxIds.has('colistin'))) {
      pushAlert(toxicityAlerts, {
        id: 'tox_vanco_nephro',
        category: 'toxicity',
        severity: 'danger',
        short: 'Phối hợp 2 KS độc thận (Vanco + AG/Colistin)',
        detail: 'Tương tác độc tính: Phối hợp Vancomycin với Aminoglycoside hoặc Colistin gây cộng gộp độc thận nặng — bắt buộc theo dõi Creatinin & lượng nước tiểu mỗi ngày.'
      });
    }

    const qtAbxList = abxCatalogs.filter(c => c.qtRisk);
    if (qtAbxList.length >= 2) {
      pushAlert(toxicityAlerts, {
        id: 'tox_double_qt',
        category: 'toxicity',
        severity: 'warn',
        short: `Cộng gộp kéo dài QTc (${qtAbxList.map(c => c.shortName).join(' + ')})`,
        detail: `Tương tác độc tính: Phối hợp ${qtAbxList.map(c => c.name).join(' + ')} làm tăng nguy cơ kéo dài QTc / xoắn đỉnh — kiểm tra ECG và duy trì K+ ≥4.0, Mg2+ ≥0.8 mmol/L.`
      });
    }

    const hasCarbapenem = abxCatalogs.some(c => c.carbapenem);
    if (hasCarbapenem && drugs.valproate) {
      pushAlert(toxicityAlerts, {
        id: 'tox_carbapenem_valproate',
        category: 'toxicity',
        severity: 'danger',
        short: 'Carbapenem + Valproate: ↓sâu Valproate (co giật)',
        detail: 'Tương tác nghiêm trọng: Carbapenem làm giảm 60–90% nồng độ Acid Valproic trong máu trong vòng 24–48h, gây nguy cơ cơn động kinh bùng phát — tránh phối hợp!'
      });
    }

    if (abxCatalogs.some(c => c.group === 'Fluoroquinolone') && drugs.corticoid) {
      pushAlert(toxicityAlerts, {
        id: 'tox_fq_steroid',
        category: 'toxicity',
        severity: 'warn',
        short: 'Fluoroquinolone + Corticoid: ↑nguy cơ đứt gân',
        detail: 'Tương tác tác dụng phụ: Phối hợp Fluoroquinolone với Corticoid làm tăng rõ nguy cơ viêm và đứt gân Achilles (đặc biệt ở BN >60 tuổi) — dặn BN báo ngay nếu đau vùng gót chân.'
      });
    }

    // B2. Lưu ý độc tính / tác dụng phụ đặc trưng của từng KS đang dùng
    for (const abx of antibiotics) {
      const c = abx.catalog;
      if (!c) continue;

      let sev = 'info';
      if (c.nephrotoxic || (c.id === 'linezolid' && abx.dayNum >= 10)) {
        sev = 'warn';
      }
      if (abx.dayNum >= 14 && (c.nephrotoxic || c.marrowToxic)) {
        sev = 'danger';
      }

      const dayExtra = (c.id === 'linezolid' && abx.dayNum >= 10)
        ? ` [Đã dùng N${abx.dayNum} — kiểm tra CTM!]`
        : (abx.dayNum >= 14 ? ` [KS kéo dài N${abx.dayNum}]` : '');

      pushAlert(toxicityAlerts, {
        id: `tox_abx_${c.id}`,
        category: 'toxicity',
        severity: sev,
        short: `${c.shortName}: ${c.toxicityShort}${dayExtra}`,
        detail: `${c.toxicityDetail}${dayExtra}`
      });
    }

    // Sắp xếp theo mức độ ưu tiên: danger > warn > info (CLS trước rồi đến độc tính KS)
    const rank = { danger: 0, warn: 1, info: 2 };
    const sortFn = (a, b) => (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3);
    clsAlerts.sort(sortFn);
    toxicityAlerts.sort(sortFn);

    const alerts = [...clsAlerts, ...toxicityAlerts].sort((a, b) => {
      const rDiff = (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3);
      if (rDiff !== 0) return rDiff;
      if (a.category !== b.category) return a.category === 'cls' ? -1 : 1;
      return 0;
    });

    return {
      antibiotics,
      alerts,
      clsAlerts,
      toxicityAlerts
    };
  }

  const TreatmentEngine = {
    ANTIBIOTIC_CATALOG,
    detectAntibiotics,
    detectNonAbxDrugGroups,
    analyzeTreatmentAlerts,
    matchCatalogAntibiotic,
    extractDayFromSegment,
    inferStartIsoFromDay
  };

  if (typeof globalScope !== 'undefined') {
    globalScope.TreatmentEngine = TreatmentEngine;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TreatmentEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
