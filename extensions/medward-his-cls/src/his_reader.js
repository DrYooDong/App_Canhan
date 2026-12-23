// ==============================================================================
// MEDWARD PRO - HIS ISOFH POPUP [F4] READER CONTENT SCRIPT
// Phát hiện modal "Biểu đồ biến động chỉ số xét nghiệm [F4]", tự động bung dấu (+),
// đọc ma trận XN + mốc thời gian + màu cảnh báo bất thường và mở Panel tóm tắt.
// ==============================================================================

(function () {
  'use strict';

  const DEFAULT_SETTINGS = {
    defaultMode: 'compact', // 'compact' | 'full' | 'abnormal'
    autoExpand: true,
    includeDates: true
  };

  let currentSettings = { ...DEFAULT_SETTINGS };
  let lastResult = null;
  let activeModalEl = null;
  let isScanning = false;

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  function loadSettings() {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
        chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
          currentSettings = { ...DEFAULT_SETTINGS, ...(res || {}) };
        });
      }
    } catch {
      // Bỏ qua nếu không có chrome.storage
    }
  }

  loadSettings();

  // ============================================================================
  // 1. PHÁT HIỆN POPUP [F4] "BIỂU ĐỒ BIẾN ĐỘNG CHỈ SỐ XÉT NGHIỆM [F4]"
  // ============================================================================
  function findLabTrendModal() {
    // Ưu tiên tìm các modal chuẩn Ant Design / dialog đang mở
    const modalSelectors = [
      '.ant-modal-content',
      '.ant-modal',
      '[role="dialog"]',
      '.modal-content'
    ];

    for (const sel of modalSelectors) {
      const candidates = document.querySelectorAll(sel);
      for (const el of candidates) {
        if (!isElementVisible(el)) continue;
        const text = (el.innerText || '').slice(0, 600).toLowerCase();
        if (
          text.includes('biểu đồ biến động chỉ số xét nghiệm') ||
          (text.includes('giá trị tham chiếu') && text.includes('xuất excel'))
        ) {
          return el;
        }
      }
    }

    // Fallback: tìm theo bảng có đồng thời cột "Dịch vụ" và "Giá trị tham chiếu"
    const tables = document.querySelectorAll('table');
    for (const tbl of tables) {
      if (!isElementVisible(tbl)) continue;
      const headText = (tbl.querySelector('thead')?.innerText || '').toLowerCase();
      if (headText.includes('dịch vụ') && headText.includes('giá trị tham chiếu')) {
        return tbl.closest('.ant-modal-content, [role="dialog"], .ant-modal') || tbl.parentElement;
      }
    }

    return null;
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 120 && rect.height > 120;
  }

  // ============================================================================
  // 2. GẮN NÚT CÔNG CỤ NGAY CẠNH NÚT "XUẤT EXCEL" TRONG POPUP [F4]
  // ============================================================================
  function ensureToolbarInjected(modalEl) {
    if (!modalEl || modalEl.querySelector('#mwHisActionWrap')) return;

    const wrap = document.createElement('div');
    wrap.id = 'mwHisActionWrap';
    wrap.className = 'mw-his-action-wrap';
    wrap.innerHTML = `
      <button type="button" class="mw-his-btn mw-his-btn-primary" id="mwBtnSummarize" title="Tự bung dấu (+) và tóm tắt CLS để gửi sang MedWard Pro">
        <span>⚡ Tóm tắt CLS → MedWard</span>
      </button>
      <button type="button" class="mw-his-btn mw-his-btn-secondary" id="mwBtnQuickCopy" title="Đọc & sao chép nhanh tóm tắt vào Clipboard">
        <span>📋 Copy nhanh</span>
      </button>
    `;

    // Tìm nút "Xuất excel" trong modal để đặt ngay bên cạnh
    const buttons = Array.from(modalEl.querySelectorAll('button, .ant-btn'));
    const exportBtn = buttons.find(b => /xuất\s*excel/i.test(b.textContent || ''));
    if (exportBtn && exportBtn.parentElement) {
      exportBtn.parentElement.insertBefore(wrap, exportBtn);
    } else {
      // Fallback: gắn vào thanh header của modal
      const header = modalEl.querySelector('.ant-modal-header, .modal-header') || modalEl;
      header.appendChild(wrap);
    }

    wrap.querySelector('#mwBtnSummarize')?.addEventListener('click', () => handleScanAction(modalEl, { openPreview: true }));
    wrap.querySelector('#mwBtnQuickCopy')?.addEventListener('click', () => handleScanAction(modalEl, { openPreview: false, copyOnly: true }));
  }

  // ============================================================================
  // 3. TỰ ĐỘNG BUNG TOÀN BỘ DÒNG (+) ĐANG THU GỌN TRONG BẢNG [F4]
  // ============================================================================
  function findCollapsedExpandButtons(modalEl) {
    const found = new Set();

    // 1. Selector chuẩn Ant Design Table expand icon & Ant Design plus icon đang đóng
    modalEl.querySelectorAll(
      'button.ant-table-row-expand-icon-collapsed, .ant-table-row-expand-icon-collapsed, [aria-expanded="false"].ant-table-row-expand-icon, tbody .anticon-plus-square, tbody .anticon-plus-circle, tbody .anticon-plus, tbody [aria-label="plus-square"], tbody [aria-label="plus"]'
    ).forEach(el => {
      const clickTarget = el.closest('button, [role="button"]') || el;
      if (isClickableVisible(clickTarget)) found.add(clickTarget);
    });

    // 2. Nút/icon có aria-label mở rộng
    modalEl.querySelectorAll('tbody button, tbody [role="button"], tbody span[class*="expand"]').forEach(el => {
      if (!isClickableVisible(el)) return;
      const aria = (el.getAttribute('aria-label') || el.getAttribute('title') || '').toLowerCase();
      const cls = String(el.className || '').toLowerCase();
      const txt = (el.textContent || '').trim();
      if (cls.includes('expanded') && !cls.includes('collapsed')) return;
      if (txt === '−' || txt === '-') return;
      if (
        cls.includes('collapsed') ||
        aria.includes('expand') ||
        aria.includes('mở rộng') ||
        txt === '+'
      ) {
        found.add(el);
      }
    });

    return Array.from(found);
  }

  function isClickableVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  async function autoExpandAllRows(modalEl) {
    // Chạy tối đa 3 vòng (phòng trường hợp có 2 cấp lồng nhau: Nhóm -> Dịch vụ -> Chỉ số con)
    let totalExpanded = 0;
    for (let round = 0; round < 3; round++) {
      const btns = findCollapsedExpandButtons(modalEl);
      if (btns.length === 0) break;
      for (const btn of btns) {
        try {
          btn.click();
          totalExpanded++;
        } catch {
          // Bỏ qua nút không click được
        }
      }
      // Chờ React/AntD render các dòng con (kể cả trường hợp gọi API nhẹ)
      await sleep(260);
    }
    if (totalExpanded > 0) {
      await sleep(220);
    }
    return totalExpanded;
  }

  // ============================================================================
  // 4. ĐỌC THÔNG TIN BỆNH NHÂN + MA TRẬN XÉT NGHIỆM TỪ DOM
  // ============================================================================
  function extractPatientHeader(modalEl) {
    const rawText = modalEl.innerText || '';
    // VD: "Mã người bệnh: TD2612012617 - LƯU TƯỜNG PHƯƠNG NHI"
    const m = rawText.match(/Mã\s*người\s*bệnh\s*:\s*([A-Z0-9_-]+)\s*[-–—]\s*([^\n\r]+)/i);
    if (m) {
      let name = m[2].trim();
      // Cắt phần dư nếu cùng dòng chứa "Xem dạng:"
      name = name.replace(/\s*Xem\s*dạng\s*:.*$/i, '').trim();
      return { maNb: m[1].trim(), patientName: name };
    }
    // Fallback: tìm chỉ Mã NB
    const mCode = rawText.match(/Mã\s*người\s*bệnh\s*:\s*([A-Z0-9_-]+)/i);
    return { maNb: mCode ? mCode[1].trim() : '', patientName: '' };
  }

  function findDataTables(modalEl) {
    // Ant Design thường tách 2 <table> (1 thead header cố định + 1 tbody body cuộn) hoặc dùng chung 1 <table>
    const allTables = Array.from(modalEl.querySelectorAll('table')).filter(t => {
      const r = t.getBoundingClientRect();
      return r.width > 100;
    });

    let headerTable = null;
    let bodyTable = null;

    for (const t of allTables) {
      const thead = t.querySelector('thead');
      const tbody = t.querySelector('tbody');
      const headTxt = (thead?.innerText || '').toLowerCase();
      if (thead && (headTxt.includes('dịch vụ') || headTxt.includes('giá trị tham chiếu'))) {
        headerTable = t;
        if (tbody && tbody.querySelectorAll('tr').length > 0) {
          bodyTable = t;
        }
      }
    }

    if (headerTable && !bodyTable) {
      // Tìm body table nằm trong cùng container `.ant-table`
      const antTable = headerTable.closest('.ant-table, .ant-table-container') || modalEl;
      const bodyCandidate = antTable.querySelector('.ant-table-body table, table tbody');
      if (bodyCandidate) {
        bodyTable = bodyCandidate.tagName === 'TABLE' ? bodyCandidate : bodyCandidate.closest('table');
      }
    }

    if (!headerTable && allTables.length > 0) {
      headerTable = allTables[0];
      bodyTable = allTables[allTables.length - 1];
    }

    return { headerTable, bodyTable };
  }

  // Phân tích 2 hàng header (hàng 1: STT | Dịch vụ | Giá trị tham chiếu | Đơn vị | 21/12/2026 (colspan=2) | 22/12/2026 (colspan=4)...)
  // (hàng 2: 10:20:08 | 10:46:39 | 10:44:13 | ...)
  function parseTableHeaders(headerTable) {
    const thead = headerTable?.querySelector('thead');
    if (!thead) return { colMap: {}, timeColumns: [], totalCols: 0 };

    const headerRows = Array.from(thead.querySelectorAll('tr')).filter(tr => {
      // Bỏ hàng đo chiều rộng ẩn của AntD (ant-table-measure-row)
      return !tr.classList.contains('ant-table-measure-row');
    });

    // Xây lưới 2D cho header có xử lý colspan & rowspan
    const grid = [];
    headerRows.forEach((tr, rIdx) => {
      if (!grid[rIdx]) grid[rIdx] = [];
      let cIdx = 0;
      const cells = Array.from(tr.children).filter(el => el.tagName === 'TH' || el.tagName === 'TD');
      for (const cell of cells) {
        while (grid[rIdx][cIdx] !== undefined) cIdx++;
        const colSpan = Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10));
        const rowSpan = Math.max(1, parseInt(cell.getAttribute('rowspan') || '1', 10));
        const text = (cell.innerText || cell.textContent || '').replace(/\s+/g, ' ').trim();
        for (let rr = 0; rr < rowSpan; rr++) {
          if (!grid[rIdx + rr]) grid[rIdx + rr] = [];
          for (let cc = 0; cc < colSpan; cc++) {
            grid[rIdx + rr][cIdx + cc] = { text, row: rIdx, col: cIdx + cc };
          }
        }
        cIdx += colSpan;
      }
    });

    const totalCols = grid.reduce((max, row) => Math.max(max, row.length), 0);
    const colMap = {
      stt: -1,
      service: -1,
      ref: -1,
      unit: -1
    };
    const timeColumns = [];

    for (let c = 0; c < totalCols; c++) {
      const colTexts = [];
      for (let r = 0; r < grid.length; r++) {
        const txt = grid[r]?.[c]?.text || '';
        if (txt && !colTexts.includes(txt)) colTexts.push(txt);
      }
      const joined = colTexts.join(' ').trim();
      const lower = joined.toLowerCase();

      if (colMap.stt === -1 && /^stt\b/.test(lower)) {
        colMap.stt = c;
      } else if (colMap.service === -1 && (lower.includes('dịch vụ') || lower.includes('tên xét nghiệm') || lower.includes('chỉ số'))) {
        colMap.service = c;
      } else if (colMap.ref === -1 && (lower.includes('giá trị tham chiếu') || lower.includes('tham chiếu') || lower.includes('trị số'))) {
        colMap.ref = c;
      } else if (colMap.unit === -1 && lower.includes('đơn vị')) {
        colMap.unit = c;
      } else {
        // Cột thời gian: tìm ngày DD/MM/YYYY và giờ HH:mm(:ss)
        const dateMatch = joined.match(/(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4})/);
        const timeMatch = joined.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
        if (dateMatch || timeMatch) {
          timeColumns.push({
            tableColIndex: c,
            date: dateMatch ? dateMatch[1] : '',
            time: timeMatch ? timeMatch[1] : ''
          });
        }
      }
    }

    // Fallback vị trí cột cố định nếu header có cột ẩn expand ở đầu
    if (colMap.service === -1 && totalCols >= 4) {
      colMap.stt = 0;
      colMap.service = 1;
      colMap.ref = 2;
      colMap.unit = 3;
    }

    return { colMap, timeColumns, totalCols };
  }

  function detectCellAbnormalCss(td) {
    if (!td) return { cssAbnormal: false, cssDirection: '' };
    const targets = [td, ...Array.from(td.querySelectorAll('span, div, p, b, strong, font'))];
    for (const el of targets) {
      const txt = (el.textContent || '').trim();
      if (!txt) continue;
      const cls = String(el.className || '').toLowerCase();
      if (/\b(high|danger|error|abnormal|red|critical|up)\b/.test(cls)) {
        return { cssAbnormal: true, cssDirection: cls.includes('low') ? 'low' : 'high' };
      }
      if (/\b(low|down)\b/.test(cls)) {
        return { cssAbnormal: true, cssDirection: 'low' };
      }
      const color = window.getComputedStyle(el).color || '';
      const rgb = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
      if (rgb) {
        const r = parseInt(rgb[1], 10);
        const g = parseInt(rgb[2], 10);
        const b = parseInt(rgb[3], 10);
        // Chữ đỏ nổi bật của HIS ISOFH (VD rgb(255, 77, 79) hoặc rgb(220, 38, 38) hoặc rgb(239, 68, 68))
        if (r >= 170 && g <= 115 && b <= 115 && (r - g) >= 70) {
          return { cssAbnormal: true, cssDirection: '' };
        }
        // Chữ xanh đậm cảnh báo thấp (nếu HIS dùng xanh dương cho kết quả thấp)
        if (b >= 175 && r <= 75 && g <= 135 && (b - r) >= 85) {
          return { cssAbnormal: true, cssDirection: 'low' };
        }
      }
    }
    return { cssAbnormal: false, cssDirection: '' };
  }

  function isGroupHeaderRow(tr, cells, colMap) {
    const cls = String(tr.className || '').toLowerCase();
    if (cls.includes('group') || cls.includes('category')) return true;

    // Dòng nhóm trên ISOFH có nền xanh nhạt (VD "Miễn dịch", "Hóa sinh", "Huyết học", "Đông máu", "Khác")
    // và không có STT là số, cũng không có giá trị ở các cột tham chiếu/kết quả
    const sttText = colMap.stt >= 0 ? (cells[colMap.stt]?.innerText || '').trim() : '';
    const serviceText = colMap.service >= 0 ? (cells[colMap.service]?.innerText || '').trim() : '';
    const refText = colMap.ref >= 0 ? (cells[colMap.ref]?.innerText || '').trim() : '';
    const isNumericStt = /^\d+$/.test(sttText);

    if (!isNumericStt && serviceText && !refText) {
      const f = window.HisClsSummarizer?.foldVietnamese(serviceText) || serviceText.toLowerCase();
      if (/^(mien dich|hoa sinh|sinh hoa|huyet hoc|dong mau|vi sinh|nuoc tieu|khac|giai phau benh|khi mau)$/.test(f)) {
        return true;
      }
      // Kiểm tra nền xanh nhạt của dòng nhóm
      const bg = window.getComputedStyle(tr).backgroundColor || window.getComputedStyle(cells[colMap.service] || tr).backgroundColor || '';
      const rgb = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
      if (rgb) {
        const r = parseInt(rgb[1], 10);
        const g = parseInt(rgb[2], 10);
        const b = parseInt(rgb[3], 10);
        // Nền mint/teal nhạt trên ISOFH (G & B cao hơn R rõ rệt)
        if (g >= 220 && b >= 210 && (g - r) >= 15) {
          return true;
        }
      }
    }
    return false;
  }

  function extractMatrixFromDom(modalEl) {
    const { maNb, patientName } = extractPatientHeader(modalEl);
    const { headerTable, bodyTable } = findDataTables(modalEl);
    if (!headerTable || !bodyTable) {
      return { error: 'Không tìm thấy bảng dữ liệu xét nghiệm trong popup [F4].' };
    }

    const { colMap, timeColumns } = parseTableHeaders(headerTable);
    if (timeColumns.length === 0) {
      return { error: 'Không nhận diện được cột ngày/giờ kết quả trong bảng [F4].' };
    }

    const tbody = bodyTable.querySelector('tbody');
    const trs = tbody ? Array.from(tbody.querySelectorAll('tr')) : [];

    // Phát hiện độ lệch cột (nếu AntD thêm 1 cột expand ở đầu tbody nhưng không tính trong colMap)
    const rows = [];
    let currentGroup = '';
    let currentParent = '';

    for (const tr of trs) {
      if (tr.classList.contains('ant-table-measure-row') || tr.classList.contains('ant-table-placeholder')) {
        continue;
      }
      if (window.getComputedStyle(tr).display === 'none') continue;

      const cells = Array.from(tr.children).filter(el => el.tagName === 'TD' || el.tagName === 'TH');
      if (cells.length === 0) continue;

      // Xử lý dòng expanded-row (nếu AntD render bảng con bên trong 1 <td colspan>)
      if (tr.classList.contains('ant-table-expanded-row') && cells.length === 1) {
        const nestedRows = extractNestedTableRows(tr, timeColumns, currentGroup, currentParent);
        rows.push(...nestedRows);
        continue;
      }

      if (isGroupHeaderRow(tr, cells, colMap)) {
        const gTxt = (cells[colMap.service]?.innerText || cells[0]?.innerText || '').trim();
        if (gTxt) {
          currentGroup = gTxt;
          currentParent = '';
        }
        continue;
      }

      const serviceCell = cells[colMap.service];
      const serviceName = (serviceCell?.innerText || '').replace(/\s+/g, ' ').trim();
      if (!serviceName) continue;

      const refRaw = colMap.ref >= 0 ? (cells[colMap.ref]?.innerText || '').replace(/\s+/g, ' ').trim() : '';
      const unit = colMap.unit >= 0 ? (cells[colMap.unit]?.innerText || '').replace(/\s+/g, ' ').trim() : '';

      const values = [];
      timeColumns.forEach((tc, idx) => {
        const td = cells[tc.tableColIndex];
        if (!td) return;
        const raw = (td.innerText || td.textContent || '').replace(/\s+/g, ' ').trim();
        if (!raw) return;
        const cssInfo = detectCellAbnormalCss(td);
        values.push({
          colIndex: idx,
          raw,
          cssAbnormal: cssInfo.cssAbnormal,
          cssDirection: cssInfo.cssDirection
        });
      });

      // Nếu dòng có nút expand (+ hoặc -) và không có giá trị kết quả thì đây là dòng cha (VD: Tổng phân tích tế bào máu)
      const hasExpandControl = !!tr.querySelector('.ant-table-row-expand-icon, [class*="expand-icon"], .anticon-plus-square, .anticon-minus-square, [aria-label="plus-square"], [aria-label="minus-square"]');
      const isParentContainer = hasExpandControl && values.length === 0;
      if (isParentContainer) {
        currentParent = serviceName;
        continue;
      }

      // Kiểm tra xem dòng này là dòng con (level > 0 trong AntD tree table)
      const levelMatch = String(tr.className || '').match(/ant-table-row-level-(\d+)/);
      const level = levelMatch ? parseInt(levelMatch[1], 10) : 0;
      if (level === 0 && !hasExpandControl) {
        currentParent = '';
      }

      rows.push({
        group: currentGroup,
        parentName: level > 0 ? currentParent : '',
        serviceName,
        refRaw,
        unit,
        isParentContainer: false,
        values
      });
    }

    return {
      maNb,
      patientName,
      sourceUrl: window.location.href,
      capturedAt: new Date().toISOString(),
      timeColumns: timeColumns.map(tc => ({ date: tc.date, time: tc.time })),
      rows
    };
  }

  function extractNestedTableRows(expandedTr, timeColumns, currentGroup, currentParent) {
    const nested = [];
    const innerTrs = Array.from(expandedTr.querySelectorAll('tbody tr'));
    for (const tr of innerTrs) {
      if (tr.classList.contains('ant-table-measure-row')) continue;
      const tds = Array.from(tr.children).filter(el => el.tagName === 'TD');
      if (tds.length < 3) continue;
      const serviceName = (tds[1]?.innerText || tds[0]?.innerText || '').replace(/\s+/g, ' ').trim();
      const refRaw = (tds[2]?.innerText || '').trim();
      const unit = (tds[3]?.innerText || '').trim();
      const values = [];
      timeColumns.forEach((tc, idx) => {
        const td = tds[tc.tableColIndex];
        if (!td) return;
        const raw = (td.innerText || '').trim();
        if (!raw) return;
        const cssInfo = detectCellAbnormalCss(td);
        values.push({ colIndex: idx, raw, ...cssInfo });
      });
      if (serviceName && values.length > 0) {
        nested.push({
          group: currentGroup,
          parentName: currentParent,
          serviceName,
          refRaw,
          unit,
          isParentContainer: false,
          values
        });
      }
    }
    return nested;
  }

  // ============================================================================
  // 5. XỬ LÝ QUÉT, HIỂN THỊ PANEL XEM TRƯỚC & GỬI SANG MEDWARD PRO
  // ============================================================================
  async function handleScanAction(modalEl, { openPreview = true, copyOnly = false } = {}) {
    if (isScanning) return;
    isScanning = true;
    activeModalEl = modalEl;

    const btnSum = modalEl.querySelector('#mwBtnSummarize');
    const origText = btnSum?.innerHTML;
    if (btnSum) {
      btnSum.disabled = true;
      btnSum.innerHTML = '<span>⏳ Đang bung (+) & đọc CLS...</span>';
    }

    try {
      let expandedCount = 0;
      if (currentSettings.autoExpand) {
        expandedCount = await autoExpandAllRows(modalEl);
      }

      const matrix = extractMatrixFromDom(modalEl);
      if (matrix.error) {
        showHisToast(matrix.error, 'error');
        return;
      }

      const result = window.HisClsSummarizer.summarizeHisMatrix(matrix, {
        mode: currentSettings.defaultMode,
        includeDates: currentSettings.includeDates
      });
      result.expandedCount = expandedCount;
      lastResult = result;

      // Lưu bản gần nhất vào storage cục bộ để popup Extension có thể xem lại
      try {
        chrome.storage?.local?.set({ mwLastCapture: result });
      } catch {
        // Bỏ qua
      }

      if (copyOnly) {
        await copyToClipboard(result.summary);
        showHisToast(`✓ Đã copy tóm tắt ${result.totalLabs} chỉ số (${result.abnormalCount} bất thường)`, 'success');
      }

      if (openPreview) {
        renderPreviewPanel(result);
      }
    } catch (err) {
      console.error('[MedWard HIS] Lỗi đọc CLS:', err);
      showHisToast('Có lỗi khi đọc bảng CLS. Mở popup tiện ích để xuất log chẩn đoán.', 'error');
    } finally {
      isScanning = false;
      if (btnSum) {
        btnSum.disabled = false;
        btnSum.innerHTML = origText;
      }
    }
  }

  function renderPreviewPanel(result) {
    let panel = document.getElementById('mwHisPreviewPanel');
    if (panel) panel.remove();

    panel = document.createElement('div');
    panel.id = 'mwHisPreviewPanel';
    panel.className = 'mw-his-preview-panel';

    const mode = currentSettings.defaultMode || 'compact';
    const dengueBadge = result.dengueTrends?.length
      ? `<span class="mw-badge mw-badge-rose">🩸 ${result.dengueTrends.length} mốc Hct/PLT</span>`
      : '';

    panel.innerHTML = `
      <div class="mw-panel-header">
        <div class="mw-panel-title-group">
          <div class="mw-panel-title">⚡ Tóm tắt CLS → MedWard Pro</div>
          <div class="mw-panel-sub">
            ${escapeHtml(result.patientName || 'Chưa rõ tên BN')}
            ${result.maNb ? `· <b>${escapeHtml(result.maNb)}</b>` : ''}
          </div>
        </div>
        <button type="button" class="mw-panel-close" id="mwPanelClose" title="Đóng">✕</button>
      </div>

      <div class="mw-panel-stats">
        <span class="mw-badge mw-badge-blue">🧪 ${result.totalLabs} chỉ số</span>
        <span class="mw-badge ${result.abnormalCount > 0 ? 'mw-badge-red' : 'mw-badge-green'}">
          ${result.abnormalCount > 0 ? `⚠️ ${result.abnormalCount} bất thường` : '✓ Không bất thường'}
        </span>
        <span class="mw-badge mw-badge-gray">🕒 ${result.timeColumnsCount} mốc</span>
        ${dengueBadge}
      </div>

      <div class="mw-panel-modes" role="tablist">
        <button type="button" class="mw-mode-btn ${mode === 'compact' ? 'active' : ''}" data-mode="compact">Gọn lâm sàng</button>
        <button type="button" class="mw-mode-btn ${mode === 'abnormal' ? 'active' : ''}" data-mode="abnormal">Chỉ bất thường</button>
        <button type="button" class="mw-mode-btn ${mode === 'full' ? 'active' : ''}" data-mode="full">Đầy đủ theo nhóm</button>
      </div>

      <textarea id="mwPreviewTextarea" class="mw-preview-textarea" rows="8" spellcheck="false"></textarea>

      <div class="mw-panel-footer">
        <button type="button" class="mw-his-btn mw-his-btn-secondary" id="mwPanelCopy">📋 Copy</button>
        <button type="button" class="mw-his-btn mw-his-btn-secondary" id="mwPanelRescan" title="Quét lại sau khi bạn mở/đóng thêm dòng">🔄 Quét lại</button>
        <button type="button" class="mw-his-btn mw-his-btn-primary" id="mwPanelSend">🚀 Gửi sang MedWard Pro</button>
      </div>
    `;

    document.body.appendChild(panel);

    const ta = panel.querySelector('#mwPreviewTextarea');
    ta.value = result.summaries[mode] || result.summary || '(Chưa đọc được chỉ số xét nghiệm nào — hãy kiểm tra các dòng đã bung chưa)';

    let selectedMode = mode;

    panel.querySelectorAll('.mw-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedMode = btn.dataset.mode;
        panel.querySelectorAll('.mw-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
        ta.value = result.summaries[selectedMode] || '';
      });
    });

    panel.querySelector('#mwPanelClose')?.addEventListener('click', () => panel.remove());

    panel.querySelector('#mwPanelCopy')?.addEventListener('click', async () => {
      await copyToClipboard(ta.value);
      showHisToast('✓ Đã sao chép tóm tắt CLS vào Clipboard', 'success');
    });

    panel.querySelector('#mwPanelRescan')?.addEventListener('click', () => {
      if (activeModalEl) handleScanAction(activeModalEl, { openPreview: true });
    });

    panel.querySelector('#mwPanelSend')?.addEventListener('click', async () => {
      const sendBtn = panel.querySelector('#mwPanelSend');
      sendBtn.disabled = true;
      sendBtn.textContent = '⏳ Đang gửi...';

      const payload = {
        maNb: result.maNb,
        patientName: result.patientName,
        sourceUrl: result.sourceUrl,
        capturedAt: result.capturedAt,
        latestDate: result.latestDate,
        mode: selectedMode,
        summaryText: ta.value.trim(),
        summaries: result.summaries,
        dengueTrends: result.dengueTrends || [],
        totalLabs: result.totalLabs,
        abnormalCount: result.abnormalCount
      };

      try {
        const resp = await sendToMedWardTab(payload);
        if (resp?.ok) {
          showHisToast('✓ Đã đẩy sang MedWard Pro — kiểm tra & xác nhận lưu!', 'success');
          panel.remove();
        } else {
          await copyToClipboard(ta.value);
          showHisToast(resp?.message || 'Chưa thấy tab MedWard Pro đang mở — đã tự copy vào Clipboard!', 'warn');
        }
      } catch (e) {
        await copyToClipboard(ta.value);
        showHisToast('Không kết nối được tab MedWard Pro — đã tự copy vào Clipboard!', 'warn');
      } finally {
        sendBtn.disabled = false;
        sendBtn.textContent = '🚀 Gửi sang MedWard Pro';
      }
    });
  }

  function sendToMedWardTab(payload, msgType = 'SEND_CLS_TO_MEDWARD') {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        resolve({ ok: false, message: 'Extension runtime không khả dụng.' });
        return;
      }
      chrome.runtime.sendMessage({ type: msgType, payload }, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, message: chrome.runtime.lastError.message });
        } else {
          resolve(resp || { ok: false });
        }
      });
    });
  }

  async function copyToClipboard(text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
  }

  function showHisToast(message, type = 'info') {
    let toast = document.getElementById('mwHisToast');
    if (toast) toast.remove();
    toast = document.createElement('div');
    toast.id = 'mwHisToast';
    toast.className = `mw-his-toast mw-toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3800);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ============================================================================
  // 5B. ĐỌC BẢNG DANH SÁCH NGƯỜI BỆNH NỘI TRÚ & Y LỆNH THUỐC TRONG NGÀY
  // ============================================================================
  function extractTableMatrixFromAntContainer(container) {
    if (!container) return { headers: [], rows: [] };
    const headerTable = container.querySelector('.ant-table-header table') || container.querySelector('table');
    const bodyTable = container.querySelector('.ant-table-body table') || container.querySelector('table');
    if (!headerTable || !bodyTable) return { headers: [], rows: [] };

    const thead = headerTable.querySelector('thead');
    const headerTrs = thead
      ? Array.from(thead.querySelectorAll('tr')).filter(tr => !tr.classList.contains('ant-table-measure-row'))
      : [];
    // Lấy hàng tiêu đề cuối cùng có nhiều cột nhất (bỏ qua hàng filter input nếu chỉ có input)
    let bestHeaderRow = headerTrs[0] || null;
    let bestTextCols = -1;
    for (const tr of headerTrs) {
      const ths = Array.from(tr.querySelectorAll('th'));
      const nonEmpty = ths.filter(th => (th.innerText || '').trim().length > 0).length;
      if (nonEmpty > bestTextCols) {
        bestTextCols = nonEmpty;
        bestHeaderRow = tr;
      }
    }

    const headers = bestHeaderRow
      ? Array.from(bestHeaderRow.querySelectorAll('th')).map(th => (th.innerText || '').replace(/\s+/g, ' ').trim())
      : [];

    const tbody = bodyTable.querySelector('tbody');
    const rows = [];
    if (tbody) {
      const trs = Array.from(tbody.querySelectorAll('tr')).filter(tr =>
        !tr.classList.contains('ant-table-measure-row') &&
        !tr.classList.contains('ant-table-placeholder') &&
        !tr.getAttribute('aria-hidden')
      );
      for (const tr of trs) {
        const tds = Array.from(tr.children).filter(c => c.tagName === 'TD');
        if (tds.length === 0) continue;
        rows.push(tds.map(td => (td.innerText || '').replace(/\s+/g, ' ').trim()));
      }
    }

    return { headers, rows };
  }

  function findHisGenericTables(kind) {
    if (!window.HisWardParser) return null;
    const f4Modal = findLabTrendModal();
    const candidates = Array.from(document.querySelectorAll('.ant-table-wrapper, .ant-table-container, table'));
    const seenContainers = new Set();
    let bestMatch = null;

    for (const el of candidates) {
      if (f4Modal && f4Modal.contains(el)) continue;
      if (!isElementVisible(el)) continue;

      const container = el.closest('.ant-table-wrapper') || el.closest('.ant-table-container') || el;
      if (seenContainers.has(container)) continue;
      seenContainers.add(container);

      const { headers, rows } = extractTableMatrixFromAntContainer(container);
      if (headers.length < 2) continue;

      if (kind === 'inpatient') {
        const res = window.HisWardParser.mapInpatientHeaders(headers);
        if (res.isInpatientTable) {
          const score = res.signalCount * 10 + Math.min(rows.length, 50);
          if (!bestMatch || score > bestMatch.score) {
            bestMatch = { container, headers, rows, score, map: res.map };
          }
        }
      } else if (kind === 'orders') {
        const res = window.HisWardParser.mapDailyOrderHeaders(headers);
        if (res.isOrdersTable) {
          const score = res.signalCount * 10 + Math.min(rows.length, 50);
          if (!bestMatch || score > bestMatch.score) {
            bestMatch = { container, headers, rows, score, map: res.map };
          }
        }
      }
    }
    return bestMatch;
  }

  function extractContextPatientInfo(container) {
    const scope = container?.closest('.ant-modal-content, [role="dialog"], .ant-drawer-content') || document.body;
    const info = extractPatientHeader(scope);
    if (info.patientName || info.maNb) return info;

    // Fallback: tìm dòng chứa Mã NB dạng TD... hoặc HS... trên màn hình chi tiết
    const txt = (scope.innerText || '').slice(0, 2500);
    const mName = txt.match(/(?:Họ\s*(?:và\s*)?tên|Người\s*bệnh)\s*[:：]\s*([^\n\r|]+)/i);
    const mCode = txt.match(/(?:Mã\s*(?:NB|người\s*bệnh|BA|hồ\s*sơ))\s*[:：]\s*([A-Z0-9_-]+)/i);
    return {
      maNb: mCode ? mCode[1].trim() : '',
      patientName: mName ? mName[1].trim() : ''
    };
  }

  function ensureWardToolbarInjected(kind, match) {
    if (!match?.container) return;
    const btnId = kind === 'inpatient' ? 'mwHisInpatientSyncWrap' : 'mwHisOrdersSyncWrap';
    if (document.getElementById(btnId)) return;

    const wrap = document.createElement('div');
    wrap.id = btnId;
    wrap.className = 'mw-his-action-wrap mw-his-inline-bar';
    if (kind === 'inpatient') {
      wrap.innerHTML = `
        <button type="button" class="mw-his-btn mw-his-btn-primary" id="mwBtnSyncInpatients"
          title="Đọc trực tiếp danh sách người bệnh nội trú trên bảng HIS và gửi 1-click sang MedWard Pro">
          <span>🏥 Đồng bộ DS NB → MedWard</span>
        </button>
      `;
    } else {
      wrap.innerHTML = `
        <button type="button" class="mw-his-btn mw-his-btn-primary" id="mwBtnSyncOrders"
          title="Đọc y lệnh thuốc trong ngày trên HIS và đẩy 1-click sang MedWard Pro">
          <span>💊 Gửi Y lệnh → MedWard</span>
        </button>
      `;
    }

    // Ưu tiên đặt cạnh nút "Xuất excel" gần container bảng nhất
    const parentScope = match.container.parentElement || document.body;
    const siblingBtns = Array.from(parentScope.querySelectorAll('button, .ant-btn'));
    const exportBtn = siblingBtns.find(b => /xuất\s*excel/i.test(b.textContent || ''));
    if (exportBtn && exportBtn.parentElement && !exportBtn.parentElement.querySelector('#' + btnId)) {
      exportBtn.parentElement.insertBefore(wrap, exportBtn);
    } else {
      match.container.parentElement?.insertBefore(wrap, match.container);
    }

    if (kind === 'inpatient') {
      wrap.querySelector('#mwBtnSyncInpatients')?.addEventListener('click', () => handleScanInpatients());
    } else {
      wrap.querySelector('#mwBtnSyncOrders')?.addEventListener('click', () => handleScanDailyOrders());
    }
  }

  function handleScanInpatients() {
    const match = findHisGenericTables('inpatient');
    if (!match) {
      showHisToast('Chưa thấy bảng Danh sách người bệnh nội trú đang hiển thị trên HIS.', 'warn');
      return { ok: false, message: 'Chưa thấy bảng Danh sách người bệnh nội trú đang hiển thị.' };
    }

    const parsed = window.HisWardParser.parseInpatientTable(match.headers, match.rows);
    if (!parsed.ok || parsed.patients.length === 0) {
      showHisToast('Không đọc được dòng người bệnh nào từ bảng HIS (hãy kiểm tra bộ lọc/trang hiện tại).', 'warn');
      return { ok: false, message: 'Bảng chưa có dữ liệu người bệnh.' };
    }

    renderInpatientsPreviewPanel(parsed.patients);
    return { ok: true, count: parsed.patients.length };
  }

  function renderInpatientsPreviewPanel(patients) {
    let panel = document.getElementById('mwHisPreviewPanel');
    if (panel) panel.remove();

    panel = document.createElement('div');
    panel.id = 'mwHisPreviewPanel';
    panel.className = 'mw-his-preview-panel';

    const previewLines = patients.slice(0, 12).map((p, i) => {
      const room = p.phong_giuong ? `[${p.phong_giuong}] ` : '';
      const age = p.nam_sinh_tuoi ? ` (${p.nam_sinh_tuoi})` : '';
      const diag = p.chan_doan ? ` — ${p.chan_doan}` : '';
      return `${i + 1}. ${room}${p.ten}${age}${diag}`;
    });
    if (patients.length > 12) {
      previewLines.push(`... và ${patients.length - 12} người bệnh khác`);
    }

    panel.innerHTML = `
      <div class="mw-panel-header">
        <div class="mw-panel-title-group">
          <div class="mw-panel-title">🏥 Đồng bộ DS Nội trú → MedWard Pro</div>
          <div class="mw-panel-sub">Đọc trực tiếp từ bảng HIS (không cần xuất Excel)</div>
        </div>
        <button type="button" class="mw-panel-close" id="mwPanelClose" title="Đóng">✕</button>
      </div>

      <div class="mw-panel-stats">
        <span class="mw-badge mw-badge-blue">👥 ${patients.length} người bệnh</span>
        <span class="mw-badge mw-badge-green">✓ Tự bảo toàn y lệnh & CLS cũ khi hợp nhất</span>
      </div>

      <textarea id="mwPreviewTextarea" class="mw-preview-textarea" rows="8" readonly>${escapeHtml(previewLines.join('\n'))}</textarea>

      <div class="mw-panel-footer">
        <button type="button" class="mw-his-btn mw-his-btn-secondary" id="mwPanelRescan">🔄 Quét lại</button>
        <button type="button" class="mw-his-btn mw-his-btn-primary" id="mwPanelSend">🚀 Gửi ${patients.length} NB sang MedWard</button>
      </div>
    `;

    document.body.appendChild(panel);
    panel.querySelector('#mwPanelClose')?.addEventListener('click', () => panel.remove());
    panel.querySelector('#mwPanelRescan')?.addEventListener('click', () => handleScanInpatients());
    panel.querySelector('#mwPanelSend')?.addEventListener('click', async () => {
      const sendBtn = panel.querySelector('#mwPanelSend');
      sendBtn.disabled = true;
      sendBtn.textContent = '⏳ Đang gửi...';
      try {
        const resp = await sendToMedWardTab(
          {
            sourceName: 'HIS Nội trú (1-Click)',
            sourceUrl: window.location.href,
            capturedAt: new Date().toISOString(),
            patients
          },
          'SEND_PATIENTS_TO_MEDWARD'
        );
        if (resp?.ok) {
          showHisToast(`✓ Đã chuyển ${patients.length} người bệnh sang MedWard Pro — chọn Hợp nhất hoặc Ghi đè để lưu!`, 'success');
          panel.remove();
        } else {
          showHisToast(resp?.message || 'Chưa thấy tab MedWard Pro đang mở!', 'warn');
        }
      } finally {
        sendBtn.disabled = false;
        sendBtn.textContent = `🚀 Gửi ${patients.length} NB sang MedWard`;
      }
    });
  }

  function handleScanDailyOrders() {
    const match = findHisGenericTables('orders');
    if (!match) {
      showHisToast('Chưa thấy bảng Y lệnh thuốc đang mở trên HIS.', 'warn');
      return { ok: false, message: 'Chưa thấy bảng Y lệnh thuốc đang mở.' };
    }

    const ctx = extractContextPatientInfo(match.container);
    const parsed = window.HisWardParser.parseDailyOrdersTable(match.headers, match.rows, ctx);
    if (!parsed.ok || parsed.items.length === 0) {
      showHisToast('Không đọc được dòng thuốc nào (hoặc các y lệnh đã hủy).', 'warn');
      return { ok: false, message: 'Không đọc được dòng thuốc nào trong bảng.' };
    }

    renderOrdersPreviewPanel(parsed);
    return { ok: true, count: parsed.totalCount };
  }

  function renderOrdersPreviewPanel(parsed) {
    let panel = document.getElementById('mwHisPreviewPanel');
    if (panel) panel.remove();

    panel = document.createElement('div');
    panel.id = 'mwHisPreviewPanel';
    panel.className = 'mw-his-preview-panel';

    panel.innerHTML = `
      <div class="mw-panel-header">
        <div class="mw-panel-title-group">
          <div class="mw-panel-title">💊 Y lệnh thuốc → MedWard Pro</div>
          <div class="mw-panel-sub">
            ${escapeHtml(parsed.patientName || 'Chọn người bệnh trên MedWard Pro')}
            ${parsed.maNb ? `· <b>${escapeHtml(parsed.maNb)}</b>` : ''}
          </div>
        </div>
        <button type="button" class="mw-panel-close" id="mwPanelClose" title="Đóng">✕</button>
      </div>

      <div class="mw-panel-stats">
        <span class="mw-badge mw-badge-blue">💊 ${parsed.totalCount} thuốc/y lệnh</span>
        ${parsed.orderDate ? `<span class="mw-badge mw-badge-gray">📅 ${escapeHtml(parsed.orderDate)}</span>` : ''}
      </div>

      <textarea id="mwPreviewTextarea" class="mw-preview-textarea" rows="8" spellcheck="false"></textarea>

      <div class="mw-panel-footer">
        <button type="button" class="mw-his-btn mw-his-btn-secondary" id="mwPanelCopy">📋 Copy</button>
        <button type="button" class="mw-his-btn mw-his-btn-secondary" id="mwPanelRescan">🔄 Quét lại</button>
        <button type="button" class="mw-his-btn mw-his-btn-primary" id="mwPanelSend">🚀 Gửi sang MedWard Pro</button>
      </div>
    `;

    document.body.appendChild(panel);
    const ta = panel.querySelector('#mwPreviewTextarea');
    ta.value = parsed.summaryText;

    panel.querySelector('#mwPanelClose')?.addEventListener('click', () => panel.remove());
    panel.querySelector('#mwPanelCopy')?.addEventListener('click', async () => {
      await copyToClipboard(ta.value);
      showHisToast('✓ Đã sao chép Y lệnh thuốc vào Clipboard', 'success');
    });
    panel.querySelector('#mwPanelRescan')?.addEventListener('click', () => handleScanDailyOrders());
    panel.querySelector('#mwPanelSend')?.addEventListener('click', async () => {
      const sendBtn = panel.querySelector('#mwPanelSend');
      sendBtn.disabled = true;
      sendBtn.textContent = '⏳ Đang gửi...';
      try {
        const resp = await sendToMedWardTab(
          {
            maNb: parsed.maNb,
            patientName: parsed.patientName,
            orderDate: parsed.orderDate,
            totalCount: parsed.totalCount,
            ordersText: ta.value.trim(),
            sourceUrl: window.location.href,
            capturedAt: new Date().toISOString()
          },
          'SEND_ORDERS_TO_MEDWARD'
        );
        if (resp?.ok) {
          showHisToast('✓ Đã đẩy Y lệnh sang MedWard Pro — kiểm tra & xác nhận lưu!', 'success');
          panel.remove();
        } else {
          await copyToClipboard(ta.value);
          showHisToast(resp?.message || 'Chưa thấy tab MedWard Pro — đã tự copy vào Clipboard!', 'warn');
        }
      } finally {
        sendBtn.disabled = false;
        sendBtn.textContent = '🚀 Gửi sang MedWard Pro';
      }
    });
  }

  // ============================================================================
  // 6. CHẨN ĐOÁN CẤU TRÚC DOM ẨN DANH (HỖ TRỢ HIỆU CHỈNH NẾU HIS ĐỔI LAYOUT)
  // ============================================================================
  function buildAnonymizedDiagnostic() {
    const modalEl = findLabTrendModal();
    const inpatientMatch = findHisGenericTables('inpatient');
    const ordersMatch = findHisGenericTables('orders');

    if (!modalEl && !inpatientMatch && !ordersMatch) {
      return { ok: false, message: 'Chưa thấy popup [F4], bảng DS Nội trú hay bảng Y lệnh thuốc trên màn hình.' };
    }

    const diag = {
      hasF4Modal: !!modalEl,
      inpatientTable: inpatientMatch
        ? { headers: inpatientMatch.headers, rowCount: inpatientMatch.rows.length, map: inpatientMatch.map }
        : null,
      ordersTable: ordersMatch
        ? { headers: ordersMatch.headers, rowCount: ordersMatch.rows.length, map: ordersMatch.map }
        : null
    };

    if (modalEl) {
      const { headerTable, bodyTable } = findDataTables(modalEl);
      const { colMap, timeColumns } = headerTable ? parseTableHeaders(headerTable) : { colMap: {}, timeColumns: [] };
      const sampleRows = [];
      const trs = bodyTable ? Array.from(bodyTable.querySelectorAll('tbody tr')).slice(0, 12) : [];
      for (const tr of trs) {
        const tds = Array.from(tr.children).map(td => ({
          tag: td.tagName,
          cls: String(td.className || '').slice(0, 80),
          text: (td.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40)
        }));
        sampleRows.push({ trClass: String(tr.className || '').slice(0, 80), cells: tds });
      }
      diag.f4Modal = {
        modalClass: String(modalEl.className || ''),
        tablesCount: modalEl.querySelectorAll('table').length,
        collapsedExpandButtons: findCollapsedExpandButtons(modalEl).length,
        colMap,
        timeColumnsCount: timeColumns.length,
        sampleTimeCols: timeColumns.slice(0, 3),
        sampleRows
      };
    }

    return { ok: true, diagnostic: diag };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'RUN_DIAGNOSTIC') {
        sendResponse(buildAnonymizedDiagnostic());
        return true;
      }
      if (msg?.type === 'TRIGGER_SCAN') {
        const modalEl = findLabTrendModal();
        if (!modalEl) {
          sendResponse({ ok: false, message: 'Hãy bấm F4 mở popup Biểu đồ biến động XN trước.' });
        } else {
          handleScanAction(modalEl, { openPreview: true });
          sendResponse({ ok: true });
        }
        return true;
      }
      if (msg?.type === 'TRIGGER_SCAN_INPATIENTS') {
        sendResponse(handleScanInpatients());
        return true;
      }
      if (msg?.type === 'TRIGGER_SCAN_ORDERS') {
        sendResponse(handleScanDailyOrders());
        return true;
      }
      if (msg?.type === 'SETTINGS_UPDATED') {
        currentSettings = { ...DEFAULT_SETTINGS, ...(msg.settings || {}) };
        sendResponse({ ok: true });
        return true;
      }
    });
  }

  // ============================================================================
  // 7. QUAN SÁT DOM ĐỂ TỰ ĐỘNG GẮN NÚT (POPUP F4, DS NỘI TRÚ, Y LỆNH THUỐC)
  // ============================================================================
  let checkTimer = null;
  function scheduleModalCheck() {
    if (checkTimer) return;
    checkTimer = setTimeout(() => {
      checkTimer = null;
      const modalEl = findLabTrendModal();
      if (modalEl) {
        ensureToolbarInjected(modalEl);
      }
      const inpatientMatch = findHisGenericTables('inpatient');
      if (inpatientMatch) {
        ensureWardToolbarInjected('inpatient', inpatientMatch);
      }
      const ordersMatch = findHisGenericTables('orders');
      if (ordersMatch) {
        ensureWardToolbarInjected('orders', ordersMatch);
      }
    }, 300);
  }

  const observer = new MutationObserver(scheduleModalCheck);
  observer.observe(document.body, { childList: true, subtree: true });
  scheduleModalCheck();
})();
