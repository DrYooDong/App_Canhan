// Bộ kiểm thử đơn vị cho các thang điểm & chỉ số lâm sàng trong js/clinical_hub.js
// Kiểm thử: Centor (1981), McIsaac (1998), PSI/PORT, KDIGO AKI, NLR & CRP/Albumin (CAR)
// Chạy trực tiếp: node tests/test_clinical_scores.js

import assert from 'node:assert';

// ============================================================================
// MOCK DOM TỐI THIỂU ĐỂ CHẠY CLINICAL HUB TRONG NODE.JS
// ============================================================================
const elements = new Map();

function createMockElement(id, initial = {}) {
  const classes = new Set();
  const el = {
    id,
    value: initial.value ?? '',
    checked: !!initial.checked,
    innerHTML: '',
    textContent: '',
    style: {},
    dataset: initial.dataset || {},
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c); else classes.add(c);
        } else if (force) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
      },
      contains: (c) => classes.has(c)
    },
    closest: () => null,
    querySelectorAll: () => []
  };
  elements.set(id, el);
  return el;
}

function resetMockDom(defs) {
  elements.clear();
  for (const [id, init] of Object.entries(defs)) {
    createMockElement(id, init);
  }
}

globalThis.window = globalThis;
globalThis.localStorage = {
  _store: new Map(),
  getItem(k) { return this._store.get(k) ?? null; },
  setItem(k, v) { this._store.set(k, String(v)); }
};
globalThis.document = {
  getElementById: (id) => elements.get(id) || null,
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener: () => {},
  body: { classList: { add: () => {}, remove: () => {} } }
};

await import('../js/clinical_hub.js');
const hub = globalThis.window.clinicalHub;
assert.ok(hub, 'window.clinicalHub phải được khởi tạo');

console.log('🧪 Bắt đầu chạy kiểm thử các thang điểm lâm sàng (ClinicalHub)...');

// ----------------------------------------------------------------------------
// 1. KIỂM THỬ THANG ĐIỂM CENTOR (1981)
// ----------------------------------------------------------------------------
resetMockDom({
  centor_nocough: { checked: false },
  centor_nodes: { checked: false },
  centor_fever: { checked: false },
  centor_tonsils: { checked: false },
  centorResultBox: {}
});

// 0 điểm -> Nguy cơ Thấp (7% – 12%)
hub.calcCentor();
assert.ok(hub.lastResults.centor.includes('0/4 điểm'), 'Centor 0đ');
assert.ok(hub.lastResults.centor.includes('Nguy cơ Thấp') && hub.lastResults.centor.includes('7% – 12%'));

// 2 điểm -> Nguy cơ Trung bình (21% – 38%)
elements.get('centor_nocough').checked = true;
elements.get('centor_fever').checked = true;
hub.calcCentor();
assert.ok(hub.lastResults.centor.includes('2/4 điểm'), 'Centor 2đ');
assert.ok(hub.lastResults.centor.includes('Nguy cơ Trung bình') && hub.lastResults.centor.includes('21% – 38%'));

// 4 điểm -> Nguy cơ Cao (57%)
elements.get('centor_nodes').checked = true;
elements.get('centor_tonsils').checked = true;
hub.calcCentor();
assert.ok(hub.lastResults.centor.includes('4/4 điểm'), 'Centor 4đ');
assert.ok(hub.lastResults.centor.includes('Nguy cơ Cao') && hub.lastResults.centor.includes('57%'));
console.log('  ✅ 1. Thang điểm Centor (1981): PASS');

// ----------------------------------------------------------------------------
// 2. KIỂM THỬ THANG ĐIỂM MCISAAC (1998)
// ----------------------------------------------------------------------------
resetMockDom({
  mcisaac_nocough: { checked: false },
  mcisaac_nodes: { checked: false },
  mcisaac_fever: { checked: false },
  mcisaac_tonsils: { checked: false },
  mcisaacResultBox: {}
});

// Tuổi >= 45 (-1đ), 0 tiêu chí -> -1 điểm -> Nguy cơ Thấp (7,6% – 13,1%)
hub.state.mcisaacAge = -1;
hub.calcMcIsaac();
assert.ok(hub.lastResults.mcisaac.includes('-1 điểm'), 'McIsaac -1đ');
assert.ok(hub.lastResults.mcisaac.includes('Nguy cơ Thấp') && hub.lastResults.mcisaac.includes('7,6% – 13,1%'));

// Tuổi 15-44 (0đ), 3 tiêu chí -> 3 điểm -> Nguy cơ Trung bình (20,8% – 33,6%)
hub.state.mcisaacAge = 0;
elements.get('mcisaac_nocough').checked = true;
elements.get('mcisaac_nodes').checked = true;
elements.get('mcisaac_fever').checked = true;
hub.calcMcIsaac();
assert.ok(hub.lastResults.mcisaac.includes('3 điểm'), 'McIsaac 3đ');
assert.ok(hub.lastResults.mcisaac.includes('Nguy cơ Trung bình') && hub.lastResults.mcisaac.includes('20,8% – 33,6%'));

// Tuổi 3-14 (+1đ), 4 tiêu chí -> 5 điểm -> Nguy cơ Cao (50,7% – 69,3%)
hub.state.mcisaacAge = 1;
elements.get('mcisaac_tonsils').checked = true;
hub.calcMcIsaac();
assert.ok(hub.lastResults.mcisaac.includes('5 điểm'), 'McIsaac 5đ');
assert.ok(hub.lastResults.mcisaac.includes('Nguy cơ Cao') && hub.lastResults.mcisaac.includes('50,7% – 69,3%'));
console.log('  ✅ 2. Thang điểm McIsaac (1998): PASS');

// ----------------------------------------------------------------------------
// 3. KIỂM THỬ THANG ĐIỂM PSI / PORT SCORE
// ----------------------------------------------------------------------------
const psiCheckIds = [
  'psi_nursing', 'psi_cancer', 'psi_liver', 'psi_chf', 'psi_cvd', 'psi_renal',
  'psi_ams', 'psi_rr', 'psi_sbp', 'psi_temp', 'psi_hr',
  'psi_ph', 'psi_bun', 'psi_na', 'psi_glu', 'psi_hct', 'psi_o2', 'psi_effusion'
];
const psiDefs = { psiAge: { value: '40' }, psiResultBox: {} };
psiCheckIds.forEach(id => { psiDefs[id] = { checked: false }; });
resetMockDom(psiDefs);

// Class I: Tuổi <= 50, không bệnh đồng mắc, không bất thường khám LS
hub.state.psiGender = 'male';
hub.calcPsiPort();
assert.ok(hub.lastResults.psi_port.includes('Class I'), 'PSI Class I');

// Class II: Nam 60t, không yếu tố khác -> 60đ (<=70)
elements.get('psiAge').value = '60';
hub.calcPsiPort();
assert.ok(hub.lastResults.psi_port.includes('60 điểm') && hub.lastResults.psi_port.includes('Class II'), 'PSI Class II');

// Kiểm tra Nữ được trừ 10 điểm: Nữ 60t + Suy tim (+10) + NT>=30 (+20) = 50 + 30 = 80đ -> Class III
hub.state.psiGender = 'female';
elements.get('psi_chf').checked = true;
elements.get('psi_rr').checked = true;
hub.calcPsiPort();
assert.ok(hub.lastResults.psi_port.includes('80 điểm') && hub.lastResults.psi_port.includes('Class III'), 'PSI Class III (Nữ -10)');

// Class IV: thêm Ure >= 11 (+20) + Na < 130 (+20) = 120đ
elements.get('psi_bun').checked = true;
elements.get('psi_na').checked = true;
hub.calcPsiPort();
assert.ok(hub.lastResults.psi_port.includes('120 điểm') && hub.lastResults.psi_port.includes('Class IV'), 'PSI Class IV');

// Class V: thêm pH < 7.35 (+30) = 150đ (>130)
elements.get('psi_ph').checked = true;
hub.calcPsiPort();
assert.ok(hub.lastResults.psi_port.includes('150 điểm') && hub.lastResults.psi_port.includes('Class V'), 'PSI Class V');
console.log('  ✅ 3. Thang điểm PSI / PORT (Class I–V & hiệu chỉnh giới tính): PASS');

// ----------------------------------------------------------------------------
// 4. KIỂM THỬ KDIGO AKI (STAGE 0–3)
// ----------------------------------------------------------------------------
resetMockDom({
  akiCreUnit: { value: 'umol' },
  akiCreBaseline: { value: '80' },
  akiCreCurrent: { value: '95' },
  akiWithin48h: { checked: true },
  akiRrt: { checked: false },
  akiResultBox: {}
});
hub.state.akiUrineStage = 0;

// Stage 0: 80 -> 95 (+15 µmol/L, x1.19)
hub.calcKdigoAki();
assert.ok(hub.lastResults.kdigo_aki.includes('Chưa đạt tiêu chuẩn AKI'), 'KDIGO Stage 0');

// Stage 1 theo tiêu chuẩn tăng >= 26.5 µmol/L trong 48h (80 -> 108)
elements.get('akiCreCurrent').value = '108';
hub.calcKdigoAki();
assert.ok(hub.lastResults.kdigo_aki.includes('Stage 1'), 'KDIGO Stage 1 (+28 µmol/L / 48h)');

// Stage 2 theo tỷ lệ x2.0 (80 -> 165)
elements.get('akiCreCurrent').value = '165';
hub.calcKdigoAki();
assert.ok(hub.lastResults.kdigo_aki.includes('Stage 2'), 'KDIGO Stage 2 (x2.06)');

// Stage 3 theo Cre >= 353.6 µmol/L (hoặc mg/dL >= 4.0)
elements.get('akiCreUnit').value = 'mgdl';
elements.get('akiCreBaseline').value = '1.8';
elements.get('akiCreCurrent').value = '4.2';
hub.calcKdigoAki();
assert.ok(hub.lastResults.kdigo_aki.includes('Stage 3'), 'KDIGO Stage 3 (4.2 mg/dL)');

// Stage 3 theo RRT ngay cả khi Cre bình thường
elements.get('akiCreUnit').value = 'umol';
elements.get('akiCreBaseline').value = '80';
elements.get('akiCreCurrent').value = '80';
elements.get('akiRrt').checked = true;
hub.calcKdigoAki();
assert.ok(hub.lastResults.kdigo_aki.includes('Stage 3') && hub.lastResults.kdigo_aki.includes('RRT'), 'KDIGO Stage 3 (RRT)');
console.log('  ✅ 4. KDIGO AKI (Stage 0–3, đổi đơn vị & RRT): PASS');

// ----------------------------------------------------------------------------
// 5. KIỂM THỬ TỶ SỐ NLR & CRP/ALBUMIN (CAR)
// ----------------------------------------------------------------------------
resetMockDom({
  nlrNeu: { value: '84' },
  nlrLym: { value: '12' },
  carCrp: { value: '10' },
  carCrpUnit: { value: 'mgdl' }, // 10 mg/dL = 100 mg/L
  carAlb: { value: '2.5' },
  carAlbUnit: { value: 'gdl' },  // 2.5 g/dL = 25 g/L -> CAR = 100 / 25 = 4.00
  nlrCarResultBox: {}
});

hub.calcNlrCar();
assert.ok(hub.lastResults.nlr_car.includes('NLR = 7.00'), 'NLR = 84/12 = 7.00');
assert.ok(hub.lastResults.nlr_car.includes('CRP/Albumin (CAR) = 4.00'), 'CAR = 100/25 = 4.00');

// Tính độc lập chỉ có NLR
elements.get('carCrp').value = '';
elements.get('carAlb').value = '';
elements.get('nlrNeu').value = '92';
elements.get('nlrLym').value = '4'; // NLR = 23.00 (>18)
hub.calcNlrCar();
assert.ok(hub.lastResults.nlr_car.includes('NLR = 23.00') && hub.lastResults.nlr_car.includes('Sepsis'), 'NLR độc lập >18');
console.log('  ✅ 5. Tỷ số NLR & CRP/Albumin (CAR) + quy đổi đơn vị: PASS');

// ----------------------------------------------------------------------------
// 6. KIỂM THỬ POSM, TONICITY & OSMOLAR GAP (tool_posm)
// ----------------------------------------------------------------------------
resetMockDom({
  posmNa: { value: '140' },
  posmGlu: { value: '5.5' },
  posmGluUnit: { value: 'mmol' },
  posmUre: { value: '5.0' },
  posmUreUnit: { value: 'ure_mmol' },
  posmEthanol: { value: '' },
  posmEthanolUnit: { value: 'mmol' },
  posmMeasured: { value: '' },
  posmResultBox: {}
});

// Bình thường: 2*140 + 5.5 + 5.0 = 290.5; Tonicity = 285.5
hub.calcPosm();
assert.ok(hub.lastResults.posm.includes('Posm ước tính = 290.5') && hub.lastResults.posm.includes('Tonicity = 285.5'), 'Posm bình thường SI');

// Tăng Posm do Ure (suy thận) nhưng Tonicity bình thường: Na 138, Glu 5, Ure 30 -> Posm 311, Tonicity 281
elements.get('posmNa').value = '138';
elements.get('posmGlu').value = '5';
elements.get('posmUre').value = '30';
hub.calcPosm();
assert.ok(hub.lastResults.posm.includes('Posm ước tính = 311') && hub.lastResults.posm.includes('Tonicity = 281') && hub.lastResults.posm.includes('TONICITY BÌNH THƯỜNG'), 'Posm cao do Ure, Tonicity BT');

// Quy đổi mg/dL + Ethanol + Osmolar Gap > 10 (ngộ độc rượu độc):
// Na 140, Glu 180 mg/dL (10 mmol/L), BUN 28 mg/dL (10 mmol/L), EtOH 92 mg/dL (20 mmol/L) -> Posm = 280+10+10+20 = 320; Measured 345 -> Gap = 25
elements.get('posmNa').value = '140';
elements.get('posmGlu').value = '180';
elements.get('posmGluUnit').value = 'mgdl';
elements.get('posmUre').value = '28';
elements.get('posmUreUnit').value = 'bun_mgdl';
elements.get('posmEthanol').value = '92';
elements.get('posmEthanolUnit').value = 'mgdl';
elements.get('posmMeasured').value = '345';
hub.calcPosm();
assert.ok(hub.lastResults.posm.includes('Posm ước tính = 320') && hub.lastResults.posm.includes('Osmolar Gap = 25'), 'Posm mg/dL + Ethanol + Osmolar Gap');
console.log('  ✅ 6. Áp lực thẩm thấu máu (Posm, Tonicity & Osmolar Gap): PASS');

// ----------------------------------------------------------------------------
// 7. KIỂM THỬ NA+ HIỆU CHỈNH + TONICITY & ANION GAP + WINTER + DELTA-DELTA
// ----------------------------------------------------------------------------
resetMockDom({
  elecNa: { value: '126' },
  elecGlu: { value: '30' }, // ~540.5 mg/dL (>400 -> Hillier)
  elecGluUnit: { value: 'mmol' },
  elecResultBox: {}
});
hub.state.elecTab = 'na';
hub.calcElectrolytes();
assert.ok(hub.lastResults.electrolytes.includes('Hillier') && hub.lastResults.electrolytes.includes('Tonicity 282'), 'Na hiệu chỉnh Hillier + Tonicity');

resetMockDom({
  agNa: { value: '140' },
  agCl: { value: '100' },
  agHco3: { value: '12' }, // AG = 28, ΔAG = 16, ΔHCO3 = 12 -> Δ/Δ = 1.33 (HAGMA thuần); Winter = 1.5*12+8 = 26±2
  agAlb: { value: '' },
  agPaco2: { value: '34' }, // > 28 -> Toan hô hấp phối hợp
  agResultBox: {}
});
hub.calcAnionGap();
assert.ok(hub.lastResults.anion_gap.includes('Anion Gap = 28') && hub.lastResults.anion_gap.includes('Toan hô hấp phối hợp') && hub.lastResults.anion_gap.includes('Delta-Delta = 1.33'), 'AG + Winter + Delta-Delta');
console.log('  ✅ 7. Na⁺ hiệu chỉnh (Tonicity) & Anion Gap (Winter + Delta-Delta): PASS');

// ----------------------------------------------------------------------------
// 8. KIỂM THỬ FENa (%), FEUre (%) & BUN/CRE (tool_aki_urine)
// ----------------------------------------------------------------------------
resetMockDom({
  akiU_pCr: { value: '176.84' }, // 2.0 mg/dL
  akiU_pCrUnit: { value: 'umol' },
  akiU_pNa: { value: '140' },
  akiU_pUre: { value: '20' }, // BUN ~56 mg/dL -> BUN/Cre = 28 (>20)
  akiU_pUreUnit: { value: 'ure_mmol' },
  akiU_uCr: { value: '10' }, // 10 mmol/L = 10,000 µmol/L
  akiU_uCrUnit: { value: 'mmol' },
  akiU_uNa: { value: '20' }, // FENa = (20 * 176.84) / (140 * 10000) * 100 = 0.25% (<1% Trước thận)
  akiU_uUre: { value: '250' }, // FEUre = (250 * 176.84) / (20 * 10000) * 100 = 22.1% (<35% Trước thận)
  akiU_uUreUnit: { value: 'ure_mmol' },
  akiU_diuretic: { checked: false },
  akiUrineResultBox: {}
});

hub.calcAkiUrine();
assert.ok(hub.lastResults.aki_urine.includes('FENa = 0.25%') && hub.lastResults.aki_urine.includes('Trước thận'), 'FENa trước thận (đổi µmol/L vs mmol/L)');
assert.ok(hub.lastResults.aki_urine.includes('FEUre = 22.1%') && hub.lastResults.aki_urine.includes('BUN/Cre = 28.0'), 'FEUre trước thận & BUN/Cre');

// ATN với lợi tiểu: U_Na = 80 (FENa ~3.03% > 2%), U_Ure = 200 -> nhưng khi đang dùng lợi tiểu vẫn cảnh báo
elements.get('akiU_uCr').value = '3.0'; // 3000 µmol/L
elements.get('akiU_uNa').value = '80';  // FENa = 80*176.84 / (140*3000) * 100 = 3.37%
elements.get('akiU_uUre').value = '210'; // FEUre = 210*176.84 / (20*3000) * 100 = 61.9% (>50% ATN)
elements.get('akiU_diuretic').checked = true;
hub.calcAkiUrine();
assert.ok(hub.lastResults.aki_urine.includes('FENa = 3.37%') && hub.lastResults.aki_urine.includes('lợi tiểu'), 'FENa cảnh báo lợi tiểu');
assert.ok(hub.lastResults.aki_urine.includes('FEUre = 61.9%') && hub.lastResults.aki_urine.includes('ATN'), 'FEUre ATN (>50%)');
console.log('  ✅ 8. Phân biệt AKI (FENa, FEUre, BUN/Cre & quy đổi đơn vị VN): PASS');

// ----------------------------------------------------------------------------
// 9. KIỂM THỬ URINE K+/Cr RATIO, TTKG & URINE ANION GAP (tool_urine_k_uag)
// ----------------------------------------------------------------------------
resetMockDom({
  uk_uK: { value: '30' },
  uk_uCr: { value: '10' }, // mmol/L -> UKCR = 3.00 mmol/mmol (~26.5 mEq/g Cr) > 1.5 (mất K qua thận)
  uk_uCrUnit: { value: 'mmol' },
  uk_pK: { value: '2.5' },
  uk_pOsm: { value: '285' },
  uk_uOsm: { value: '570' }, // U_Osm/P_Osm = 2.0 -> TTKG = (30/2.5)/2 = 6.00 (>4 mất K qua thận)
  uk_uNa: { value: '45' },
  urineKUagResultBox: {}
});
hub.state.urineKTab = 'k';
hub.state.urineKContext = 'hypo';
hub.calcUrineKUag();
assert.ok(hub.lastResults.urine_k_uag.includes('Urine K+/Cr = 3.00 mmol/mmol') && hub.lastResults.urine_k_uag.includes('Mất Kali qua thận'), 'UKCR mất K qua thận');
assert.ok(hub.lastResults.urine_k_uag.includes('TTKG = 6.00') && hub.lastResults.urine_k_uag.includes('Mất K⁺ qua thận'), 'TTKG hợp lệ hạ K máu');

// Kiểm tra cảnh báo TTKG KHÔNG HỢP LỆ khi U_Osm <= P_Osm hoặc U_Na <= 25
elements.get('uk_uOsm').value = '240'; // <= 285 -> không hợp lệ
elements.get('uk_uNa').value = '15';   // <= 25 -> không hợp lệ
hub.calcUrineKUag();
assert.ok(hub.lastResults.urine_k_uag.includes('KHÔNG HỢP LỆ'), 'TTKG cảnh báo vi phạm điều kiện U_Osm / U_Na');

// Tăng Kali máu + TTKG < 5 (giảm tiết/kháng Aldosterone): U_K 20, P_K 6.0, U_Osm 570, P_Osm 285 -> TTKG = (20/6)/2 = 1.67
hub.state.urineKContext = 'hyper';
elements.get('uk_uK').value = '20';
elements.get('uk_pK').value = '6.0';
elements.get('uk_uOsm').value = '570';
elements.get('uk_uNa').value = '50';
hub.calcUrineKUag();
assert.ok(hub.lastResults.urine_k_uag.includes('TTKG = 1.67') && hub.lastResults.urine_k_uag.includes('Aldosterone'), 'TTKG tăng K máu giảm Aldosterone');

// Tab Urine Anion Gap (UAG)
resetMockDom({
  uagUNa: { value: '40' },
  uagUK: { value: '20' },
  uagUCl: { value: '90' }, // UAG = 40 + 20 - 90 = -30 (Âm -> mất HCO3 ngoài thận)
  urineKUagResultBox: {}
});
hub.state.urineKTab = 'uag';
hub.calcUrineKUag();
assert.ok(hub.lastResults.urine_k_uag.includes('UAG) = -30 mmol/L') && hub.lastResults.urine_k_uag.includes('UAG ÂM'), 'UAG âm (ngoài thận)');

elements.get('uagUCl').value = '35'; // UAG = +25 (Dương -> RTA)
hub.calcUrineKUag();
assert.ok(hub.lastResults.urine_k_uag.includes('UAG) = +25 mmol/L') && hub.lastResults.urine_k_uag.includes('UAG DƯƠNG'), 'UAG dương (RTA)');
console.log('  ✅ 9. Kali nước tiểu (Urine K⁺/Cr, TTKG + kiểm tra hợp lệ) & UAG: PASS');

console.log('\n🎉 Toàn bộ 9/9 nhóm kiểm thử thang điểm & chỉ số lâm sàng (ClinicalHub) đều PASS!');
