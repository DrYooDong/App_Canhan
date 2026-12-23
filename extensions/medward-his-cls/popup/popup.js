(function () {
  'use strict';

  const DEFAULT_SETTINGS = {
    defaultMode: 'compact',
    autoExpand: true,
    includeDates: true
  };

  const optMode = document.getElementById('optMode');
  const optAutoExpand = document.getElementById('optAutoExpand');
  const optIncludeDates = document.getElementById('optIncludeDates');
  const statusBox = document.getElementById('statusBox');
  const lastCard = document.getElementById('lastCard');
  const lastSummary = document.getElementById('lastSummary');

  function showStatus(msg) {
    statusBox.textContent = msg;
    statusBox.classList.add('show');
  }

  chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
    const cfg = { ...DEFAULT_SETTINGS, ...(res || {}) };
    optMode.value = cfg.defaultMode;
    optAutoExpand.checked = !!cfg.autoExpand;
    optIncludeDates.checked = !!cfg.includeDates;
  });

  chrome.storage.local.get(['mwLastCapture'], (res) => {
    const cap = res?.mwLastCapture;
    if (cap && cap.summary) {
      lastCard.style.display = 'block';
      lastSummary.textContent = cap.summary;
    }
  });

  function saveSettings() {
    const settings = {
      defaultMode: optMode.value,
      autoExpand: optAutoExpand.checked,
      includeDates: optIncludeDates.checked
    };
    chrome.storage.sync.set(settings, () => {
      showStatus('✓ Đã lưu tùy chọn!');
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.id) {
          chrome.tabs.sendMessage(tabs[0].id, { type: 'SETTINGS_UPDATED', settings }, () => {});
        }
      });
    });
  }

  optMode.addEventListener('change', saveSettings);
  optAutoExpand.addEventListener('change', saveSettings);
  optIncludeDates.addEventListener('change', saveSettings);

  function triggerHisAction(msgType, emptyMsg) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab?.id || !(tab.url || '').includes('his.benhvienkhuvucthuduc.vn')) {
        showStatus('Hãy chuyển sang tab HIS BVĐK Khu vực Thủ Đức trước khi quét.');
        return;
      }
      chrome.tabs.sendMessage(tab.id, { type: msgType }, (resp) => {
        if (chrome.runtime.lastError) {
          showStatus('Hãy tải lại (F5) tab HIS một lần sau khi cài/cập nhật tiện ích.');
        } else if (resp?.ok) {
          window.close();
        } else {
          showStatus(resp?.message || emptyMsg);
        }
      });
    });
  }

  document.getElementById('btnScanNow').addEventListener('click', () => {
    triggerHisAction('TRIGGER_SCAN', 'Chưa thấy popup [F4] đang mở.');
  });

  document.getElementById('btnScanInpatients')?.addEventListener('click', () => {
    triggerHisAction('TRIGGER_SCAN_INPATIENTS', 'Chưa thấy bảng Danh sách người bệnh nội trú đang hiển thị.');
  });

  document.getElementById('btnScanOrders')?.addEventListener('click', () => {
    triggerHisAction('TRIGGER_SCAN_ORDERS', 'Chưa thấy bảng Y lệnh thuốc đang mở.');
  });

  document.getElementById('btnDiag').addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab?.id || !(tab.url || '').includes('his.benhvienkhuvucthuduc.vn')) {
        showStatus('Chỉ chạy chẩn đoán khi đang ở tab HIS.');
        return;
      }
      chrome.tabs.sendMessage(tab.id, { type: 'RUN_DIAGNOSTIC' }, async (resp) => {
        if (chrome.runtime.lastError || !resp?.ok) {
          showStatus(resp?.message || 'Không đọc được cấu trúc DOM (hãy F5 tab HIS và mở popup F4).');
          return;
        }
        try {
          await navigator.clipboard.writeText(JSON.stringify(resp.diagnostic, null, 2));
          showStatus('✓ Đã sao chép log cấu trúc ẩn danh (không chứa tên/mã BN) vào Clipboard!');
        } catch {
          showStatus('Đã thu thập log nhưng không copy tự động được.');
        }
      });
    });
  });
})();
