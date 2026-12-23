// ==============================================================================
// UNIT TESTS - HIS INPATIENT LIST & DAILY MEDICATION ORDERS PARSER
// ==============================================================================
'use strict';

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const sandbox = { window: {}, globalThis: {} };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, '../extensions/medward-his-cls/src/his_ward_parser.js'), 'utf8'),
  sandbox
);
const parser = sandbox.HisWardParser;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}\n    ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('🧪 Running HIS Ward & Orders Parser Tests...');

test('Nhận diện đúng cột bảng Danh sách NB nội trú ISOFH HIS Thủ Đức', () => {
  const headers = [
    'STT', 'Thời gian vào khoa', 'Phòng', 'Giường', 'Mã người bệnh',
    'Mã BA', 'Mã hồ sơ', 'Họ tên NB', 'Ngày sinh', 'Tuổi',
    'Tiền tạm ứng', 'Tiền còn lại', 'Bác sĩ điều trị'
  ];
  const rows = [
    ['1', '21/12/2026 08:30', 'D1.12', '1', 'TD2612012617', 'BA01', 'HS01', 'Nguyễn Văn An', '15/08/1985', '41', '2,000,000', '1,500,000', 'BS. Nguyễn Hữu Đông'],
    ['2', '22/12/2026 14:15', 'Phòng D1.14', 'Giường 2', 'TD2612012999', 'BA02', 'HS02', 'Lê Thị Bình', '1999', '', '1,000,000', '800,000', 'BS. Trần A'],
    ['', '', '', '', '', '', '', 'Tổng cộng: 2', '', '', '', '', '']
  ];

  const res = parser.parseInpatientTable(headers, rows, { refYear: 2026 });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.patients.length, 2);

  const p1 = res.patients[0];
  assert.strictEqual(p1.phong_giuong, 'D1.12-1');
  assert.strictEqual(p1.ten, 'NGUYỄN VĂN AN');
  assert.strictEqual(p1.nam_sinh_tuoi, '1985 (41)');
  assert.strictEqual(p1.ngay_nhap_vien, '2026-12-21');
  assert.strictEqual(p1.ma_nb, 'TD2612012617');
  assert.strictEqual(p1.chan_doan, '', 'Không bao giờ gán Mã NB vào Chẩn đoán');
  assert.strictEqual(p1.doctor_name, 'BS. Nguyễn Hữu Đông');

  const p2 = res.patients[1];
  assert.strictEqual(p2.phong_giuong, 'D1.14-2');
  assert.strictEqual(p2.nam_sinh_tuoi, '1999 (27)');
  assert.strictEqual(p2.ngay_nhap_vien, '2026-12-22');
});

test('Không nhận nhầm bảng xét nghiệm F4 thành bảng Y lệnh thuốc', () => {
  const f4Headers = ['STT', 'Dịch vụ', 'Giá trị tham chiếu', 'Đơn vị', '22/12/2026'];
  const res = parser.mapDailyOrderHeaders(f4Headers);
  assert.strictEqual(res.isOrdersTable, false);
});

test('Đọc và chuẩn hóa bảng Y lệnh thuốc trong ngày, lọc bỏ thuốc đã hủy', () => {
  const headers = ['STT', 'Tên thuốc', 'Hàm lượng', 'Số lượng', 'ĐVT', 'Đường dùng', 'Cách dùng', 'Ngày y lệnh', 'Trạng thái'];
  const rows = [
    ['1', 'Ceftriaxone', '1g', '2', 'Lọ', 'Tiêm TMC', '08h - 16h', '23/12/2026', 'Đang dùng'],
    ['2', 'Paracetamol 500mg', '500mg', '4', 'Viên', 'Uống', '1 viên khi sốt >= 38.5°C', '23/12/2026', 'Đang dùng'],
    ['3', 'Cefotaxim', '1g', '2', 'Lọ', 'Tiêm TMC', '08h - 16h', '23/12/2026', 'Đã hủy']
  ];

  const res = parser.parseDailyOrdersTable(headers, rows, {
    maNb: 'TD2612012617',
    patientName: 'NGUYỄN VĂN AN'
  });

  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.totalCount, 2);
  assert.ok(res.summaryText.includes('- Ceftriaxone 1g x 2 Lọ — Tiêm TMC, 08h - 16h'));
  assert.ok(res.summaryText.includes('- Paracetamol 500mg x 4 Viên — Uống, 1 viên khi sốt >= 38.5°C'));
  assert.ok(!res.summaryText.includes('Cefotaxim'), 'Phải loại bỏ y lệnh Đã hủy');
});

console.log(`✅ HIS Ward & Orders Parser: ${passed} tests passed!`);
