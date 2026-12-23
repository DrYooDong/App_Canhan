// ==============================================================================
// MEDWARD PRO - EXTENSION BACKGROUND SERVICE WORKER (MV3)
// Định tuyến gói CLS đã tóm tắt từ tab HIS sang tab MedWard Pro đang mở.
// ==============================================================================

const MEDWARD_URL_PATTERNS = [
  'https://dryoodong.github.io/App_Canhan/*',
  'http://localhost/*',
  'http://127.0.0.1/*'
];

async function findMedWardTab() {
  const tabs = await chrome.tabs.query({ url: MEDWARD_URL_PATTERNS });
  if (!tabs || tabs.length === 0) return null;
  // Ưu tiên tab có tiêu đề MedWard hoặc URL GitHub Pages
  const medwardTabs = tabs.filter(t =>
    /medward/i.test(t.title || '') ||
    /App_Canhan/i.test(t.url || '')
  );
  const pool = medwardTabs.length > 0 ? medwardTabs : tabs;
  return pool.find(t => t.active) || pool[0];
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'SEND_CLS_TO_MEDWARD') {
    (async () => {
      try {
        const targetTab = await findMedWardTab();
        if (!targetTab) {
          sendResponse({
            ok: false,
            message: 'Chưa thấy tab MedWard Pro đang mở — đã tự copy tóm tắt vào Clipboard!'
          });
          return;
        }

        // Focus sang cửa sổ & tab MedWard Pro để bác sĩ xem trước và bấm Lưu ngay
        try {
          await chrome.windows.update(targetTab.windowId, { focused: true });
          await chrome.tabs.update(targetTab.id, { active: true });
        } catch {
          // Bỏ qua nếu không focus được cửa sổ
        }

        chrome.tabs.sendMessage(
          targetTab.id,
          { type: 'DELIVER_HIS_CLS_TO_APP', payload: msg.payload },
          (ack) => {
            if (chrome.runtime.lastError) {
              sendResponse({
                ok: false,
                message: 'Hãy tải lại (F5) tab MedWard Pro để kích hoạt cầu nối — đã tự copy vào Clipboard!'
              });
            } else if (ack?.ok) {
              sendResponse({ ok: true });
            } else {
              sendResponse({
                ok: false,
                message: ack?.message || 'MedWard Pro chưa sẵn sàng (hãy mở khóa ứng dụng trước) — đã copy vào Clipboard!'
              });
            }
          }
        );
      } catch (err) {
        sendResponse({ ok: false, message: err?.message || 'Lỗi định tuyến sang MedWard Pro.' });
      }
    })();
    return true; // giữ kênh sendResponse bất đồng bộ
  }
});
