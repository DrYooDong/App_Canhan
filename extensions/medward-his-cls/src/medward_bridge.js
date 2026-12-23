// ==============================================================================
// MEDWARD PRO - EXTENSION BRIDGE CONTENT SCRIPT
// Chạy trên trang MedWard Pro (GitHub Pages / localhost), chuyển tiếp an toàn
// gói dữ liệu CLS từ background.js vào window.postMessage của ứng dụng.
// ==============================================================================

(function () {
  'use strict';

  const SOURCE_EXT = 'MEDWARD_HIS_CLS_EXTENSION';
  const SOURCE_APP = 'MEDWARD_PRO_APP_ACK';

  const DELIVER_TO_APP_TYPE = {
    DELIVER_HIS_CLS_TO_APP: 'IMPORT_HIS_CLS',
    DELIVER_HIS_PATIENTS_TO_APP: 'IMPORT_HIS_PATIENTS',
    DELIVER_HIS_ORDERS_TO_APP: 'IMPORT_HIS_ORDERS'
  };

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const appMsgType = DELIVER_TO_APP_TYPE[msg?.type];
    if (!appMsgType) return;

    const reqId = 'mw_his_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onAck);
      sendResponse({
        ok: false,
        message: 'Tab MedWard Pro chưa phản hồi (hãy đảm bảo bạn đã đăng nhập và mở bản cập nhật mới nhất).'
      });
    }, 2500);

    function onAck(event) {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== SOURCE_APP || data.reqId !== reqId) return;
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onAck);
      sendResponse({ ok: !!data.ok, message: data.message || '' });
    }

    window.addEventListener('message', onAck);

    window.postMessage(
      {
        source: SOURCE_EXT,
        type: appMsgType,
        reqId,
        payload: msg.payload
      },
      window.location.origin
    );

    return true;
  });
})();
