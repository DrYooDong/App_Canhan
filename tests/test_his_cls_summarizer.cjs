// ==============================================================================
// UNIT TESTS FOR HIS ISOFH CLS SUMMARIZER ENGINE
// Mô phỏng chính xác dữ liệu popup [F4] BVĐK Khu vực Thủ Đức
// ==============================================================================
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// Load cls_summarizer.js trong cùng realm (tránh xung đột "type": "module" của package.json & prototype assert.deepStrictEqual)
const summarizerSrc = fs.readFileSync(path.join(__dirname, '../extensions/medward-his-cls/src/cls_summarizer.js'), 'utf8');
const summarizerModule = { exports: {} };
const fakeWindow = {};
new Function('window', 'globalThis', 'module', 'exports', summarizerSrc)(
  fakeWindow,
  fakeWindow,
  summarizerModule,
  summarizerModule.exports
);
const summarizer = summarizerModule.exports || fakeWindow.HisClsSummarizer;

// 1. Test làm sạch tên dịch vụ BHYT ISOFH
assert.strictEqual(
  summarizer.cleanServiceName('Đo hoạt độ AST (GOT) [Máu][Không thanh toán đối với các xét nghiệm Bilirubin gián tiếp; Tỷ lệ A/G là những xét nghiệm có thể ngoại suy được.]'),
  'Đo hoạt độ AST (GOT)'
);
assert.strictEqual(
  summarizer.cleanServiceName('Tổng phân tích tế bào máu ngoại vi (bằng máy đếm laser)'),
  'Tổng phân tích tế bào máu ngoại vi'
);

// 2. Test parse giá trị tham chiếu dạng JSON array của ISOFH
assert.deepStrictEqual(summarizer.parseRefRange('["< 1"]'), { min: null, max: 1, raw: '< 1' });
assert.deepStrictEqual(summarizer.parseRefRange('["( 0.63 - 2.44 )"]'), { min: 0.63, max: 2.44, raw: '0.63 - 2.44' });
assert.deepStrictEqual(summarizer.parseRefRange('["5-37"]'), { min: 5, max: 37, raw: '5-37' });
assert.deepStrictEqual(summarizer.parseRefRange('["2.8-7.2"]'), { min: 2.8, max: 7.2, raw: '2.8-7.2' });

// 3. Test ma trận giống ảnh chụp thực tế Popup [F4] + bung CTM, ĐGĐ, Cre, Đông máu
const sampleMatrix = {
  maNb: 'TD2612012617',
  patientName: 'NGUYỄN VĂN A',
  sourceUrl: 'https://his.benhvienkhuvucthuduc.vn/quan-ly-noi-tru/chi-tiet-nguoi-benh-noi-tru/1642848/2612212841?tab=3',
  timeColumns: [
    { date: '21/12/2026', time: '10:20:08' },
    { date: '22/12/2026', time: '10:44:13' },
    { date: '22/12/2026', time: '15:53:15' },
    { date: '23/12/2026', time: '11:02:36' }
  ],
  rows: [
    // Miễn dịch
    {
      group: 'Miễn dịch',
      serviceName: 'Dengue virus IgM/IgG test nhanh',
      refRaw: '',
      unit: '',
      values: [{ colIndex: 2, raw: 'IgM(-), IgG(+)', cssAbnormal: false }]
    },
    {
      group: 'Miễn dịch',
      serviceName: 'Dengue virus NS1Ag test nhanh',
      refRaw: '',
      unit: '',
      values: [{ colIndex: 1, raw: 'ÂM TÍNH', cssAbnormal: false }]
    },
    // Hóa sinh
    {
      group: 'Hóa sinh',
      serviceName: 'Định lượng CRP (C-Reactive Protein)',
      refRaw: '["< 1"]',
      unit: 'mg/L',
      values: [{ colIndex: 2, raw: '0.46', cssAbnormal: false }]
    },
    {
      group: 'Hóa sinh',
      parentName: 'Điện giải đồ (Na, K, Cl) [Máu]',
      serviceName: 'Natri (Na+)',
      refRaw: '["135-145"]',
      unit: 'mmol/L',
      values: [{ colIndex: 1, raw: '137', cssAbnormal: false }]
    },
    {
      group: 'Hóa sinh',
      parentName: 'Điện giải đồ (Na, K, Cl) [Máu]',
      serviceName: 'Kali (K+)',
      refRaw: '["3.5-5.1"]',
      unit: 'mmol/L',
      values: [{ colIndex: 1, raw: '3.9', cssAbnormal: false }]
    },
    {
      group: 'Hóa sinh',
      parentName: 'Điện giải đồ (Na, K, Cl) [Máu]',
      serviceName: 'Clo (Cl-)',
      refRaw: '["98-107"]',
      unit: 'mmol/L',
      values: [{ colIndex: 1, raw: '102', cssAbnormal: false }]
    },
    {
      group: 'Hóa sinh',
      serviceName: 'Định lượng Creatinin (máu)[Mỗi chất]',
      refRaw: '["44-80"]',
      unit: 'µmol/L',
      values: [{ colIndex: 1, raw: '68', cssAbnormal: false }]
    },
    {
      group: 'Hóa sinh',
      serviceName: 'Định lượng Lactat (Acid Lactic) [Máu]',
      refRaw: '["( 0.63 - 2.44 )"]',
      unit: 'mmol/L',
      values: [
        { colIndex: 2, raw: '3.56', cssAbnormal: true },
        { colIndex: 3, raw: '4.12', cssAbnormal: true }
      ]
    },
    {
      group: 'Hóa sinh',
      serviceName: 'Định lượng Urê máu [Máu][Mỗi chất]',
      refRaw: '["2.8-7.2"]',
      unit: 'mmol/L',
      values: [{ colIndex: 1, raw: '5.23', cssAbnormal: false }]
    },
    {
      group: 'Hóa sinh',
      serviceName: 'Đo hoạt độ ALT (GPT) [Máu][Không thanh toán đối với các xét nghiệm Bilirubin gián tiếp...]',
      refRaw: '["5-40"]',
      unit: 'U/L',
      values: [{ colIndex: 1, raw: '94.0', cssAbnormal: true }]
    },
    {
      group: 'Hóa sinh',
      serviceName: 'Đo hoạt độ AST (GOT) [Máu][Không thanh toán đối với các xét nghiệm Bilirubin gián tiếp...]',
      refRaw: '["5-37"]',
      unit: 'U/L',
      values: [{ colIndex: 1, raw: '103.7', cssAbnormal: true }]
    },
    // Huyết học (sau khi bung dấu +)
    {
      group: 'Huyết học',
      parentName: 'Tổng phân tích tế bào máu ngoại vi (bằng máy đếm laser)',
      serviceName: 'Số lượng bạch cầu (WBC)',
      refRaw: '["4-10"]',
      unit: 'G/L',
      values: [
        { colIndex: 0, raw: '4.2', cssAbnormal: false },
        { colIndex: 3, raw: '3.1', cssAbnormal: true }
      ]
    },
    {
      group: 'Huyết học',
      parentName: 'Tổng phân tích tế bào máu ngoại vi (bằng máy đếm laser)',
      serviceName: 'Tỷ lệ % bạch cầu trung tính (NEU%)',
      refRaw: '["40-75"]',
      unit: '%',
      values: [{ colIndex: 3, raw: '62', cssAbnormal: false }]
    },
    {
      group: 'Huyết học',
      parentName: 'Tổng phân tích tế bào máu ngoại vi (bằng máy đếm laser)',
      serviceName: 'Huyết sắc tố (HGB)',
      refRaw: '["12-16"]',
      unit: 'g/dL',
      values: [{ colIndex: 3, raw: '13.8', cssAbnormal: false }]
    },
    {
      group: 'Huyết học',
      parentName: 'Tổng phân tích tế bào máu ngoại vi (bằng máy đếm laser)',
      serviceName: 'Hematocrit (HCT)',
      refRaw: '["36-46"]',
      unit: '%',
      values: [
        { colIndex: 0, raw: '39.5', cssAbnormal: false },
        { colIndex: 2, raw: '43.2', cssAbnormal: false },
        { colIndex: 3, raw: '47.4', cssAbnormal: true }
      ]
    },
    {
      group: 'Huyết học',
      parentName: 'Tổng phân tích tế bào máu ngoại vi (bằng máy đếm laser)',
      serviceName: 'Số lượng tiểu cầu (PLT)',
      refRaw: '["150-400"]',
      unit: 'K/uL',
      values: [
        { colIndex: 0, raw: '145', cssAbnormal: true },
        { colIndex: 2, raw: '92', cssAbnormal: true },
        { colIndex: 3, raw: '58', cssAbnormal: true }
      ]
    },
    // Kiểm tra chống nhầm PCT trong CTM (Plateletcrit %) với Procalcitonin
    {
      group: 'Huyết học',
      parentName: 'Tổng phân tích tế bào máu ngoại vi (bằng máy đếm laser)',
      serviceName: 'PCT',
      refRaw: '["0.1-0.4"]',
      unit: '%',
      values: [{ colIndex: 3, raw: '0.08', cssAbnormal: false }]
    },
    // Dòng thủ thuật nhiễu cần lọc bỏ
    {
      group: 'Khác',
      serviceName: 'Lấy máu nhanh',
      refRaw: '',
      unit: '',
      values: [{ colIndex: 0, raw: 'Đã lấy', cssAbnormal: false }]
    }
  ]
};

const res = summarizer.summarizeHisMatrix(sampleMatrix, { mode: 'compact', todayDate: '23/12/2026' });

// Kiểm tra tổng quan
assert.strictEqual(res.maNb, 'TD2612012617');
assert.strictEqual(res.timeColumnsCount, 4);
assert.ok(!res.summaries.full.includes('Lấy máu nhanh'), 'Phải lọc bỏ dòng nhiễu Lấy máu nhanh');
assert.ok(!res.summaries.compact.includes('PCT 0.08'), 'Không được nhầm PCT(CTM) thành Procalcitonin');

// Kiểm tra Miễn dịch
assert.ok(res.summaries.compact.includes('Dengue IgM/IgG IgM(-), IgG(+) (22/12)'), 'Phải tóm tắt Dengue IgM/IgG kèm ngày');
assert.ok(res.summaries.compact.includes('Dengue NS1 (-) (22/12)'), 'Phải rút gọn ÂM TÍNH thành (-)');

// Kiểm tra diễn tiến Lactate, Hct, PLT, cặp AST/ALT
assert.ok(res.summaries.compact.includes('Lactate 3.56 → 4.12 ↑ (22/12→23/12)'), 'Phải nối chuỗi Lactate 2 mốc');
assert.ok(res.summaries.compact.includes('AST/ALT 103.7/94 ↑ (22/12)'), 'Phải gộp cặp AST/ALT bất thường');
assert.ok(res.summaries.compact.includes('Hct 39.5% → 43.2% → 47.4% ↑ (21/12→23/12)'), 'Phải nối chuỗi Hct 3 mốc');
assert.ok(res.summaries.compact.includes('PLT 145 → 92 → 58 ↓ (21/12→23/12)'), 'Phải nối chuỗi PLT 3 mốc');
assert.ok(res.summaries.compact.includes('Na/K/Cl 137/3.9/102 (22/12)'), 'Phải gộp bộ Na/K/Cl bình thường');
assert.ok(res.summaries.compact.includes('Ure/Cre 5.23/68 (22/12)'), 'Phải gộp cặp Ure/Cre bình thường');

// Kiểm tra trích xuất mảng Biểu đồ SXH (dengue_trends)
assert.strictEqual(res.dengueTrends.length, 3);
assert.deepStrictEqual(res.dengueTrends[0], { date: '21/12/2026', time: '10:20', hct: 39.5, tc: 145, note: 'HIS F4' });
assert.deepStrictEqual(res.dengueTrends[2], { date: '23/12/2026', time: '11:02', hct: 47.4, tc: 58, note: 'HIS F4' });

// Kiểm tra chế độ Chỉ bất thường không chứa CRP bình thường
assert.ok(!res.summaries.abnormal.includes('CRP 0.46'), 'Chế độ Chỉ bất thường không chứa CRP bình thường');
assert.ok(res.summaries.abnormal.includes('Lactate 3.56 → 4.12 ↑'), 'Chế độ Chỉ bất thường phải có Lactate tăng');

console.log('✅ All HIS CLS Summarizer tests passed!');
console.log('--- Preview Compact ---\n' + res.summaries.compact);
