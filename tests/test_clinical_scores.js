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

console.log('\n🎉 Toàn bộ 5/5 nhóm kiểm thử thang điểm lâm sàng (ClinicalHub) đều PASS!');
