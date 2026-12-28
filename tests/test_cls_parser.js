// Bộ kiểm thử đơn vị cho Bộ nhận diện CLS & Tự tính chỉ số / thang điểm (js/cls_parser.js)
// Chạy trực tiếp: node tests/test_cls_parser.js

import assert from 'node:assert';
import '../js/cls_parser.js';

const P = globalThis.CLSParser;
assert.ok(P, 'CLSParser phải được nạp vào globalThis');

console.log('🧪 Bắt đầu chạy kiểm thử CLSParser & Clinical Scoring Engine...');

// 1. Nhận diện tên tiếng Việt, tiếng Anh & mã HIS chuẩn
assert.strictEqual(P.canonicalClsKey('Số lượng tiểu cầu'), 'plt');
assert.strictEqual(P.canonicalClsKey('Số lượng tiểu cầu (PLT)'), 'plt');
assert.strictEqual(P.canonicalClsKey('SL tiểu cầu'), 'plt');
assert.strictEqual(P.canonicalClsKey('Tiểu cầu'), 'plt');
assert.strictEqual(P.canonicalClsKey('PLT-I'), 'plt');
assert.strictEqual(P.canonicalClsKey('Số lượng bạch cầu'), 'wbc');
assert.strictEqual(P.canonicalClsKey('Bạch cầu (WBC)'), 'wbc');
assert.strictEqual(P.canonicalClsKey('Dung tích hồng cầu'), 'hct');
assert.strictEqual(P.canonicalClsKey('Huyết sắc tố'), 'hb');
assert.strictEqual(P.canonicalClsKey('Định lượng Creatinin'), 'cre');
assert.strictEqual(P.canonicalClsKey('Bilirubin toàn phần'), 'bili_tp');
assert.strictEqual(P.canonicalClsKey('Đường huyết mao mạch'), 'glu');
console.log('  ✅ 1. Nhận diện đồng nghĩa tiếng Việt / Anh / HIS: PASS');

// 2. Chuẩn hóa đơn vị & dấu ngăn cách hàng nghìn
const s1 = P.extractClsSeries(
  'Số lượng tiểu cầu: 140.000 -> 85.000 -> 45.000 /mm3\n' +
  'Số lượng bạch cầu: 14.500 /mm3\n' +
  'Dung tích hồng cầu: 0.38 L/L -> 0.46 L/L\n' +
  'Huyết sắc tố: 125 g/L\n' +
  'Định lượng Creatinin: 2.0 mg/dL\n' +
  'Bilirubin toàn phần: 2.0 mg/dL\n' +
  'Albumin: 2.8 g/dL\n' +
  'Đường huyết: 360 mg/dL'
);
assert.deepStrictEqual(s1.plt, [140, 85, 45]);
assert.deepStrictEqual(s1.wbc, [14.5]);
assert.deepStrictEqual(s1.hct, [38, 46]);
assert.deepStrictEqual(s1.hb, [12.5]);
assert.strictEqual(s1.cre.vals[0], 176.8);
assert.strictEqual(s1.bili.vals[0], 34.2);
assert.strictEqual(s1.alb[0], 28);
assert.strictEqual(s1.glu[0], 20);
console.log('  ✅ 2. Chuẩn hóa đơn vị & hàng nghìn (/mm3, L/L, g/L, mg/dL): PASS');

// 3. Tách nhiều chỉ số trên cùng 1 dòng & định dạng cặp / bộ ba (AST/ALT, Ure/Cre, Na/K/Cl)
const s2 = P.extractClsSeries(
  'CTM: BC 14.5k, Tiểu cầu 65k, Hct 44%\n' +
  'Sinh hóa: Ure/Cre 9.2/165, Bili TP/TT 45/28, AST/ALT 120/145 U/L\n' +
  'ĐGĐ: Na/K/Cl 128/3.1/98 mmol/L, HCO3- 15\n' +
  'KMĐM: PaO2 80, FiO2 0.4'
);
assert.deepStrictEqual(s2.wbc, [14.5]);
assert.deepStrictEqual(s2.plt, [65]);
assert.deepStrictEqual(s2.hct, [44]);
assert.deepStrictEqual(s2.ure, [9.2]);
assert.deepStrictEqual(s2.cre.vals, [165]);
assert.deepStrictEqual(s2.bili.vals, [45]);
assert.deepStrictEqual(s2.bili_tt, [28]);
assert.deepStrictEqual(s2.ast, [120]);
assert.deepStrictEqual(s2.alt, [145]);
assert.deepStrictEqual(s2.na, [128]);
assert.deepStrictEqual(s2.k, [3.1]);
assert.deepStrictEqual(s2.cl, [98]);
assert.deepStrictEqual(s2.hco3, [15]);
assert.deepStrictEqual(s2.pf, [200]); // Tự tính PaO2 / FiO2 = 80 / 0.4
console.log('  ✅ 3. Bóc tách đa chỉ số trên 1 dòng, cặp/bộ ba & tự tính P/F: PASS');

// 4. Ghép chuỗi nhiều dòng theo thời gian & chú thích mốc giờ trong ngoặc
const s3 = P.extractClsSeries(
  'Hct: 38% (06h) -> 42% (12h) -> 46% (18h)\n' +
  'Tiểu cầu (N3): 120 K/uL\n' +
  'PLT (N4): 55 K/uL'
);
assert.deepStrictEqual(s3.hct, [38, 42, 46]);
assert.deepStrictEqual(s3.plt, [120, 55]);
console.log('  ✅ 4. Ghép chuỗi đa dòng & chuỗi có chú thích mốc giờ: PASS');

// 5. Chống nhận diện nhầm (false positive) trên chữ viết tắt ngắn
const s4 = P.extractClsSeries('Ca trực 2: NaCl 0.9% 500ml, PT cắt ruột thừa, Calci 1.85 mmol/L, K+ 3.2');
assert.strictEqual(s4.na, undefined);
assert.strictEqual(s4.pt, undefined);
assert.deepStrictEqual(s4.ca, [1.85]);
assert.deepStrictEqual(s4.k, [3.2]);
console.log('  ✅ 5. Chống nhận nhầm Ca trực / NaCl / PT phẫu thuật: PASS');

// 6. Tự động tính toàn bộ thang điểm & chỉ số lâm sàng (ΔHct, ΔPLT, qSOFA, SOFA, SIRS, CURB-65, NEWS2, P/F, eGFR, Na*, AG)
const criticalPatient = {
  nam_sinh_tuoi: '1955 (71)',
  chan_doan: 'Viêm phổi cộng đồng nặng / Theo dõi nhiễm khuẩn huyết',
  kham_lam_sang: 'Lơ mơ, GCS: 13. M: 112 l/p, HA: 88/54 mmHg, NT: 30 l/p, T°: 39.2°C, SpO2: 91% thở oxy kính 4l/p.',
  cls_hien_co:
    'Số lượng tiểu cầu: 140 -> 65 K/uL\n' +
    'Số lượng bạch cầu: 18.500 /mm3\n' +
    'Dung tích hồng cầu: 38 -> 46%\n' +
    'Ure: 9.5 mmol/L, Định lượng Creatinin: 2.1 mg/dL\n' +
    'Bilirubin toàn phần: 2.4 mg/dL\n' +
    'Na/K/Cl: 128/3.2/96, HCO3: 15, Glucose: 22 mmol/L, Albumin: 28 g/L\n' +
    'PaO2: 75, FiO2: 40%'
};

const metrics = P.computeMetrics(criticalPatient);
const byKey = Object.fromEntries(metrics.map(m => [m.key, m]));

assert.ok(byKey.delta_hct && byKey.delta_hct.short === 'ΔHct +21.1%' && byKey.delta_hct.level === 'danger');
assert.ok(byKey.delta_plt && byKey.delta_plt.short === 'ΔPLT -54%' && byKey.delta_plt.level === 'danger');
assert.ok(byKey.qsofa && byKey.qsofa.short === 'qSOFA 3/3' && byKey.qsofa.level === 'danger');
assert.ok(byKey.sofa && byKey.sofa.short === 'SOFA 11đ' && byKey.sofa.level === 'danger');
assert.ok(byKey.sirs && byKey.sirs.short === 'SIRS 4/4' && byKey.sirs.level === 'danger');
assert.ok(byKey.curb65 && byKey.curb65.short === 'CURB-65 5/5' && byKey.curb65.level === 'danger');
assert.ok(byKey.news2 && byKey.news2.short === 'NEWS2 18đ' && byKey.news2.level === 'danger');
assert.ok(byKey.pf && byKey.pf.short === 'P/F 188' && byKey.pf.level === 'danger');
assert.ok(byKey.egfr && byKey.egfr.short === 'eGFR ~29' && byKey.egfr.level === 'danger');
assert.ok(byKey.na_corr && byKey.na_corr.short === 'Na* 132.7');
assert.ok(byKey.anion_gap && byKey.anion_gap.short === 'AG 20' && byKey.anion_gap.level === 'danger');
console.log('  ✅ 6. Tự tính ΔHct, ΔPLT, qSOFA, SOFA, SIRS, CURB-65, NEWS2, P/F, eGFR, Na*, AG: PASS');

// 7. Thêm & xóa alias tùy chỉnh cá nhân
P.addCustomAlias('TC-M', 'plt');
const s5 = P.extractClsSeries('TC-M: 72 K/uL');
assert.deepStrictEqual(s5.plt, [72]);
P.removeCustomAlias('TC-M');
console.log('  ✅ 7. Thêm & xóa ký hiệu CLS tùy chỉnh: PASS');

// 8. Tự động tính 3 chỉ số mới: KDIGO AKI, NLR, CAR & PSI/PORT ước tính
const pneumoniaAkiPatient = {
  nam_sinh_tuoi: '1950 (76)',
  chan_doan: 'Viêm phổi cộng đồng biến chứng tổn thương thận cấp',
  kham_lam_sang: 'Lú lẫn. M: 128 l/p, HA: 86/55 mmHg, NT: 32 l/p, T°: 39.0°C, SpO2: 88%.',
  cls_hien_co:
    'NEU: 88%, LYM: 7%\n' +
    'CRP: 120 mg/L, Albumin: 30 g/L\n' +
    'Ure: 12.5 mmol/L, Creatinin: 80 -> 175 µmol/L\n' +
    'Na: 127 mmol/L, Glucose: 15.2 mmol/L, Hct: 28%'
};
const m8 = P.computeMetrics(pneumoniaAkiPatient);
const byKey8 = Object.fromEntries(m8.map(m => [m.key, m]));

assert.ok(byKey8.aki_kdigo && byKey8.aki_kdigo.toolId === 'tool_kdigo_aki' && byKey8.aki_kdigo.short.startsWith('AKI 2') && byKey8.aki_kdigo.level === 'danger');
assert.ok(byKey8.nlr && byKey8.nlr.toolId === 'tool_nlr_car' && byKey8.nlr.short === 'NLR 12.6' && byKey8.nlr.level === 'danger');
assert.ok(byKey8.car && byKey8.car.toolId === 'tool_nlr_car' && byKey8.car.short === 'CAR 4.00' && byKey8.car.level === 'danger');
assert.ok(byKey8.psi_port && byKey8.psi_port.toolId === 'tool_psi_port' && byKey8.psi_port.short.includes('(V)') && byKey8.psi_port.level === 'danger');
console.log('  ✅ 8. Tự tính KDIGO AKI, NLR, CAR & PSI/PORT ước tính: PASS');

// 9. Kiểm tra liên kết Posm (tool_posm), BUN/Cr (tool_aki_urine) & không trùng lặp key chỉ số
const hhsDehydratedPatient = {
  nam_sinh_tuoi: '1962 (64)',
  cls_hien_co: 'Na: 146 mmol/L, Glucose: 32 mmol/L, Ure: 18 mmol/L, Creatinin: 140 µmol/L, NEU: 88%, LYM: 6%'
};
const m9 = P.computeMetrics(hhsDehydratedPatient);
const keys9 = m9.map(m => m.key);
assert.strictEqual(new Set(keys9).size, keys9.length, `Không được trùng lặp key chỉ số: ${keys9.join(', ')}`);
const byKey9 = Object.fromEntries(m9.map(m => [m.key, m]));
assert.ok(byKey9.osmolality && byKey9.osmolality.toolId === 'tool_posm' && byKey9.osmolality.level === 'danger', 'Posm trỏ tool_posm');
assert.ok(byKey9.bun_cr && byKey9.bun_cr.toolId === 'tool_aki_urine' && byKey9.bun_cr.short.startsWith('BUN/Cr '), 'BUN/Cr trỏ tool_aki_urine');
assert.ok(byKey9.nlr && byKey9.nlr.toolId === 'tool_nlr_car', 'NLR duy nhất và trỏ tool_nlr_car');
for (const m of m9) {
  assert.ok(['ok', 'warn', 'danger', 'info'].includes(m.level), `Level hợp lệ cho ${m.key}: ${m.level}`);
}
console.log('  ✅ 9. Không trùng lặp pill (NLR, BUN/Cr) & liên kết Posm/BUN-Cr: PASS');

// 10. Chống nhận nhầm xét nghiệm nước tiểu & dòng kết quả FENa/TTKG/UAG thành chỉ số máu
const sUrine = P.extractClsSeries(
  'Na: 138 mmol/L, K: 3.2 mmol/L, Cl: 102 mmol/L, Ure: 6.5 mmol/L, Creatinin: 90 µmol/L\n' +
  'Na niệu: 105 mmol/L, K niệu: 8.5 mmol/L, Cl niệu: 90 mmol/L, Creatinin niệu: 12 mmol/L, Ure niệu: 110 mmol/L\n' +
  '- Urine Anion Gap (UAG) = +25 mmol/L (U_Na 105 + U_K 8.5 − U_Cl 88.5)\n' +
  '- FENa = 3.37% (Gợi ý ATN (>2%)); FEUre = 61.9%'
);
assert.deepStrictEqual(sUrine.na, [138], 'Không nhận nhầm Na niệu / U_Na thành Na máu');
assert.deepStrictEqual(sUrine.k, [3.2], 'Không nhận nhầm K niệu / U_K thành K máu');
assert.deepStrictEqual(sUrine.cl, [102], 'Không nhận nhầm Cl niệu / U_Cl thành Cl máu');
assert.deepStrictEqual(sUrine.ure, [6.5], 'Không nhận nhầm Ure niệu thành Ure máu');
assert.deepStrictEqual(sUrine.cre.vals, [90], 'Không nhận nhầm Cre niệu thành Cre máu');
console.log('  ✅ 10. Chống nhận nhầm XN nước tiểu (Na/K/Cl/Cre/Ure niệu, U_Na/U_K/U_Cl) thành XN máu: PASS');

// 11. Gợi ý chỉ số & thang điểm liên quan trực tiếp đến Chẩn đoán (A) và chống trùng lặp với chỉ số đã tự tính
const sCirrhosisAf = P.suggestToolsForDiagnosis({ chan_doan: 'Xơ gan mất bù / Rung nhĩ đáp ứng thất nhanh' }, []);
const cirrhosisTools = sCirrhosisAf.map(x => x.toolId);
assert.ok(cirrhosisTools.includes('tool_child_pugh'), 'Xơ gan phải gợi ý Child-Pugh');
assert.ok(cirrhosisTools.includes('tool_liver_score'), 'Xơ gan phải gợi ý MELD-Na / FIB-4');
assert.ok(cirrhosisTools.includes('tool_chadsvasc'), 'Rung nhĩ phải gợi ý CHA2DS2-VASc');

const sPharyngitis = P.suggestToolsForDiagnosis({ chan_doan: 'Viêm họng cấp mủ' }, []);
assert.deepStrictEqual(sPharyngitis.map(x => x.toolId), ['tool_centor', 'tool_mcisaac'], 'Viêm họng cấp không bị nhầm CAP và gợi ý Centor + McIsaac');

// Chống nhầm chữ "cấp" thành CAP cho PSI/PORT
const mPharyngitis = P.computeMetrics({ nam_sinh_tuoi: '1950 (76)', chan_doan: 'Viêm họng cấp mủ' });
assert.ok(!mPharyngitis.some(m => m.key === 'psi_port'), 'Không được nhầm "cấp" thành CAP để tính PSI/PORT');

const sDengue = P.suggestToolsForDiagnosis({ chan_doan: 'Sốt xuất huyết Dengue N4' }, []);
assert.ok(sDengue.some(x => x.toolId === 'tool_dengue_classify') && sDengue.some(x => x.toolId === 'tool_hct_concentrate') && sDengue.some(x => x.toolId === 'tool_dengue_fluid'), 'SXH Dengue gợi ý Phân tầng, ΔHct/ΔPLT & Bù dịch');

const sAki = P.suggestToolsForDiagnosis({ chan_doan: 'Tổn thương thận cấp (AKI) / Hạ Kali máu / Toan hóa ống thận' }, []);
const akiTools = sAki.map(x => x.toolId);
assert.ok(akiTools.includes('tool_kdigo_aki') && akiTools.includes('tool_aki_urine') && akiTools.includes('tool_urine_k_uag') && akiTools.includes('tool_uag'), 'AKI + Hạ Kali + RTA gợi ý KDIGO, FENa/FEUre, K+/Cr-TTKG, UAG');

const sGiBleed = P.suggestToolsForDiagnosis({ chan_doan: 'Xuất huyết tiêu hóa trên nghĩ do loét dạ dày' }, []);
assert.ok(sGiBleed.some(x => x.toolId === 'tool_gbs'), 'XHTH trên gợi ý Glasgow-Blatchford');

const sElectrolyte = P.suggestToolsForDiagnosis({ chan_doan: 'Hạ Natri máu nặng / ĐTĐ mất bù (HHS)' }, []);
const elecTools = sElectrolyte.map(x => x.toolId);
assert.ok(elecTools.includes('tool_sodium_correct') && elecTools.includes('tool_posm') && elecTools.includes('tool_na_corr'), 'Hạ Na+ / HHS gợi ý Điều chỉnh Na+, Posm & Na+ hiệu chỉnh');

// Chống trùng lặp: bệnh nhân Viêm phổi + AKI đã tính sẵn CURB-65, PSI, AKI 2, NLR, CAR -> không gợi ý trùng lại
const sDedup = P.suggestToolsForDiagnosis(pneumoniaAkiPatient, m8);
assert.ok(!sDedup.some(x => ['tool_curb65', 'tool_psi_port', 'tool_kdigo_aki', 'tool_nlr_car'].includes(x.toolId)), 'Không gợi ý trùng công cụ đã có số liệu tính sẵn');
console.log('  ✅ 11. Gợi ý thang điểm theo Chẩn đoán (A) & khử trùng lặp với chỉ số đã tính: PASS');

console.log('\n🎉 Toàn bộ 11/11 nhóm kiểm thử CLSParser & Clinical Scoring đều PASS!');
