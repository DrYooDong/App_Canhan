// ==============================================================================
// MEDWARD PRO - HIS INPATIENT LIST & DAILY MEDICATION ORDERS PARSER
// Bộ phân tích thuần (không phụ thuộc DOM) dùng chung cho Content Script & Test:
//   1. Bảng Danh sách người bệnh nội trú (ISOFH HIS BVĐK Khu vực Thủ Đức)
//   2. Bảng Y lệnh thuốc trong ngày (Tờ điều trị / Chỉ định thuốc HIS)
// ==============================================================================

(function (globalScope) {
  'use strict';

  function foldVi(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanCell(str) {
    return String(str || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // ============================================================================
  // 1. NHẬN DIỆN & CHUẨN HÓA DANH SÁCH NGƯỜI BỆNH NỘI TRÚ
  // ============================================================================
  function mapInpatientHeaders(headers) {
    const map = {
      phong_giuong: -1,
      phong: -1,
      giuong: -1,
      ma_nb: -1,
      ten: -1,
      ngay_sinh: -1,
      tuoi: -1,
      chan_doan: -1,
      ngay_vao: -1,
      bac_si: -1
    };

    const normHeaders = (headers || []).map(h => foldVi(h));

    normHeaders.forEach((h, idx) => {
      if (!h) return;

      // Buồng - Giường gộp
      if (
        map.phong_giuong === -1 &&
        (/buong\s*[-/]\s*giuong|phong\s*[-/]\s*giuong|^p\s*\/\s*g$|^b\s*\/\s*g$/.test(h))
      ) {
        map.phong_giuong = idx;
        return;
      }

      // Phòng / Buồng tách riêng
      if (
        map.phong === -1 &&
        (h === 'phong' || h === 'buong' || h === 'so phong' || h === 'phong benh' || h === 'buong benh')
      ) {
        map.phong = idx;
        return;
      }

      // Giường tách riêng
      if (
        map.giuong === -1 &&
        (h === 'giuong' || h === 'so giuong' || h === 'giuong benh')
      ) {
        map.giuong = idx;
        return;
      }

      // Mã người bệnh (TUYỆT ĐỐI không gán vào chẩn đoán)
      if (
        map.ma_nb === -1 &&
        (h === 'ma nguoi benh' || h === 'ma nb' || h === 'ma bn' || h === 'ma benh nhan')
      ) {
        map.ma_nb = idx;
        return;
      }

      // Họ và tên NB (loại trừ cột có "mã", "loại", "đối tượng", "bác sĩ")
      if (
        map.ten === -1 &&
        !h.includes('ma ') &&
        !h.startsWith('ma') &&
        !h.includes('bac si') &&
        !h.includes('doi tuong') &&
        !h.includes('loai ') &&
        (
          h === 'ho ten nb' ||
          h === 'ho va ten' ||
          h === 'ho ten' ||
          h === 'ho ten bn' ||
          h === 'ten nguoi benh' ||
          h === 'ten benh nhan' ||
          h === 'nguoi benh' ||
          h === 'benh nhan' ||
          h.includes('ho ten')
        )
      ) {
        map.ten = idx;
        return;
      }

      // Ngày sinh / Năm sinh
      if (
        map.ngay_sinh === -1 &&
        (h === 'ngay sinh' || h === 'nam sinh' || h === 'ns' || h === 'dob' || h.includes('nam sinh') || h.includes('ngay sinh'))
      ) {
        map.ngay_sinh = idx;
        return;
      }

      // Tuổi
      if (map.tuoi === -1 && (h === 'tuoi' || h === 'age' || h === 'so tuoi')) {
        map.tuoi = idx;
        return;
      }

      // Chẩn đoán (loại trừ mã người bệnh / mã hồ sơ)
      if (
        map.chan_doan === -1 &&
        !h.includes('ma nguoi benh') &&
        !h.includes('ma bn') &&
        !h.includes('ma nb') &&
        !h.includes('ma ba') &&
        (
          h.includes('chan doan') ||
          h === 'benh chinh' ||
          h === 'ten benh' ||
          h === 'cd' ||
          h === 'icd10' ||
          h === 'icd'
        )
      ) {
        map.chan_doan = idx;
        return;
      }

      // Thời gian vào khoa / Ngày nhập viện
      if (
        map.ngay_vao === -1 &&
        (
          h.includes('thoi gian vao khoa') ||
          h.includes('ngay vao khoa') ||
          h.includes('ngay nhap vien') ||
          h.includes('thoi gian vao vien') ||
          h.includes('ngay vao vien')
        )
      ) {
        map.ngay_vao = idx;
        return;
      }

      // Bác sĩ điều trị
      if (
        map.bac_si === -1 &&
        (h.includes('bac si') || h === 'bs dieu tri' || h === 'bs')
      ) {
        map.bac_si = idx;
      }
    });

    const hasName = map.ten !== -1;
    const wardSignals = [
      map.phong_giuong !== -1,
      map.phong !== -1,
      map.giuong !== -1,
      map.ma_nb !== -1,
      map.ngay_vao !== -1,
      map.bac_si !== -1
    ].filter(Boolean).length;

    return {
      map,
      isInpatientTable: hasName && wardSignals >= 1,
      signalCount: wardSignals + (hasName ? 2 : 0)
    };
  }

  function cleanRoomBed(roomStr, bedStr) {
    const cleanPart = (s) =>
      cleanCell(s)
        .replace(/^(phòng|buồng|giường|p|g)\s*[:.]?\s*/i, '')
        .trim();

    const r = cleanPart(roomStr);
    const b = cleanPart(bedStr);
    if (r && b) {
      // Nếu phòng đã chứa sẵn giường (vd D1.12-1) thì giữ nguyên
      if (r.endsWith('-' + b) || r.endsWith('/' + b)) return r;
      return `${r}-${b}`;
    }
    return r || b || '';
  }

  function formatBirthYearAndAge(birthRaw, ageRaw, refYear) {
    const yearNow = refYear || new Date().getFullYear();
    const bStr = cleanCell(birthRaw);
    const aStr = cleanCell(ageRaw);

    let year = '';
    const mYear = bStr.match(/\b(19\d{2}|20\d{2})\b/);
    if (mYear) {
      year = mYear[1];
    }

    let age = '';
    const mAge = aStr.match(/\b(\d{1,3})\b/);
    if (mAge) {
      age = mAge[1];
    } else if (year) {
      const calc = yearNow - parseInt(year, 10);
      if (calc >= 0 && calc <= 130) age = String(calc);
    }

    if (year && age) return `${year} (${age})`;
    if (year) return year;
    if (age) return `${age} tuổi`;
    return bStr || aStr || '';
  }

  function parseDateToIso(dateRaw) {
    const s = cleanCell(dateRaw);
    if (!s) return '';
    // DD/MM/YYYY hoặc DD-MM-YYYY (có thể kèm HH:mm)
    const mDmy = s.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (mDmy) {
      const dd = mDmy[1].padStart(2, '0');
      const mm = mDmy[2].padStart(2, '0');
      const yyyy = mDmy[3];
      return `${yyyy}-${mm}-${dd}`;
    }
    const mYmd = s.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (mYmd) {
      return `${mYmd[1]}-${mYmd[2].padStart(2, '0')}-${mYmd[3].padStart(2, '0')}`;
    }
    return '';
  }

  function parseInpatientTable(headers, rows, options = {}) {
    const { map, isInpatientTable } = mapInpatientHeaders(headers);
    if (!isInpatientTable) {
      return { ok: false, patients: [], map };
    }

    const refYear = options.refYear || new Date().getFullYear();
    const patients = [];
    const seenKeys = new Set();

    for (const row of rows || []) {
      if (!Array.isArray(row) || row.length === 0) continue;
      const rawName = cleanCell(row[map.ten]);
      if (!rawName || rawName.length < 2) continue;

      // Bỏ qua dòng tổng cộng / tiêu đề lặp lại
      const normName = foldVi(rawName);
      if (
        normName === 'ho ten nb' ||
        normName === 'ho va ten' ||
        normName.startsWith('tong cong') ||
        normName.startsWith('tong so')
      ) {
        continue;
      }

      const ten = rawName.toUpperCase();
      const maNb = map.ma_nb !== -1 ? cleanCell(row[map.ma_nb]) : '';
      const phongGiuong =
        map.phong_giuong !== -1
          ? cleanRoomBed(row[map.phong_giuong], '')
          : cleanRoomBed(
              map.phong !== -1 ? row[map.phong] : '',
              map.giuong !== -1 ? row[map.giuong] : ''
            );

      const namSinhTuoi = formatBirthYearAndAge(
        map.ngay_sinh !== -1 ? row[map.ngay_sinh] : '',
        map.tuoi !== -1 ? row[map.tuoi] : '',
        refYear
      );

      let chanDoan = map.chan_doan !== -1 ? cleanCell(row[map.chan_doan]) : '';
      // Bảo vệ tuyệt đối: không bao giờ để Mã NB lọt vào Chẩn đoán
      if (chanDoan && (chanDoan === maNb || /^\[?mã\s*nb/i.test(chanDoan))) {
        chanDoan = '';
      }

      const ngayNhapVien = map.ngay_vao !== -1 ? parseDateToIso(row[map.ngay_vao]) : '';
      const doctorName = map.bac_si !== -1 ? cleanCell(row[map.bac_si]) : '';

      const dedupKey = maNb ? `code:${maNb.toLowerCase()}` : `name:${normName}|${phongGiuong.toLowerCase()}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      patients.push({
        phong_giuong: phongGiuong,
        ten,
        nam_sinh_tuoi: namSinhTuoi,
        chan_doan: chanDoan,
        ngay_nhap_vien: ngayNhapVien,
        doctor_name: doctorName,
        ma_nb: maNb
      });
    }

    return {
      ok: patients.length > 0,
      patients,
      map
    };
  }

  // ============================================================================
  // 2. NHẬN DIỆN & CHUẨN HÓA BẢNG Y LỆNH THUỐC TRONG NGÀY
  // ============================================================================
  function mapDailyOrderHeaders(headers) {
    const map = {
      ten_thuoc: -1,
      ham_luong: -1,
      so_luong: -1,
      don_vi: -1,
      cach_dung: -1,
      duong_dung: -1,
      ngay_yl: -1,
      trang_thai: -1
    };

    const normHeaders = (headers || []).map(h => foldVi(h));

    normHeaders.forEach((h, idx) => {
      if (!h) return;

      if (
        map.ten_thuoc === -1 &&
        !h.includes('ma ') &&
        (
          h.includes('ten thuoc') ||
          h.includes('thuoc - vat tu') ||
          h.includes('thuoc/vat tu') ||
          h === 'thuoc' ||
          h.includes('hoat chat') ||
          h.includes('ten hang hoa') ||
          h.includes('ten dich vu') ||
          h.includes('y lenh')
        )
      ) {
        map.ten_thuoc = idx;
        return;
      }

      if (map.ham_luong === -1 && (h.includes('ham luong') || h.includes('nong do'))) {
        map.ham_luong = idx;
        return;
      }

      if (
        map.so_luong === -1 &&
        (h === 'sl' || h === 'so luong' || h.includes('so luong') || h === 'sl ke' || h === 'sl dung')
      ) {
        map.so_luong = idx;
        return;
      }

      if (map.don_vi === -1 && (h === 'dvt' || h === 'don vi' || h === 'don vi tinh')) {
        map.don_vi = idx;
        return;
      }

      if (
        map.cach_dung === -1 &&
        (
          h.includes('cach dung') ||
          h.includes('lieu dung') ||
          h.includes('huong dan') ||
          h.includes('hdsd') ||
          h.includes('ghi chu dung')
        )
      ) {
        map.cach_dung = idx;
        return;
      }

      if (map.duong_dung === -1 && (h.includes('duong dung') || h === 'dd')) {
        map.duong_dung = idx;
        return;
      }

      if (
        map.ngay_yl === -1 &&
        (h.includes('ngay y lenh') || h.includes('ngay dung') || h.includes('ngay ke') || h.includes('thoi gian'))
      ) {
        map.ngay_yl = idx;
        return;
      }

      if (map.trang_thai === -1 && (h.includes('trang thai') || h.includes('tinh trang'))) {
        map.trang_thai = idx;
      }
    });

    const hasDrug = map.ten_thuoc !== -1;
    const orderSignals = [
      map.so_luong !== -1,
      map.don_vi !== -1,
      map.cach_dung !== -1,
      map.duong_dung !== -1,
      map.ham_luong !== -1
    ].filter(Boolean).length;

    // Loại trừ bảng xét nghiệm F4 (thường có "giá trị tham chiếu")
    const isLabTable = normHeaders.some(h => h.includes('gia tri tham chieu') || h.includes('chi so xet nghiem'));

    return {
      map,
      isOrdersTable: !isLabTable && hasDrug && orderSignals >= 1,
      signalCount: orderSignals + (hasDrug ? 2 : 0)
    };
  }

  function parseDailyOrdersTable(headers, rows, context = {}) {
    const { map, isOrdersTable } = mapDailyOrderHeaders(headers);
    if (!isOrdersTable) {
      return { ok: false, items: [], summaryText: '', totalCount: 0, map };
    }

    const items = [];
    const seenLines = new Set();

    for (const row of rows || []) {
      if (!Array.isArray(row) || row.length === 0) continue;

      const drugName = cleanCell(row[map.ten_thuoc]);
      if (!drugName || drugName.length < 2) continue;

      const normDrug = foldVi(drugName);
      if (
        normDrug === 'ten thuoc' ||
        normDrug.startsWith('tong cong') ||
        normDrug.startsWith('cong khoan') ||
        normDrug.startsWith('nhom thuoc')
      ) {
        continue;
      }

      // Bỏ qua y lệnh đã hủy / đã ngưng
      if (map.trang_thai !== -1) {
        const statusNorm = foldVi(row[map.trang_thai]);
        if (statusNorm.includes('da huy') || statusNorm.includes('ngung') || statusNorm.includes('huy lenh')) {
          continue;
        }
      }

      const strength = map.ham_luong !== -1 ? cleanCell(row[map.ham_luong]) : '';
      const qty = map.so_luong !== -1 ? cleanCell(row[map.so_luong]) : '';
      const unit = map.don_vi !== -1 ? cleanCell(row[map.don_vi]) : '';
      const route = map.duong_dung !== -1 ? cleanCell(row[map.duong_dung]) : '';
      const usage = map.cach_dung !== -1 ? cleanCell(row[map.cach_dung]) : '';
      const orderDate = map.ngay_yl !== -1 ? cleanCell(row[map.ngay_yl]) : '';

      // Ghép dòng y lệnh ngắn gọn chuẩn lâm sàng
      let line = drugName;
      if (strength && !foldVi(drugName).includes(foldVi(strength))) {
        line += ` ${strength}`;
      }
      if (qty) {
        line += ` x ${qty}${unit ? ' ' + unit : ''}`;
      } else if (unit) {
        line += ` (${unit})`;
      }

      const usageParts = [];
      if (route && (!usage || !foldVi(usage).includes(foldVi(route)))) {
        usageParts.push(route);
      }
      if (usage) {
        usageParts.push(usage);
      }
      if (usageParts.length > 0) {
        line += ` — ${usageParts.join(', ')}`;
      }

      const normLine = foldVi(line);
      if (seenLines.has(normLine)) continue;
      seenLines.add(normLine);

      items.push({
        name: drugName,
        strength,
        qty,
        unit,
        route,
        usage,
        orderDate,
        formatted: line
      });
    }

    const summaryText = items.map(it => `- ${it.formatted}`).join('\n');

    return {
      ok: items.length > 0,
      maNb: context.maNb || '',
      patientName: context.patientName || '',
      orderDate: context.orderDate || items[0]?.orderDate || '',
      items,
      summaryText,
      totalCount: items.length,
      map
    };
  }

  const api = {
    foldVi,
    cleanRoomBed,
    formatBirthYearAndAge,
    parseDateToIso,
    mapInpatientHeaders,
    parseInpatientTable,
    mapDailyOrderHeaders,
    parseDailyOrdersTable
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (globalScope) {
    globalScope.HisWardParser = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
