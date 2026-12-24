// ==============================================================================
// AUTHENTICATION, MULTI-DOCTOR RBAC & WORKSPACE CONTROLLER - MEDWARD PRO
// Quản lý Mở Khóa, Đăng Nhập, Đăng Ký & Phân Quyền (BS. Đông Toàn Quyền)
// ==============================================================================

class AuthController {
  constructor() {
    this.currentUser = null;
    this.activeDoctor = null;
    this.selectedDoctor = null;
    this.isLoggedIn = false;
    this.knownDoctors = [];
    this.currentGateView = 'unlock'; // 'unlock' | 'login' | 'register'
    this.lockReason = null; // null | 'inactivity' | 'manual'
    this.autoLockTimer = null;
    this.autoLockWarnTimer = null;
    this.autoLockInterval = null;
    this._autoLockEventsBound = false;
    this._autoLockWarningShown = false;
    this._lastActivityThrottleAt = 0;
    this.autoLockMinutes = this.getAutoLockMinutes();
    this.lastActivityAt = Date.now();

    // Khởi tạo trạng thái đăng nhập đồng bộ ngay lập tức để chống chớp giật màn hình
    let isUnlocked = sessionStorage.getItem('medward_session_unlocked') === 'true';
    if (isUnlocked && this.autoLockMinutes > 0) {
      const savedLastAt = Number(sessionStorage.getItem('medward_last_activity_at') || 0);
      if (savedLastAt > 0 && (Date.now() - savedLastAt) >= this.autoLockMinutes * 60 * 1000) {
        sessionStorage.removeItem('medward_session_unlocked');
        sessionStorage.removeItem('medward_last_activity_at');
        isUnlocked = false;
        this.lockReason = 'inactivity';
      } else {
        sessionStorage.setItem('medward_last_activity_at', String(this.lastActivityAt));
      }
    }

    this.isLoggedIn = isUnlocked;
    this.activeDoctor = this.getActiveDoctor();
    this.selectedDoctor = this.activeDoctor;

    const overlay = document.getElementById('loginGateOverlay');
    if (!this.isLoggedIn) {
      document.body.classList.add('app-locked');
      if (overlay) overlay.style.display = 'flex';
      this.showGateView('unlock');
      this.updateGateAutoLockBanner();
    } else {
      document.body.classList.remove('app-locked');
      if (overlay) overlay.style.display = 'none';
    }

    this.init();
  }

  async init() {
    // 1. Tải danh sách bác sĩ từ LocalStorage hoặc Supabase
    await this.loadKnownDoctors();

    // 2. Lấy thông tin user hiện tại (Supabase hoặc Local Storage)
    this.currentUser = await window.supabaseService?.getCurrentUser?.();

    // Cập nhật bác sĩ đang chọn hoặc mặc định là BS. Đông
    this.activeDoctor = this.getActiveDoctor();
    this.saveActiveDoctor();

    this.updateUserUI();
    this.checkLoginGate();
    this.bindEvents();
    this.setupAutoLockMonitor();
    this.updateAutoLockProfileUI();

    // Lắng nghe thay đổi kết nối Cloud
    if (window.supabaseService?.onStateChange) {
      window.supabaseService.onStateChange((status) => {
        this.updateCloudStatusUI(status);
      });
    }
  }

  // ============================================================================
  // TỰ ĐỘNG KHÓA MÀN HÌNH SAU THỜI GIAN KHÔNG TƯƠNG TÁC (MẶC ĐỊNH 5 PHÚT)
  // ============================================================================
  getAutoLockMinutes() {
    const defaultMin = (typeof CONFIG !== 'undefined' && Number.isFinite(CONFIG.AUTO_LOCK_DEFAULT_MINUTES))
      ? CONFIG.AUTO_LOCK_DEFAULT_MINUTES
      : 5;
    try {
      const storageKey = (typeof CONFIG !== 'undefined' && CONFIG.STORAGE_KEYS?.AUTO_LOCK_MINUTES)
        ? CONFIG.STORAGE_KEYS.AUTO_LOCK_MINUTES
        : 'medward_auto_lock_minutes_v2';
      const raw = localStorage.getItem(storageKey);
      if (raw === null || raw === '') return defaultMin;
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 240) {
        return parsed;
      }
    } catch (e) {}
    return defaultMin;
  }

  setAutoLockMinutes(minutes, showNotice = true) {
    const parsed = Number(minutes);
    const val = (Number.isFinite(parsed) && parsed >= 0 && parsed <= 240)
      ? parsed
      : ((typeof CONFIG !== 'undefined' && CONFIG.AUTO_LOCK_DEFAULT_MINUTES) || 5);
    this.autoLockMinutes = val;
    try {
      const storageKey = (typeof CONFIG !== 'undefined' && CONFIG.STORAGE_KEYS?.AUTO_LOCK_MINUTES)
        ? CONFIG.STORAGE_KEYS.AUTO_LOCK_MINUTES
        : 'medward_auto_lock_minutes_v2';
      localStorage.setItem(storageKey, String(val));
    } catch (e) {}

    this.updateAutoLockProfileUI();

    if (val <= 0) {
      this.clearAutoLockTimers();
      try { sessionStorage.removeItem('medward_last_activity_at'); } catch (e) {}
      if (showNotice && window.showToast) {
        window.showToast('🔓 Đã tắt tính năng tự động khóa màn hình');
      }
    } else {
      if (this.isLoggedIn) {
        this.resetAutoLockTimer(true);
      }
      if (showNotice && window.showToast) {
        window.showToast(`⏱️ Đã đặt tự động khóa sau ${val} phút không tương tác`);
      }
    }
  }

  updateAutoLockProfileUI() {
    const selectEl = document.getElementById('profAutoLockSelect');
    const badgeEl = document.getElementById('currentAutoLockBadge');
    const mins = this.autoLockMinutes;

    if (selectEl) {
      const strVal = String(mins);
      if (Array.from(selectEl.options).some(opt => opt.value === strVal)) {
        selectEl.value = strVal;
      }
    }

    if (badgeEl) {
      if (mins <= 0) {
        badgeEl.innerText = 'Đang tắt';
        badgeEl.classList.add('is-disabled');
      } else {
        badgeEl.innerText = mins === 5 ? '5 phút (Mặc định)' : `${mins} phút`;
        badgeEl.classList.remove('is-disabled');
      }
    }
  }

  updateGateAutoLockBanner() {
    const noticeEl = document.getElementById('gateAutoLockNotice');
    if (!noticeEl) return;

    if (this.lockReason === 'inactivity') {
      const mins = this.autoLockMinutes > 0 ? this.autoLockMinutes : 5;
      noticeEl.innerText = `🔒 Phiên làm việc đã tự động khóa sau ${mins} phút không tương tác để bảo mật hồ sơ bệnh nhân.`;
      noticeEl.style.display = 'flex';
    } else if (this.lockReason === 'account_switched') {
      noticeEl.innerText = '⚠️ Một tab khác trên cùng trình duyệt vừa chuyển sang tài khoản khác. Tab này đã tự khóa để tránh ghi đè chéo dữ liệu (hãy dùng 2 Profile trình duyệt riêng nếu muốn mở song song).';
      noticeEl.style.display = 'flex';
    } else {
      noticeEl.style.display = 'none';
      noticeEl.innerText = '';
    }
  }

  setupAutoLockMonitor() {
    if (this._autoLockEventsBound) return;
    this._autoLockEventsBound = true;

    const activityEvents = ['pointerdown', 'mousedown', 'keydown', 'touchstart', 'input', 'scroll', 'wheel', 'mousemove'];
    const handleUserActivity = () => {
      if (!this.isLoggedIn || this.autoLockMinutes <= 0) return;
      const now = Date.now();
      // Nếu vừa hiển thị cảnh báo sắp khóa thì reset ngay lập tức; bình thường throttle 1 giây
      if (!this._autoLockWarningShown && (now - this._lastActivityThrottleAt) < 1000) {
        return;
      }
      this._lastActivityThrottleAt = now;
      this.resetAutoLockTimer(false);
    };

    activityEvents.forEach(evtName => {
      window.addEventListener(evtName, handleUserActivity, { capture: true, passive: true });
    });

    const handleResumeCheck = () => {
      if (document.visibilityState === 'hidden') return;
      this.checkAutoLockElapsed();
    };

    document.addEventListener('visibilitychange', handleResumeCheck);
    window.addEventListener('focus', handleResumeCheck);
    window.addEventListener('pageshow', handleResumeCheck);

    // Fallback kiểm tra định kỳ mỗi 15s (phòng trường hợp trình duyệt throttle setTimeout khi ngủ)
    this.autoLockInterval = setInterval(() => {
      this.checkAutoLockElapsed();
    }, 15000);

    // Chống ghi đè chéo khi mở 2 tab khác tài khoản trên cùng 1 Profile trình duyệt
    window.addEventListener('storage', (e) => {
      if (!this.isLoggedIn || !e || e.key !== CONFIG.STORAGE_KEYS.ACTIVE_WORKSPACE || !e.newValue) return;
      try {
        const nextDoc = JSON.parse(e.newValue);
        const curUser = String(this.activeDoctor?.username || this.activeDoctor?.id || '').toLowerCase().trim();
        const nextUser = String(nextDoc?.username || nextDoc?.id || '').toLowerCase().trim();
        if (curUser && nextUser && curUser !== nextUser) {
          this.lockScreen({ reason: 'account_switched', silent: false });
        }
      } catch (err) {}
    });

    if (this.isLoggedIn && this.autoLockMinutes > 0) {
      this.resetAutoLockTimer(true);
    }
  }

  clearAutoLockTimers() {
    if (this.autoLockTimer) {
      clearTimeout(this.autoLockTimer);
      this.autoLockTimer = null;
    }
    if (this.autoLockWarnTimer) {
      clearTimeout(this.autoLockWarnTimer);
      this.autoLockWarnTimer = null;
    }
    this._autoLockWarningShown = false;
  }

  resetAutoLockTimer(force = false) {
    if (!this.isLoggedIn || this.autoLockMinutes <= 0) {
      this.clearAutoLockTimers();
      return;
    }
    const now = Date.now();
    this.lastActivityAt = now;
    try {
      sessionStorage.setItem('medward_last_activity_at', String(now));
    } catch (e) {}
    this._autoLockWarningShown = false;
    this.scheduleAutoLockTimers();
  }

  scheduleAutoLockTimers() {
    this.clearAutoLockTimers();
    if (!this.isLoggedIn || this.autoLockMinutes <= 0) return;

    const timeoutMs = this.autoLockMinutes * 60 * 1000;
    const elapsed = Date.now() - this.lastActivityAt;
    const remaining = timeoutMs - elapsed;

    if (remaining <= 0) {
      this.lockScreen({ reason: 'inactivity' });
      return;
    }

    const warnSeconds = (typeof CONFIG !== 'undefined' && CONFIG.AUTO_LOCK_WARNING_SECONDS) || 30;
    const warnMs = warnSeconds * 1000;
    const timeUntilWarn = remaining - warnMs;

    if (timeoutMs >= 60000 && timeUntilWarn > 0) {
      this.autoLockWarnTimer = setTimeout(() => {
        if (!this.isLoggedIn || this.autoLockMinutes <= 0) return;
        this._autoLockWarningShown = true;
        if (window.showToast) {
          window.showToast({
            title: '⏱️ SẮP TỰ ĐỘNG KHÓA MÀN HÌNH',
            message: `Màn hình sẽ tự khóa sau ${warnSeconds} giây nếu không có thao tác.`,
            type: 'normal',
            icon: '🔒',
            duration: 6000
          });
        }
      }, timeUntilWarn);
    }

    this.autoLockTimer = setTimeout(() => {
      this.checkAutoLockElapsed();
    }, remaining + 50);
  }

  checkAutoLockElapsed() {
    if (!this.isLoggedIn || this.autoLockMinutes <= 0) return false;

    const timeoutMs = this.autoLockMinutes * 60 * 1000;
    let storedAt = 0;
    try {
      storedAt = Number(sessionStorage.getItem('medward_last_activity_at') || 0);
    } catch (e) {}
    const effectiveLastAt = Math.max(this.lastActivityAt || 0, storedAt || 0);
    if (!effectiveLastAt) {
      this.resetAutoLockTimer(true);
      return false;
    }

    const elapsed = Date.now() - effectiveLastAt;
    if (elapsed >= timeoutMs) {
      this.lockScreen({ reason: 'inactivity' });
      return true;
    }

    // Đồng bộ lại timer theo mốc wall-clock mới nhất (khi tab vừa resume từ nền)
    this.lastActivityAt = effectiveLastAt;
    if (!this.autoLockTimer) {
      this.scheduleAutoLockTimers();
    }
    return false;
  }

  lockScreen({ reason = 'manual', silent = false } = {}) {
    this.clearAutoLockTimers();

    // Lưu an toàn các thay đổi đang gõ dở trước khi khóa màn hình
    try {
      const activeEl = document.activeElement;
      if (activeEl && activeEl.closest?.('.app-container') &&
        (activeEl.isContentEditable || activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        activeEl.blur();
      }
      window.patientController?.flushPendingAutoSaves?.().catch?.(() => {});
      window.patientController?.saveLocalCache?.();
      if (window.patientController) {
        window.patientController.undoStack = [];
        window.patientController.pendingRealtimePatches = [];
        window.patientController._inlineEditBefore?.clear?.();
      }
    } catch (e) {}

    try {
      sessionStorage.removeItem('medward_session_unlocked');
      sessionStorage.removeItem('medward_last_activity_at');
      sessionStorage.removeItem('medward_session_pin');
    } catch (e) {}

    this.isLoggedIn = false;
    this.selectedDoctor = this.activeDoctor || this.getActiveDoctor();
    this.lockReason = reason;

    this.updateUserUI();
    this.checkLoginGate();
    this.updateGateAutoLockBanner();

    if (!silent && window.showToast) {
      if (reason === 'inactivity') {
        const mins = this.autoLockMinutes > 0 ? this.autoLockMinutes : 5;
        window.showToast({
          title: '🔒 TỰ ĐỘNG KHÓA BẢO MẬT',
          message: `Đã tự động khóa màn hình sau ${mins} phút không tương tác.`,
          type: 'normal',
          icon: '🔒'
        });
      } else if (reason === 'account_switched') {
        window.showToast({
          title: '⚠️ PHÁT HIỆN ĐỔI TÀI KHOẢN Ở TAB KHÁC',
          message: 'Tab này đã tự khóa để tránh ghi đè chéo dữ liệu. Dùng 2 Profile trình duyệt riêng để chạy song song.',
          type: 'critical',
          icon: '🔒',
          duration: 7000
        });
      } else {
        window.showToast('🔒 Đã khóa màn hình ca trực');
      }
    }
  }

  // ============================================================================
  // RBAC: KIỂM TRA QUYỀN QUẢN TRỊ VIÊN CỦA BS. NGUYỄN HỮU ĐÔNG
  // Chỉ riêng BS. Đông có quyền chỉnh sửa hoặc loại bỏ các hồ sơ bác sĩ khác
  // ============================================================================
  isDongAdmin(doc = null) {
    const target = doc || this.getActiveDoctor();
    if (!target) return false;
    const username = (target.username || '').toLowerCase().trim();
    const email = (target.email || '').toLowerCase().trim();
    const id = (target.id || '').toLowerCase().trim();

    // Chỉ xác định quản trị viên theo định danh duy nhất (không so theo họ tên tránh giả mạo quyền Admin)
    return username === 'dongnh' ||
           id === 'doc_dongnh' ||
           email === 'nguyenhuudongy18@gmail.com';
  }

  // ============================================================================
  // QUẢN LÝ DANH SÁCH BÁC SĨ (PERSISTENCE)
  // ============================================================================
  async loadKnownDoctors() {
    let list = [];
    try {
      const saved = localStorage.getItem(CONFIG.STORAGE_KEYS.DOCTOR_WORKSPACES);
      if (saved) {
        list = JSON.parse(saved);
      }
    } catch (e) {}

    // Luôn đảm bảo BS. Nguyễn Hữu Đông tồn tại trong hệ thống
    const dongExists = list.some(d => this.isDongAdmin(d));
    if (!dongExists) {
      list.unshift({ ...CONFIG.DEFAULT_DEMO_DOCTOR });
    }

    this.knownDoctors = list;
    this.saveKnownDoctors();

    // Đồng bộ thêm danh sách bác sĩ từ Supabase Cloud profiles nếu có mạng
    if (window.supabaseService && window.supabaseService.isCloudEnabled) {
      window.supabaseService.fetchDepartmentDoctors().then(cloudDocs => {
        if (cloudDocs && cloudDocs.length > 0) {
          this.knownDoctors = cloudDocs;
          this.saveKnownDoctors();
          // Đồng bộ lại activeDoctor nếu có cập nhật từ thiết bị khác
          if (this.activeDoctor) {
            const matchedActive = cloudDocs.find(d => d.id === this.activeDoctor.id || (d.username && d.username === this.activeDoctor.username));
            if (matchedActive) {
              this.activeDoctor = { ...this.activeDoctor, ...matchedActive };
              this.saveActiveDoctor();
              this.updateUserUI();
            }
          }
          if (!this.isLoggedIn) {
            this.renderAccountSelector();
            this.updateGateDoctorPreview();
          }
          if (window.patientController?.updateDoctorFilterDropdown) {
            window.patientController.updateDoctorFilterDropdown();
          }
        }
      }).catch(() => {});
    }

    return this.knownDoctors;
  }

  saveKnownDoctors() {
    try {
      localStorage.setItem(CONFIG.STORAGE_KEYS.DOCTOR_WORKSPACES, JSON.stringify(this.knownDoctors));
    } catch (e) {}
  }

  getKnownDoctors() {
    if (!this.knownDoctors || this.knownDoctors.length === 0) {
      return [{ ...CONFIG.DEFAULT_DEMO_DOCTOR }];
    }
    return this.knownDoctors;
  }

  getActiveDoctor() {
    if (!this.activeDoctor) {
      const saved = localStorage.getItem(CONFIG.STORAGE_KEYS.ACTIVE_WORKSPACE);
      if (saved) {
        try { this.activeDoctor = JSON.parse(saved); } catch (e) {}
      }
      if (!this.activeDoctor) {
        this.activeDoctor = { ...CONFIG.DEFAULT_DEMO_DOCTOR };
      }
    }
    return this.activeDoctor;
  }

  saveActiveDoctor() {
    if (!this.activeDoctor) {
      try {
        localStorage.removeItem(CONFIG.STORAGE_KEYS.ACTIVE_WORKSPACE);
      } catch (e) {}
      return;
    }
    try {
      localStorage.setItem(CONFIG.STORAGE_KEYS.ACTIVE_WORKSPACE, JSON.stringify(this.activeDoctor));
      localStorage.setItem(CONFIG.STORAGE_KEYS.AUTH_USER, JSON.stringify(this.activeDoctor));
    } catch (e) {}
  }

  // ============================================================================
  // MÀN HÌNH MỞ KHÓA / ĐĂNG NHẬP / ĐĂNG KÝ (GATE CONTROLLER)
  // ============================================================================
  checkLoginGate(targetView = 'unlock') {
    const overlay = document.getElementById('loginGateOverlay');
    if (!this.isLoggedIn) {
      document.body.classList.add('app-locked');
      if (overlay) {
        overlay.style.display = 'flex';
      }
      this.showGateView(targetView || 'unlock');
    } else {
      document.body.classList.remove('app-locked');
      if (overlay) {
        overlay.style.display = 'none';
      }
    }
  }

  // ============================================================================
  // NHẬN DIỆN THIẾT BỊ: WEB LAPTOP (MÃ PIN) VS DI ĐỘNG / MÁY TÍNH BẢNG (9 NÚT)
  // ============================================================================
  isMobileOrTablet() {
    const ua = navigator.userAgent || '';
    const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(ua);
    const isIPadOS = (navigator.platform === 'MacIntel' || ua.includes('Macintosh')) && navigator.maxTouchPoints > 1;
    const hasTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    const isSmallScreen = window.innerWidth <= 1024;
    return isMobileUA || isIPadOS || (hasTouch && isSmallScreen);
  }

  getDeviceUnlockMode() {
    // Mặc định sử dụng 'pin' làm phương thức chuẩn, trực quan và tiện dụng trên mọi thiết bị
    return 'pin';
  }

  getSelectedDoctor() {
    if (!this.selectedDoctor) {
      this.selectedDoctor = this.getActiveDoctor() || CONFIG.DEFAULT_DEMO_DOCTOR;
    }
    return this.selectedDoctor;
  }

  setSelectedDoctor(docId) {
    const docs = this.getKnownDoctors();
    const found = docs.find(d => d.id === docId || d.username === docId);
    if (found) {
      this.selectedDoctor = found;
      this.renderAccountSelector();
      this.updateGateDoctorPreview();
      const pinInput = document.getElementById('gatePinInput');
      if (pinInput) {
        pinInput.value = '';
        pinInput.focus();
      }
      if (window.patternLock) {
        window.patternLock.reset();
      }
      const msgEl = document.getElementById('gateLoginMsg');
      if (msgEl) msgEl.style.display = 'none';
    }
  }

  fillDefaultPin() {
    const pinInput = document.getElementById('gatePinInput');
    if (pinInput) {
      pinInput.value = '';
      pinInput.focus();
    }
  }

  showGateView(viewName) {
    this.currentGateView = viewName;
    const vUnlock = document.getElementById('gateViewUnlock');
    const vLogin = document.getElementById('gateViewLogin');
    const vRegister = document.getElementById('gateViewRegister');

    if (vUnlock) vUnlock.style.display = (viewName === 'unlock') ? 'block' : 'none';
    if (vLogin) vLogin.style.display = (viewName === 'login') ? 'block' : 'none';
    if (vRegister) vRegister.style.display = (viewName === 'register') ? 'block' : 'none';

    if (viewName === 'unlock') {
      this.renderAccountSelector();
      this.updateGateDoctorPreview();
      const targetMode = this.getDeviceUnlockMode();
      this.switchGateMode(targetMode);
    } else if (viewName === 'register') {
      const regForm = document.getElementById('gateRegisterForm');
      if (regForm) regForm.reset();
      const regDept = document.getElementById('regDept');
      const regTitle = document.getElementById('regTitle');
      if (regDept) regDept.value = 'Khoa Nhiễm';
      if (regTitle) regTitle.value = 'Bác sĩ điều trị';
      this.clearRegisterValidationUI();
      const nameInp = document.getElementById('regFullName');
      if (nameInp) setTimeout(() => nameInp.focus(), 100);
    }
  }

  // ============================================================================
  // PHẦN 1: CHỌN TÀI KHOẢN (MULTI-ACCOUNT SELECTOR - GOOGLE / GAME PROFILE STYLE)
  // ============================================================================
  renderAccountSelector() {
    const container = document.getElementById('gateAccountsList');
    const badge = document.getElementById('gateAccountsCountBadge');
    if (!container) return;

    const docs = this.getKnownDoctors();
    if (badge) badge.innerText = `${docs.length} tài khoản`;

    const selectedDoc = this.getSelectedDoctor();
    container.innerHTML = '';

    docs.forEach(doc => {
      const isSelected = selectedDoc && (selectedDoc.id === doc.id || selectedDoc.username === doc.username);
      const card = document.createElement('div');
      card.className = `gate-account-card ${isSelected ? 'active' : ''}`;
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.onclick = () => this.setSelectedDoctor(doc.id);
      card.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.setSelectedDoctor(doc.id);
        }
      };

      const initials = this.getInitials(doc.full_name);
      card.innerHTML = `
        <div class="gate-account-avatar">${initials}</div>
        <div class="gate-account-info">
          <div class="gate-account-name">${this.escape(doc.full_name)}</div>
          <div class="gate-account-sub">
            <span>${this.escape(doc.title || 'Bác sĩ điều trị')}</span> •
            <span class="gate-account-user">@${this.escape(doc.username || 'bacsi')}</span>
          </div>
        </div>
        <div class="gate-account-check" title="${isSelected ? 'Đang chọn' : 'Nhấp để chọn'}">
          ${isSelected ? '✓' : ''}
        </div>
      `;
      container.appendChild(card);
    });

    // Thêm thẻ "+ Thêm tài khoản mới" ngay cuối danh sách
    const addCard = document.createElement('div');
    addCard.className = 'gate-account-card gate-account-card-add';
    addCard.setAttribute('role', 'button');
    addCard.setAttribute('tabindex', '0');
    addCard.innerHTML = `
      <span style="font-size: 16px; font-weight: 800;">➕</span>
      <span style="font-size: 12.5px; font-weight: 700;">Thêm tài khoản Bác sĩ khác</span>
    `;
    addCard.onclick = () => this.showGateView('register');
    addCard.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.showGateView('register');
      }
    };
    container.appendChild(addCard);
  }

  updateGateDoctorPreview() {
    const doc = this.getSelectedDoctor();
    const avatarEl = document.getElementById('gateDocAvatar');
    const nameEl = document.getElementById('gateDocName');
    const roleEl = document.getElementById('gateDocRole');
    const userEl = document.getElementById('gateDocUsername');
    const emailEl = document.getElementById('gateDocEmail');
    const submitBtnText = document.getElementById('btnGateSubmitText');
    const pinLabelText = document.getElementById('gatePinLabelText');

    if (avatarEl) avatarEl.innerText = this.getInitials(doc?.full_name);
    if (nameEl) nameEl.innerText = doc?.full_name || 'BS. Nguyễn Hữu Đông';
    if (roleEl) roleEl.innerText = `${doc?.title || 'Bác sĩ điều trị'} • ${doc?.department || 'Khoa Nhiễm'}`;
    if (userEl) userEl.innerText = doc?.username || 'dongnh';
    if (emailEl) emailEl.innerText = doc?.email ? `(${doc.email})` : '';

    if (submitBtnText) {
      const shortName = doc?.full_name ? doc.full_name.split(/\s+/).slice(-2).join(' ') : 'CA TRỰC';
      submitBtnText.innerText = `MỞ KHÓA VÀO BẢNG ĐIỀU TRỊ (${shortName.toUpperCase()})`;
    }

    if (pinLabelText) {
      pinLabelText.innerText = `Mã PIN số cho ${doc?.full_name || 'Bác sĩ'}:`;
    }
  }

  toggleManualAccountInput() {
    const box = document.getElementById('gateManualAccountBox');
    if (!box) return;
    const isHidden = (box.style.display === 'none' || !box.style.display);
    box.style.display = isHidden ? 'block' : 'none';
    if (isHidden) {
      const inp = document.getElementById('gateManualUserInput');
      if (inp) {
        inp.value = '';
        setTimeout(() => inp.focus(), 80);
      }
    }
  }

  applyManualUser() {
    const inp = document.getElementById('gateManualUserInput');
    const val = (inp?.value || '').trim().toLowerCase();
    if (!val) return;

    const docs = this.getKnownDoctors();
    const found = docs.find(d =>
      (d.username && d.username.toLowerCase() === val) ||
      (d.email && d.email.toLowerCase() === val) ||
      (d.id && d.id.toLowerCase() === val)
    );

    if (found) {
      this.setSelectedDoctor(found.id);
      this.toggleManualAccountInput();
      if (window.showToast) window.showToast(`✓ Đã chọn tài khoản: ${found.full_name}`);
    } else {
      if (confirm(`Không tìm thấy tài khoản "${val}". Bạn có muốn đăng ký mới ngay bây giờ không?`)) {
        this.showGateView('register');
        const regUser = document.getElementById('regUsername');
        if (regUser) regUser.value = val;
      }
    }
  }

  switchGateMode(mode) {
    const btnPattern = document.getElementById('btnGateModePattern');
    const btnPin = document.getElementById('btnGateModePin');
    const panelPattern = document.getElementById('gatePatternContainer');
    const panelPin = document.getElementById('gateLoginForm');
    const pinInput = document.getElementById('gatePinInput');

    if (mode === 'pattern') {
      if (btnPattern) btnPattern.classList.add('active');
      if (btnPin) btnPin.classList.remove('active');
      if (panelPattern) panelPattern.style.display = 'block';
      if (panelPin) panelPin.style.display = 'none';
      if (window.patternLock) {
        window.patternLock.setupMainGateLock();
        window.patternLock.reset();
      }
    } else {
      if (btnPattern) btnPattern.classList.remove('active');
      if (btnPin) btnPin.classList.add('active');
      if (panelPattern) panelPattern.style.display = 'none';
      if (panelPin) panelPin.style.display = 'block';
      if (pinInput) {
        setTimeout(() => {
          pinInput.focus();
          pinInput.select();
        }, 120);
      }
    }
  }

  togglePinVisibility(inputId, btnEl) {
    const input = document.getElementById(inputId);
    if (!input) return;
    if (input.type === 'password') {
      input.type = 'text';
      if (btnEl) {
        btnEl.setAttribute('aria-pressed', 'true');
        btnEl.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
      }
    } else {
      input.type = 'password';
      if (btnEl) {
        btnEl.setAttribute('aria-pressed', 'false');
        btnEl.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
      }
    }
  }

  // ============================================================================
  // PHẦN 2: XÁC THỰC MẬT KHẨU (BẮT BUỘC - KHÔNG CÓ LỐI VÀO NHANH BỎ QUA MẬT KHẨU)
  // ============================================================================
  async handleGateLogin() {
    const pinInput = document.getElementById('gatePinInput');
    const msgEl = document.getElementById('gateLoginMsg');
    const pin = pinInput?.value?.trim() || '';

    if (!pin) {
      this.showMsg(msgEl, 'Vui lòng nhập mã PIN xác thực!', 'error');
      if (pinInput) pinInput.focus();
      return;
    }

    const doc = this.getSelectedDoctor();
    const ok = await this.verifyDoctorPinAsync(doc, pin);
    if (ok) {
      await this.unlockSession(doc, pin);
    } else {
      this.showMsg(msgEl, `Mã PIN không đúng cho tài khoản "${doc.full_name}"!`, 'error');
      if (pinInput) {
        pinInput.value = '';
        pinInput.focus();
      }
    }
  }

  async verifyDoctorPinAsync(doc, inputPin) {
    if (!doc || !inputPin) return false;
    const cleanPin = String(inputPin).trim();
    if (window.supabaseService?.isCloudEnabled && doc.username && typeof window.supabaseService.verifyDoctorPinOnCloud === 'function') {
      const cloudCheck = await window.supabaseService.verifyDoctorPinOnCloud(doc.username, cleanPin);
      if (cloudCheck && cloudCheck.supported) {
        if (cloudCheck.verified) return true;
        // Chỉ cho phép kiểm tra PIN cục bộ khi xác nhận tài khoản CHƯA tồn tại trên bảng profiles Cloud
        // (VD: DB Cloud vừa khởi tạo chưa seed BS. Đông, hoặc tài khoản tạo cục bộ chưa kịp đồng bộ)
        if (cloudCheck.existsOnCloud === false) {
          return this.verifyDoctorPin(doc, cleanPin, this.isDongAdmin(doc));
        }
        return false;
      }
      // Nếu lỗi mạng/server khi xác thực tài khoản Cloud không có PIN lưu cục bộ, tuyệt đối không fallback về '123456'
      if (cloudCheck?.error && !doc.pin && !localStorage.getItem(`medward_pin_${doc.id}`)) {
        return false;
      }
    }
    return this.verifyDoctorPin(doc, cleanPin);
  }

  verifyDoctorPin(doc, inputPin, allowBootstrapDefault = false) {
    if (!doc || !inputPin) return false;
    const localPin = doc.pin || localStorage.getItem(`medward_pin_${doc.id}`);
    // Chỉ dùng mặc định '123456' cho chế độ offline demo thuần hoặc bootstrap Admin khi Cloud chưa có hồ sơ
    const expectedPin = localPin
      ? String(localPin)
      : ((!window.supabaseService?.isCloudEnabled || allowBootstrapDefault) ? '123456' : '');
    if (!expectedPin) return false;
    return String(inputPin).trim() === expectedPin;
  }

  // ============================================================================
  // TÍNH NĂNG LỌC TRÙNG LẶP TÀI KHOẢN KHI ĐĂNG KÝ (DUPLICATE DETECTION ENGINE)
  // ============================================================================
  normalizeName(str) {
    if (!str) return '';
    let s = String(str).toLowerCase().trim();
    // Bỏ tiền tố danh xưng y khoa thường gặp (BS, ThS, CK, TS...)
    s = s.replace(/\b(bs|bs\.|bác sĩ|bac si|cki|ckii|ths|ts|pgs|gs|bác sỹ)\b/gi, '').trim();
    // Bỏ dấu tiếng Việt và ký tự đặc biệt
    return s.normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .replace(/[^a-z0-9]/g, '');
  }

  checkDuplicateAccount({ fullName = '', username = '', email = '', phone = '', excludeDocId = null }) {
    const docs = this.getKnownDoctors();

    // 1. Kiểm tra trùng Username
    const cleanUser = (username || '').toLowerCase().trim();
    if (cleanUser) {
      const dupUser = docs.find(d =>
        d.id !== excludeDocId &&
        d.username &&
        d.username.toLowerCase().trim() === cleanUser
      );
      if (dupUser) {
        return {
          duplicate: true,
          field: 'username',
          message: `Tên đăng nhập "${cleanUser}" đã được sử dụng bởi ${dupUser.full_name}!`,
          existingDoc: dupUser
        };
      }
    }

    // 2. Kiểm tra trùng Họ và tên Bác sĩ
    const normName = this.normalizeName(fullName);
    if (normName && normName.length >= 3) {
      const dupName = docs.find(d =>
        d.id !== excludeDocId &&
        this.normalizeName(d.full_name) === normName
      );
      if (dupName) {
        return {
          duplicate: true,
          field: 'fullname',
          message: `Bác sĩ "${dupName.full_name}" đã có tài khoản trên hệ thống (@${dupName.username}). Vui lòng chọn tài khoản này để đăng nhập!`,
          existingDoc: dupName
        };
      }
    }

    // 3. Kiểm tra trùng Email (nếu người dùng có nhập email thật)
    const cleanEmail = (email || '').toLowerCase().trim();
    if (cleanEmail && cleanEmail.includes('@') && !cleanEmail.endsWith('@medward.local')) {
      const dupEmail = docs.find(d =>
        d.id !== excludeDocId &&
        d.email &&
        d.email.toLowerCase().trim() === cleanEmail
      );
      if (dupEmail) {
        return {
          duplicate: true,
          field: 'email',
          message: `Email "${cleanEmail}" đã được liên kết với tài khoản ${dupEmail.full_name}!`,
          existingDoc: dupEmail
        };
      }
    }

    // 4. Kiểm tra trùng Số điện thoại trực
    const cleanPhone = (phone || '').replace(/[^0-9]/g, '');
    if (cleanPhone && cleanPhone.length >= 8) {
      const dupPhone = docs.find(d =>
        d.id !== excludeDocId &&
        (d.phone || '').replace(/[^0-9]/g, '') === cleanPhone
      );
      if (dupPhone) {
        return {
          duplicate: true,
          field: 'phone',
          message: `Số điện thoại này đã được đăng ký cho tài khoản ${dupPhone.full_name}!`,
          existingDoc: dupPhone
        };
      }
    }

    return { duplicate: false };
  }

  generateUniqueUsername(fullName) {
    let base = this.generateDoctorUsername(fullName) || 'bacsi';
    const docs = this.getKnownDoctors();
    const cleanBase = base.toLowerCase().trim();

    if (!docs.some(d => (d.username || '').toLowerCase().trim() === cleanBase)) {
      return cleanBase;
    }

    let counter = 2;
    while (docs.some(d => (d.username || '').toLowerCase().trim() === `${cleanBase}${counter}`)) {
      counter++;
    }
    return `${cleanBase}${counter}`;
  }

  clearRegisterValidationUI() {
    ['regNameFeedback', 'regUserFeedback', 'regEmailFeedback', 'regPhoneFeedback'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.style.display = 'none';
        el.innerHTML = '';
        el.className = 'field-feedback-wrap';
      }
    });
    const msgEl = document.getElementById('gateRegMsg');
    if (msgEl) msgEl.style.display = 'none';
  }

  // ============================================================================
  // XỬ LÝ ĐĂNG KÝ TÀI KHOẢN MỚI (TẠO KHÔNG GIAN RIÊNG ĐỘC LẬP & LỌC TRÙNG LẶP)
  // ============================================================================
  async handleGateRegister() {
    const fullName = document.getElementById('regFullName')?.value?.trim();
    let username = document.getElementById('regUsername')?.value?.trim().toLowerCase();
    const pin = document.getElementById('regPin')?.value?.trim();
    const email = document.getElementById('regEmail')?.value?.trim();
    const phone = document.getElementById('regPhone')?.value?.trim();
    const dept = document.getElementById('regDept')?.value?.trim() || 'Khoa Nhiễm';
    const title = document.getElementById('regTitle')?.value?.trim() || 'Bác sĩ điều trị';
    const msgEl = document.getElementById('gateRegMsg');

    if (!fullName) {
      this.showMsg(msgEl, 'Vui lòng nhập họ và tên Bác sĩ!', 'error');
      document.getElementById('regFullName')?.focus();
      return;
    }

    if (!username) {
      username = this.generateUniqueUsername(fullName);
    }

    if (!pin) {
      this.showMsg(msgEl, 'Vui lòng nhập mã PIN số để bảo mật!', 'error');
      document.getElementById('regPin')?.focus();
      return;
    }

    if (!/^\d+$/.test(pin)) {
      this.showMsg(msgEl, 'Mã PIN chỉ được bao gồm các chữ số (0-9)!', 'error');
      document.getElementById('regPin')?.focus();
      return;
    }

    // KIỂM TRA LỌC TRÙNG LẶP TOÀN DIỆN
    const dupCheck = this.checkDuplicateAccount({ fullName, username, email, phone });
    if (dupCheck.duplicate) {
      this.showMsg(msgEl, `⚠️ Lỗi trùng lặp: ${dupCheck.message}`, 'error');
      if (dupCheck.field === 'fullname') {
        const nameFeed = document.getElementById('regNameFeedback');
        if (nameFeed) {
          nameFeed.style.display = 'block';
          nameFeed.className = 'field-feedback-wrap error';
          nameFeed.innerText = `⚠️ ${dupCheck.message}`;
        }
        document.getElementById('regFullName')?.focus();
      } else if (dupCheck.field === 'username') {
        const userFeed = document.getElementById('regUserFeedback');
        if (userFeed) {
          userFeed.style.display = 'block';
          userFeed.className = 'field-feedback-wrap error';
          userFeed.innerText = `⚠️ ${dupCheck.message}`;
        }
        document.getElementById('regUsername')?.focus();
      }
      return;
    }

    // TẠO HỒ SƠ TÀI KHOẢN MỚI (ID cố định theo username để đồng nhất 100% giữa mọi thiết bị)
    const cleanUserSlug = String(username || '').replace(/[^a-z0-9_]/gi, '').toLowerCase() || Date.now().toString(36);
    const newDoctor = {
      id: `doc_${cleanUserSlug}`,
      username: username,
      full_name: fullName,
      pin: pin,
      email: email || `${username}@thuduchospital.vn`,
      phone: phone || '',
      department: dept,
      title: title,
      hospital: 'Bệnh viện Đa khoa Khu vực Thủ Đức',
      role: 'doctor',
      created_at: new Date().toISOString()
    };

    // Khởi tạo không gian lưu trữ dữ liệu trống độc lập cho tài khoản này
    try {
      const spaceKey = (CONFIG.STORAGE_KEYS.DOCTOR_SPACE_PREFIX || 'medward_doc_space_') + newDoctor.id;
      if (!localStorage.getItem(spaceKey)) {
        localStorage.setItem(spaceKey, JSON.stringify([]));
      }
    } catch (e) {}

    this.knownDoctors.push(newDoctor);
    this.saveKnownDoctors();
    this.selectedDoctor = newDoctor;

    // Đăng xuất phiên Supabase cũ (nếu có) rồi tạo phiên mới cho đúng bác sĩ vừa đăng ký
    if (window.supabaseService?.isCloudEnabled) {
      try { await window.supabaseService.signOut?.(); } catch (e) {}
      if (window.supabaseService.ensureAuthenticatedSession) {
        await window.supabaseService.ensureAuthenticatedSession(newDoctor, pin).catch(() => {});
      }
    }

    // Đồng bộ hồ sơ Bác sĩ mới lên Supabase Cloud (bảng profiles - băm PIN trên server)
    let cloudProfileErr = null;
    if (window.supabaseService?.upsertDoctorProfile) {
      const upRes = await window.supabaseService.upsertDoctorProfile(newDoctor).catch(err => ({ error: err }));
      if (upRes?.error) {
        cloudProfileErr = upRes.error;
        console.warn('Không thể đồng bộ hồ sơ bác sĩ mới lên Cloud:', upRes.error);
      } else {
        this.saveKnownDoctors();
      }
    }

    this.showMsg(
      msgEl,
      cloudProfileErr
        ? `⚠️ Đã tạo tài khoản cục bộ cho ${fullName} nhưng chưa đồng bộ được lên Cloud (${cloudProfileErr.message || 'kiểm tra mạng/RPC'}).`
        : `✓ Đăng ký thành công! Đang chuyển vào không gian điều trị của ${fullName}...`,
      cloudProfileErr ? 'warning' : 'success'
    );

    setTimeout(() => {
      this.unlockSession(newDoctor, pin);
    }, 550);
  }

  async unlockSession(doctor = null, verifiedPin = null) {
    sessionStorage.setItem('medward_session_unlocked', 'true');
    this.isLoggedIn = true;
    this.lockReason = null;
    this.updateGateAutoLockBanner();

    const pinInput = document.getElementById('gatePinInput');
    if (pinInput) pinInput.value = '';

    const prevDoctorUsername = (this.activeDoctor?.username || '').toLowerCase().trim();
    if (doctor) {
      this.activeDoctor = { ...doctor };
    } else if (!this.activeDoctor) {
      this.activeDoctor = { ...CONFIG.DEFAULT_DEMO_DOCTOR };
    }
    const nextDoctorUsername = (this.activeDoctor?.username || '').toLowerCase().trim();

    // Nếu chuyển sang tài khoản bác sĩ khác (hoặc JWT hiện tại thuộc email khác), đăng xuất phiên Auth cũ trước
    if (window.supabaseService?.isCloudEnabled) {
      let needSignOut = !!(prevDoctorUsername && nextDoctorUsername && prevDoctorUsername !== nextDoctorUsername);
      if (!needSignOut && window.supabaseService.client?.auth?.getSession) {
        try {
          const { data: { session } } = await window.supabaseService.client.auth.getSession();
          if (session?.user?.email) {
            const rawEmail = String(this.activeDoctor?.email || '').trim().toLowerCase();
            const expectedEmail = (rawEmail && rawEmail.includes('@') && !rawEmail.endsWith('@medward.local'))
              ? rawEmail
              : (nextDoctorUsername ? window.supabaseService.usernameToEmail(nextDoctorUsername).toLowerCase() : '');
            if (expectedEmail && session.user.email.toLowerCase() !== expectedEmail) {
              needSignOut = true;
            }
          }
        } catch (e) {}
      }
      if (needSignOut) {
        try { await window.supabaseService.signOut?.(); } catch (e) {}
      }
    }

    // Đảm bảo có phiên Supabase Auth (JWT authenticated) trước khi tải dữ liệu bệnh nhân
    if (window.supabaseService?.isCloudEnabled && typeof window.supabaseService.ensureAuthenticatedSession === 'function') {
      await window.supabaseService.ensureAuthenticatedSession(this.activeDoctor, verifiedPin).catch(() => {});
      // Nếu tài khoản vừa mở khóa chưa tồn tại trên bảng profiles Cloud, tự đồng bộ lên Cloud sau khi có phiên Auth
      if (!this.activeDoctor.profile_uuid && window.supabaseService.hasAuthSession && typeof window.supabaseService.upsertDoctorProfile === 'function') {
        const upRes = await window.supabaseService.upsertDoctorProfile({
          ...this.activeDoctor,
          pin: verifiedPin || this.activeDoctor.pin || undefined
        }).catch(() => null);
        if (upRes?.data?.id) {
          this.activeDoctor.profile_uuid = upRes.data.id;
        }
      }
    }

    this.saveActiveDoctor();
    this.updateUserUI();
    window.patternLock?.updateProfileBadge?.();
    this.checkLoginGate();
    this.resetAutoLockTimer(true);
    if (typeof window.loadHospitalMetadata === 'function') {
      window.loadHospitalMetadata().catch?.(() => {});
    }

    if (window.patientController) {
      // Nếu màn hình bị khóa qua 0h sang ngày mới, cập nhật ngày làm việc sang hôm nay TRƯỚC khi tải dữ liệu từ Cloud
      const todayIso = window.patientController.getTodayIso?.();
      const lastActive = window.patientController.getLastActiveDate
        ? window.patientController.getLastActiveDate(this.activeDoctor.id)
        : localStorage.getItem('medward_last_active_date');
      const curDateIso = window.supabaseService?.formatDateToISO
        ? window.supabaseService.formatDateToISO(window.patientController.currentDate)
        : null;
      if (todayIso && ((lastActive && lastActive !== todayIso) || (!lastActive && curDateIso && curDateIso !== todayIso))) {
        window.patientController.syncDateDisplayToToday?.();
      }
      await window.patientController.switchWorkspaceDoctor(this.activeDoctor.id);
      await window.patientController.checkAndExecuteAutoRollover?.();
    }

    // Tự động dọn dữ liệu cũ trên Supabase (chỉ giữ Hôm nay & Hôm qua) sau khi mở khóa & nạp dữ liệu an toàn
    if (window.supabaseService?.maybeAutoPurgeOldData) {
      setTimeout(() => {
        window.supabaseService.maybeAutoPurgeOldData().catch(() => {});
      }, 1500);
    }

    if (window.showToast) {
      if (window.supabaseService?.isCloudEnabled && !window.supabaseService?.hasAuthSession) {
        window.showToast({
          title: '⚠️ CHƯA CÓ PHIÊN ĐỒNG BỘ CLOUD',
          message: `Đã mở không gian ${this.activeDoctor.full_name} ở chế độ cục bộ. Hãy khóa và mở lại bằng mã PIN (và tắt Confirm email trên Supabase) để đồng bộ Cloud.`,
          type: 'critical',
          icon: '☁️',
          duration: 7500
        });
      } else {
        window.showToast(`✓ Chào mừng ${this.activeDoctor.full_name} vào ca trực!`);
      }
    }
  }

  showGateOverlay(targetView = 'unlock') {
    this.clearAutoLockTimers();
    try {
      sessionStorage.removeItem('medward_session_unlocked');
      sessionStorage.removeItem('medward_last_activity_at');
    } catch (e) {}
    this.isLoggedIn = false;
    this.checkLoginGate(targetView);
  }

  getInitials(name) {
    if (!name) return 'BS';
    const clean = name.replace(/\b(bs|bs\.|cki|ckii|ths|ts|pgs|gs)\b/gi, '').trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'BS';
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  // ============================================================================
  // CẬP NHẬT GIAO DIỆN TỔNG QUAN (DESKTOP & MOBILE CLINICAL HEADER)
  // ============================================================================
  updateUserUI() {
    const doc = this.getActiveDoctor();
    const userBadgeEl = document.getElementById('userProfileBadge');
    const lockBtn = document.getElementById('btnLockBoard');
    const loginBtnHeader = document.getElementById('btnLoginHeader');
    const wsText = document.getElementById('currentWorkspaceText');

    // Mobile Elements
    const mobileAvatar = document.getElementById('mobileDocAvatar');
    const mobileName = document.getElementById('mobileDocName');

    if (this.isLoggedIn && doc) {
      if (userBadgeEl) {
        userBadgeEl.style.display = 'inline-flex';
        const tooltip = `Không gian điều trị: ${doc.full_name} (${doc.department || 'Khoa Nhiễm'})`;
        userBadgeEl.setAttribute('data-tooltip', tooltip);
      }
      if (lockBtn) lockBtn.style.display = 'inline-flex';
      if (loginBtnHeader) loginBtnHeader.style.display = 'none';
      if (wsText) wsText.innerText = doc.full_name;

      // Update Mobile Header
      if (mobileAvatar) mobileAvatar.innerText = this.getInitials(doc.full_name);
      if (mobileName) {
        const shortName = doc.full_name.replace(/^(th|s|bs|bác sĩ|ck1|ck2|\.|\s)+/i, '').trim();
        mobileName.innerText = shortName ? `BS. ${shortName}` : doc.full_name;
      }

      const totalCount = window.patientController?.patientList?.length || 0;
      this.updateHeaderPill(totalCount, totalCount);
    } else {
      if (userBadgeEl) userBadgeEl.style.display = 'none';
      if (lockBtn) lockBtn.style.display = 'none';
      if (loginBtnHeader) loginBtnHeader.style.display = 'inline-flex';
      if (wsText) wsText.innerText = 'Chưa đăng nhập';
    }

    if (window.medWardApp?.updatePrintDateNote) {
      window.medWardApp.updatePrintDateNote();
    }
  }

  updateHeaderPill(myPatientsCount = 0, totalCount = 0) {
    const doc = this.getActiveDoctor();
    const avatarEl = document.getElementById('headerDocAvatar');
    const nameEl = document.getElementById('headerDocName');
    const roleEl = document.getElementById('headerDocRole');

    if (avatarEl) avatarEl.innerText = this.getInitials(doc?.full_name);
    if (nameEl) nameEl.innerText = doc?.full_name || 'BS. Nguyễn Hữu Đông';
    if (roleEl) {
      roleEl.innerText = `${doc?.title || 'BS. Điều trị'} • ${totalCount} BN`;
    }
  }

  updateCloudStatusUI(status) {
    const indicator = document.getElementById('cloudSyncIndicator');
    const statusText = document.getElementById('saveStatus');
    if (!indicator) return;

    const pendingTotal = (status.pendingSyncCount || 0) + (status.pendingDeleteCount || 0);

    if (status.isCloud) {
      if (status.isSyncing) {
        indicator.className = 'btn-cloud-sync cloud-syncing';
        indicator.setAttribute('data-tooltip', 'Cloud: Đang đồng bộ...');
        if (statusText) statusText.innerText = '🟡 Đang đồng bộ với Cloud...';
      } else if (status.lastSyncError || !status.hasAuthSession) {
        const errHint = status.lastSyncError || 'Chưa có phiên xác thực Supabase (kiểm tra Auth / RLS)';
        indicator.className = 'btn-cloud-sync cloud-offline';
        indicator.setAttribute('data-tooltip', `Lỗi đồng bộ Cloud: ${errHint}${pendingTotal > 0 ? ` (${pendingTotal} mục chờ đồng bộ)` : ''}`);
        if (statusText) {
          statusText.innerText = pendingTotal > 0
            ? `🔴 Lỗi đồng bộ Cloud (${pendingTotal} mục lưu tạm trên máy)`
            : '🔴 Chưa đồng bộ được Cloud (nhấn biểu tượng đám mây để kiểm tra)';
        }
      } else if (pendingTotal > 0) {
        indicator.className = 'btn-cloud-sync cloud-syncing';
        indicator.setAttribute('data-tooltip', `Cloud: Còn ${pendingTotal} thay đổi chờ đồng bộ`);
        if (statusText) statusText.innerText = `🟠 Còn ${pendingTotal} thay đổi lưu tạm chờ đồng bộ Cloud`;
      } else if (status.realtimeStatus !== 'CONNECTED') {
        const timeStr = status.lastSyncedAt ? new Date(status.lastSyncedAt).toLocaleTimeString('vi-VN') : 'vừa xong';
        indicator.className = 'btn-cloud-sync cloud-syncing';
        indicator.setAttribute('data-tooltip', `Cloud đã đồng bộ (${timeStr}) • Kênh Realtime đang kết nối lại...`);
        if (statusText) statusText.innerText = `🟡 Cloud đã đồng bộ (${timeStr}) • Đang kết nối lại Realtime...`;
      } else {
        const timeStr = status.lastSyncedAt ? new Date(status.lastSyncedAt).toLocaleTimeString('vi-VN') : 'vừa xong';
        indicator.className = 'btn-cloud-sync cloud-connected';
        indicator.setAttribute('data-tooltip', `Cloud Realtime: Đã đồng bộ (${timeStr})`);
        if (statusText) statusText.innerText = `🟢 Cloud Realtime kết nối tốt (Đồng bộ lúc ${timeStr})`;
      }
    } else {
      indicator.className = 'btn-cloud-sync cloud-offline';
      indicator.setAttribute('data-tooltip', 'Lưu trữ nội bộ (Nhấn để cấu hình Cloud)');
      if (statusText) statusText.innerText = '🟢 Lưu trữ bộ nhớ thiết bị (Tự động lưu)';
    }
  }

  // ============================================================================
  // TAB QUẢN LÝ BÁC SĨ (RBAC ĐẶC QUYỀN: CHỈ DUY NHẤT BS. ĐÔNG SỬA / XÓA)
  // ============================================================================
  renderDoctorManagementTab() {
    const container = document.getElementById('doctorManagementArea');
    if (!container) return;

    const isAdmin = this.isDongAdmin();
    const currentDoc = this.getActiveDoctor();
    const docs = this.getKnownDoctors();

    let html = '';

    if (isAdmin) {
      html += `
        <div class="doc-manage-notice notice-admin">
          <div class="notice-header">
            <span>👑 QUẢN TRỊ VIÊN HỆ THỐNG: BS. NGUYỄN HỮU ĐÔNG</span>
          </div>
          <p class="notice-desc">
            Theo quy định phân quyền, chỉ riêng tài khoản của bạn mới có quyền thêm, chỉnh sửa hoặc loại bỏ hồ sơ các Bác sĩ khác trong hệ thống.
          </p>
        </div>
      `;
    } else {
      html += `
        <div class="doc-manage-notice notice-doctor">
          <div class="notice-header">
            <span>🛡️ PHÂN QUYỀN TRUY CẬP: BÁC SĨ ĐIỀU TRỊ</span>
          </div>
          <p class="notice-desc">
            Bạn đang làm việc với tài khoản: <strong>${this.escape(currentDoc.full_name)}</strong>.<br>
            🔒 <em>Chỉ riêng tài khoản <strong>BS. Nguyễn Hữu Đông</strong> mới có quyền chỉnh sửa hoặc loại bỏ các hồ sơ bác sĩ khác.</em>
          </p>
        </div>
      `;
    }

    // Danh sách Bác sĩ
    html += `<div class="doc-manage-list">`;

    docs.forEach(doc => {
      const isDong = this.isDongAdmin(doc);
      const isCurrent = doc.id === currentDoc.id || doc.username === currentDoc.username;
      const stats = window.patientController?.calculateDoctorStorageUsage?.(doc.id) || { patientsCount: 0, usedFormatted: '0 KB', percent: '0' };

      html += `
        <div class="doc-manage-item ${isCurrent ? 'is-current' : ''}">
          <div class="doc-item-left">
            <div class="doc-item-avatar ${isDong ? 'avatar-admin' : 'avatar-doc'}">
              ${this.getInitials(doc.full_name)}
            </div>
            <div class="doc-item-details">
              <div class="doc-item-name-row">
                <span class="doc-item-name">${this.escape(doc.full_name)}</span>
                ${isDong ? '<span class="doc-badge badge-admin">Quản trị viên</span>' : ''}
                ${isCurrent ? '<span class="doc-badge badge-current">Đang dùng</span>' : ''}
              </div>
              <div class="doc-item-sub">
                ${this.escape(doc.title || 'Bác sĩ điều trị')} • ${this.escape(doc.department || 'Khoa Nhiễm')}
              </div>
              <div class="doc-item-storage">
                🎮 Không gian riêng: <strong>${stats.patientsCount} NB</strong> • Bộ nhớ: <strong>${stats.usedFormatted} / 100 MB</strong>
              </div>
            </div>
          </div>

          <div class="doc-item-actions">
            ${isAdmin ? `
              <button type="button" class="btn btn-secondary btn-sm btn-icon-only" data-doc-id="${this.escape(doc.id || doc.username)}" onclick="window.patientController.switchWorkspaceDoctor(this.dataset.docId); window.authController.closeAuthModal();" title="Xem không gian làm việc của bác sĩ này" aria-label="Xem không gian bác sĩ">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
              </button>
              <button type="button" class="btn btn-secondary btn-sm btn-icon-only" data-doc-id="${this.escape(doc.id || doc.username)}" onclick="window.authController.openDoctorEditModal(this.dataset.docId)" title="Sửa thông tin" aria-label="Sửa thông tin bác sĩ">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
              </button>
              ${!isDong ? `
                <button type="button" class="btn btn-danger btn-sm btn-icon-only" data-doc-id="${this.escape(doc.id || doc.username)}" onclick="window.authController.deleteDoctor(this.dataset.docId)" title="Xóa tài khoản này" aria-label="Xóa tài khoản bác sĩ">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                </button>
              ` : ''}
            ` : `
              ${isCurrent ? `
                <button type="button" class="btn btn-secondary btn-sm" onclick="window.authController.switchAuthTab('profile')">
                  👤 Hồ sơ của tôi
                </button>
              ` : `
                <span style="font-size: 11.5px; color: var(--text-muted); font-style: italic;">Chỉ xem</span>
              `}
            `}
          </div>
        </div>
      `;
    });

    html += `</div>`;

    if (isAdmin) {
      html += `
        <div style="display: flex; justify-content: flex-end; margin-top: 12px;">
          <button type="button" class="btn btn-primary btn-sm" onclick="window.authController.closeAuthModal(); window.authController.showGateOverlay('register');">
            ➕ Thêm Bác Sĩ Mới
          </button>
        </div>
      `;
    }

    container.innerHTML = html;
  }

  // Mở modal sửa thông tin Bác sĩ (chỉ cho BS Đông)
  openDoctorEditModal(docId) {
    if (!this.isDongAdmin()) {
      if (window.showToast) window.showToast('⚠️ Chỉ riêng tài khoản BS. Nguyễn Hữu Đông mới có quyền chỉnh sửa hồ sơ các Bác sĩ khác!');
      return;
    }

    const docs = this.getKnownDoctors();
    const doc = docs.find(d => d.id === docId || d.username === docId);
    if (!doc) return;

    const modal = document.getElementById('doctorEditModal');
    if (!modal) return;

    document.getElementById('adminEditDocId').value = doc.id || doc.username;
    document.getElementById('adminEditDocName').value = doc.full_name || '';
    document.getElementById('adminEditDocTitle').value = doc.title || '';
    document.getElementById('adminEditDocDept').value = doc.department || '';
    document.getElementById('adminEditDocPhone').value = doc.phone || '';
    document.getElementById('adminEditDocPin').value = '';

    modal.classList.add('active');
  }

  closeDoctorEditModal() {
    const modal = document.getElementById('doctorEditModal');
    if (modal) modal.classList.remove('active');
  }

  async handleAdminSaveDoctor() {
    if (!this.isDongAdmin()) {
      if (window.showToast) window.showToast('⚠️ Chỉ riêng tài khoản BS. Nguyễn Hữu Đông mới có quyền chỉnh sửa hồ sơ các Bác sĩ khác!');
      return;
    }

    const docId = document.getElementById('adminEditDocId')?.value;
    const name = document.getElementById('adminEditDocName')?.value?.trim();
    const title = document.getElementById('adminEditDocTitle')?.value?.trim();
    const dept = document.getElementById('adminEditDocDept')?.value?.trim();
    const phone = document.getElementById('adminEditDocPhone')?.value?.trim();
    const pin = document.getElementById('adminEditDocPin')?.value?.trim();

    if (!name) {
      if (window.showToast) window.showToast('⚠️ Vui lòng nhập họ và tên Bác sĩ!');
      return;
    }

    const docs = this.getKnownDoctors();
    const doc = docs.find(d => d.id === docId || d.username === docId);
    if (!doc) return;

    doc.full_name = name;
    doc.title = title || 'Bác sĩ điều trị';
    doc.department = dept || 'Khoa Nhiễm';
    doc.phone = phone || '';
    if (pin) {
      if (!/^\d+$/.test(pin)) {
        if (window.showToast) window.showToast('⚠️ Mã PIN chỉ được bao gồm các chữ số!');
        return;
      }
      doc.pin = pin;
    }

    this.saveKnownDoctors();
    this.closeDoctorEditModal();
    this.renderDoctorManagementTab();

    // Đồng bộ thay đổi hồ sơ lên Supabase Cloud
    let cloudErr = null;
    if (window.supabaseService?.upsertDoctorProfile) {
      const upRes = await window.supabaseService.upsertDoctorProfile(doc).catch(err => ({ error: err }));
      if (upRes?.error) {
        cloudErr = upRes.error;
      } else {
        this.saveKnownDoctors();
      }
    }

    // Nếu sửa trúng bác sĩ đang hoạt động, cập nhật luôn UI & đồng bộ mật khẩu Auth nếu đổi PIN của chính mình
    const isEditingSelf = !!(this.activeDoctor && (this.activeDoctor.id === docId || this.activeDoctor.username === docId));
    if (isEditingSelf) {
      this.activeDoctor = { ...this.activeDoctor, ...doc };
      this.saveActiveDoctor();
      this.updateUserUI();
      if (pin && window.supabaseService?.updateAuthPasswordForPin) {
        await window.supabaseService.updateAuthPasswordForPin(this.activeDoctor.username, pin).catch(() => {});
      }
    }

    if (window.showToast) {
      if (cloudErr) {
        window.showToast(`⚠️ Đã lưu cục bộ ${name} nhưng chưa đồng bộ Cloud (${cloudErr.message || 'lỗi mạng'}).`);
      } else if (pin && !isEditingSelf) {
        window.showToast({
          title: `✓ ĐÃ CẬP NHẬT HỒ SƠ ${name}`,
          message: 'Đã đổi PIN mở khóa. Lưu ý: để đổi luôn mật khẩu Supabase Auth, bác sĩ nên tự đổi PIN trong mục "Hồ sơ & PIN" khi đang đăng nhập.',
          type: 'normal',
          icon: '🔑',
          duration: 7000
        });
      } else {
        window.showToast(`✓ Đã cập nhật hồ sơ: ${name}`);
      }
    }
  }

  deleteDoctor(docId) {
    if (!this.isDongAdmin()) {
      if (window.showToast) window.showToast('⚠️ Chỉ riêng tài khoản BS. Nguyễn Hữu Đông mới có quyền loại bỏ hồ sơ các Bác sĩ khác!');
      return;
    }

    const docs = this.getKnownDoctors();
    const doc = docs.find(d => d.id === docId || d.username === docId);
    if (!doc) return;

    if (this.isDongAdmin(doc)) {
      if (window.showToast) window.showToast('⚠️ Không thể xóa tài khoản Quản trị viên của BS. Nguyễn Hữu Đông!');
      return;
    }

    if (!confirm(`Bạn có chắc chắn muốn loại bỏ hồ sơ của ${doc.full_name} khỏi hệ thống?`)) {
      return;
    }

    this.knownDoctors = this.knownDoctors.filter(d => d.id !== doc.id && !(doc.username && d.username === doc.username));
    this.saveKnownDoctors();
    this.renderDoctorManagementTab();

    if (window.patientController) {
      if (window.patientController.activeWorkspaceDoctorId === doc.id || (doc.username && window.patientController.activeWorkspaceDoctorId === doc.username)) {
        window.patientController.switchWorkspaceDoctor(this.activeDoctor?.id || 'doc_dongnh');
      }
      window.patientController.updateDoctorFilterDropdown?.();
    }

    if (window.supabaseService?.deleteDoctorProfile) {
      window.supabaseService.deleteDoctorProfile(doc).catch(err => {
        console.warn('Không thể xóa hồ sơ bác sĩ trên Cloud:', err);
      });
    }

    if (window.showToast) {
      window.showToast(`🗑️ Đã xóa hồ sơ: ${doc.full_name}`);
    }
  }

  // ============================================================================
  // TAB WORKSPACE & PROFILE MODAL
  // ============================================================================
  openAuthModal(defaultTab = 'workspace') {
    const modal = document.getElementById('authModal');
    if (!modal) return;
    this.switchAuthTab(defaultTab);
    modal.classList.add('active');
  }

  closeAuthModal() {
    const modal = document.getElementById('authModal');
    if (modal) modal.classList.remove('active');
  }

  switchAuthTab(tabName) {
    const tabs = ['workspace', 'doctors', 'login', 'profile'];
    tabs.forEach(t => {
      const btn = document.getElementById(`tabBtn_${t}`);
      const content = document.getElementById(`tabContent_${t}`);
      if (btn) btn.classList.toggle('active', t === tabName);
      if (content) {
        content.classList.toggle('active', t === tabName);
        content.style.display = (t === tabName) ? 'block' : 'none';
      }
    });

    if (tabName === 'workspace') {
      this.renderWorkspaceTab();
    } else if (tabName === 'doctors') {
      this.renderDoctorManagementTab();
    } else if (tabName === 'profile') {
      this.fillProfileForm();
    }
  }

  async renderWorkspaceTab() {
    const container = document.getElementById('workspaceContentArea');
    if (!container) return;

    const doc = this.getActiveDoctor();
    const isAdmin = this.isDongAdmin(doc);
    const patients = window.patientController?.patientList || [];
    const myCount = patients.length;
    const criticalCount = patients.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL).length;
    const pendingCount = patients.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.PENDING).length;
    const storageStats = window.patientController?.calculateDoctorStorageUsage?.(doc.id) || {
      usedFormatted: '0 KB',
      maxFormatted: '100 MB',
      remainingFormatted: '100 MB',
      percent: '0',
      percentNum: 0,
      patientsBytesFormatted: '0 KB',
      logsBytesFormatted: '0 KB',
      profileBytesFormatted: '0 KB'
    };

    const isAllMode = window.patientController?.activeWorkspaceDoctorId === 'all';
    const effectiveDoc = window.patientController?.getEffectiveDoctor?.()?.doctor || doc;

    let html = `
      <div class="doctor-workspace-status-card logged-in">
        <div class="ws-card-header">
          <div class="ws-header-left">
            <div class="quick-doc-avatar ${isAdmin ? 'avatar-admin' : 'avatar-doc'}">
              ${this.getInitials(doc.full_name)}
            </div>
            <div>
              <div class="ws-doc-name-row">
                <span class="ws-doc-name">${this.escape(doc.full_name)}</span>
                ${isAdmin ? '<span class="doc-badge badge-admin">👑 Admin</span>' : '<span class="doc-badge badge-doc">🩺 Bác sĩ</span>'}
              </div>
              <div class="ws-doc-role">
                ${this.escape(doc.title || 'Bác sĩ điều trị')} • ${this.escape(doc.department || 'Khoa Nhiễm')}
              </div>
              <div class="ws-doc-user">
                Tài khoản: <strong>${this.escape(doc.username || '')}</strong> (ID: <code>${this.escape(doc.id || '')}</code>)
              </div>
            </div>
          </div>
          <span class="quick-doc-badge">
            ✓ Đang trực
          </span>
        </div>

        <!-- BẢNG ĐIỀU KHIỂN DUNG LƯỢNG LƯU TRỮ 100MB (GAME-STYLE SAVE SLOT HUD) -->
        <div class="ws-storage-panel">
          <div class="ws-storage-header">
            <div class="ws-storage-title">
              <span>🎮 DUNG LƯỢNG KHÔNG GIAN RIÊNG:</span>
              <span class="ws-storage-used">${storageStats.usedFormatted} / 100 MB</span>
            </div>
            <span class="ws-storage-pct">${storageStats.percent}%</span>
          </div>

          <div class="ws-storage-track">
            <div class="ws-storage-fill ${storageStats.isFull ? 'fill-full' : (storageStats.isNearLimit ? 'fill-warn' : 'fill-ok')}"
                 style="width: ${Math.max(2, Math.min(100, storageStats.percentNum * 20))}%;"></div>
          </div>

          <div class="ws-storage-grid">
            <div>🗂️ Bệnh nhân: <strong>${storageStats.patientsBytesFormatted}</strong> (${storageStats.patientsCount} NB)</div>
            <div>📋 Nhật ký giao ban: <strong>${storageStats.logsBytesFormatted}</strong></div>
            <div>👤 Hồ sơ cá nhân: <strong>${storageStats.profileBytesFormatted}</strong></div>
            <div class="ws-storage-free">🟢 Còn trống: <strong>${storageStats.remainingFormatted}</strong></div>
          </div>
        </div>

        ${isAdmin ? `
          <!-- KHU VỰC ĐẶC QUYỀN QUẢN TRỊ VIÊN -->
          <div class="ws-admin-panel">
            <div class="ws-admin-header">
              <div class="ws-admin-title">
                <span>👑 ĐIỀU HÀNH KHÔNG GIAN CỦA ADMIN</span>
              </div>
              <span class="ws-admin-scope-pill">
                Hiện tại: ${isAllMode ? '🌐 Toàn Khoa' : this.escape(effectiveDoc.full_name)}
              </span>
            </div>
            <p class="ws-admin-desc">
              Mỗi tài khoản ID có 100MB riêng biệt. Quản trị viên có thể chuyển đổi để xem hoặc hỗ trợ bất kỳ Bác sĩ nào trong khoa.
            </p>
            <button type="button" class="btn btn-primary btn-sm btn-admin-switcher" onclick="window.authController.closeAuthModal(); window.patientController.openAdminWorkspaceSwitcherModal();">
              🎮 Mở Bảng Chuyển Đổi Không Gian Bác Sĩ
            </button>
          </div>
        ` : ''}

        <div class="ws-stats-row">
          <div class="ws-stat-chip chip-total">
            <div class="ws-stat-num">${myCount}</div>
            <div class="ws-stat-lbl">Tổng số NB</div>
          </div>
          <div class="ws-stat-chip chip-crit">
            <div class="ws-stat-num">${criticalCount}</div>
            <div class="ws-stat-lbl">🚨 Nguy kịch</div>
          </div>
          <div class="ws-stat-chip chip-pend">
            <div class="ws-stat-num">${pendingCount}</div>
            <div class="ws-stat-lbl">⏳ Bàn giao</div>
          </div>
        </div>

        <div class="ws-action-row">
          <button type="button" class="btn btn-secondary btn-ws-action btn-ws-excel" onclick="document.getElementById('excelFileInput').click(); window.authController.closeAuthModal();">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="12" y1="18" x2="12" y2="12"></line><polyline points="9 15 12 12 15 15"></polyline></svg>
            <span>Nạp Excel</span>
          </button>
          <button type="button" class="btn btn-secondary btn-ws-action btn-ws-backup" onclick="window.patientController.openExportBackupModal(); window.authController.closeAuthModal();">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
            <span>Xuất / Sao Lưu</span>
          </button>
        </div>

        <button type="button" class="btn btn-secondary" onclick="window.authController.closeAuthModal(); window.authController.openCloudSettingsModal('purge');" style="width: 100%; justify-content: center; gap: 6px; margin-top: 8px; font-size: 12.5px; font-weight: 600;">
          <span>☁️</span>
          <span>Supabase Cloud &amp; Dọn Dữ Liệu Cũ (Giữ 2 Ngày)</span>
        </button>

        <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 8px;">
          <button type="button" class="btn btn-primary" onclick="window.authController.enterMyWorkspace()" style="width: 100%; justify-content: center; height: 38px; font-weight: 700;">
            🩺 Vào Bảng Theo Dõi &amp; Y Lệnh
          </button>
          <div style="display: flex; gap: 8px;">
            <button type="button" class="btn btn-secondary" onclick="window.authController.switchAuthTab('doctors')" style="flex: 1; justify-content: center; font-size: 12px; font-weight: 600;">
              👥 Danh Sách BS
            </button>
            <button type="button" class="btn btn-secondary" onclick="window.authController.switchAuthTab('profile')" style="flex: 1; justify-content: center; font-size: 12px; font-weight: 600;">
              👤 Hồ Sơ &amp; PIN
            </button>
            <button type="button" class="btn btn-secondary" onclick="window.authController.handleLogout()" style="flex: 1; justify-content: center; color: var(--danger); border-color: rgba(239, 68, 68, 0.3); font-size: 12px; font-weight: 700;">
              🔒 Khóa Bảng
            </button>
          </div>
        </div>
      </div>
    `;

    container.innerHTML = html;
  }

  enterMyWorkspace() {
    this.closeAuthModal();
    if (window.patientController) {
      window.patientController.render();
    }
  }

  fillProfileForm() {
    const doc = this.getActiveDoctor();
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val || '';
    };

    setVal('profFullName', doc.full_name || '');
    setVal('profTitle', doc.title || 'Bác sĩ điều trị');
    setVal('profDept', doc.department || 'Khoa Nhiễm');
    setVal('profHospital', doc.hospital || 'Bệnh viện Đa khoa Khu vực Thủ Đức');
    setVal('profPhone', doc.phone || '');
    setVal('profUsername', doc.username || '');
    this.updateAutoLockProfileUI();
  }

  async handleSaveProfile() {
    const fullName = document.getElementById('profFullName')?.value?.trim();
    const title = document.getElementById('profTitle')?.value?.trim();
    const dept = document.getElementById('profDept')?.value?.trim();
    const hospital = document.getElementById('profHospital')?.value?.trim();
    const phone = document.getElementById('profPhone')?.value?.trim();
    const pin = document.getElementById('profPin')?.value?.trim();
    const msgEl = document.getElementById('profileMessage');

    if (!fullName) {
      this.showMsg(msgEl, 'Họ và tên Bác sĩ không được để trống!', 'error');
      return;
    }

    if (pin) {
      if (!/^\d+$/.test(pin)) {
        this.showMsg(msgEl, 'Mật khẩu số (PIN) chỉ được bao gồm các chữ số!', 'error');
        return;
      }
    }

    const updatePayload = {
      full_name: fullName,
      title: title || 'Bác sĩ điều trị',
      department: dept || 'Khoa Nhiễm',
      hospital: hospital || 'Bệnh viện Đa khoa Khu vực Thủ Đức',
      phone: phone || ''
    };

    if (pin) updatePayload.pin = pin;

    this.activeDoctor = { ...this.activeDoctor, ...updatePayload };
    this.saveActiveDoctor();

    // Cập nhật trong knownDoctors
    const idx = this.knownDoctors.findIndex(d => d.id === this.activeDoctor.id || d.username === this.activeDoctor.username);
    if (idx !== -1) {
      this.knownDoctors[idx] = { ...this.knownDoctors[idx], ...updatePayload };
      this.saveKnownDoctors();
    }

    // Đồng bộ hồ sơ & mã PIN mới lên Supabase Cloud
    let cloudSyncErr = null;
    if (window.supabaseService?.upsertDoctorProfile) {
      const res = await window.supabaseService.upsertDoctorProfile(this.activeDoctor).catch(err => ({ error: err }));
      if (res?.error) {
        cloudSyncErr = res.error;
      } else {
        if (this.activeDoctor.profile_uuid && idx !== -1) {
          this.knownDoctors[idx].profile_uuid = this.activeDoctor.profile_uuid;
        }
        this.saveActiveDoctor();
        this.saveKnownDoctors();
      }
      if (pin && window.supabaseService?.updateAuthPasswordForPin) {
        await window.supabaseService.updateAuthPasswordForPin(this.activeDoctor.username, pin).catch(() => {});
      }
    }

    this.updateUserUI();
    this.showMsg(
      msgEl,
      cloudSyncErr
        ? `⚠️ Đã lưu hồ sơ cục bộ nhưng chưa đồng bộ Cloud: ${cloudSyncErr.message || 'Lỗi mạng'}`
        : '✓ Đã cập nhật hồ sơ cá nhân thành công!',
      cloudSyncErr ? 'warning' : 'success'
    );
  }

  async handleGateOtherLogin() {
    const userVal = document.getElementById('gateOtherUser')?.value?.trim().toLowerCase() || '';
    const passVal = document.getElementById('gateOtherPass')?.value?.trim() || '';
    const msgEl = document.getElementById('gateOtherLoginMsg');

    if (!userVal || !passVal) {
      this.showMsg(msgEl, 'Vui lòng nhập đầy đủ tài khoản và mã PIN!', 'error');
      return;
    }

    const docs = this.getKnownDoctors();
    const found = docs.find(d =>
      (d.username && d.username.toLowerCase() === userVal) ||
      (d.email && d.email.toLowerCase() === userVal) ||
      (d.id && d.id.toLowerCase() === userVal)
    );

    if (!found) {
      this.showMsg(msgEl, `Không tìm thấy tài khoản "${userVal}" trong danh sách khoa!`, 'error');
      return;
    }

    const ok = await this.verifyDoctorPinAsync(found, passVal);
    if (ok) {
      await this.unlockSession(found, passVal);
    } else {
      this.showMsg(msgEl, `Mã PIN không đúng cho tài khoản "${found.full_name}"!`, 'error');
    }
  }

  async handleLogout() {
    if (confirm('Khóa bảng theo dõi và đăng xuất khỏi ca trực?')) {
      this.clearAutoLockTimers();
      // Lưu an toàn các thay đổi đang gõ dở trước khi đăng xuất
      try {
        const activeEl = document.activeElement;
        if (activeEl && activeEl.closest?.('.app-container') &&
          (activeEl.isContentEditable || activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
          activeEl.blur();
        }
        await window.patientController?.flushPendingAutoSaves?.().catch?.(() => {});
        window.patientController?.saveLocalCache?.();
        if (window.patientController) {
          window.patientController.undoStack = [];
          window.patientController.pendingRealtimePatches = [];
          window.patientController._inlineEditBefore?.clear?.();
        }
      } catch (e) {}
      this.lockReason = null;
      try {
        await window.supabaseService?.signOut?.();
      } catch (e) {}
      sessionStorage.removeItem('medward_session_unlocked');
      sessionStorage.removeItem('medward_last_activity_at');
      sessionStorage.removeItem('medward_session_pin');
      this.isLoggedIn = false;
      this.closeAuthModal();
      this.updateUserUI();
      this.checkLoginGate();
      this.updateGateAutoLockBanner();
      if (window.patientController) {
        window.patientController.render();
      }
      if (window.showToast) {
        window.showToast('🔒 Đã khóa bảng theo dõi');
      }
    }
  }

  generateDoctorUsername(name) {
    if (!name) return '';
    let clean = name.replace(/\b(bs|bs\.|cki|ckii|ths|ts|pgs|gs)\b/gi, '').trim();
    clean = clean.normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^a-zA-Z\s]/g, '')
      .toLowerCase()
      .trim();
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length === 0) return '';
    if (words.length === 1) return words[0];
    const lastName = words[words.length - 1];
    const initials = words.slice(0, -1).map(w => w[0]).join('');
    return (lastName + initials).toLowerCase();
  }

  bindEvents() {
    const authBtn = document.getElementById('btnAuthModal');
    if (authBtn) {
      authBtn.addEventListener('click', () => this.openAuthModal('workspace'));
    }

    const settingsBtn = document.getElementById('btnCloudSettingsModal');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', () => this.openCloudSettingsModal());
    }

    const profileForm = document.getElementById('profileForm');
    if (profileForm) {
      profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        await this.handleSaveProfile();
      });
    }

    const cloudConfigForm = document.getElementById('cloudConfigForm');
    if (cloudConfigForm) {
      cloudConfigForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleSaveCloudConfig();
      });
    }

    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const u = document.getElementById('loginUsername')?.value?.trim().toLowerCase() || '';
        const p = document.getElementById('loginPassword')?.value?.trim() || '';
        const msgEl = document.getElementById('loginMessage');
        const found = this.getKnownDoctors().find(d =>
          (d.username && d.username.toLowerCase() === u) ||
          (d.email && d.email.toLowerCase() === u) ||
          (d.id && d.id.toLowerCase() === u)
        );
        if (!found) {
          this.showMsg(msgEl, `Không tìm thấy tài khoản "${u}"!`, 'error');
          return;
        }
        const ok = await this.verifyDoctorPinAsync(found, p);
        if (ok) {
          this.closeAuthModal();
          await this.unlockSession(found, p);
        } else {
          this.showMsg(msgEl, `Mã PIN không đúng cho tài khoản "${found.full_name}"!`, 'error');
        }
      });
    }

    // Auto gợi ý username & Lọc trùng lặp thông minh thời gian thực (Real-time duplicate check)
    const nameInput = document.getElementById('regFullName');
    const userInput = document.getElementById('regUsername');
    const emailInput = document.getElementById('regEmail');
    const phoneInput = document.getElementById('regPhone');

    const nameFeedback = document.getElementById('regNameFeedback');
    const userFeedback = document.getElementById('regUserFeedback');
    const emailFeedback = document.getElementById('regEmailFeedback');
    const phoneFeedback = document.getElementById('regPhoneFeedback');

    if (nameInput) {
      nameInput.addEventListener('input', () => {
        const nameVal = nameInput.value.trim();
        if (nameVal.length >= 3) {
          const dupNameCheck = this.checkDuplicateAccount({ fullName: nameVal });
          if (dupNameCheck.duplicate && dupNameCheck.field === 'fullname') {
            if (nameFeedback) {
              nameFeedback.style.display = 'block';
              nameFeedback.className = 'field-feedback-wrap warning';
              nameFeedback.innerHTML = `⚠️ Bác sĩ "${this.escape(dupNameCheck.existingDoc.full_name)}" đã có tài khoản (@<strong>${this.escape(dupNameCheck.existingDoc.username)}</strong>). Bạn có thể quay lại đăng nhập!`;
            }
          } else {
            if (nameFeedback) nameFeedback.style.display = 'none';
          }
        } else {
          if (nameFeedback) nameFeedback.style.display = 'none';
        }

        if (userInput && (!userInput.dataset.manuallyEdited || !userInput.value)) {
          const autoUser = this.generateUniqueUsername(nameVal);
          userInput.value = autoUser;
          if (userFeedback && autoUser) {
            userFeedback.style.display = 'block';
            userFeedback.className = 'field-feedback-wrap success';
            userFeedback.innerHTML = `✓ Tên đăng nhập tự động hợp lệ: @<strong>${autoUser}</strong>`;
          }
        }
      });
    }

    if (userInput) {
      userInput.addEventListener('input', () => {
        userInput.dataset.manuallyEdited = 'true';
        userInput.value = userInput.value.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
        const userVal = userInput.value.trim();

        if (userVal.length >= 2) {
          const dupUserCheck = this.checkDuplicateAccount({ username: userVal });
          if (dupUserCheck.duplicate && dupUserCheck.field === 'username') {
            const suggested = this.generateUniqueUsername(userVal);
            if (userFeedback) {
              userFeedback.style.display = 'block';
              userFeedback.className = 'field-feedback-wrap error';
              userFeedback.innerHTML = `⚠️ Tên đăng nhập "@<strong>${this.escape(userVal)}</strong>" đã có người dùng! Gợi ý: @<strong>${this.escape(suggested)}</strong>`;
            }
          } else {
            if (userFeedback) {
              userFeedback.style.display = 'block';
              userFeedback.className = 'field-feedback-wrap success';
              userFeedback.innerHTML = `✓ Tên đăng nhập "@<strong>${this.escape(userVal)}</strong>" khả dụng!`;
            }
          }
        } else {
          if (userFeedback) userFeedback.style.display = 'none';
        }
      });
    }

    if (emailInput) {
      emailInput.addEventListener('input', () => {
        const val = emailInput.value.trim();
        if (val.length >= 5 && val.includes('@')) {
          const dupEmail = this.checkDuplicateAccount({ email: val });
          if (dupEmail.duplicate && dupEmail.field === 'email') {
            if (emailFeedback) {
              emailFeedback.style.display = 'block';
              emailFeedback.className = 'field-feedback-wrap error';
              emailFeedback.innerText = `⚠️ ${dupEmail.message}`;
            }
          } else {
            if (emailFeedback) emailFeedback.style.display = 'none';
          }
        } else {
          if (emailFeedback) emailFeedback.style.display = 'none';
        }
      });
    }

    if (phoneInput) {
      phoneInput.addEventListener('input', () => {
        const val = phoneInput.value.trim();
        if (val.length >= 8) {
          const dupPhone = this.checkDuplicateAccount({ phone: val });
          if (dupPhone.duplicate && dupPhone.field === 'phone') {
            if (phoneFeedback) {
              phoneFeedback.style.display = 'block';
              phoneFeedback.className = 'field-feedback-wrap error';
              phoneFeedback.innerText = `⚠️ ${dupPhone.message}`;
            }
          } else {
            if (phoneFeedback) phoneFeedback.style.display = 'none';
          }
        } else {
          if (phoneFeedback) phoneFeedback.style.display = 'none';
        }
      });
    }
  }

  openCloudSettingsModal(focusSection = null) {
    const modal = document.getElementById('cloudSettingsModal');
    if (!modal) return;
    const conf = window.supabaseService?.getConfig?.() || {};
    const urlInput = document.getElementById('cfgSupabaseUrl');
    const keyInput = document.getElementById('cfgSupabaseKey');
    if (urlInput) urlInput.value = conf.url || '';
    if (keyInput) keyInput.value = conf.key || '';

    // Cập nhật trạng thái đa thiết bị
    const status = window.supabaseService?.getConnectionStatus?.() || {};
    const dot = document.getElementById('cloudRealtimeStatusDot');
    const txt = document.getElementById('cloudRealtimeStatusText');
    const devInfo = document.getElementById('cloudDeviceInfoText');

    if (dot && txt) {
      if (status.isCloud) {
        if (status.lastSyncError || !status.hasAuthSession) {
          dot.style.background = '#ef4444';
          txt.innerText = status.lastSyncError
            ? `Lỗi đồng bộ: ${status.lastSyncError}`
            : 'Chưa có phiên xác thực Supabase (kiểm tra Anonymous sign-ins / Confirm email)';
        } else {
          const isConn = status.realtimeStatus === 'CONNECTED';
          dot.style.background = isConn ? '#10b981' : '#f59e0b';
          txt.innerText = isConn ? 'Đồng bộ Đa thiết bị Realtime (Đang kết nối)' : 'Đồng bộ Đa thiết bị Realtime (Đang kết nối lại...)';
        }
      } else {
        dot.style.background = '#94a3b8';
        txt.innerText = 'Chế độ lưu nội bộ (Chưa bật Cloud)';
      }
    }

    if (devInfo && status.clientId) {
      const devName = (status.deviceType === 'mob') ? 'Điện thoại (Mobile)' : ((status.deviceType === 'tab') ? 'Máy tính bảng (Tablet)' : 'Máy tính (Desktop/Laptop)');
      devInfo.innerText = `Thiết bị này: ${devName} · Mã phiên: ${status.clientId}`;
    }

    // Cập nhật giao diện Dọn dữ liệu cũ Supabase (giữ Hôm nay & 1 ngày trước)
    this.renderCloudRetentionSection();
    this.handleInspectOldCloudData(true);

    modal.classList.add('active');

    if (focusSection === 'purge') {
      setTimeout(() => {
        const purgePanel = document.getElementById('cloudRetentionPanel');
        if (purgePanel) {
          purgePanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 120);
    }
  }

  renderCloudRetentionSection() {
    const svc = window.supabaseService;
    if (!svc || typeof svc.getRetentionConfig !== 'function') return;

    const cfg = svc.getRetentionConfig();
    const cutoff = svc.getRetentionCutoffDate(cfg.keepPreviousDays);

    const keepRangeEl = document.getElementById('cloudKeepDatesText');
    const deleteRangeEl = document.getElementById('cloudDeleteBeforeText');
    const autoChk = document.getElementById('chkAutoPurgeCloud');
    const localChk = document.getElementById('chkPurgeLocalCache');
    const lastInfoEl = document.getElementById('cloudLastPurgeInfo');

    if (keepRangeEl) {
      keepRangeEl.innerText = cfg.keepPreviousDays > 0
        ? `${cutoff.todayDMY} & ${cutoff.cutoffDMY}`
        : `${cutoff.todayDMY}`;
    }
    if (deleteRangeEl) {
      deleteRangeEl.innerText = `Từ ${cutoff.deleteUpToDMY} trở về trước (< ${cutoff.cutoffDMY})`;
    }
    if (autoChk) autoChk.checked = !!cfg.autoPurgeEnabled;
    if (localChk) localChk.checked = !!cfg.cleanLocalCache;

    if (lastInfoEl) {
      if (cfg.lastPurgeAt && cfg.lastPurgeSummary) {
        const timeStr = new Date(cfg.lastPurgeAt).toLocaleString('vi-VN');
        const s = cfg.lastPurgeSummary;
        const modeLbl = s.isAuto ? 'Tự động' : 'Thủ công';
        lastInfoEl.innerText = `Lần dọn gần nhất (${modeLbl} · ${timeStr}): đã xóa ${s.patients || 0} ca bệnh, ${s.handoverLogs || 0} nhật ký bàn giao, ${s.workDays || 0} ngày làm việc.`;
        lastInfoEl.style.display = 'block';
      } else {
        lastInfoEl.style.display = 'none';
      }
    }
  }

  handleToggleAutoPurge(enabled) {
    if (!window.supabaseService?.setRetentionConfig) return;
    window.supabaseService.setRetentionConfig({ autoPurgeEnabled: !!enabled });
    if (window.showToast) {
      window.showToast(enabled
        ? '✅ Đã bật tự động dọn dữ liệu Supabase cũ hơn 1 ngày mỗi ngày'
        : '⏸️ Đã tắt tự động dọn dữ liệu cũ trên Supabase');
    }
  }

  handleToggleCleanLocalCache(enabled) {
    if (!window.supabaseService?.setRetentionConfig) return;
    window.supabaseService.setRetentionConfig({ cleanLocalCache: !!enabled });
  }

  async handleInspectOldCloudData(silent = false) {
    const svc = window.supabaseService;
    const previewEl = document.getElementById('cloudPurgePreviewBox');
    const purgeBtn = document.getElementById('btnPurgeOldCloudData');
    const inspectBtn = document.getElementById('btnInspectOldCloudData');
    if (!svc || !previewEl) return;

    this.renderCloudRetentionSection();

    if (!svc.isCloudEnabled || !svc.client) {
      previewEl.className = 'cloud-purge-preview is-muted';
      previewEl.innerHTML = '<span>📡 Chưa kết nối Supabase Cloud. Hãy lưu cấu hình Cloud trước khi kiểm tra dữ liệu cũ.</span>';
      if (purgeBtn) purgeBtn.disabled = true;
      return;
    }

    if (inspectBtn) inspectBtn.disabled = true;
    previewEl.className = 'cloud-purge-preview is-loading';
    previewEl.innerHTML = '<span>⏳ Đang quét dữ liệu cũ trên Supabase...</span>';

    const res = await svc.inspectOldCloudData();
    if (inspectBtn) inspectBtn.disabled = false;

    if (!res?.success) {
      previewEl.className = 'cloud-purge-preview is-error';
      previewEl.innerHTML = `<span>⚠️ Không thể kiểm tra dữ liệu cũ: ${this.escape(res?.error?.message || 'Lỗi kết nối Cloud')}</span>`;
      if (purgeBtn) purgeBtn.disabled = false;
      return;
    }

    const { counts, cutoffInfo, oldDatesDMY } = res;
    if (counts.total === 0) {
      previewEl.className = 'cloud-purge-preview is-clean';
      previewEl.innerHTML = `
        <div class="cloud-purge-summary-line">
          <strong>✅ Supabase đã gọn gàng!</strong>
          <span>Không có dữ liệu nào cũ hơn ngày <strong>${this.escape(cutoffInfo.cutoffDMY)}</strong>.</span>
        </div>
      `;
      if (purgeBtn) purgeBtn.disabled = true;
    } else {
      previewEl.className = 'cloud-purge-preview is-has-old';
      const datesPreview = oldDatesDMY.length > 0
        ? `${oldDatesDMY.slice(0, 6).join(', ')}${oldDatesDMY.length > 6 ? ` (+${oldDatesDMY.length - 6} ngày khác)` : ''}`
        : `≤ ${cutoffInfo.deleteUpToDMY}`;
      previewEl.innerHTML = `
        <div class="cloud-purge-summary-line">
          <strong>🗂️ Tìm thấy ${counts.total} bản ghi cũ cần xóa (≤ ${this.escape(cutoffInfo.deleteUpToDMY)}):</strong>
        </div>
        <div class="cloud-purge-metrics">
          <span>👤 Bệnh nhân: <strong>${counts.patients}</strong></span>
          <span>📋 Nhật ký bàn giao: <strong>${counts.handoverLogs}</strong></span>
          <span>📅 Ngày trực: <strong>${counts.workDays}</strong></span>
        </div>
        <div class="cloud-purge-dates">Các ngày cũ trên Cloud: <strong>${this.escape(datesPreview)}</strong></div>
      `;
      if (purgeBtn) purgeBtn.disabled = false;
    }

    if (!silent && window.showToast) {
      window.showToast(counts.total > 0
        ? `🔍 Tìm thấy ${counts.total} bản ghi cũ (≤ ${cutoffInfo.deleteUpToDMY}) trên Supabase`
        : `✅ Không có dữ liệu cũ hơn ${cutoffInfo.cutoffDMY} trên Supabase`);
    }
  }

  async handlePurgeOldCloudData() {
    const svc = window.supabaseService;
    if (!svc) return;

    const cfg = svc.getRetentionConfig();
    const cutoff = svc.getRetentionCutoffDate(cfg.keepPreviousDays);

    const confirmed = confirm(
      `Xác nhận xóa vĩnh viễn dữ liệu cũ trên Supabase?\n\n` +
      `• Giữ lại: Hôm nay (${cutoff.todayDMY}) và Hôm qua (${cutoff.cutoffDMY})\n` +
      `• Sẽ xóa vĩnh viễn: Toàn bộ hồ sơ bệnh nhân, nhật ký bàn giao và ngày trực từ ${cutoff.deleteUpToDMY} trở về trước.\n\n` +
      `Thao tác này không thể hoàn tác. Bạn có muốn tiếp tục?`
    );
    if (!confirmed) return;

    const purgeBtn = document.getElementById('btnPurgeOldCloudData');
    const msgEl = document.getElementById('cloudConfigMessage');
    const origText = purgeBtn ? purgeBtn.innerHTML : '';

    if (purgeBtn) {
      purgeBtn.disabled = true;
      purgeBtn.innerText = '⏳ Đang xóa dữ liệu cũ...';
    }

    const res = await svc.purgeOldData({
      keepPreviousDays: cfg.keepPreviousDays,
      cleanLocalCache: cfg.cleanLocalCache,
      isAuto: false
    });

    if (purgeBtn) {
      purgeBtn.innerHTML = origText;
    }

    if (res?.success) {
      this.showMsg(msgEl, `✓ ${res.message}`, 'success');
      if (window.showToast) {
        window.showToast({
          title: '🧹 ĐÃ XÓA DỮ LIỆU CŨ SUPABASE',
          message: res.message,
          type: 'success',
          icon: '☁️',
          duration: 5000
        });
      }
      this.renderCloudRetentionSection();
      await this.handleInspectOldCloudData(true);
    } else {
      this.showMsg(msgEl, res?.message || 'Không thể xóa dữ liệu cũ trên Supabase', 'error');
      if (purgeBtn) purgeBtn.disabled = false;
    }
  }

  closeCloudSettingsModal() {
    const modal = document.getElementById('cloudSettingsModal');
    if (modal) modal.classList.remove('active');
  }

  handleSaveCloudConfig() {
    const url = document.getElementById('cfgSupabaseUrl')?.value || '';
    const key = document.getElementById('cfgSupabaseKey')?.value || '';
    const msgEl = document.getElementById('cloudConfigMessage');
    const res = window.supabaseService?.configure?.(url, key);
    if (res?.success) {
      this.showMsg(msgEl, res.message, 'success');
      setTimeout(async () => {
        this.closeCloudSettingsModal();
        if (window.patientController) {
          if (window.patientController.patientList && window.patientController.patientList.length > 0) {
            const { doctor, isAll } = window.patientController.getEffectiveDoctor();
            const syncRes = await window.supabaseService?.syncBatchPatients?.(
              window.patientController.patientList,
              window.patientController.currentDate,
              { isFullReplace: false, doctor, isAll }
            );
            if (window.showToast) {
              if (syncRes?.error || syncRes?.offlineSaved) {
                window.showToast(`⚠️ Đã lưu cấu hình Cloud nhưng chưa đồng bộ được: ${syncRes?.networkWarning || syncRes?.error?.message || 'Kiểm tra kết nối'}`);
              } else {
                window.showToast(`✓ Đã đồng bộ ${window.patientController.patientList.length} người bệnh lên Supabase Cloud mới!`);
              }
            }
          }
          window.patientController.reloadFromSource();
        }
      }, 1000);
    } else {
      this.showMsg(msgEl, res?.message || 'Lỗi cấu hình', 'error');
    }
  }

  showMsg(el, text, type) {
    if (!el) return;
    el.innerText = text;
    el.className = `form-message ${type}`;
    el.style.display = 'block';
  }

  escape(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}

window.authController = new AuthController();
