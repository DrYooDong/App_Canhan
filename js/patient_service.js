// ==============================================================================
// PATIENT MANAGEMENT SERVICE & CLINICAL HANDOVER CONTROLLER
// MedWard Pro - Bệnh viện Đa khoa Khu vực Thủ Đức
// ==============================================================================

class PatientController {
  constructor() {
    this.patientList = [];
    this.isGroupedByRoom = true;
    this.currentFilterQuery = '';
    this.currentDoctorFilter = localStorage.getItem('medward_doctor_filter') || 'my_patients';
    this.activeMobileFilter = 'all'; // 'all' | 'critical' | 'pending' | 'room:...'
    this.mobileViewMode = localStorage.getItem('medward_mobile_view_mode') || 'cards'; // 'cards' | 'table'
    this.activeWorkspaceDoctorId = 'my_space'; // 'my_space' | 'all' | specific docId
    this.autoSaveTimers = {};
    this.currentDate = this.getTodayDMY();
    this.pendingRealtimePatches = [];
    this._pendingModalRender = false;
    this.lastClinicalSelection = null;
    this._formatToolbarTimer = null;
    this.undoStack = [];
    this._maxUndoEntries = 15;
    this._inlineEditBefore = new Map();
    this._isRestoringUndo = false;
    this.collapsedRooms = new Set();
    this.hideColS = localStorage.getItem('medward_hide_col_s') === 'true';

    this.init();
  }

  applyColSVisibility() {
    document.body.classList.toggle('hide-col-s', !!this.hideColS);
    const btn = document.getElementById('btnToggleColS');
    if (btn) {
      btn.classList.toggle('active', !!this.hideColS);
      btn.setAttribute('aria-pressed', this.hideColS ? 'true' : 'false');
      btn.setAttribute(
        'data-tooltip',
        this.hideColS
          ? 'Đang ẩn cột (S) — Bấm để hiện lại cột Triệu chứng'
          : 'Ẩn/hiện cột (S) Triệu chứng để mở rộng cột CLS & Y lệnh'
      );
    }
  }

  toggleColS() {
    this.hideColS = !this.hideColS;
    localStorage.setItem('medward_hide_col_s', this.hideColS ? 'true' : 'false');
    this.applyColSVisibility();
    if (window.showToast) {
      window.showToast(
        this.hideColS
          ? 'Đã ẩn cột (S) Triệu chứng — Mở rộng cột CLS & Y lệnh'
          : 'Đã hiện lại cột (S) Triệu chứng'
      );
    }
  }

  toggleRoomCollapse(roomCode) {
    const key = String(roomCode || '');
    if (!key) return;
    if (!this.collapsedRooms) this.collapsedRooms = new Set();
    const isCollapsed = this.collapsedRooms.has(key);
    if (isCollapsed) {
      this.collapsedRooms.delete(key);
    } else {
      this.collapsedRooms.add(key);
    }
    const nextCollapsed = !isCollapsed;

    const groupRow = document.querySelector(`#patientTableBody tr.room-group-row[data-room="${CSS.escape(key)}"]`);
    if (groupRow) {
      groupRow.classList.toggle('is-collapsed', nextCollapsed);
      groupRow.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
    }

    document.querySelectorAll(`#patientTableBody tr.patient-row[data-room="${CSS.escape(key)}"]`).forEach(row => {
      row.classList.toggle('is-room-collapsed', nextCollapsed);
    });
  }

  getTodayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  getTodayDMY() {
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = now.getFullYear();
    return `${d}/${m}/${y}`;
  }

  getCurrentDateString() {
    return this.currentDate || this.getTodayDMY();
  }

  formatReportDateDisplay(mode = 'dm') {
    const repDateInput = document.getElementById('reportDate');
    const rawVal = repDateInput && repDateInput.value ? String(repDateInput.value).trim() : '';
    let dd = '';
    let mm = '';
    let yyyy = '';
    if (rawVal.includes('/')) {
      const parts = rawVal.split('/');
      if (parts.length === 3) [dd, mm, yyyy] = parts;
    } else if (rawVal.includes('-')) {
      const parts = rawVal.split('-');
      if (parts.length === 3) {
        if (parts[0].length === 4) [yyyy, mm, dd] = parts;
        else[dd, mm, yyyy] = parts;
      }
    }
    if (!dd || !mm || !yyyy) {
      const now = new Date();
      dd = String(now.getDate()).padStart(2, '0');
      mm = String(now.getMonth() + 1).padStart(2, '0');
      yyyy = String(now.getFullYear());
    }
    dd = dd.padStart(2, '0');
    mm = mm.padStart(2, '0');
    if (mode === 'dmy') return `${dd}/${mm}/${yyyy}`;
    return mode === 'dmy-dash' ? `${dd}-${mm}-${yyyy}` : `${dd}/${mm}`;
  }

  formatDateToCompare(d) {
    if (!d) return '';
    if (window.supabaseService && window.supabaseService.formatDateToISO) {
      return window.supabaseService.formatDateToISO(d);
    }
    return String(d).trim();
  }

  _getPatientUidKey(p) {
    if (!p) return null;
    const raw = p.patient_uid || p.id;
    return raw ? String(raw).toLowerCase() : null;
  }

  syncDateDisplayToToday() {
    const todayDMY = this.getTodayDMY();
    const todayIso = this.getTodayIso();
    this.currentDate = todayDMY;

    const repDateInput = document.getElementById('reportDate');
    if (repDateInput) repDateInput.value = todayDMY;
    const nativeDate = document.getElementById('nativeDatePicker');
    if (nativeDate) nativeDate.value = todayIso;
    const mobSummaryDate = document.getElementById('mobileSummaryDate');
    if (mobSummaryDate) mobSummaryDate.innerText = todayDMY;

    const todayBadge = document.querySelector('.badge-today-pill');
    if (todayBadge) {
      todayBadge.innerHTML = '<span class="today-dot" aria-hidden="true"></span>Hôm nay';
      todayBadge.title = 'Danh sách ngày hôm nay';
      todayBadge.classList.remove('badge-history-date');
    }

    if (window.medWardApp && typeof window.medWardApp.updatePrintDateNote === 'function') {
      window.medWardApp.updatePrintDateNote();
    }
    return { todayDMY, todayIso };
  }

  async init() {
    this.loadSettings();
    this.applyMobileViewMode();
    this.applyColSVisibility();
    this.initModalRichEditors();
    this.initClinicalFormatToolbar();
    this.currentDate = this.getTodayDMY();

    // Luôn hiển thị ngày hôm nay trên giao diện
    const repInput = document.getElementById('reportDate');
    if (repInput) repInput.value = this.currentDate;
    const nativePicker = document.getElementById('nativeDatePicker');
    if (nativePicker) nativePicker.value = this.getTodayIso();
    const mobSummaryDate = document.getElementById('mobileSummaryDate');
    if (mobSummaryDate) mobSummaryDate.innerText = this.currentDate;

    // 1. Chỉ tải dữ liệu & tự động chuyển ngày khi đã mở khóa phiên làm việc
    // (Nếu đang ở màn hình khóa PIN chưa có Supabase Auth, unlockSession() sẽ tự tải từ Cloud sau khi đăng nhập)
    const isUnlocked = !window.authController || window.authController.isLoggedIn;
    if (isUnlocked) {
      await this.reloadFromSource(false, this.currentDate);

      // 2. Dọn dẹp các cache lưu trữ ngày cũ để chỉ duy trì danh sách hôm nay
      this.cleanupLegacyOldDateStorage();

      // 3. Tự động kiểm tra và chuyển đổi thông minh nếu đã bước sang ngày mới (sau 0h)
      await this.checkAndExecuteAutoRollover();
    } else {
      this.cleanupLegacyOldDateStorage();
    }

    // 4. Kích hoạt bộ theo dõi 0h Realtime (Midnight Watcher)
    if (this._midnightInterval) clearInterval(this._midnightInterval);
    this._midnightInterval = setInterval(() => {
      this.checkMidnightRollover();
    }, 30000);

    this.setupRealtimeListener();
    this.updateStorageHudUI();

    // 5. Tự động dọn dữ liệu cũ trên Supabase (chỉ giữ Hôm nay & Hôm qua) sau khi đã nạp & chuyển ngày an toàn
    if (window.authController?.isLoggedIn && window.supabaseService?.maybeAutoPurgeOldData) {
      setTimeout(() => {
        window.supabaseService.maybeAutoPurgeOldData().catch(() => {});
      }, 1500);
    }
  }

  loadSettings() {
    const saved = localStorage.getItem(CONFIG.STORAGE_KEYS.SETTINGS);
    if (saved) {
      try {
        const s = JSON.parse(saved);
        if (typeof s.isGroupedByRoom === 'boolean') {
          this.isGroupedByRoom = s.isGroupedByRoom;
        }
      } catch (e) {}
    }
  }

  saveSettings() {
    localStorage.setItem(CONFIG.STORAGE_KEYS.SETTINGS, JSON.stringify({
      isGroupedByRoom: this.isGroupedByRoom
    }));
  }

  // ==============================================================================
  // GRANULAR REALTIME LISTENER - ĐỒNG BỘ VI MÔ KHÔNG LÀM GIẬT GIAO DIỆN MOBILE
  // ==============================================================================
  setupRealtimeListener() {
    if (window.supabaseService) {
      window.supabaseService.onRealtimeUpdate((payload) => {
        if (!payload) return;

        // 1. Trích xuất bản ghi an toàn cho cả INSERT, UPDATE và DELETE (Supabase v2 trả payload.new = {} khi DELETE)
        const record = window.supabaseService.extractPayloadRecord
          ? window.supabaseService.extractPayloadRecord(payload)
          : ((payload.new && Object.keys(payload.new).length > 0) ? payload.new : payload.old);

        if (record && record.report_date) {
          const curIso = window.supabaseService.formatDateToISO(this.getCurrentDateString());
          const recIso = window.supabaseService.formatDateToISO(record.report_date);
          if (curIso !== recIso) {
            return; // Khác ngày làm việc hiện tại, bỏ qua
          }
        }

        const targetId = record?.id;
        const { doctor, isAll } = this.getEffectiveDoctor();
        const isDeleteEvent = payload.eventType === 'DELETE' || !!payload.new?.is_deleted;
        const alreadyInList = targetId ? this.patientList.some(p => p.id === targetId) : false;

        // Cách ly workspace: Bỏ qua bản ghi realtime của bác sĩ khác khi không ở chế độ Toàn Khoa
        if (!isAll && record && !isDeleteEvent) {
          const belongsHere = window.supabaseService.matchesDoctorWorkspace
            ? window.supabaseService.matchesDoctorWorkspace(record, doctor)
            : true;
          if (!belongsHere && !alreadyInList) {
            return;
          }
        } else if (isDeleteEvent && targetId && !alreadyInList) {
          return;
        }

        // 2. Xác định xem người dùng có đang nhập liệu trực tiếp trên bảng/thẻ hoặc mở modal ca này không
        const activeEl = document.activeElement;
        const isUserTyping = activeEl && (
          activeEl.isContentEditable ||
          activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA'
        );
        const isInlineTableOrCardTyping = isUserTyping && !!activeEl.closest('#patientTableBody, #mobileCardContainer');

        let activePatientId = null;
        if (isInlineTableOrCardTyping) {
          const rowEl = activeEl.closest('tr[data-id]');
          const cardEl = activeEl.closest('.mobile-patient-card[data-id]');
          if (rowEl) activePatientId = rowEl.dataset.id;
          else if (cardEl) activePatientId = cardEl.dataset.id;
        }

        // Kiểm tra xem Modal chi tiết bệnh nhân có đang mở cho ca này không
        const detailModal = document.getElementById('patientDetailModal');
        const isDetailModalOpen = detailModal && detailModal.classList.contains('active');
        const modalPatientId = isDetailModalOpen ? (document.getElementById('editPatientId')?.value || this.currentEditingPatientId) : null;

        // Nếu người dùng đang gõ trong bảng/thẻ (bất kỳ dòng nào) hoặc đang mở Modal của đúng ca này -> hoãn render để không mất focus/mất chữ
        if (isInlineTableOrCardTyping || (activePatientId && targetId === activePatientId) || (isDetailModalOpen && targetId === modalPatientId)) {
          const isDeleteEvt = (payload.eventType === 'DELETE' || payload.new?.is_deleted);
          if (isDetailModalOpen && targetId === modalPatientId && payload.new && !isDeleteEvt) {
            const idx = this.patientList.findIndex(p => p.id === targetId);
            if (idx >= 0) {
              const curP = this.patientList[idx];
              const incVer = Number(payload.new.version || 0);
              const curVer = Number(curP.version || 0);
              const incTime = new Date(payload.new.updated_at || payload.new.client_updated_at || 0).getTime();
              const curTime = new Date(curP.updated_at || curP.client_updated_at || 0).getTime();
              if (incVer >= curVer || incTime > curTime) {
                this.patientList[idx] = this.mergeCloudPatientWithLocalClinicalDates(curP, payload.new);
                this.saveLocalCache();
                this._pendingModalRender = true;
              }
            }
            this.showModalRemoteUpdateNotice(payload.new);
            if (!isInlineTableOrCardTyping && !(activePatientId && targetId === activePatientId)) {
              return;
            }
          }
          this.pendingRealtimePatches.push(payload);
          return;
        }

        // 3. Áp dụng trực tiếp ngay lập tức
        this.applyRealtimePayload(payload);
      });

      // Lắng nghe khi người dùng kết thúc nhập liệu (focusout) để áp dụng các bản cập nhật chờ
      document.addEventListener('focusout', () => {
        if (this.pendingRealtimePatches && this.pendingRealtimePatches.length > 0) {
          setTimeout(() => {
            const activeEl = document.activeElement;
            const isStillInlineTyping = activeEl && (
              activeEl.isContentEditable ||
              activeEl.tagName === 'INPUT' ||
              activeEl.tagName === 'TEXTAREA'
            ) && !!activeEl.closest('#patientTableBody, #mobileCardContainer');
            const detailModal = document.getElementById('patientDetailModal');
            const isDetailModalOpen = detailModal && detailModal.classList.contains('active');

            if (!isStillInlineTyping && !isDetailModalOpen && this.pendingRealtimePatches.length > 0) {
              this.flushPendingRealtimePatches();
            }
          }, 350);
        }
      });
    }
  }

  flushPendingRealtimePatches() {
    if (!this.pendingRealtimePatches || this.pendingRealtimePatches.length === 0) return;
    const patches = [...this.pendingRealtimePatches];
    this.pendingRealtimePatches = [];
    patches.forEach(p => this.applyRealtimePayload(p));
  }

  onWorkDayRealtimeUpdate(payload) {
    const record = payload?.new;
    if (!record || !record.report_date) return;
    const curIso = window.supabaseService ? window.supabaseService.formatDateToISO(this.getCurrentDateString()) : this.getTodayIso();
    if (record.report_date === curIso) {
      if (this._workDaySyncTimer) clearTimeout(this._workDaySyncTimer);
      this._workDaySyncTimer = setTimeout(() => {
        this.syncWithCloudOnResume(false);
      }, 400);
    }
  }

  // ==============================================================================
  // TỰ ĐỘNG ĐỒNG BỘ 2 CHIỀU KHI THỨC DẬY / MỞ LẠI APP / MẠNG PHỤC HỒI
  // ==============================================================================
  async syncWithCloudOnResume(showToast = false) {
    if (window.authController && !window.authController.isLoggedIn) return;
    if (!window.supabaseService || !window.supabaseService.isCloudEnabled) return;

    // Chống chạy song song (visibilitychange + pageshow + online cùng kích hoạt) -> gộp vào 1 lần đồng bộ
    if (this._resumeSyncPromise) {
      if (showToast) this._resumeSyncWantToast = true;
      return this._resumeSyncPromise;
    }
    this._resumeSyncWantToast = !!showToast;
    this._resumeSyncPromise = (async () => {
      try {
        await this._syncWithCloudOnResumeImpl();
      } finally {
        this._resumeSyncPromise = null;
      }
    })();
    return this._resumeSyncPromise;
  }

  // Lưu lại bản sửa offline bị thay bằng bản Cloud mới hơn (để bác sĩ có thể đối chiếu/khôi phục thủ công)
  backupConflictedLocalPatient(localP, cloudP) {
    if (!localP) return;
    try {
      const key = 'medward_sync_conflicts_v1';
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      list.unshift({
        saved_at: new Date().toISOString(),
        patient_id: localP.id,
        ten: localP.ten || '',
        phong_giuong: localP.phong_giuong || '',
        cloud_version: cloudP?.version ?? null,
        local: localP
      });
      localStorage.setItem(key, JSON.stringify(list.slice(0, 30)));
    } catch (e) { }
  }

  async _syncWithCloudOnResumeImpl() {
    if (!window.supabaseService || !window.supabaseService.isCloudEnabled) return;

    // 1. Kiểm tra & đảm bảo kênh Realtime hoạt động
    window.supabaseService.checkRealtimeHealth();

    // Đẩy trước các lệnh xóa đang chờ khi offline (nếu có)
    await window.supabaseService.flushPendingDeletes();

    // 2. Kéo toàn bộ danh sách ngày hôm nay từ Cloud để đối soát theo phạm vi Workspace hiện tại
    const isoDate = window.supabaseService.formatDateToISO(this.getCurrentDateString());
    const cloudPatients = await window.supabaseService.pullLatestChanges(isoDate);
    if (!cloudPatients) return;

    const { doctor, isAll } = this.getEffectiveDoctor();
    const pendingSyncIds = window.supabaseService.getPendingSyncIds();
    const pendingDeleteIds = window.supabaseService.getPendingDeleteIds();
    const deletedTombstones = window.supabaseService.getDeletedTombstoneIds();

    let changeCount = 0;
    const conflictedNames = [];
    const pendingToPush = [];
    const localMap = new Map();
    const localByUid = new Map();
    this.patientList.forEach(p => {
      if (!p || !p.id) return;
      localMap.set(p.id, p);
      if (p.patient_uid) {
        localByUid.set(String(p.patient_uid).toLowerCase(), p);
      }
    });

    const cloudSeenUids = new Set();
    cloudPatients.forEach(cp => {
      if (cp?.patient_uid) cloudSeenUids.add(String(cp.patient_uid).toLowerCase());
      if (cp?.id) cloudSeenUids.add(String(cp.id).toLowerCase());
    });

    const mergedList = [];
    cloudPatients.forEach(cloudP => {
      const cloudUidKey = cloudP?.patient_uid ? String(cloudP.patient_uid).toLowerCase() : null;
      const byIdLocal = localMap.get(cloudP.id) || null;
      const byUidLocal = (!byIdLocal && cloudUidKey) ? (localByUid.get(cloudUidKey) || null) : null;
      const matchedLocal = byIdLocal || byUidLocal;
      const inLocal = !!matchedLocal;
      const belongsToScope = isAll || (window.supabaseService.matchesDoctorWorkspace
        ? window.supabaseService.matchesDoctorWorkspace(cloudP, doctor)
        : true);

      if (!belongsToScope && !inLocal) {
        return; // Ca bệnh thuộc bác sĩ khác -> tuyệt đối không trộn vào workspace hiện tại
      }

      this.normalizePatientClsAndOrders(cloudP);

      const removeMatchedLocal = () => {
        if (!matchedLocal) return;
        localMap.delete(matchedLocal.id);
        if (matchedLocal.patient_uid) {
          const k = String(matchedLocal.patient_uid).toLowerCase();
          if (localByUid.get(k)?.id === matchedLocal.id) localByUid.delete(k);
        }
      };

      // Nếu ca bệnh bị đánh dấu xóa trên Cloud hoặc nằm trong hàng đợi xóa cục bộ
      if (cloudP.is_deleted) {
        window.supabaseService.markDeletedTombstone(cloudP.id);
        window.supabaseService.clearPendingSync(cloudP.id);
        if (inLocal) {
          if (matchedLocal.id !== cloudP.id) {
            window.supabaseService.markDeletedTombstone(matchedLocal.id);
            window.supabaseService.clearPendingSync(matchedLocal.id);
          }
          removeMatchedLocal();
          changeCount++;
        }
        return;
      }

      if (pendingDeleteIds.has(cloudP.id) || deletedTombstones.has(cloudP.id) ||
          (matchedLocal && (pendingDeleteIds.has(matchedLocal.id) || deletedTombstones.has(matchedLocal.id)))) {
        if (inLocal) {
          removeMatchedLocal();
          changeCount++;
        }
        return;
      }

      // Nếu ca bệnh trước đây thuộc bác sĩ này nhưng đã được chuyển sang bác sĩ khác trên Cloud
      if (!isAll && !belongsToScope && inLocal) {
        removeMatchedLocal();
        changeCount++;
        return;
      }

      if (inLocal) {
        const localP = matchedLocal;
        const sameId = (localP.id === cloudP.id);
        const isLocallyDirty = pendingSyncIds.has(localP.id) || pendingSyncIds.has(cloudP.id);
        const isUneditedRolloverClone = !sameId && !!localP._isRolloverClone;
        const cloudVer = Number(cloudP.version || 0);
        const localVer = Number(localP.version || 0);
        const cloudTime = new Date(cloudP.updated_at || cloudP.client_updated_at || 0).getTime();
        const localTime = new Date(localP.updated_at || localP.client_updated_at || 0).getTime();

        if (!sameId) {
          window.supabaseService.clearPendingSync(localP.id);
        }

        if (!isLocallyDirty || isUneditedRolloverClone) {
          // Không có thay đổi offline thực sự trên máy này (hoặc chỉ là bản sao rollover chưa sửa) -> nhận bản chuẩn từ Cloud
          if (!sameId || cloudVer > localVer || cloudTime > localTime) {
            const adopted = this.mergeCloudPatientWithLocalClinicalDates(localP, cloudP);
            delete adopted._isRolloverClone;
            mergedList.push(adopted);
            changeCount++;
          } else {
            mergedList.push(localP);
          }
        } else {
          // Có chỉnh sửa offline thực sự trên máy này
          const cloudWins = (cloudVer > localVer && cloudTime > localTime) || (!sameId && cloudVer > localVer);
          if (cloudWins) {
            // Cloud mới hơn -> dùng bản Cloud nhưng SAO LƯU bản sửa offline và báo cho bác sĩ (không bỏ âm thầm)
            this.backupConflictedLocalPatient(localP, cloudP);
            conflictedNames.push(localP.ten || cloudP.ten || 'Người bệnh');
            const adopted = this.mergeCloudPatientWithLocalClinicalDates(localP, cloudP);
            delete adopted._isRolloverClone;
            mergedList.push(adopted);
            window.supabaseService.clearPendingSync(cloudP.id);
            changeCount++;
          } else {
            if (!sameId) {
              localP.id = cloudP.id;
              if (cloudP.patient_uid) localP.patient_uid = cloudP.patient_uid;
              localP.report_date = isoDate;
              changeCount++;
            }
            delete localP._isRolloverClone;
            mergedList.push(localP);
            pendingToPush.push(localP);
          }
        }
        removeMatchedLocal();
      } else {
        // Ca mới được thêm từ thiết bị khác trong cùng workspace
        mergedList.push(cloudP);
        changeCount++;
      }
    });

    // Các ca còn lại trong localMap (không có trên Cloud):
    // Bảo toàn danh sách: Nếu Cloud của bác sĩ này chưa có bản ghi (ví dụ vừa sang ngày mới) và không có cờ cố ý xóa trắng, giữ nguyên và đẩy lên Cloud
    const scopedCloudPatients = cloudPatients.filter(cp => isAll || (window.supabaseService.matchesDoctorWorkspace
      ? window.supabaseService.matchesDoctorWorkspace(cp, doctor)
      : true));
    const hasScopedDeleted = scopedCloudPatients.some(cp => cp.is_deleted);
    const isClearedIntentional = !!(window.supabaseService && (
      localStorage.getItem(window.supabaseService._getClearedDateKey(doctor, isAll)) === isoDate ||
      localStorage.getItem('medward_cleared_date_all') === isoDate ||
      hasScopedDeleted
    ));
    const cloudHasRecords = scopedCloudPatients.length > 0;
    const todayIsoNow = this.getTodayIso();
    const useDateSnapshot = !!window.supabaseService?.supportsPatientUidCol;
    const nowIsoResume = new Date().toISOString();

    for (const [id, localP] of localMap.entries()) {
      const uidKey = this._getPatientUidKey(localP);
      if (localP.is_deleted || deletedTombstones.has(id) || pendingDeleteIds.has(id) || (uidKey && cloudSeenUids.has(uidKey))) {
        if (uidKey && cloudSeenUids.has(uidKey)) {
          window.supabaseService.clearPendingSync(id);
        }
        changeCount++;
        continue;
      }

      const shouldKeepAndSync = pendingSyncIds.has(id) || (!cloudHasRecords && !isClearedIntentional);

      if (shouldKeepAndSync) {
        const lpDateIso = localP.report_date && window.supabaseService?.formatDateToISO
          ? window.supabaseService.formatDateToISO(localP.report_date)
          : localP.report_date;
        // Nếu đang đồng bộ cho ngày hôm nay nhưng bản ghi local vẫn mang ngày cũ -> chuyển ngày an toàn (tạo dòng mới, không ghi ngược về ngày cũ)
        if (isoDate === todayIsoNow && lpDateIso && lpDateIso !== todayIsoNow) {
          if (localP.is_discharged === true || localP.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED) {
            window.supabaseService.clearPendingSync(id);
            changeCount++;
            continue;
          }
          const rolledLocal = useDateSnapshot
            ? {
                ...localP,
                id: (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID()),
                patient_uid: localP.patient_uid || localP.id,
                report_date: todayIsoNow,
                version: 1,
                created_at: nowIsoResume,
                updated_at: nowIsoResume
              }
            : {
                ...localP,
                report_date: todayIsoNow,
                updated_at: nowIsoResume
              };
          delete rolledLocal._isRolloverClone;
          window.supabaseService.clearPendingSync(id);
          mergedList.push(rolledLocal);
          pendingToPush.push(rolledLocal);
          changeCount++;
        } else {
          mergedList.push(localP);
          pendingToPush.push(localP);
        }
      } else {
        changeCount++;
      }
    }

    if (pendingToPush.length > 0) {
      for (const localP of pendingToPush) {
        const beforeId = localP.id;
        await window.supabaseService.savePatient(localP, isoDate).catch(() => {});
        if (localP.id !== beforeId) {
          changeCount++;
        }
      }
    }

    // Khử trùng lặp cuối cùng theo id và patient_uid để bảo đảm không bao giờ nhân đôi dòng trên giao diện
    const dedupedList = [];
    const seenFinalIds = new Set();
    const seenFinalUids = new Set();
    for (const item of mergedList) {
      if (!item || !item.id) continue;
      const idKey = String(item.id).toLowerCase();
      const uidKey = (useDateSnapshot && item.patient_uid) ? String(item.patient_uid).toLowerCase() : null;
      if (seenFinalIds.has(idKey) || (uidKey && seenFinalUids.has(uidKey))) {
        changeCount++;
        continue;
      }
      seenFinalIds.add(idKey);
      if (uidKey) seenFinalUids.add(uidKey);
      dedupedList.push(item);
    }

    dedupedList.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    const showToast = !!this._resumeSyncWantToast;

    if (conflictedNames.length > 0 && window.showToast) {
      window.showToast({
        title: '⚠️ XUNG ĐỘT DỮ LIỆU ĐA THIẾT BỊ',
        message: `${conflictedNames.length} ca (${conflictedNames.slice(0, 3).join(', ')}${conflictedNames.length > 3 ? '...' : ''}) đã được thiết bị khác sửa mới hơn trong lúc máy này offline. Đã dùng bản mới nhất từ Cloud; bản sửa offline được sao lưu trong máy (medward_sync_conflicts_v1).`,
        type: 'critical',
        icon: '⚠️',
        duration: 9000
      });
    }

    if (changeCount > 0) {
      this.patientList = dedupedList;
      this.saveLocalCache();
      this.updateDoctorFilterDropdown();
      this.render();
      if (showToast && window.showToast) {
        window.showToast({
          title: '🔄 ĐỒNG BỘ ĐA THIẾT BỊ',
          message: `Đã tự động cập nhật ${changeCount} thay đổi mới nhất từ thiết bị khác`,
          type: 'normal',
          icon: '📱'
        });
      }
    } else if (showToast && window.showToast) {
      window.showToast({
        title: '✓ ĐÃ ĐỒNG BỘ',
        message: 'Dữ liệu trên máy hoàn toàn khớp với Cloud và các thiết bị khác',
        type: 'normal',
        icon: '🟢'
      });
    }
  }

  flashPatientRow(patientId) {
    if (!patientId) return;
    setTimeout(() => {
      const row = document.querySelector(`tr[data-id="${patientId}"]`);
      const card = document.querySelector(`.mobile-patient-card[data-id="${patientId}"]`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.remove('row-realtime-flash');
        void row.offsetWidth;
        row.classList.add('row-realtime-flash');
        setTimeout(() => row.classList.remove('row-realtime-flash'), 3000);
      }
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.classList.remove('card-realtime-flash');
        void card.offsetWidth;
        card.classList.add('card-realtime-flash');
        setTimeout(() => card.classList.remove('card-realtime-flash'), 3000);
      }
    }, 100);
  }

  applyRealtimePayload(payload) {
    const eventType = payload.eventType || (payload.new?.is_deleted ? 'DELETE' : 'UPDATE');
    const newRecord = (payload.new && Object.keys(payload.new).length > 0) ? payload.new : null;
    const oldRecord = (payload.old && Object.keys(payload.old).length > 0) ? payload.old : null;
    const { doctor, isAll } = this.getEffectiveDoctor();

    if (eventType === 'DELETE' || newRecord?.is_deleted) {
      const targetId = oldRecord?.id || newRecord?.id;
      if (targetId) {
        if (window.supabaseService) {
          window.supabaseService.markDeletedTombstone(targetId);
          window.supabaseService.clearPendingSync(targetId);
        }
        const deletedPatient = this.patientList.find(p => p.id === targetId);
        if (!deletedPatient) return;
        const pName = deletedPatient?.ten || oldRecord?.ten || newRecord?.ten || 'Một người bệnh';
        const pRoom = deletedPatient?.phong_giuong || oldRecord?.phong_giuong || '';
        const prevLen = this.patientList.length;
        this.patientList = this.patientList.filter(p => p.id !== targetId);
        if (this.patientList.length !== prevLen) {
          this.saveLocalCache();
          this.updateDoctorFilterDropdown();
          this.render();
          if (window.showToast) {
            window.showToast({
              title: '🗑️ XUẤT VIỆN / XÓA (REALTIME)',
              message: `BS khác vừa cập nhật xuất viện hoặc xóa người bệnh ${pName}${pRoom ? ` (${pRoom})` : ''}`,
              type: 'normal',
              icon: '🗑️'
            });
          }
        }
      }
      return;
    }

    if (eventType === 'INSERT') {
      if (newRecord && newRecord.id) {
        const belongsToScope = isAll || (window.supabaseService?.matchesDoctorWorkspace
          ? window.supabaseService.matchesDoctorWorkspace(newRecord, doctor)
          : true);
        if (!belongsToScope) return;
        if (window.supabaseService?.getDeletedTombstoneIds?.().has(newRecord.id)) return;

        const exists = this.patientList.some(p => p.id === newRecord.id);
        if (!exists) {
          // Chống nhân đôi khi 2 thiết bị cùng chuyển ngày (trùng patient_uid nhưng khác UUID)
          const incUid = newRecord.patient_uid ? String(newRecord.patient_uid).toLowerCase() : null;
          const uidIdx = incUid
            ? this.patientList.findIndex(p => p?.patient_uid && String(p.patient_uid).toLowerCase() === incUid)
            : -1;
          if (uidIdx >= 0) {
            const curP = this.patientList[uidIdx];
            const curDirty = !!window.supabaseService?.getPendingSyncIds?.().has(curP.id);
            const curIsClone = !!curP._isRolloverClone;
            const incVer = Number(newRecord.version || 0);
            const curVer = Number(curP.version || 0);
            if (!curDirty || curIsClone || incVer > curVer) {
              window.supabaseService?.clearPendingSync?.(curP.id);
              const adopted = this.mergeCloudPatientWithLocalClinicalDates(curP, newRecord);
              delete adopted._isRolloverClone;
              this.patientList[uidIdx] = adopted;
            } else {
              curP.id = newRecord.id;
              delete curP._isRolloverClone;
            }
            this.saveLocalCache();
            this.updateDoctorFilterDropdown();
            this.render();
            return;
          }

          this.normalizePatientClsAndOrders(newRecord);
          this.patientList.push(newRecord);
          this.patientList.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
          this.saveLocalCache();
          this.updateDoctorFilterDropdown();
          this.render();
          const pName = newRecord.ten || 'Người bệnh mới';
          const pRoom = newRecord.phong_giuong ? ` (${newRecord.phong_giuong})` : '';
          const docBy = newRecord.doctor_name || newRecord.handover_by || '';
          if (window.showToast) {
            window.showToast({
              title: '➕ TIẾP NHẬN MỚI (REALTIME)',
              message: `Tiếp nhận người bệnh mới từ BS khác: ${pName}${pRoom}${docBy ? ` · BS: ${docBy}` : ''}`,
              type: 'handover',
              icon: '➕',
              patientId: newRecord.id,
              actionText: 'Xem ca này ➔'
            });
          }
          this.flashPatientRow(newRecord.id);
        }
      }
      return;
    }

    if (eventType === 'UPDATE') {
      if (newRecord && newRecord.id) {
        const belongsToScope = isAll || (window.supabaseService?.matchesDoctorWorkspace
          ? window.supabaseService.matchesDoctorWorkspace(newRecord, doctor)
          : true);
        let idx = this.patientList.findIndex(p => p.id === newRecord.id);
        if (idx === -1 && newRecord.patient_uid) {
          const incUid = String(newRecord.patient_uid).toLowerCase();
          idx = this.patientList.findIndex(p => p?.patient_uid && String(p.patient_uid).toLowerCase() === incUid);
          if (idx >= 0 && this.patientList[idx].id !== newRecord.id) {
            window.supabaseService?.clearPendingSync?.(this.patientList[idx].id);
          }
        }

        // Nếu ca này trước đó có trong workspace nhưng vừa được chuyển sang bác sĩ khác
        if (idx >= 0 && !belongsToScope) {
          this.patientList.splice(idx, 1);
          this.saveLocalCache();
          this.updateDoctorFilterDropdown();
          this.render();
          return;
        }

        // Nếu ca này mới được chuyển từ bác sĩ khác sang workspace hiện tại (hoặc vừa rollover sang hôm nay)
        if (idx === -1 && belongsToScope && !window.supabaseService?.getDeletedTombstoneIds?.().has(newRecord.id)) {
          this.normalizePatientClsAndOrders(newRecord);
          this.patientList.push(newRecord);
          this.patientList.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
          this.saveLocalCache();
          this.updateDoctorFilterDropdown();
          this.render();
          this.flashPatientRow(newRecord.id);
          return;
        }

        if (idx >= 0) {
          const oldP = this.patientList[idx];
          const incVer = Number(newRecord.version || 0);
          const oldVer = Number(oldP.version || 0);
          const incTime = new Date(newRecord.updated_at || newRecord.client_updated_at || 0).getTime();
          const oldTime = new Date(oldP.updated_at || oldP.client_updated_at || 0).getTime();
          const isLocallyDirty = !!window.supabaseService?.getPendingSyncIds?.().has(newRecord.id);

          if ((isLocallyDirty && !(incVer > oldVer && incTime > oldTime)) ||
              (incVer < oldVer) ||
              (incVer === oldVer && incTime > 0 && oldTime > 0 && incTime < oldTime)) {
            return;
          }

          if (isLocallyDirty) {
            this.backupConflictedLocalPatient(oldP, newRecord);
            window.supabaseService?.clearPendingSync?.(newRecord.id);
            if (window.showToast) {
              window.showToast({
                title: '⚠️ XUNG ĐỘT REALTIME',
                message: `Ca ${newRecord.ten || oldP.ten || 'người bệnh'} đã được thiết bị khác cập nhật mới hơn. Đã nhận bản Cloud và sao lưu bản sửa tạm vào máy (medward_sync_conflicts_v1).`,
                type: 'critical',
                icon: '⚠️',
                duration: 8000
              });
            }
          }

          this.patientList[idx] = this.mergeCloudPatientWithLocalClinicalDates(this.patientList[idx], newRecord);
          this.saveLocalCache();
          this.render();

          // Cập nhật ngay Dashboard bàn giao nếu bác sĩ đang mở xem
          const hoController = window.handoverController;
          if (hoController && (typeof hoController.renderHandoverDashboard === 'function' || typeof hoController.renderDashboard === 'function')) {
            const hoModal = document.getElementById('handoverDashboardModal');
            if (hoModal && hoModal.classList.contains('active')) {
              if (typeof hoController.renderHandoverDashboard === 'function') {
                hoController.renderHandoverDashboard();
              } else {
                hoController.renderDashboard();
              }
            }
          }

          const pName = newRecord.ten || oldP.ten || 'Người bệnh';
          const pRoom = newRecord.phong_giuong || oldP.phong_giuong || '';
          const roomStr = pRoom ? ` (${pRoom})` : '';

          // Phân tích nội dung thay đổi để thông báo rõ ràng cho bác sĩ trực
          const statusChanged = oldP.handover_status !== newRecord.handover_status;
          const issuesChanged = (oldP.handover_issues || '').trim() !== (newRecord.handover_issues || '').trim();
          const ordersChanged = (oldP.y_lenh || '').trim() !== (newRecord.y_lenh || '').trim() || (oldP.them_thuoc || '').trim() !== (newRecord.them_thuoc || '').trim();
          const labsChanged = (oldP.cls_can_lam || '').trim() !== (newRecord.cls_can_lam || '').trim() || (oldP.cls_hien_co || '').trim() !== (newRecord.cls_hien_co || '').trim();

          if (statusChanged || issuesChanged) {
            const isCritical = newRecord.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL;
            const isPending = newRecord.handover_status === CONFIG.HANDOVER_STATUS.PENDING;
            const statusCfg = CONFIG.STATUS_CONFIG[newRecord.handover_status] || {};
            const statusText = statusCfg.label || newRecord.handover_status;
            const statusIcon = isCritical ? '🚨' : (isPending ? '⏳' : (statusCfg.icon || '🔄'));
            const docBy = newRecord.handover_by || newRecord.doctor_name || 'BS khác';
            const issueDetail = (newRecord.handover_issues || '').trim() ? ` • Vấn đề: ${newRecord.handover_issues.trim()}` : '';

            if (window.showToast) {
              window.showToast({
                title: isCritical ? '🚨 BÁO ĐỘNG ĐỎ TRỰC LÂM SÀNG' : '🔄 BÀN GIAO TRỰC (REALTIME)',
                message: `${docBy} cập nhật BÀN GIAO ${pName}${roomStr} ➔ [${statusText}]${issueDetail}`,
                type: isCritical ? 'critical' : 'handover',
                icon: statusIcon,
                patientId: newRecord.id,
                actionText: 'Xem ca này ➔',
                duration: isCritical ? 7500 : 5500
              });
            }
            this.flashPatientRow(newRecord.id);
          } else if (ordersChanged) {
            if (window.showToast) {
              window.showToast({
                title: '💊 Y LỆNH ĐIỀU TRỊ (REALTIME)',
                message: `Y lệnh điều trị của ${pName}${roomStr} vừa được cập nhật từ thiết bị khác`,
                type: 'order',
                icon: '💊',
                patientId: newRecord.id,
                actionText: 'Xem ca này ➔'
              });
            }
            this.flashPatientRow(newRecord.id);
          } else if (labsChanged) {
            if (window.showToast) {
              window.showToast({
                title: '⚡ CHỈ ĐỊNH CLS (REALTIME)',
                message: `Chỉ định CLS / Kết quả của ${pName}${roomStr} vừa được cập nhật từ thiết bị khác`,
                type: 'lab',
                icon: '⚡',
                patientId: newRecord.id,
                actionText: 'Xem ca này ➔'
              });
            }
            this.flashPatientRow(newRecord.id);
          } else {
            if (window.showToast) {
              window.showToast({
                title: '🔄 ĐỒNG BỘ REALTIME',
                message: `Thông tin ${pName}${roomStr} đã đồng bộ từ thiết bị khác`,
                type: 'normal',
                icon: '🔄',
                patientId: newRecord.id,
                actionText: 'Xem ca này ➔'
              });
            }
            this.flashPatientRow(newRecord.id);
          }
        }
      }
    }
  }

  // ==============================================================================
  // HỆ THỐNG KHÔNG GIAN BIỆT LẬP TỪNG TÀI KHOẢN (DUY NHẤT DANH SÁCH NGÀY HÔM NAY)
  // ==============================================================================
  getDoctorSpaceKey(docId, dateStr = null) {
    const base = (CONFIG.STORAGE_KEYS.DOCTOR_SPACE_PREFIX || 'medward_doc_space_') + (docId || 'doc_dongnh');
    if (!dateStr) return base;
    const cleanDate = String(dateStr).trim();
    if (cleanDate === this.getTodayDMY() || cleanDate === this.getTodayIso()) {
      return base;
    }
    const safeDate = cleanDate.replace(/[\/\-\.]/g, '_');
    return `${base}_${safeDate}`;
  }

  getLastActiveDateKey(docId = null) {
    let resolvedId = docId;
    if (!resolvedId) {
      const eff = this.getEffectiveDoctor();
      resolvedId = eff.isAll ? 'all' : (eff.doctor?.id || 'doc_dongnh');
    }
    return `medward_last_active_date_${resolvedId}`;
  }

  getLastActiveDate(docId = null) {
    const perDoc = localStorage.getItem(this.getLastActiveDateKey(docId));
    if (perDoc) return perDoc;
    return localStorage.getItem('medward_last_active_date');
  }

  setLastActiveDate(isoDate, docId = null) {
    if (!isoDate) return;
    localStorage.setItem(this.getLastActiveDateKey(docId), isoDate);
    localStorage.setItem('medward_last_active_date', isoDate);
  }

  getEffectiveDoctor() {
    const activeDoc = window.authController?.getActiveDoctor?.() || CONFIG.DEFAULT_DEMO_DOCTOR;
    const isAdmin = window.authController?.isDongAdmin?.(activeDoc);

    if (!isAdmin || !this.activeWorkspaceDoctorId || this.activeWorkspaceDoctorId === 'my_space') {
      return { doctor: activeDoc, isAll: false, isAdmin: !!isAdmin };
    }

    if (this.activeWorkspaceDoctorId === 'all') {
      return { doctor: activeDoc, isAll: true, isAdmin: true };
    }

    const allDocs = window.authController?.getKnownDoctors?.() || [CONFIG.DEFAULT_DEMO_DOCTOR];
    const targetDoc = allDocs.find(d => d.id === this.activeWorkspaceDoctorId || d.username === this.activeWorkspaceDoctorId) || activeDoc;
    return { doctor: targetDoc, isAll: false, isAdmin: true };
  }

  loadDoctorPatients(docId, dateStr = null) {
    const reqIso = dateStr && window.supabaseService?.formatDateToISO
      ? window.supabaseService.formatDateToISO(dateStr)
      : (dateStr || null);
    const todayIso = this.getTodayIso();
    const isHistorical = !!(reqIso && reqIso !== todayIso);

    const key = isHistorical ? this.getDoctorSpaceKey(docId, dateStr) : this.getDoctorSpaceKey(docId);
    let local = localStorage.getItem(key);

    // Nếu xem ngày lịch sử: chỉ đọc đúng cache của ngày đó, KHÔNG trộn danh sách ngày hôm nay hay dữ liệu mẫu
    if (isHistorical) {
      if (local !== null) {
        try {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed)) return parsed;
        } catch (e) {
          return [];
        }
      }
      return [];
    }

    // Migration bảo toàn dữ liệu: Nếu chưa có trong key mới, tìm từ các key cũ có đuôi ngày
    if (local === null) {
      const prefix = (CONFIG.STORAGE_KEYS.DOCTOR_SPACE_PREFIX || 'medward_doc_space_') + docId + '_';
      let foundLegacy = null;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) {
          foundLegacy = localStorage.getItem(k);
          if (foundLegacy && foundLegacy !== '[]') break;
        }
      }
      if (foundLegacy) {
        local = foundLegacy;
        localStorage.setItem(key, local);
      }
    }

    if (local !== null) {
      try {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {
        return [];
      }
    }

    // Nếu là BS. Đông và chưa khởi tạo partition riêng
    if (docId === 'doc_dongnh' || (window.authController && window.authController.isDongAdmin({ id: docId }))) {
      const oldCache = localStorage.getItem(CONFIG.STORAGE_KEYS.PATIENT_DATA);
      if (oldCache) {
        try {
          const parsed = JSON.parse(oldCache);
          if (Array.isArray(parsed) && parsed.length > 0) {
            localStorage.setItem(key, JSON.stringify(parsed));
            return parsed;
          }
        } catch (e) {}
      }
      const samples = CONFIG.SAMPLE_PATIENTS ? JSON.parse(JSON.stringify(CONFIG.SAMPLE_PATIENTS)) : [];
      localStorage.setItem(key, JSON.stringify(samples));
      return samples;
    }

    return [];
  }

  async reloadFromSource(showNotice = true, targetDate = null) {
    const reqDate = targetDate || this.getCurrentDateString();
    this.currentDate = reqDate;
    const { doctor, isAll, isAdmin } = this.getEffectiveDoctor();
    let data = null;
    let loadedFromCloud = false;

    if (isAll) {
      // Chế độ Quản trị viên xem toàn bộ khoa: Ưu tiên đồng bộ trực tiếp từ Cloud nếu online
      if (window.supabaseService && window.supabaseService.isCloudEnabled) {
        try {
          const cloudAll = await window.supabaseService.fetchPatients(null, reqDate);
          if (cloudAll && Array.isArray(cloudAll)) {
            loadedFromCloud = true;
            const deletedTombstones = window.supabaseService.getDeletedTombstoneIds();
            const pendingSyncIds = window.supabaseService.getPendingSyncIds();
            data = cloudAll.filter(p => !p.is_deleted && !deletedTombstones.has(p.id));

            // Bảo toàn các thay đổi offline chưa đẩy lên Cloud khi xem Toàn Khoa (chỉ ghép đúng ngày đang xem, đối soát cả patient_uid)
            const reqIsoAll = window.supabaseService ? window.supabaseService.formatDateToISO(reqDate) : reqDate;
            const isTodayAll = reqIsoAll === this.getTodayIso();
            const cloudAllDeletedState = window.supabaseService?.getLastFetchDeletedState?.(reqIsoAll, null);
            if (pendingSyncIds.size > 0) {
              const allDocs = window.authController?.getKnownDoctors?.() || [CONFIG.DEFAULT_DEMO_DOCTOR];
              const dataMap = new Map(data.map(p => [p.id, p]));
              const dataByUid = new Map();
              data.forEach(p => {
                if (p?.patient_uid) dataByUid.set(String(p.patient_uid).toLowerCase(), p);
              });
              for (const d of allDocs) {
                let localRaw = [];
                try {
                  const rawStr = localStorage.getItem(isTodayAll ? this.getDoctorSpaceKey(d.id) : this.getDoctorSpaceKey(d.id, reqDate));
                  if (rawStr) localRaw = JSON.parse(rawStr) || [];
                } catch (e) { }
                for (const localP of localRaw) {
                  if (!localP?.id || localP.is_deleted || deletedTombstones.has(localP.id)) continue;
                  if (!pendingSyncIds.has(localP.id)) continue;
                  const lpDateIso = localP.report_date && window.supabaseService?.formatDateToISO
                    ? window.supabaseService.formatDateToISO(localP.report_date)
                    : null;
                  if (lpDateIso && lpDateIso !== reqIsoAll) continue;
                  const uidKey = localP.patient_uid ? String(localP.patient_uid).toLowerCase() : null;
                  if (uidKey && cloudAllDeletedState?.deletedUids?.has(uidKey)) {
                    window.supabaseService.clearPendingSync(localP.id);
                    continue;
                  }
                  const cloudP = dataMap.get(localP.id) || (uidKey ? dataByUid.get(uidKey) : null);
                  if (!cloudP) {
                    delete localP._isRolloverClone;
                    data.push(localP);
                    dataMap.set(localP.id, localP);
                    if (uidKey) dataByUid.set(uidKey, localP);
                    window.supabaseService.savePatient(localP, reqDate).catch(() => { });
                  } else {
                    const sameId = (cloudP.id === localP.id);
                    const cloudVer = Number(cloudP.version || 0);
                    const localVer = Number(localP.version || 0);
                    const localTime = new Date(localP.updated_at || localP.client_updated_at || 0).getTime();
                    const cloudTime = new Date(cloudP.updated_at || cloudP.client_updated_at || 0).getTime();
                    const localWins = (!localP._isRolloverClone) && (
                      sameId ? (localTime >= cloudTime && localVer >= cloudVer) : (localVer >= cloudVer && localTime > cloudTime)
                    );
                    if (localWins) {
                      if (!sameId) {
                        window.supabaseService.clearPendingSync(localP.id);
                        localP.id = cloudP.id;
                      }
                      delete localP._isRolloverClone;
                      const idx = data.findIndex(x => x.id === cloudP.id);
                      if (idx >= 0) data[idx] = localP;
                      dataMap.set(cloudP.id, localP);
                      if (uidKey) dataByUid.set(uidKey, localP);
                      window.supabaseService.savePatient(localP, reqDate).catch(() => { });
                    } else {
                      window.supabaseService.clearPendingSync(localP.id);
                    }
                  }
                }
              }
            }
            if (isTodayAll) {
              this.setLastActiveDate(reqIsoAll, 'all');
            }
          }
        } catch (err) {
          console.warn('Lưu ý kết nối Cloud (Toàn Khoa):', err);
        }
      }

      if (data === null) {
        const allDocs = window.authController?.getKnownDoctors?.() || [CONFIG.DEFAULT_DEMO_DOCTOR];
        const aggregated = [];
        const seenIds = new Set();
        allDocs.forEach(d => {
          const docPts = this.loadDoctorPatients(d.id, reqDate);
          docPts.forEach(p => {
            if (!seenIds.has(p.id)) {
              seenIds.add(p.id);
              aggregated.push({
                ...p,
                doctor_name: p.doctor_name || d.full_name,
                doctor_id: p.doctor_id || d.id
              });
            }
          });
        });
        data = aggregated;
      }
    } else {
      // Chế độ Không gian riêng của từng Bác sĩ
      if (window.supabaseService && window.supabaseService.isCloudEnabled) {
        try {
          const cloudData = await window.supabaseService.fetchPatients(doctor, reqDate);
          if (cloudData && Array.isArray(cloudData)) {
            loadedFromCloud = true;
            const pendingSyncIds = window.supabaseService.getPendingSyncIds();
            const deletedTombstones = window.supabaseService.getDeletedTombstoneIds();

            let matched = cloudData.filter(p => {
              if (p.is_deleted || deletedTombstones.has(p.id)) return false;
              return window.supabaseService.matchesDoctorWorkspace
                ? window.supabaseService.matchesDoctorWorkspace(p, doctor)
                : true;
            });

            const reqIsoDoc = window.supabaseService ? window.supabaseService.formatDateToISO(reqDate) : reqDate;
            const isTodayDoc = reqIsoDoc === this.getTodayIso();
            const cloudDeletedState = window.supabaseService?.getLastFetchDeletedState?.(reqIsoDoc, doctor);

            // Bảo toàn các thay đổi / ca bệnh tạo offline chưa đẩy được lên Cloud (đối soát cả id và patient_uid)
            if (pendingSyncIds.size > 0) {
              let localRaw = [];
              try {
                const rawStr = localStorage.getItem(isTodayDoc ? this.getDoctorSpaceKey(doctor.id) : this.getDoctorSpaceKey(doctor.id, reqDate));
                if (rawStr) localRaw = JSON.parse(rawStr) || [];
              } catch (e) { }

              const matchedMap = new Map(matched.map(p => [p.id, p]));
              const matchedByUid = new Map();
              matched.forEach(p => {
                if (p?.patient_uid) matchedByUid.set(String(p.patient_uid).toLowerCase(), p);
              });

              localRaw.forEach(localP => {
                if (!localP?.id || localP.is_deleted || deletedTombstones.has(localP.id)) return;
                if (!pendingSyncIds.has(localP.id)) return;
                const lpDateIso = localP.report_date && window.supabaseService?.formatDateToISO
                  ? window.supabaseService.formatDateToISO(localP.report_date)
                  : null;
                if (lpDateIso && lpDateIso !== reqIsoDoc) return;

                const uidKey = localP.patient_uid ? String(localP.patient_uid).toLowerCase() : null;
                if (uidKey && cloudDeletedState?.deletedUids?.has(uidKey)) {
                  window.supabaseService.clearPendingSync(localP.id);
                  return;
                }

                const cloudP = matchedMap.get(localP.id) || (uidKey ? matchedByUid.get(uidKey) : null);
                if (!cloudP) {
                  delete localP._isRolloverClone;
                  matched.push(localP);
                  matchedMap.set(localP.id, localP);
                  if (uidKey) matchedByUid.set(uidKey, localP);
                  window.supabaseService.savePatient(localP, reqDate).catch(() => { });
                } else {
                  const sameId = (cloudP.id === localP.id);
                  const cloudVer = Number(cloudP.version || 0);
                  const localVer = Number(localP.version || 0);
                  const localTime = new Date(localP.updated_at || localP.client_updated_at || 0).getTime();
                  const cloudTime = new Date(cloudP.updated_at || cloudP.client_updated_at || 0).getTime();
                  const localWins = (!localP._isRolloverClone) && (
                    sameId ? (localTime >= cloudTime && localVer >= cloudVer) : (localVer >= cloudVer && localTime > cloudTime)
                  );
                  if (localWins) {
                    if (!sameId) {
                      window.supabaseService.clearPendingSync(localP.id);
                      localP.id = cloudP.id;
                    }
                    delete localP._isRolloverClone;
                    const idx = matched.findIndex(x => x.id === cloudP.id);
                    if (idx >= 0) matched[idx] = localP;
                    matchedMap.set(cloudP.id, localP);
                    if (uidKey) matchedByUid.set(uidKey, localP);
                    window.supabaseService.savePatient(localP, reqDate).catch(() => { });
                  } else {
                    window.supabaseService.clearPendingSync(localP.id);
                  }
                }
              });
            }

            const reqIso = reqIsoDoc;
            const todayIso = this.getTodayIso();
            const isToday = (reqIso === todayIso);
            const clearedKey = window.supabaseService ? window.supabaseService._getClearedDateKey(doctor, false) : null;
            if (cloudDeletedState?.deletedIds?.size > 0 && window.supabaseService?.markDeletedTombstone) {
              cloudDeletedState.deletedIds.forEach(did => window.supabaseService.markDeletedTombstone(did));
            }
            const isIntentionalCleared = (clearedKey && (localStorage.getItem(clearedKey) === reqIso)) ||
                                         (localStorage.getItem('medward_cleared_date_all') === reqIso);

            if (matched.length === 0 && isToday && !isIntentionalCleared) {
              let localFallback = [];
              try {
                const rawStr = localStorage.getItem(this.getDoctorSpaceKey(doctor.id));
                if (rawStr) localFallback = JSON.parse(rawStr) || [];
              } catch (e) { }

              const latestTombstones = window.supabaseService ? window.supabaseService.getDeletedTombstoneIds() : deletedTombstones;
              const pendingDeleteIds = window.supabaseService ? window.supabaseService.getPendingDeleteIds() : new Set();
              const cloudHasDeletedToday = !!cloudDeletedState?.hasDeleted;
              const cloudDeletedUids = cloudDeletedState?.deletedUids || new Set();
              const excludedHistUids = cloudDeletedState?.excludedHistoricalUids || new Set();

              localFallback = localFallback.filter(localP => {
                if (!localP || !localP.id || localP.is_deleted) return false;
                if (localP.is_discharged === true || localP.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED) return false;
                if (latestTombstones.has(localP.id) || pendingDeleteIds.has(localP.id)) return false;
                if (cloudDeletedState?.deletedIds?.has(localP.id)) return false;
                const uidKey = localP.patient_uid ? String(localP.patient_uid).toLowerCase() : null;
                const idKey = String(localP.id).toLowerCase();
                if ((uidKey && cloudDeletedUids.has(uidKey)) || cloudDeletedUids.has(idKey)) return false;
                // Nếu Cloud lịch sử đã ghi nhận ca này đã ra viện / đã xóa / đã chuyển sang BS khác -> không hồi sinh từ localStorage cũ
                const isExcludedOnCloud = (uidKey && excludedHistUids.has(uidKey)) || excludedHistUids.has(idKey);
                if (isExcludedOnCloud && (!pendingSyncIds.has(localP.id) || localP._isRolloverClone)) return false;
                // Nếu trên Cloud hôm nay đã từng có dữ liệu và đã bị xóa sạch ở thiết bị khác,
                // chỉ giữ lại những ca tạo/sửa offline trên máy này (pendingSyncIds)
                if (cloudHasDeletedToday && !pendingSyncIds.has(localP.id)) return false;
                return true;
              });

              if (localFallback.length > 0) {
                // Nếu cache cục bộ vô tình chứa nhiều mốc ngày cũ khác nhau, chỉ lấy ngày gần nhất
                // (vẫn giữ nguyên các ca đã mang ngày hôm nay hoặc đang chờ đồng bộ offline)
                let newestLocalOldDate = null;
                localFallback.forEach(localP => {
                  const lpIso = localP.report_date && window.supabaseService?.formatDateToISO
                    ? window.supabaseService.formatDateToISO(localP.report_date)
                    : null;
                  if (lpIso && lpIso < todayIso && (!newestLocalOldDate || lpIso > newestLocalOldDate)) {
                    newestLocalOldDate = lpIso;
                  }
                });
                if (newestLocalOldDate) {
                  localFallback = localFallback.filter(localP => {
                    if (pendingSyncIds.has(localP.id)) return true;
                    const lpIso = localP.report_date && window.supabaseService?.formatDateToISO
                      ? window.supabaseService.formatDateToISO(localP.report_date)
                      : null;
                    if (!lpIso || lpIso >= todayIso) return true;
                    return lpIso === newestLocalOldDate;
                  });
                }

                const useDateSnapshot = !!window.supabaseService?.supportsPatientUidCol;
                const nowIsoFb = new Date().toISOString();
                const rolledFallback = localFallback.map(localP => {
                  const lpDateIso = localP.report_date && window.supabaseService?.formatDateToISO
                    ? window.supabaseService.formatDateToISO(localP.report_date)
                    : localP.report_date;
                  const needsRollover = lpDateIso && lpDateIso !== todayIso;
                  if (!needsRollover) {
                    return { ...localP, report_date: todayIso };
                  }
                  return {
                    ...localP,
                    id: useDateSnapshot ? (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID()) : localP.id,
                    patient_uid: localP.patient_uid || localP.id,
                    report_date: todayIso,
                    version: useDateSnapshot ? 1 : (localP.version || 1),
                    created_at: useDateSnapshot ? nowIsoFb : (localP.created_at || nowIsoFb),
                    updated_at: nowIsoFb,
                    _isRolloverClone: true
                  };
                });
                console.log(`🛡️ [Bảo toàn dữ liệu] Chuyển ${rolledFallback.length} ca bệnh đang điều trị từ local cache sang ngày mới ${todayIso}.`);
                matched = rolledFallback;
                if (window.supabaseService) {
                  const fbSyncRes = await window.supabaseService.syncBatchPatients(matched, todayIso, { isFullReplace: false, doctor, isAll: false }).catch(() => null);
                  if (fbSyncRes && !fbSyncRes.offlineSaved && !fbSyncRes.error) {
                    matched.forEach(item => { delete item._isRolloverClone; });
                  }
                }
              }
            }

            data = matched;
            if (isToday) {
              localStorage.setItem(this.getDoctorSpaceKey(doctor.id), JSON.stringify(matched));
              this.setLastActiveDate(todayIso, doctor.id);
            } else {
              localStorage.setItem(this.getDoctorSpaceKey(doctor.id, reqDate), JSON.stringify(matched));
            }
          }
        } catch (err) {
          console.warn('Lưu ý kết nối Cloud:', err);
        }
      }

      if (data === null) {
        data = this.loadDoctorPatients(doctor.id, reqDate);
      }
    }

    this.patientList = data || [];

    // Tự động chuẩn hóa phòng/giường và bảo toàn Bác sĩ điều trị phụ trách
    let cleaned = false;
    const nowIso = new Date().toISOString();
    this.patientList.forEach(p => {
      if (p.phong_giuong) {
        const compact = this.cleanRoomBedString(p.phong_giuong);
        if (compact !== p.phong_giuong) {
          p.phong_giuong = compact;
          cleaned = true;
        }
      }

      // Bảo toàn thông tin Bác sĩ phụ trách người bệnh
      if (!p.doctor_name) {
        p.doctor_name = doctor.full_name || 'BS. Nguyễn Hữu Đông';
        cleaned = true;
      }
      if (!p.doctor_id) {
        p.doctor_id = doctor.id || 'doc_dongnh';
        cleaned = true;
      }
      if (!p.handover_by) {
        p.handover_by = p.doctor_name;
      }

      // Dọn sạch cột Y lệnh nếu bị dính tên Bác sĩ điều trị
      if (p.y_lenh) {
        const ylLower = p.y_lenh.trim().toLowerCase();
        const isDocName = ylLower.startsWith('bs.') || 
                          ylLower.startsWith('bs ') || 
                          ylLower.startsWith('bác sĩ') || 
                          ylLower.startsWith('bác sỹ') || 
                          ylLower === (p.doctor_name || '').trim().toLowerCase() ||
                          ylLower === (p.handover_by || '').trim().toLowerCase();
        if (isDocName) {
          p.y_lenh = '';
          cleaned = true;
        }
      }

      // Dọn sạch nếu Chẩn đoán bị dính Mã NB trước đây
      if (p.chan_doan && /^\[Mã\s*(?:NB|BN|BA|hồ\s*sơ):\s*[^\]]+\]$/i.test(p.chan_doan.trim())) {
        p.chan_doan = '';
        cleaned = true;
      }
      if (!p.created_at || p.created_at === 'null') {
        p.created_at = nowIso;
      }
      if (!p.updated_at || p.updated_at === 'null') {
        p.updated_at = nowIso;
      }
      this.normalizePatientClsAndOrders(p);
    });

    const todayIsoCheck = this.getTodayIso();
    const hasUnrolledLegacyRow = this.patientList.some(p => {
      const pIso = p?.report_date && window.supabaseService?.formatDateToISO
        ? window.supabaseService.formatDateToISO(p.report_date)
        : p?.report_date;
      return !pIso || pIso !== todayIsoCheck;
    });

    if (cleaned) {
      // Nếu đang offline và danh sách vẫn mang ngày cũ, KHÔNG ghi đè medward_last_active_date để checkAndExecuteAutoRollover() còn chạy tiếp
      this.saveLocalCache({ updateLastActiveDate: loadedFromCloud || !hasUnrolledLegacyRow });
      if (window.supabaseService && loadedFromCloud) {
        window.supabaseService.syncBatchPatients(this.patientList, reqDate, { isFullReplace: false, doctor, isAll }).catch(err => {
          console.warn('Lỗi đồng bộ chuẩn hóa dữ liệu lên Cloud:', err);
        });
      }
    } else if (isAll && this.patientList.length > 0) {
      this.saveLocalCache({ updateLastActiveDate: loadedFromCloud || !hasUnrolledLegacyRow });
    }

    this.updateDoctorFilterDropdown();
    this.render();
    this.updateStorageHudUI();

    if (showNotice && window.updateSaveStatus) {
      const spaceLabel = isAll ? 'Toàn Khoa' : doctor.full_name;
      window.updateSaveStatus(`✓ Đã vào Không gian: ${spaceLabel} (${this.patientList.length} NB)`);
    }

    return { fromCloud: loadedFromCloud, count: this.patientList.length };
  }

  // ==============================================================================
  // CHUẨN HÓA CẬN LÂM SÀNG (HIỆN CÓ / CẦN LÀM) VÀ Y LỆNH (THÊM THUỐC)
  // ==============================================================================
  normalizePatientClsAndOrders(p) {
    if (!p) return;

    // Đảm bảo các thuộc tính chuỗi luôn tồn tại
    if (typeof p.trieu_chung !== 'string') p.trieu_chung = p.trieu_chung ? String(p.trieu_chung) : '';
    if (typeof p.kham_lam_sang !== 'string') p.kham_lam_sang = p.kham_lam_sang ? String(p.kham_lam_sang) : '';
    if (typeof p.cls_hien_co !== 'string') p.cls_hien_co = p.cls_hien_co ? String(p.cls_hien_co) : '';
    if (typeof p.cls_can_lam !== 'string') p.cls_can_lam = p.cls_can_lam ? String(p.cls_can_lam) : '';
    if (typeof p.cls !== 'string') p.cls = p.cls ? String(p.cls) : '';
    if (typeof p.y_lenh !== 'string') p.y_lenh = p.y_lenh ? String(p.y_lenh) : '';
    if (typeof p.them_thuoc !== 'string') p.them_thuoc = p.them_thuoc ? String(p.them_thuoc) : '';

    // Nếu chưa phân tách cls_hien_co và cls_can_lam nhưng có cột cls tổng hợp
    if (!p.cls_hien_co && !p.cls_can_lam && p.cls) {
      const clsText = p.cls;
      if (clsText.includes('[Hiện có]:') || clsText.includes('[Cần làm]:')) {
        const hcMatch = clsText.match(/\[Hiện có\]:\s*([\s\S]*?)(?=\n\[Cần làm\]:|$)/i);
        const clMatch = clsText.match(/\[Cần làm\]:\s*([\s\S]*?)$/i);
        p.cls_hien_co = hcMatch ? hcMatch[1].trim() : '';
        p.cls_can_lam = clMatch ? clMatch[1].trim() : '';
      } else if (clsText.includes('⚡ Cần làm:')) {
        const parts = clsText.split(/⚡ Cần làm:/i);
        p.cls_hien_co = parts[0].trim();
        p.cls_can_lam = parts[1] ? parts[1].trim() : '';
      } else {
        p.cls_hien_co = clsText.trim();
        p.cls_can_lam = '';
      }
    }

    // Đồng bộ ngược lại cls từ cls_hien_co và cls_can_lam
    if (p.cls_hien_co || p.cls_can_lam) {
      const hc = (p.cls_hien_co || '').trim();
      const cl = (p.cls_can_lam || '').trim();
      if (hc && cl) {
        p.cls = `[Hiện có]: ${hc}\n[Cần làm]: ${cl}`;
      } else if (cl) {
        p.cls = `[Cần làm]: ${cl}`;
      } else {
        p.cls = hc;
      }
    }

    // Tách và dọn sạch [Thêm thuốc] ra khỏi y_lenh
    if (p.y_lenh) {
      if (p.y_lenh.includes('[Thêm thuốc]:')) {
        const parts = p.y_lenh.split(/\[Thêm thuốc\]:/i);
        p.y_lenh = parts[0].trim();
        if (!p.them_thuoc && parts[1]) {
          p.them_thuoc = parts[1].trim();
        }
      } else if (p.y_lenh.includes('💊 Thêm thuốc:')) {
        const parts = p.y_lenh.split(/💊 Thêm thuốc:/i);
        p.y_lenh = parts[0].trim();
        if (!p.them_thuoc && parts[1]) {
          p.them_thuoc = parts[1].trim();
        }
      }
    }

    // Xử lý y_lenh nếu lỡ dính tên bác sĩ
    if (p.y_lenh) {
      const ylLower = p.y_lenh.trim().toLowerCase();
      const isDocName = ylLower.startsWith('bs.') || 
                        ylLower.startsWith('bs ') || 
                        ylLower.startsWith('bác sĩ') || 
                        ylLower.startsWith('bác sỹ') || 
                        ylLower === (p.doctor_name || '').trim().toLowerCase() ||
                        ylLower === (p.handover_by || '').trim().toLowerCase();
      if (isDocName) {
        p.y_lenh = '';
      }
    }

    // Dọn sạch nếu Chẩn đoán bị dính Mã NB trước đây
    if (p.chan_doan && /^\[Mã\s*(?:NB|BN|BA|hồ\s*sơ):\s*[^\]]+\]$/i.test(p.chan_doan.trim())) {
      p.chan_doan = '';
    }

    // Chuẩn hóa ngày nhập viện, ngày khởi phát SXH Dengue & ngày bắt đầu kháng sinh
    this.normalizeClinicalDatesOnPatient(p);
  }

  // ==============================================================================
  // QUẢN LÝ NGÀY LÂM SÀNG TỰ ĐỘNG NHẢY NGÀY:
  // 1) Ngày nhập viện  2) Ngày bệnh SXH Dengue  3) Ngày sử dụng Kháng sinh
  // ==============================================================================

  parseClinicalDateToIso(raw) {
    if (raw === null || raw === undefined || raw === '') return '';
    if (raw instanceof Date) {
      if (isNaN(raw.getTime())) return '';
      const y = raw.getFullYear();
      const m = String(raw.getMonth() + 1).padStart(2, '0');
      const d = String(raw.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 75000) {
      // Excel serial date (epoch 1899-12-30)
      const utcMs = Math.round((raw - 25569) * 86400 * 1000);
      const dt = new Date(utcMs);
      if (!isNaN(dt.getTime())) {
        const y = dt.getUTCFullYear();
        const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const d = String(dt.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    const str = String(raw).trim();
    if (!str) return '';

    // ISO YYYY-MM-DD (có thể kèm thời gian phía sau)
    const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (isoMatch) {
      const y = parseInt(isoMatch[1], 10);
      const m = parseInt(isoMatch[2], 10);
      const d = parseInt(isoMatch[3], 10);
      if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }

    // VN DD/MM/YYYY hoặc DD-MM-YYYY hoặc DD.MM.YYYY (có thể có giờ trước/sau như "14/12/2026 08:30")
    const dmyMatch = str.match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/);
    if (dmyMatch) {
      const d = parseInt(dmyMatch[1], 10);
      const m = parseInt(dmyMatch[2], 10);
      let y = parseInt(dmyMatch[3], 10);
      if (y < 100) y += 2000;
      if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }

    // Dạng gọn DD/MM (tự lấy năm hiện tại)
    const dmMatch = str.match(/^(\d{1,2})[/.\-](\d{1,2})$/);
    if (dmMatch) {
      const d = parseInt(dmMatch[1], 10);
      const m = parseInt(dmMatch[2], 10);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        const now = new Date();
        let y = now.getFullYear();
        const candidateUtc = Date.UTC(y, m - 1, d);
        const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        if (candidateUtc - todayUtc > 60 * 86400000) {
          y -= 1;
        }
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }

    return '';
  }

  formatClinicalIsoToDMY(iso, compact = false) {
    const clean = this.parseClinicalDateToIso(iso);
    if (!clean) return '';
    const [y, m, d] = clean.split('-');
    if (compact) {
      const curYear = String(new Date().getFullYear());
      return y === curYear ? `${d}/${m}` : `${d}/${m}/${y.slice(-2)}`;
    }
    return `${d}/${m}/${y}`;
  }

  shiftIsoDate(baseIso, deltaDays) {
    const clean = this.parseClinicalDateToIso(baseIso) || this.getTodayIso();
    const [y, m, d] = clean.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  calcCalendarDayNumber(startIso, refIso = null) {
    const startClean = this.parseClinicalDateToIso(startIso);
    if (!startClean) return null;
    const refClean = this.parseClinicalDateToIso(refIso) || this.getTodayIso();
    const [sy, sm, sd] = startClean.split('-').map(Number);
    const [ry, rm, rd] = refClean.split('-').map(Number);
    const startUtc = Date.UTC(sy, sm - 1, sd);
    const refUtc = Date.UTC(ry, rm - 1, rd);
    const diffDays = Math.floor((refUtc - startUtc) / 86400000);
    // Chuẩn lâm sàng VN: ngày khởi phát sốt / ngày bắt đầu KS / ngày nhập viện = Ngày 1 (N1)
    return diffDays + 1;
  }

  normalizeClinicalDatesOnPatient(p) {
    if (!p || typeof p !== 'object') return;
    const cd = (p.clinical_dates && typeof p.clinical_dates === 'object' && !Array.isArray(p.clinical_dates))
      ? p.clinical_dates
      : {};

    const ngayNhapVien = this.parseClinicalDateToIso(
      p.ngay_nhap_vien !== undefined ? p.ngay_nhap_vien : cd.ngay_nhap_vien
    );
    const dengueOnsetDate = this.parseClinicalDateToIso(
      p.dengue_onset_date !== undefined ? p.dengue_onset_date : cd.dengue_onset_date
    );
    const validSessions = new Set(['', 'sang', 'trua', 'chieu', 'toi']);
    const rawSession = String(
      p.dengue_onset_session !== undefined ? (p.dengue_onset_session || '') : (cd.dengue_onset_session || '')
    ).trim().toLowerCase();
    const dengueOnsetSession = validSessions.has(rawSession) ? rawSession : '';

    const rawAbx = Array.isArray(p.antibiotic_courses)
      ? p.antibiotic_courses
      : (Array.isArray(cd.antibiotic_courses) ? cd.antibiotic_courses : []);

    const antibioticCourses = [];
    const seenIds = new Set();
    rawAbx.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const startIso = this.parseClinicalDateToIso(item.start_date || item.startDate || item.date);
      if (!startIso) return;
      let id = String(item.id || `abx_${idx + 1}_${startIso}`).trim();
      if (seenIds.has(id)) id = `${id}_${idx}`;
      seenIds.add(id);
      antibioticCourses.push({
        id,
        name: String(item.name || '').trim(),
        start_date: startIso
      });
    });

    const rawVitals = (p.vitals && typeof p.vitals === 'object' && !Array.isArray(p.vitals))
      ? p.vitals
      : ((cd.vitals && typeof cd.vitals === 'object' && !Array.isArray(cd.vitals)) ? cd.vitals : null);
    const cleanVitals = this.sanitizeStructuredVitals(rawVitals);
    const explicitClearWeight = (p.can_nang === null);
    const canNang = explicitClearWeight
      ? null
      : this.parseWeightKg(
          p.can_nang !== undefined ? p.can_nang : (cd.can_nang !== undefined ? cd.can_nang : cleanVitals.weight)
        );
    if (canNang !== null) {
      cleanVitals.weight = canNang;
    } else if (explicitClearWeight && 'weight' in cleanVitals) {
      delete cleanVitals.weight;
    }
    const hisMaNb = String(cd.his_ma_nb || p.his_ma_nb || '').trim();

    p.ngay_nhap_vien = ngayNhapVien;
    p.can_nang = canNang;
    p.dengue_onset_date = dengueOnsetDate;
    p.dengue_onset_session = dengueOnsetSession;
    p.antibiotic_courses = antibioticCourses;
    p.vitals = cleanVitals;
    p.clinical_dates = {
      ngay_nhap_vien: ngayNhapVien,
      dengue_onset_date: dengueOnsetDate,
      dengue_onset_session: dengueOnsetSession,
      antibiotic_courses: antibioticCourses
    };
    if (hisMaNb) {
      p.clinical_dates.his_ma_nb = hisMaNb;
    }
    if (canNang !== null) {
      p.clinical_dates.can_nang = canNang;
    }
    if (cleanVitals && Object.keys(cleanVitals).length > 0) {
      p.clinical_dates.vitals = cleanVitals;
    }

    // Đồng bộ 2 chiều ngày bệnh SXH Dengue <-> text cột Chẩn đoán (tự nhảy N... qua 0h)
    if (window.DiagnosisEngine && p.chan_doan) {
      const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
      if (p.dengue_onset_date) {
        const expectedDay = this.calcCalendarDayNumber(p.dengue_onset_date, refIso);
        if (expectedDay >= 1) {
          const synced = window.DiagnosisEngine.syncDengueDayInText(p.chan_doan, expectedDay);
          if (synced.changed) {
            p.chan_doan = synced.text;
          }
        }
      } else {
        const inferred = window.DiagnosisEngine.extractDengueOnsetFromDiagnosis(p.chan_doan, refIso);
        if (inferred && inferred.onsetIso) {
          p.dengue_onset_date = inferred.onsetIso;
          p.dengue_onset_session = inferred.suggestedSession || '';
          p.clinical_dates.dengue_onset_date = inferred.onsetIso;
          p.clinical_dates.dengue_onset_session = p.dengue_onset_session;
        }
      }
    }
  }

  parseWeightKg(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(String(val).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < 2 || n > 300) return null;
    return Math.round(n * 10) / 10;
  }

  sanitizeStructuredVitals(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    const parseNum = (val, min, max, decimals = 0) => {
      if (val === null || val === undefined || val === '') return null;
      const n = Number(String(val).replace(',', '.'));
      if (!Number.isFinite(n) || n < min || n > max) return null;
      const factor = Math.pow(10, decimals);
      return Math.round(n * factor) / factor;
    };
    const hr = parseNum(raw.hr, 30, 240, 0);
    const sbp = parseNum(raw.sbp, 50, 260, 0);
    const dbp = parseNum(raw.dbp, 20, 200, 0);
    const rr = parseNum(raw.rr, 6, 60, 0);
    const temp = parseNum(raw.temp, 34, 42.5, 1);
    const spo2 = parseNum(raw.spo2, 50, 100, 0);
    const o2Flow = parseNum(raw.o2Flow, 0.5, 60, 1);
    const gcs = parseNum(raw.gcs, 3, 15, 0);
    const weight = parseNum(raw.weight, 2, 300, 1);
    const height = parseNum(raw.height, 100, 220, 0);

    if (hr !== null) out.hr = hr;
    if (sbp !== null) out.sbp = sbp;
    if (dbp !== null && (sbp === null || dbp < sbp)) out.dbp = dbp;
    if (rr !== null) out.rr = rr;
    if (temp !== null) out.temp = temp;
    if (spo2 !== null) out.spo2 = spo2;
    if (typeof raw.onOxygen === 'boolean') out.onOxygen = raw.onOxygen;
    if (out.onOxygen && o2Flow !== null) out.o2Flow = o2Flow;
    if (raw.avpu && ['A', 'C', 'V', 'P', 'U'].includes(String(raw.avpu).toUpperCase())) {
      out.avpu = String(raw.avpu).toUpperCase();
    }
    if (gcs !== null) out.gcs = gcs;
    if (weight !== null) out.weight = weight;
    if (height !== null) out.height = height;
    if (raw.updated_at && typeof raw.updated_at === 'string' && Object.keys(out).length > 0) {
      out.updated_at = raw.updated_at;
    }
    return out;
  }

  syncStructuredVitalsFromLsText(p) {
    if (!p || !window.CLSParser?.parseVitalsFromText) return;
    if (!p.vitals || Object.keys(p.vitals).length === 0) return;
    const textV = window.CLSParser.parseVitalsFromText(p);
    const next = { ...p.vitals };
    ['hr', 'sbp', 'dbp', 'rr', 'temp', 'spo2', 'onOxygen', 'o2Flow', 'gcs', 'avpu', 'weight', 'height'].forEach(k => {
      if (textV[k] !== undefined) next[k] = textV[k];
      else delete next[k];
    });
    p.vitals = this.sanitizeStructuredVitals(next);
    if (p.clinical_dates && typeof p.clinical_dates === 'object') {
      if (Object.keys(p.vitals).length > 0) p.clinical_dates.vitals = p.vitals;
      else delete p.clinical_dates.vitals;
    }
  }

  formatVitalsBlockText(v) {
    if (!v || typeof v !== 'object') return '';
    const lines = [];
    if (v.hr !== undefined) lines.push(`+ M: ${v.hr} lần/phút;`);
    if (v.sbp !== undefined && v.dbp !== undefined) lines.push(`+ Huyết áp: ${v.sbp}/${v.dbp} mmHg`);
    else if (v.sbp !== undefined) lines.push(`+ Huyết áp tâm thu: ${v.sbp} mmHg`);
    if (v.rr !== undefined) lines.push(`+ NT: ${v.rr} lần/phút;`);
    if (v.temp !== undefined) lines.push(`+ T: ${v.temp} độ C`);
    if (v.spo2 !== undefined) {
      const o2Suffix = v.onOxygen
        ? (v.o2Flow ? ` (O2 ${v.o2Flow} l/p)` : ' (thở O2)')
        : '/KT';
      lines.push(`SpO2: ${v.spo2}%${o2Suffix}`);
    } else if (v.onOxygen) {
      lines.push(v.o2Flow ? `+ Thở O2 ${v.o2Flow} l/p` : '+ Thở oxy hỗ trợ');
    }
    if (v.gcs !== undefined && v.gcs < 15) {
      lines.push(`+ GCS: ${v.gcs}/15`);
    }
    if (v.weight !== undefined || v.height !== undefined) {
      const hw = [];
      if (v.weight !== undefined) hw.push(`CN: ${v.weight} kg`);
      if (v.height !== undefined) hw.push(`CC: ${v.height} cm`);
      lines.push(`+ ${hw.join(', ')}`);
    }
    if (!lines.length) return '';
    return `Sinh hiệu:\n${lines.join('\n')}`;
  }

  mergeVitalsIntoLsText(existingLs, v) {
    const block = this.formatVitalsBlockText(v);
    const rawStr = String(existingLs || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:div|p)>/gi, '\n')
      .replace(/\r\n/g, '\n');
    const plainCheck = this.stripHtmlPreserveNumbers(rawStr).trim();
    if (!plainCheck) return block || '';

    // Giữ nguyên HTML (<mark>, <b>) ở các dòng khám khác, chỉ kiểm tra plain text để tìm khối Sinh hiệu
    const rawLines = rawStr.split('\n');
    const plainLines = rawLines.map(l => this.stripHtmlPreserveNumbers(l));
    const isVitalHeader = (l) => /^\s*(?:[-+*•]\s*)?(?:sinh\s*hiệu|dhst|dấu\s*hiệu\s*sinh\s*tồn)\s*:?\s*$/i.test(l);
    const isVitalLine = (l) => /^\s*(?:[-+*•]\s*)?(?:mạch|mach|m\s*[:=]|hr\s*[:=]|huyết\s*áp|huyet\s*ap|ha\s*[:=]|bp\s*[:=]|nhịp\s*thở|nhip\s*tho|nt\s*[:=]|rr\s*[:=]|nhiệt\s*độ|nhiệt|temp|t\s*[°º:]|spo2\s*[:=]|gcs\s*[:=]|glasgow\s*[:=]|thở\s*o2|thở\s*oxy|cn\s*[:=]|cân\s*nặng\s*[:=])/i.test(l);

    let startIdx = -1;
    let endIdx = -1;

    for (let i = 0; i < plainLines.length; i++) {
      if (isVitalHeader(plainLines[i])) {
        startIdx = i;
        endIdx = i;
        let j = i + 1;
        while (j < plainLines.length && (isVitalLine(plainLines[j]) || !plainLines[j].trim())) {
          if (isVitalLine(plainLines[j])) endIdx = j;
          j++;
        }
        break;
      }
    }

    if (startIdx === -1) {
      // Nếu không có dòng tiêu đề "Sinh hiệu:" nhưng có các dòng chỉ số sinh hiệu liên tiếp
      for (let i = 0; i < plainLines.length; i++) {
        if (isVitalLine(plainLines[i])) {
          startIdx = i;
          endIdx = i;
          let j = i + 1;
          while (j < plainLines.length && isVitalLine(plainLines[j])) {
            endIdx = j;
            j++;
          }
          break;
        }
      }
    }

    if (!block) {
      // Xóa khối sinh hiệu khi người dùng bấm Xóa SH
      if (startIdx !== -1) {
        const before = rawLines.slice(0, startIdx);
        const after = rawLines.slice(endIdx + 1);
        return [...before, ...after].join('\n').replace(/\n{3,}/g, '\n\n').trim();
      }
      return existingLs || '';
    }

    if (startIdx !== -1) {
      const before = rawLines.slice(0, startIdx);
      const after = rawLines.slice(endIdx + 1);
      return [...before, block, ...after].join('\n').replace(/\n{3,}/g, '\n\n').trim();
    }

    // Chưa có khối sinh hiệu: chèn ngay đầu (hoặc sau dòng tri giác/da niêm nếu có)
    let insertAt = 0;
    while (insertAt < Math.min(plainLines.length, 2) && /(?:tỉnh|lơ\s*mơ|da\s*niêm|chi\s*ấm|tiếp\s*xúc)/i.test(plainLines[insertAt])) {
      insertAt++;
    }
    const before = rawLines.slice(0, insertAt);
    const after = rawLines.slice(insertAt);
    return [...before, block, ...after].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  evaluateVitalChipLevel(key, val, vitals = {}) {
    if (val === undefined || val === null) return 'ok';
    switch (key) {
      case 'hr':
        if (val <= 40 || val >= 131) return 'danger';
        if (val <= 50 || val >= 91) return 'warn';
        return 'ok';
      case 'bp': {
        const sbp = vitals.sbp;
        const pp = vitals.pp;
        if ((sbp !== undefined && (sbp <= 90 || sbp >= 220)) || (pp !== undefined && pp <= 20)) return 'danger';
        if ((sbp !== undefined && (sbp <= 100 || sbp >= 160)) || (pp !== undefined && pp <= 25)) return 'warn';
        return 'ok';
      }
      case 'rr':
        if (val <= 8 || val >= 25) return 'danger';
        if (val <= 11 || val >= 21) return 'warn';
        return 'ok';
      case 'temp':
        if (val <= 35.0 || val >= 39.1) return 'danger';
        if (val <= 36.0 || val >= 38.1) return 'warn';
        return 'ok';
      case 'spo2':
        if (val <= 91) return 'danger';
        if (val <= 95 || vitals.onOxygen) return 'warn';
        return 'ok';
      case 'gcs':
        if (val <= 12) return 'danger';
        if (val < 15) return 'warn';
        return 'ok';
      default:
        return 'ok';
    }
  }

  renderVitalsStripHtml(p, context = 'table') {
    const vitals = window.CLSParser?.extractVitals ? window.CLSParser.extractVitals(p) : {};
    const chips = [];
    const pushChip = (label, lvl, title) => {
      chips.push(`<span class="vital-chip vital-${lvl}" title="${this.escape(title)}">${this.escape(label)}</span>`);
    };

    if (vitals.hr !== undefined) {
      pushChip(`M ${vitals.hr}`, this.evaluateVitalChipLevel('hr', vitals.hr, vitals), `Mạch: ${vitals.hr} lần/phút`);
    }
    if (vitals.sbp !== undefined && vitals.dbp !== undefined) {
      pushChip(`HA ${vitals.sbp}/${vitals.dbp}`, this.evaluateVitalChipLevel('bp', vitals.sbp, vitals), `Huyết áp: ${vitals.sbp}/${vitals.dbp} mmHg (MAP ${vitals.map}, Hiệu áp ${vitals.pp})`);
    }
    if (vitals.rr !== undefined) {
      pushChip(`NT ${vitals.rr}`, this.evaluateVitalChipLevel('rr', vitals.rr, vitals), `Nhịp thở: ${vitals.rr} lần/phút`);
    }
    if (vitals.temp !== undefined) {
      pushChip(`${vitals.temp}°C`, this.evaluateVitalChipLevel('temp', vitals.temp, vitals), `Nhiệt độ: ${vitals.temp} °C`);
    }
    if (vitals.spo2 !== undefined) {
      const o2Txt = vitals.onOxygen ? (vitals.o2Flow ? ` O₂ ${vitals.o2Flow}L` : ' O₂') : '';
      pushChip(`SpO₂ ${vitals.spo2}%${o2Txt}`, this.evaluateVitalChipLevel('spo2', vitals.spo2, vitals), `SpO₂: ${vitals.spo2}%${vitals.onOxygen ? ' (đang thở O₂)' : ' (khí trời)'}`);
    }
    if (vitals.gcs !== undefined && vitals.gcs < 15) {
      pushChip(`GCS ${vitals.gcs}`, this.evaluateVitalChipLevel('gcs', vitals.gcs, vitals), `Glasgow: ${vitals.gcs}/15`);
    } else if (vitals.alteredMental === true) {
      pushChip(`RL tri giác`, 'danger', 'Có rối loạn tri giác');
    }

    if (chips.length === 0) {
      if (context === 'mobile') return '';
      return `
        <div class="med-vitals-strip is-empty no-print">
          <button type="button" class="btn-vitals-quick-add"
            title="Ghi nhận sinh hiệu (Mạch, HA, NT, T°, SpO₂, Tri giác) để tự động tính NEWS2, qSOFA, SIRS, SOFA, MAP, SI"
            onclick="event.stopPropagation(); window.patientController.openVitalsPopover(this, '${p.id}')">
            ❤️ + Sinh hiệu
          </button>
        </div>
      `;
    }

    return `
      <div class="med-vitals-strip ${context === 'mobile' ? 'is-mobile' : ''} no-print"
        title="Sinh hiệu đã ghi nhận — Bấm để cập nhật nhanh &amp; xem toàn bộ thang điểm"
        onclick="event.stopPropagation(); window.patientController.openVitalsPopover(this, '${p.id}')">
        ${chips.join('')}
      </div>
    `;
  }

  refreshRowVitalsStrip(patientId) {
    const p = this.patientList.find(x => x.id === patientId);
    const row = document.querySelector(`#patientTableBody tr.patient-row[data-id="${patientId}"]`);
    if (!p || !row) return;
    const slot = row.querySelector('.med-vitals-strip-slot');
    if (slot) {
      slot.innerHTML = this.renderVitalsStripHtml(p, 'table');
    }
  }

  // ================= POPOVER GHI NHẬN SINH HIỆU NHANH NGAY TẠI Ô LS =================

  openVitalsPopover(anchorEl, patientId) {
    this.closeClinicalDatePopover();
    const p = this.patientList.find(item => item.id === patientId);
    if (!p) return;
    this.normalizeClinicalDatesOnPatient(p);

    const v = window.CLSParser?.extractVitals ? window.CLSParser.extractVitals(p) : (p.vitals || {});
    const avpuVal = v.avpu || (v.alteredMental === true ? 'C' : 'A');

    const pop = document.createElement('div');
    pop.id = 'clinicalDatePopover';
    pop.className = 'clinical-date-popover vitals-popover no-print';
    pop.dataset.patientId = patientId;
    pop.dataset.mode = 'vitals';

    pop.innerHTML = `
      <div class="cdp-header">
        <span>❤️ Ghi nhận Sinh hiệu &amp; Tự tính thang điểm</span>
        <button type="button" class="cdp-close" onclick="window.patientController.closeClinicalDatePopover()">&times;</button>
      </div>
      <div class="cdp-patient-sub">${this.escape(p.ten || '')} ${p.phong_giuong ? `· ${this.escape(p.phong_giuong)}` : ''}</div>
      <div class="cdp-body vp-body">
        <div class="vp-grid">
          <div class="vp-field">
            <label>Mạch <small>(l/p)</small></label>
            <input type="number" id="vpHr" class="form-control vp-input" min="30" max="240" step="1" placeholder="80"
              value="${v.hr !== undefined ? v.hr : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
          </div>
          <div class="vp-field vp-field-bp">
            <label>Huyết áp <small>(mmHg)</small></label>
            <div class="vp-bp-pair">
              <input type="number" id="vpSbp" class="form-control vp-input" min="50" max="260" step="1" placeholder="120"
                value="${v.sbp !== undefined ? v.sbp : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
              <span class="vp-bp-slash">/</span>
              <input type="number" id="vpDbp" class="form-control vp-input" min="20" max="200" step="1" placeholder="70"
                value="${v.dbp !== undefined ? v.dbp : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
            </div>
          </div>
          <div class="vp-field">
            <label>Nhịp thở <small>(l/p)</small></label>
            <input type="number" id="vpRr" class="form-control vp-input" min="6" max="60" step="1" placeholder="18"
              value="${v.rr !== undefined ? v.rr : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
          </div>
          <div class="vp-field">
            <label>Nhiệt độ <small>(°C)</small></label>
            <input type="number" id="vpTemp" class="form-control vp-input" min="34" max="42.5" step="0.1" placeholder="37.0"
              value="${v.temp !== undefined ? v.temp : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
          </div>
          <div class="vp-field">
            <label>SpO₂ <small>(%)</small></label>
            <input type="number" id="vpSpo2" class="form-control vp-input" min="50" max="100" step="1" placeholder="98"
              value="${v.spo2 !== undefined ? v.spo2 : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
          </div>
          <div class="vp-field">
            <label>Hô hấp / Oxy</label>
            <div class="vp-o2-wrap">
              <select id="vpO2Mode" class="form-control vp-input" onchange="window.patientController.updateVitalsPopoverPreview()">
                <option value="air" ${!v.onOxygen ? 'selected' : ''}>Khí trời</option>
                <option value="o2" ${v.onOxygen ? 'selected' : ''}>Thở O₂</option>
              </select>
              <input type="number" id="vpO2Flow" class="form-control vp-input vp-o2-flow" min="0.5" max="60" step="0.5" placeholder="L/p"
                style="display:${v.onOxygen ? 'block' : 'none'};"
                value="${v.o2Flow !== undefined ? v.o2Flow : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
            </div>
          </div>
          <div class="vp-field vp-field-span2">
            <label>Tri giác (AVPU) &amp; GCS</label>
            <div class="vp-mental-pair">
              <select id="vpAvpu" class="form-control vp-input" onchange="window.patientController.updateVitalsPopoverPreview()">
                <option value="A" ${avpuVal === 'A' ? 'selected' : ''}>Tỉnh táo (A)</option>
                <option value="C" ${avpuVal === 'C' ? 'selected' : ''}>Lú lẫn / Lơ mơ (C)</option>
                <option value="V" ${avpuVal === 'V' ? 'selected' : ''}>Đáp ứng lời nói (V)</option>
                <option value="P" ${avpuVal === 'P' ? 'selected' : ''}>Đáp ứng đau (P)</option>
                <option value="U" ${avpuVal === 'U' ? 'selected' : ''}>Hôn mê (U)</option>
              </select>
              <input type="number" id="vpGcs" class="form-control vp-input vp-gcs-input" min="3" max="15" step="1" placeholder="GCS 15"
                value="${v.gcs !== undefined ? v.gcs : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
            </div>
          </div>
          <div class="vp-field">
            <label>CN <small>(kg)</small></label>
            <input type="number" id="vpWeight" class="form-control vp-input" min="10" max="250" step="0.5" placeholder="60"
              value="${v.weight !== undefined ? v.weight : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
          </div>
          <div class="vp-field">
            <label>CC <small>(cm)</small></label>
            <input type="number" id="vpHeight" class="form-control vp-input" min="100" max="220" step="1" placeholder="165"
              value="${v.height !== undefined ? v.height : ''}" oninput="window.patientController.updateVitalsPopoverPreview()">
          </div>
        </div>

        <div class="vp-scores-box">
          <div class="vp-scores-title">⚡ Thang điểm tự động tính (bấm để mở chi tiết):</div>
          <div id="vpScoresPreview" class="vp-scores-pills"></div>
        </div>

        <label class="vp-sync-check">
          <input type="checkbox" id="vpSyncLsText" checked>
          <span>Cập nhật khối <strong>Sinh hiệu:</strong> vào ô LS (giữ nguyên phần khám khác)</span>
        </label>
      </div>
      <div class="cdp-footer">
        <button type="button" class="btn btn-subtle btn-sm" style="color:#dc2626;" onclick="window.patientController.clearVitalsPopover()">Xóa SH</button>
        <div style="display:flex; gap:6px;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.patientController.closeClinicalDatePopover()">Đóng</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.patientController.saveVitalsPopover()">Lưu sinh hiệu</button>
        </div>
      </div>
    `;

    document.body.appendChild(pop);

    const rect = anchorEl?.getBoundingClientRect?.();
    const popRect = pop.getBoundingClientRect();
    let top = rect ? (rect.bottom + 6) : 80;
    let left = rect ? rect.left : Math.max(12, (window.innerWidth - popRect.width) / 2);

    if (left + popRect.width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popRect.width - 12);
    }
    if (top + popRect.height > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - popRect.height - 12);
    }
    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(left)}px`;

    this.updateVitalsPopoverPreview();
    setTimeout(() => document.getElementById('vpHr')?.focus(), 30);

    this._clinicalPopoverOutsideHandler = (ev) => {
      if (!pop.contains(ev.target) && (!anchorEl || !anchorEl.contains(ev.target))) {
        this.closeClinicalDatePopover();
      }
    };
    this._clinicalPopoverKeyHandler = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this.closeClinicalDatePopover();
      } else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        this.saveVitalsPopover();
      }
    };
    setTimeout(() => {
      document.addEventListener('mousedown', this._clinicalPopoverOutsideHandler, true);
      document.addEventListener('keydown', this._clinicalPopoverKeyHandler, true);
    }, 0);
  }

  _readVitalsFromInputs(prefix) {
    const o2Mode = document.getElementById(`${prefix}O2Mode`)?.value || 'air';
    const onOxygen = o2Mode === 'o2';
    const flowEl = document.getElementById(`${prefix}O2Flow`);
    if (flowEl) flowEl.style.display = onOxygen ? 'block' : 'none';

    const raw = {
      hr: document.getElementById(`${prefix}Hr`)?.value,
      sbp: document.getElementById(`${prefix}Sbp`)?.value,
      dbp: document.getElementById(`${prefix}Dbp`)?.value,
      rr: document.getElementById(`${prefix}Rr`)?.value,
      temp: document.getElementById(`${prefix}Temp`)?.value,
      spo2: document.getElementById(`${prefix}Spo2`)?.value,
      onOxygen,
      o2Flow: onOxygen ? document.getElementById(`${prefix}O2Flow`)?.value : '',
      avpu: document.getElementById(`${prefix}Avpu`)?.value || 'A',
      gcs: document.getElementById(`${prefix}Gcs`)?.value,
      weight: document.getElementById(`${prefix}Weight`)?.value,
      height: document.getElementById(`${prefix}Height`)?.value
    };

    // Chỉ lưu onOxygen/avpu nếu đã nhập ít nhất 1 chỉ số hoặc khác mặc định
    const hasNumeric = [raw.hr, raw.sbp, raw.dbp, raw.rr, raw.temp, raw.spo2, raw.gcs, raw.weight, raw.height]
      .some(x => x !== undefined && x !== null && String(x).trim() !== '');
    if (!hasNumeric && !onOxygen && raw.avpu === 'A') {
      return {};
    }
    return this.sanitizeStructuredVitals({ ...raw, updated_at: new Date().toISOString() });
  }

  _renderVitalScorePillsHtml(patientDraft, patientId = '', closePopoverOnClick = false) {
    if (!window.CLSParser?.computeVitalScoreSummary) return '';
    const { scores } = window.CLSParser.computeVitalScoreSummary(patientDraft);
    if (!scores.length) {
      return `<span class="vp-scores-empty">Nhập Mạch, HA, Nhịp thở, Nhiệt độ, SpO₂ để tự tính NEWS2, qSOFA, SIRS, SOFA, MAP, SI...</span>`;
    }
    return scores.map(sc => {
      const clickJs = closePopoverOnClick
        ? `event.stopPropagation(); window.patientController.closeClinicalDatePopover(); window.clinicalHub?.openModal?.('${sc.toolId}', '${patientId}');`
        : `event.stopPropagation(); window.clinicalHub?.openModal?.('${sc.toolId}', '${patientId}');`;
      return `
        <button type="button" class="vp-score-pill a-metric-${sc.level}" title="${this.escape(sc.tooltip)}" onclick="${clickJs}">
          <strong>${this.escape(sc.label)}</strong>
          <span>${this.escape(sc.sub)}</span>
        </button>
      `;
    }).join('');
  }

  updateVitalsPopoverPreview() {
    const pop = document.getElementById('clinicalDatePopover');
    const slot = document.getElementById('vpScoresPreview');
    if (!pop || !slot) return;
    const pid = pop.dataset.patientId;
    const base = this.patientList.find(x => x.id === pid) || {};
    const draftVitals = this._readVitalsFromInputs('vp');
    const draftPatient = {
      ...base,
      kham_lam_sang: Object.keys(draftVitals).length ? this.mergeVitalsIntoLsText(base.kham_lam_sang || '', draftVitals) : (base.kham_lam_sang || ''),
      vitals: draftVitals
    };
    slot.innerHTML = this._renderVitalScorePillsHtml(draftPatient, pid, true);
  }

  clearVitalsPopover() {
    ['vpHr', 'vpSbp', 'vpDbp', 'vpRr', 'vpTemp', 'vpSpo2', 'vpO2Flow', 'vpGcs', 'vpWeight', 'vpHeight'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const o2 = document.getElementById('vpO2Mode');
    if (o2) o2.value = 'air';
    const avpu = document.getElementById('vpAvpu');
    if (avpu) avpu.value = 'A';
    this.updateVitalsPopoverPreview();
  }

  async saveVitalsPopover() {
    const pop = document.getElementById('clinicalDatePopover');
    if (!pop) return;
    const pid = pop.dataset.patientId;
    const p = this.patientList.find(x => x.id === pid);
    if (!p) {
      this.closeClinicalDatePopover();
      return;
    }

    const vitals = this._readVitalsFromInputs('vp');
    const shouldSyncLs = !!document.getElementById('vpSyncLsText')?.checked;
    const patch = {
      vitals,
      can_nang: this.parseWeightKg(vitals.weight)
    };
    if (shouldSyncLs) {
      patch.kham_lam_sang = this.mergeVitalsIntoLsText(p.kham_lam_sang || '', vitals);
    }

    this.closeClinicalDatePopover();
    await this.updatePatient(pid, patch);
    if (window.updateSaveStatus) {
      window.updateSaveStatus('✓ Đã ghi nhận sinh hiệu & cập nhật thang điểm');
    }
  }

  // ================= MODAL CHI TIẾT: BẢNG GHI NHẬN SINH HIỆU =================

  populateModalVitals(p) {
    const v = p && window.CLSParser?.extractVitals ? window.CLSParser.extractVitals(p) : {};
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = (val !== undefined && val !== null) ? String(val) : '';
    };
    setVal('editVitalHr', v.hr);
    setVal('editVitalSbp', v.sbp);
    setVal('editVitalDbp', v.dbp);
    setVal('editVitalRr', v.rr);
    setVal('editVitalTemp', v.temp);
    setVal('editVitalSpo2', v.spo2);
    setVal('editVitalO2Flow', v.o2Flow);
    setVal('editVitalGcs', v.gcs);
    setVal('editVitalWeight', v.weight);
    setVal('editVitalHeight', v.height);

    const o2El = document.getElementById('editVitalO2Mode');
    if (o2El) o2El.value = v.onOxygen ? 'o2' : 'air';
    const flowEl = document.getElementById('editVitalO2Flow');
    if (flowEl) flowEl.style.display = v.onOxygen ? 'block' : 'none';
    const avpuEl = document.getElementById('editVitalAvpu');
    if (avpuEl) avpuEl.value = v.avpu || (v.alteredMental === true ? 'C' : 'A');

    this.updateModalVitalsScorePreview();
  }

  collectModalVitals() {
    return this._readVitalsFromInputs('editVital');
  }

  handleModalVitalsInput() {
    this.updateModalVitalsScorePreview();
    this.updateModalDiagnosisMetricsPreview();
  }

  syncModalWeightInputs(source = 'admin') {
    const adminEl = document.getElementById('editWeightKg');
    const vitalEl = document.getElementById('editVitalWeight');
    if (source === 'admin' && adminEl && vitalEl) {
      vitalEl.value = adminEl.value;
    } else if (source === 'vitals' && adminEl && vitalEl) {
      adminEl.value = vitalEl.value;
    }
    this.handleModalVitalsInput();
  }

  updateModalVitalsScorePreview() {
    const slot = document.getElementById('modalVitalsScoresBar');
    if (!slot) return;
    const draft = this.getModalDraftPatient();
    slot.innerHTML = this._renderVitalScorePillsHtml(draft, draft.id || '', false);
  }

  applyModalVitalsToLsText() {
    this.syncAllTextareasFromModalRichEditors();
    const vitals = this.collectModalVitals();
    if (!Object.keys(vitals).length) {
      if (window.showToast) window.showToast('⚠️ Chưa nhập chỉ số sinh hiệu nào để chèn vào LS!');
      return;
    }
    const ta = document.getElementById('editKhamLamSang');
    const rich = document.getElementById('editKhamLamSangRich');
    if (!ta) return;
    const nextLs = this.mergeVitalsIntoLsText(ta.value || '', vitals);
    ta.value = nextLs;
    if (rich) rich.innerHTML = this.formatClinicalDisplay(nextLs);
    this.updateModalVitalsScorePreview();
    this.updateModalDiagnosisMetricsPreview();
    if (window.showToast) {
      window.showToast('✓ Đã cập nhật khối Sinh hiệu vào phần (O) Khám thực thể');
    }
  }

  clearModalVitals() {
    ['editVitalHr', 'editVitalSbp', 'editVitalDbp', 'editVitalRr', 'editVitalTemp', 'editVitalSpo2', 'editVitalO2Flow', 'editVitalGcs', 'editVitalWeight', 'editVitalHeight'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const o2 = document.getElementById('editVitalO2Mode');
    if (o2) o2.value = 'air';
    const avpu = document.getElementById('editVitalAvpu');
    if (avpu) avpu.value = 'A';
    this.handleModalVitalsInput();
  }

  mergeCloudPatientWithLocalClinicalDates(localP, cloudP) {
    const cloudHasCol = cloudP && Object.prototype.hasOwnProperty.call(cloudP, 'clinical_dates');
    const merged = { ...(localP || {}), ...(cloudP || {}) };
    if (!cloudHasCol && localP) {
      merged.clinical_dates = localP.clinical_dates;
      merged.ngay_nhap_vien = localP.ngay_nhap_vien;
      merged.can_nang = localP.can_nang ?? null;
      merged.dengue_onset_date = localP.dengue_onset_date;
      merged.dengue_onset_session = localP.dengue_onset_session;
      merged.antibiotic_courses = localP.antibiotic_courses;
      merged.vitals = localP.vitals;
    } else if (cloudHasCol && cloudP.clinical_dates && typeof cloudP.clinical_dates === 'object') {
      merged.ngay_nhap_vien = cloudP.clinical_dates.ngay_nhap_vien || '';
      merged.can_nang = this.parseWeightKg(cloudP.clinical_dates.can_nang ?? cloudP.clinical_dates.vitals?.weight);
      merged.dengue_onset_date = cloudP.clinical_dates.dengue_onset_date || '';
      merged.dengue_onset_session = cloudP.clinical_dates.dengue_onset_session || '';
      merged.antibiotic_courses = Array.isArray(cloudP.clinical_dates.antibiotic_courses)
        ? cloudP.clinical_dates.antibiotic_courses
        : [];
      merged.vitals = (cloudP.clinical_dates.vitals && typeof cloudP.clinical_dates.vitals === 'object')
        ? cloudP.clinical_dates.vitals
        : {};
    }
    this.normalizePatientClsAndOrders(merged);
    return merged;
  }

  getAdmissionDateInfo(p) {
    if (!p) return null;
    const iso = this.parseClinicalDateToIso(p.ngay_nhap_vien || p.clinical_dates?.ngay_nhap_vien);
    if (!iso) return null;
    const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
    const dmy = this.formatClinicalIsoToDMY(iso, false);
    const shortDMY = this.formatClinicalIsoToDMY(iso, true);
    const stayDays = this.calcCalendarDayNumber(iso, refIso);
    const stayText = stayDays >= 1 ? `Ngày nằm viện thứ ${stayDays}` : `Chưa đến ngày nhập viện`;
    return {
      iso,
      dmy,
      shortDMY,
      stayDays,
      tooltip: `Ngày nhập viện: ${dmy} (${stayText})`
    };
  }

  getDengueSessionLabel(session) {
    const map = {
      sang: 'Sáng',
      trua: 'Trưa',
      chieu: 'Chiều',
      toi: 'Tối'
    };
    return map[String(session || '').toLowerCase()] || '';
  }

  getDengueDayInfo(p) {
    if (!p) return null;
    const onsetIso = this.parseClinicalDateToIso(p.dengue_onset_date || p.clinical_dates?.dengue_onset_date);
    if (!onsetIso) return null;
    const session = p.dengue_onset_session || p.clinical_dates?.dengue_onset_session || '';
    const sessionLabel = this.getDengueSessionLabel(session);
    const onsetDMY = this.formatClinicalIsoToDMY(onsetIso, false);
    const onsetShort = this.formatClinicalIsoToDMY(onsetIso, true);
    const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
    const todayDMY = this.formatClinicalIsoToDMY(refIso, false);
    const dayNum = this.calcCalendarDayNumber(onsetIso, refIso);

    let phase = 'febrile';
    let phaseLabel = 'Giai đoạn sốt';
    let level = 'febrile';
    if (dayNum <= 0) {
      phase = 'future';
      phaseLabel = 'Ngày khởi phát ở tương lai';
      level = 'neutral';
    } else if (dayNum >= 4 && dayNum <= 6) {
      phase = 'critical';
      phaseLabel = 'Giai đoạn nguy hiểm (N4–N6)';
      level = 'critical';
    } else if (dayNum >= 7) {
      phase = 'recovery';
      phaseLabel = 'Giai đoạn hồi phục (≥N7)';
      level = 'recovery';
    }

    const onsetDesc = sessionLabel ? `${sessionLabel} ${onsetDMY}` : onsetDMY;
    const dayText = dayNum >= 1 ? `N${dayNum}` : `Chưa tới`;
    const tooltip = dayNum >= 1
      ? `SXH Dengue · Khởi phát sốt: ${onsetDesc} → Hôm nay (${todayDMY}): Ngày ${dayNum} · ${phaseLabel} (Tự động nhảy ngày khi qua 0h · Bấm để chỉnh)`
      : `SXH Dengue · Ngày khởi phát: ${onsetDesc} (Bấm để chỉnh)`;

    return {
      onsetIso,
      onsetDMY,
      onsetShort,
      session,
      sessionLabel,
      onsetDesc,
      dayNum,
      dayText,
      phase,
      phaseLabel,
      level,
      tooltip
    };
  }

  getAntibioticCoursesInfo(p) {
    if (!p) return [];
    const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
    if (window.TreatmentEngine?.detectAntibiotics) {
      return window.TreatmentEngine.detectAntibiotics(p, refIso);
    }

    const list = Array.isArray(p.antibiotic_courses)
      ? p.antibiotic_courses
      : (Array.isArray(p.clinical_dates?.antibiotic_courses) ? p.clinical_dates.antibiotic_courses : []);
    const todayDMY = this.formatClinicalIsoToDMY(refIso, false);

    return list
      .map(c => {
        const startIso = this.parseClinicalDateToIso(c?.start_date);
        if (!startIso) return null;
        const name = String(c?.name || '').trim();
        const displayName = name || 'KS';
        const startDMY = this.formatClinicalIsoToDMY(startIso, false);
        const startShort = this.formatClinicalIsoToDMY(startIso, true);
        const dayNum = this.calcCalendarDayNumber(startIso, refIso);

        let level = 'normal';
        let note = '';
        if (dayNum <= 0) {
          level = 'neutral';
          note = 'Dự kiến bắt đầu';
        } else if (dayNum >= 14) {
          level = 'danger';
          note = 'KS kéo dài ≥14 ngày — cân nhắc đánh giá ngưng/hội chẩn';
        } else if (dayNum >= 7) {
          level = 'warn';
          note = 'KS ≥7 ngày — nhắc đánh giá đáp ứng / xuống thang';
        }

        const dayText = dayNum >= 1 ? `N${dayNum}` : `(${startShort})`;
        const tooltip = dayNum >= 1
          ? `Kháng sinh: ${displayName} · Bắt đầu: ${startDMY} → Hôm nay (${todayDMY}): Ngày ${dayNum}${note ? ` · ${note}` : ''} (Tự động nhảy ngày · Bấm để chỉnh)`
          : `Kháng sinh: ${displayName} · Dự kiến bắt đầu: ${startDMY} (Bấm để chỉnh)`;

        return {
          id: c.id || `abx_${startIso}`,
          name,
          displayName,
          shortName: displayName,
          startIso,
          startDMY,
          startShort,
          dayNum,
          dayText,
          level,
          source: 'tracked',
          tooltip
        };
      })
      .filter(Boolean);
  }

  renderAdminAdmissionHtml(p) {
    const info = this.getAdmissionDateInfo(p);
    if (info) {
      return `
        <button type="button" class="med-admin-admit"
          title="${this.escape(info.tooltip)} · Bấm để đổi ngày"
          onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'admission')">
          <span class="med-admin-admit-lbl">NV:</span>
          <span class="med-admin-admit-screen">${this.escape(info.shortDMY)}</span>
          <span class="med-admin-admit-print">${this.escape(info.dmy)}</span>
        </button>
      `;
    }
    return `
      <button type="button" class="med-admin-admit-add no-print"
        title="Chọn ngày nhập viện"
        onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'admission')">
        + NV
      </button>
    `;
  }

  renderAdminWeightHtml(p) {
    const w = this.parseWeightKg(p?.can_nang ?? p?.clinical_dates?.can_nang ?? p?.vitals?.weight);
    if (w !== null) {
      const displayW = Number.isInteger(w) ? String(w) : w.toFixed(1);
      return `
        <button type="button" class="med-admin-weight"
          title="Cân nặng: ${displayW} kg (Dùng tự động tính CrCl, bù dịch SXH, BMI, Natri...) · Bấm để sửa"
          onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'weight')">
          <span class="med-admin-weight-lbl">CN:</span>
          <span>${displayW}kg</span>
        </button>
      `;
    }
    return `
      <button type="button" class="med-admin-weight-add no-print"
        title="Nhập cân nặng (kg) để tự động tính CrCl (Cockcroft-Gault), bù dịch SXH, BMI..."
        onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'weight')">
        + CN
      </button>
    `;
  }

  renderDengueDayBarHtml(p, context = 'table') {
    const info = this.getDengueDayInfo(p);
    if (info) {
      const onsetMeta = info.sessionLabel ? `${info.sessionLabel} ${info.onsetShort}` : info.onsetShort;
      const clsPrefix = context === 'mobile' ? 'card-clinical-pill' : 'med-clinical-pill';
      return `
        <div class="med-dengue-day-bar ${context === 'mobile' ? 'is-mobile' : ''}">
          <button type="button" class="${clsPrefix} pill-dengue pill-dengue-${info.level}"
            title="${this.escape(info.tooltip)}"
            onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'dengue')">
            <span class="pill-ico" aria-hidden="true">🦟</span>
            <span class="pill-main">SXH <strong>${this.escape(info.dayText)}</strong></span>
            <span class="pill-sub">(${this.escape(onsetMeta)})</span>
          </button>
        </div>
      `;
    }
    if (this.isDenguePatient(p)) {
      return `
        <div class="med-dengue-day-bar no-print ${context === 'mobile' ? 'is-mobile' : ''}">
          <button type="button" class="med-clinical-pill-add pill-dengue-add"
            title="Chọn ngày bắt đầu sốt SXH Dengue để tự động tính &amp; nhảy ngày bệnh"
            onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'dengue')">
            🦟 + Chọn ngày SXH
          </button>
        </div>
      `;
    }
    return '';
  }

  renderAntibioticBarHtml(p, context = 'table') {
    const courses = this.getAntibioticCoursesInfo(p);
    if (!courses.length) return '';
    const clsPrefix = context === 'mobile' ? 'card-clinical-pill' : 'med-clinical-pill';
    const pillsHtml = courses.map(c => {
      const labelName = c.shortName || c.displayName;
      const isAuto = c.source === 'auto';
      const safeNameArg = String(c.displayName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const safeIsoArg = String(c.startIso || '').replace(/'/g, "\\'");
      const subHtml = c.startShort
        ? `<span class="pill-sub">(${this.escape(c.startShort)})</span>`
        : '';
      const dayBadgeHtml = (c.dayNum !== null && c.dayNum >= 1)
        ? `<strong>${this.escape(c.dayText)}</strong>`
        : `<span class="pill-add-day">+ngày</span>`;

      return `
        <button type="button" class="${clsPrefix} pill-abx pill-abx-${c.level}${isAuto ? ' pill-abx-auto' : ''}"
          title="${this.escape(c.tooltip)}"
          onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'antibiotic', { name: '${safeNameArg}', startIso: '${safeIsoArg}' })">
          <span class="pill-ico" aria-hidden="true">💊</span>
          <span class="pill-main">${this.escape(labelName)} ${dayBadgeHtml}</span>
          ${subHtml}
        </button>
      `;
    }).join('');
    return `<div class="med-abx-day-bar ${context === 'mobile' ? 'is-mobile' : ''}">${pillsHtml}</div>`;
  }

  renderTreatmentNotesHtml(p, context = 'table') {
    if (!p || !window.TreatmentEngine?.analyzeTreatmentAlerts) return '';
    const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
    const { alerts, clsAlerts, toxicityAlerts } = window.TreatmentEngine.analyzeTreatmentAlerts(p, refIso);
    if (!alerts || alerts.length === 0) return '';

    const hasDanger = alerts.some(a => a.severity === 'danger');
    const hasWarn = alerts.some(a => a.severity === 'warn');
    const boxLevel = hasDanger ? 'is-danger' : (hasWarn ? 'is-warn' : 'is-info');

    const countParts = [];
    if (clsAlerts.length > 0) countParts.push(`${clsAlerts.length} CLS`);
    if (toxicityAlerts.length > 0) countParts.push(`${toxicityAlerts.length} KS`);
    const summaryMeta = countParts.join(' · ');

    const maxVisible = context === 'mobile' ? 2 : 3;
    const hiddenCount = Math.max(0, alerts.length - maxVisible);

    const itemsHtml = alerts.map((a, idx) => {
      const icon = a.category === 'cls' ? '🧪' : '⚠️';
      const catLabel = a.category === 'cls' ? 'CLS↔Thuốc' : 'Độc tính KS';
      const isOverflow = idx >= maxVisible;
      return `
        <div class="p-note-item p-note-${a.severity}${isOverflow ? ' is-overflow-item' : ''}">
          <button type="button" class="p-note-pill"
            title="${this.escape(a.detail)} (Bấm để xem/ẩn chi tiết)"
            onclick="event.stopPropagation(); window.patientController.toggleTreatmentNoteDetail(this)">
            <span class="p-note-ico" aria-hidden="true">${icon}</span>
            <span class="p-note-text">${this.escape(a.short)}</span>
          </button>
          <div class="p-note-detail" hidden>
            <span class="p-note-cat-tag">${this.escape(catLabel)}</span>
            <span>${this.escape(a.detail)}</span>
          </div>
        </div>
      `;
    }).join('');

    const expandBtnHtml = hiddenCount > 0 ? `
      <button type="button" class="p-notes-toggle-btn"
        data-hidden-count="${hiddenCount}"
        onclick="event.stopPropagation(); window.patientController.toggleTreatmentNotesExpand(this)">
        +${hiddenCount} thêm
      </button>
    ` : '';

    return `
      <div class="med-p-notes ${boxLevel} ${context === 'mobile' ? 'is-mobile' : ''}" onclick="event.stopPropagation()">
        <div class="med-p-notes-head">
          <span class="med-micro-badge badge-p-notes ${boxLevel}">Lưu ý</span>
          <span class="med-p-notes-meta">${this.escape(summaryMeta)}</span>
          ${expandBtnHtml}
        </div>
        <div class="med-p-notes-list">${itemsHtml}</div>
      </div>
    `;
  }

  toggleTreatmentNoteDetail(btnEl) {
    const item = btnEl?.closest?.('.p-note-item');
    if (!item) return;
    const detail = item.querySelector('.p-note-detail');
    if (!detail) return;
    const isHidden = detail.hasAttribute('hidden');
    if (isHidden) {
      detail.removeAttribute('hidden');
      item.classList.add('is-detail-open');
    } else {
      detail.setAttribute('hidden', '');
      item.classList.remove('is-detail-open');
    }
  }

  toggleTreatmentNotesExpand(btnEl) {
    const box = btnEl?.closest?.('.med-p-notes');
    if (!box) return;
    const expanded = box.classList.toggle('is-expanded');
    const hiddenCount = btnEl.dataset.hiddenCount || '';
    btnEl.textContent = expanded ? 'Thu gọn' : `+${hiddenCount} thêm`;
  }

  refreshRowTreatmentEnhancements(patientId) {
    const p = this.patientList.find(x => x.id === patientId);
    const row = document.querySelector(`#patientTableBody tr.patient-row[data-id="${patientId}"]`);
    if (!p || !row) return;
    const abxSlot = row.querySelector('.med-abx-slot');
    if (abxSlot) {
      abxSlot.innerHTML = this.renderAntibioticBarHtml(p, 'table');
    }
    const alertsSlot = row.querySelector('.med-p-alerts-slot');
    if (alertsSlot) {
      alertsSlot.innerHTML = this.renderTreatmentNotesHtml(p, 'table');
    }
  }

  // ================= MODAL CHI TIẾT: NGÀY NHẬP VIỆN, SXH DENGUE & KHÁNG SINH =================

  handleModalAdmissionDateChange() {
    const input = document.getElementById('editAdmissionDate');
    const badge = document.getElementById('calcAdmitBadge');
    if (!input || !badge) return;
    const iso = this.parseClinicalDateToIso(input.value);
    if (!iso) {
      badge.textContent = '';
      return;
    }
    const days = this.calcCalendarDayNumber(iso);
    badge.textContent = days >= 1 ? `(N${days} nằm viện)` : '(Chưa tới)';
  }

  setModalAdmissionToday() {
    const input = document.getElementById('editAdmissionDate');
    if (!input) return;
    input.value = this.getTodayIso();
    this.handleModalAdmissionDateChange();
  }

  handleModalDengueDateChange(skipDiagSync = false) {
    const dateEl = document.getElementById('editDengueOnsetDate');
    const sessEl = document.getElementById('editDengueOnsetSession');
    const previewEl = document.getElementById('modalDengueDayPreview');
    const quickBtns = document.querySelectorAll('#modalDengueQuickDays .btn-quick-day');
    const customInput = document.getElementById('editDengueCustomDay');
    const customWrap = document.getElementById('modalDengueCustomDayWrap');
    const iso = this.parseClinicalDateToIso(dateEl?.value || '');
    const session = sessEl?.value || '';

    quickBtns.forEach(btn => btn.classList.remove('active'));
    if (customWrap) customWrap.classList.remove('active');
    if (!iso) {
      if (customInput && document.activeElement !== customInput) customInput.value = '';
      if (previewEl) {
        previewEl.innerHTML = `<span class="dengue-preview-empty">Chọn ngày khởi phát sốt, bấm nhanh N1–N10 hoặc nhập số ngày (VD: N8, N9, N11...) để tự động nhảy ngày mỗi 0h.</span>`;
      }
      this.updateModalDiagnosisMetricsPreview?.();
      return;
    }

    const info = this.getDengueDayInfo({ dengue_onset_date: iso, dengue_onset_session: session });
    if (!info) return;

    // Đồng bộ số N... vào ô Chẩn đoán trong Modal khi bác sĩ đổi ngày SXH bằng picker
    if (!skipDiagSync && info.dayNum >= 1 && window.DiagnosisEngine) {
      const diagTa = document.getElementById('editDiagnosis');
      const diagRich = document.getElementById('editDiagnosisRich');
      if (diagTa && diagTa.value) {
        const synced = window.DiagnosisEngine.syncDengueDayInText(diagTa.value, info.dayNum);
        if (synced.changed) {
          diagTa.value = synced.text;
          if (diagRich) diagRich.innerHTML = this.formatDiagnosisDisplay(synced.text);
        }
      }
    }

    let matchedBtn = false;
    quickBtns.forEach(btn => {
      if (Number(btn.dataset.day) === info.dayNum) {
        btn.classList.add('active');
        matchedBtn = true;
      }
    });

    if (customInput) {
      if (!matchedBtn && info.dayNum >= 1) {
        if (document.activeElement !== customInput) customInput.value = String(info.dayNum);
        if (customWrap) customWrap.classList.add('active');
      } else if (document.activeElement !== customInput) {
        customInput.value = '';
      }
    }

    if (previewEl) {
      const todayShort = this.formatClinicalIsoToDMY(this.getTodayIso(), true);
      const nextDayNum = info.dayNum >= 1 ? info.dayNum + 1 : 1;
      previewEl.innerHTML = info.dayNum >= 1
        ? `<span class="dengue-preview-pill pill-dengue-${info.level}">🦟 Hôm nay (${todayShort}): <strong>Ngày ${info.dayNum}</strong> · ${this.escape(info.phaseLabel)}</span><span class="dengue-preview-hint">Qua ngày mới tự nhảy N${nextDayNum}</span>`
        : `<span class="dengue-preview-pill pill-dengue-neutral">📅 Ngày khởi phát: ${this.escape(info.onsetDMY)}</span>`;
    }
    this.updateModalDiagnosisMetricsPreview?.();
  }

  setModalDengueDayNumber(dayNum) {
    const n = parseInt(dayNum, 10);
    if (!Number.isFinite(n) || n < 1) return;
    const onsetIso = this.shiftIsoDate(this.getTodayIso(), -(n - 1));
    const dateEl = document.getElementById('editDengueOnsetDate');
    if (dateEl) dateEl.value = onsetIso;
    const customInput = document.getElementById('editDengueCustomDay');
    if (customInput && n <= 10 && document.activeElement !== customInput) {
      customInput.value = '';
    }
    this.handleModalDengueDateChange();
  }

  handleModalDengueCustomDayInput(rawVal) {
    const clean = String(rawVal || '').trim();
    if (!clean) return;
    const n = parseInt(clean, 10);
    if (!Number.isFinite(n) || n < 1 || n > 60) return;
    this.setModalDengueDayNumber(n);
  }

  clearModalDengueDate() {
    const dateEl = document.getElementById('editDengueOnsetDate');
    const sessEl = document.getElementById('editDengueOnsetSession');
    const customInput = document.getElementById('editDengueCustomDay');
    if (dateEl) dateEl.value = '';
    if (sessEl) sessEl.value = '';
    if (customInput) customInput.value = '';
    this.handleModalDengueDateChange();
  }

  renderModalAntibioticRows(courses = []) {
    const listEl = document.getElementById('editAntibioticList');
    if (!listEl) return;
    const normalized = Array.isArray(courses) ? courses : [];
    if (normalized.length === 0) {
      listEl.innerHTML = `<div class="abx-empty-hint">Chưa chọn kháng sinh theo dõi ngày. Bấm <strong>+ Thêm KS</strong> để tự động tính ngày dùng KS.</div>`;
      return;
    }
    listEl.innerHTML = normalized.map((c, idx) => this._buildModalAntibioticRowHtml(c, idx)).join('');
  }

  _buildModalAntibioticRowHtml(course = {}, idx = 0) {
    const id = this.escape(course.id || `abx_${Date.now()}_${idx}`);
    const name = this.escape(course.name || '');
    const startIso = this.parseClinicalDateToIso(course.start_date) || this.getTodayIso();
    const dayNum = this.calcCalendarDayNumber(startIso);
    const level = dayNum >= 14 ? 'danger' : (dayNum >= 7 ? 'warn' : (dayNum >= 1 ? 'normal' : 'neutral'));
    const dayLabel = dayNum >= 1 ? `N${dayNum}` : 'Dự kiến';
    return `
      <div class="abx-edit-row" data-abx-id="${id}">
        <input type="text" class="form-control abx-name-input" list="commonAntibioticsDatalist"
          value="${name}" placeholder="Tên KS (VD: Ceftriaxone... để trống = KS)">
        <input type="date" class="form-control abx-date-input" value="${this.escape(startIso)}"
          onchange="window.patientController.updateModalAntibioticRowBadge(this)">
        <span class="abx-day-live-badge pill-abx-${level}">${this.escape(dayLabel)}</span>
        <button type="button" class="btn-abx-remove" title="Xóa kháng sinh này"
          onclick="window.patientController.removeModalAntibioticRow(this)">&times;</button>
      </div>
    `;
  }

  addModalAntibioticRow(presetName = '', presetDate = '') {
    const listEl = document.getElementById('editAntibioticList');
    if (!listEl) return;
    const emptyHint = listEl.querySelector('.abx-empty-hint');
    if (emptyHint) emptyHint.remove();
    const rowWrap = document.createElement('div');
    rowWrap.innerHTML = this._buildModalAntibioticRowHtml({
      id: `abx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: presetName,
      start_date: presetDate || this.getTodayIso()
    }, listEl.children.length);
    const newRow = rowWrap.firstElementChild;
    if (newRow) {
      listEl.appendChild(newRow);
      newRow.querySelector('.abx-name-input')?.focus();
    }
  }

  removeModalAntibioticRow(btnEl) {
    const row = btnEl?.closest('.abx-edit-row');
    const listEl = document.getElementById('editAntibioticList');
    if (row) row.remove();
    if (listEl && !listEl.querySelector('.abx-edit-row')) {
      this.renderModalAntibioticRows([]);
    }
  }

  updateModalAntibioticRowBadge(dateInputEl) {
    const row = dateInputEl?.closest('.abx-edit-row');
    const badge = row?.querySelector('.abx-day-live-badge');
    if (!badge) return;
    const startIso = this.parseClinicalDateToIso(dateInputEl.value);
    badge.className = 'abx-day-live-badge';
    if (!startIso) {
      badge.classList.add('pill-abx-neutral');
      badge.textContent = '—';
      return;
    }
    const dayNum = this.calcCalendarDayNumber(startIso);
    const level = dayNum >= 14 ? 'danger' : (dayNum >= 7 ? 'warn' : (dayNum >= 1 ? 'normal' : 'neutral'));
    badge.classList.add(`pill-abx-${level}`);
    badge.textContent = dayNum >= 1 ? `N${dayNum}` : 'Dự kiến';
  }

  collectModalAntibioticCourses() {
    const listEl = document.getElementById('editAntibioticList');
    if (!listEl) return [];
    const rows = Array.from(listEl.querySelectorAll('.abx-edit-row'));
    const courses = [];
    rows.forEach((row, idx) => {
      const startIso = this.parseClinicalDateToIso(row.querySelector('.abx-date-input')?.value || '');
      if (!startIso) return;
      const name = String(row.querySelector('.abx-name-input')?.value || '').trim();
      const id = row.dataset.abxId || `abx_${Date.now()}_${idx}`;
      courses.push({ id, name, start_date: startIso });
    });
    return courses;
  }

  // ================= POPOVER CHỈNH NHANH NGAY TRÊN BẢNG / THẺ =================

  closeClinicalDatePopover() {
    const existing = document.getElementById('clinicalDatePopover');
    if (existing) existing.remove();
    if (this._clinicalPopoverOutsideHandler) {
      document.removeEventListener('mousedown', this._clinicalPopoverOutsideHandler, true);
      this._clinicalPopoverOutsideHandler = null;
    }
    if (this._clinicalPopoverKeyHandler) {
      document.removeEventListener('keydown', this._clinicalPopoverKeyHandler, true);
      this._clinicalPopoverKeyHandler = null;
    }
  }

  openClinicalDatePopover(anchorEl, patientId, mode = 'admission', presetAbx = null) {
    this.closeClinicalDatePopover();
    const p = this.patientList.find(item => item.id === patientId);
    if (!p) return;
    this.normalizeClinicalDatesOnPatient(p);

    const pop = document.createElement('div');
    pop.id = 'clinicalDatePopover';
    pop.className = 'clinical-date-popover no-print';
    pop.dataset.patientId = patientId;
    pop.dataset.mode = mode;

    const todayIso = this.getTodayIso();
    const yesterdayIso = this.shiftIsoDate(todayIso, -1);

    if (mode === 'admission') {
      const curVal = p.ngay_nhap_vien || '';
      const info = this.getAdmissionDateInfo(p);
      pop.innerHTML = `
        <div class="cdp-header">
          <span>📅 Ngày nhập viện</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeClinicalDatePopover()">&times;</button>
        </div>
        <div class="cdp-patient-sub">${this.escape(p.ten || '')} ${p.phong_giuong ? `· ${this.escape(p.phong_giuong)}` : ''}</div>
        <div class="cdp-body">
          <input type="date" id="cdpAdmissionInput" class="form-control cdp-date-input" value="${this.escape(curVal)}">
          <div class="cdp-quick-row">
            <button type="button" class="cdp-chip-btn" onclick="document.getElementById('cdpAdmissionInput').value='${todayIso}'; window.patientController.updatePopoverPreview();">Hôm nay</button>
            <button type="button" class="cdp-chip-btn" onclick="document.getElementById('cdpAdmissionInput').value='${yesterdayIso}'; window.patientController.updatePopoverPreview();">Hôm qua</button>
            <button type="button" class="cdp-chip-btn cdp-chip-danger" onclick="document.getElementById('cdpAdmissionInput').value=''; window.patientController.updatePopoverPreview();">Xóa</button>
          </div>
          <div id="cdpPreviewBox" class="cdp-preview">${info ? this.escape(info.tooltip) : 'Chưa đặt ngày nhập viện'}</div>
        </div>
        <div class="cdp-footer">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.patientController.closeClinicalDatePopover()">Đóng</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.patientController.saveClinicalDatePopover()">Lưu</button>
        </div>
      `;
    } else if (mode === 'weight') {
      const curW = this.parseWeightKg(p.can_nang ?? p.clinical_dates?.can_nang ?? p.vitals?.weight);
      const presets = [45, 50, 55, 60, 65, 70];
      pop.innerHTML = `
        <div class="cdp-header">
          <span>⚖️ Cân nặng (CN)</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeClinicalDatePopover()">&times;</button>
        </div>
        <div class="cdp-patient-sub">${this.escape(p.ten || '')} ${p.phong_giuong ? `· ${this.escape(p.phong_giuong)}` : ''}</div>
        <div class="cdp-body">
          <div class="cdp-inline-inputs" style="align-items:center;">
            <input type="number" id="cdpWeightInput" class="form-control cdp-date-input"
              value="${curW !== null ? curW : ''}" min="2" max="300" step="0.5" inputmode="decimal"
              placeholder="Nhập cân nặng (kg)..."
              onkeydown="if(event.key==='Enter'){event.preventDefault();window.patientController.saveClinicalDatePopover();}">
            <span style="font-weight:700;font-size:12px;color:var(--text-secondary);">kg</span>
          </div>
          <div class="cdp-quick-row">
            ${presets.map(v => `<button type="button" class="cdp-chip-btn" onclick="document.getElementById('cdpWeightInput').value='${v}'; document.getElementById('cdpWeightInput').focus();">${v}kg</button>`).join('')}
            <button type="button" class="cdp-chip-btn cdp-chip-danger" onclick="document.getElementById('cdpWeightInput').value='';">Xóa</button>
          </div>
          <div class="cdp-preview">Tự động liên thông tính CrCl (Cockcroft-Gault), bù dịch SXH, BMI &amp; điều chỉnh Natri.</div>
        </div>
        <div class="cdp-footer">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.patientController.closeClinicalDatePopover()">Đóng</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.patientController.saveClinicalDatePopover()">Lưu</button>
        </div>
      `;
    } else if (mode === 'dengue') {
      const curVal = p.dengue_onset_date || '';
      const curSess = p.dengue_onset_session || '';
      const quickDayBtns = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `
        <button type="button" class="cdp-day-btn" data-day="${n}"
          onclick="window.patientController.setPopoverDengueDay(${n})">N${n}</button>
      `).join('');
      pop.innerHTML = `
        <div class="cdp-header">
          <span>🦟 Ngày bệnh SXH Dengue</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeClinicalDatePopover()">&times;</button>
        </div>
        <div class="cdp-patient-sub">${this.escape(p.ten || '')} ${p.phong_giuong ? `· ${this.escape(p.phong_giuong)}` : ''}</div>
        <div class="cdp-body">
          <label class="cdp-label">Ngày bắt đầu sốt:</label>
          <div class="cdp-inline-inputs">
            <input type="date" id="cdpDengueDateInput" class="form-control cdp-date-input" value="${this.escape(curVal)}"
              onchange="window.patientController.updatePopoverPreview()">
            <select id="cdpDengueSessionSelect" class="form-control cdp-session-select"
              onchange="window.patientController.updatePopoverPreview()">
              <option value="" ${curSess === '' ? 'selected' : ''}>Buổi...</option>
              <option value="sang" ${curSess === 'sang' ? 'selected' : ''}>Sáng</option>
              <option value="trua" ${curSess === 'trua' ? 'selected' : ''}>Trưa</option>
              <option value="chieu" ${curSess === 'chieu' ? 'selected' : ''}>Chiều</option>
              <option value="toi" ${curSess === 'toi' ? 'selected' : ''}>Tối</option>
            </select>
          </div>
          <div class="cdp-label" style="margin-top:6px;">Hoặc chọn nhanh / nhập ngày hôm nay (VD: N8, N9...):</div>
          <div class="cdp-quick-days" id="cdpQuickDays">
            ${quickDayBtns}
            <label class="dengue-custom-day-wrap" id="cdpDengueCustomDayWrap" title="Nhập số ngày bất kỳ (VD: 8, 9, 11, 12...)">
              <span class="dengue-custom-day-prefix">N</span>
              <input type="number" id="cdpDengueCustomDay" class="dengue-custom-day-input" min="1" max="60" inputmode="numeric" placeholder=">10"
                oninput="window.patientController.handlePopoverDengueCustomDayInput(this.value)">
            </label>
          </div>
          <div id="cdpPreviewBox" class="cdp-preview"></div>
        </div>
        <div class="cdp-footer">
          <button type="button" class="btn btn-subtle btn-sm" style="color:#dc2626;" onclick="window.patientController.clearPopoverDengue()">Xóa ngày</button>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.patientController.closeClinicalDatePopover()">Đóng</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="window.patientController.saveClinicalDatePopover()">Lưu</button>
          </div>
        </div>
      `;
    } else if (mode === 'antibiotic') {
      const existingCourses = Array.isArray(p.antibiotic_courses) && p.antibiotic_courses.length > 0
        ? p.antibiotic_courses.map(c => ({ ...c }))
        : [];
      let courses = [...existingCourses];

      // Nếu bấm vào pill KS tự nhận diện chưa được ghim trong antibiotic_courses, tự thêm sẵn dòng để lưu 1 chạm
      if (presetAbx && presetAbx.name) {
        const normTarget = (presetAbx.name || '').trim().toLowerCase();
        const alreadyIn = courses.some(c => (c.name || '').trim().toLowerCase() === normTarget);
        if (!alreadyIn) {
          courses.push({
            id: `abx_${Date.now()}_preset`,
            name: presetAbx.name,
            start_date: presetAbx.startIso || todayIso
          });
        }
      } else if (courses.length === 0) {
        // Nếu chưa có KS nào được ghim, tự động gợi ý các KS đang nhận diện trong Y lệnh
        const detected = this.getAntibioticCoursesInfo(p);
        if (detected.length > 0) {
          courses = detected.map((d, i) => ({
            id: `abx_${Date.now()}_${i}`,
            name: d.displayName || '',
            start_date: d.startIso || todayIso
          }));
        }
      }

      if (courses.length === 0) {
        courses = [{ id: `abx_${Date.now()}`, name: '', start_date: todayIso }];
      }
      const rowsHtml = courses.map((c, idx) => this._buildPopoverAbxRowHtml(c, idx)).join('');
      pop.innerHTML = `
        <div class="cdp-header">
          <span>💊 Theo dõi ngày Kháng sinh</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeClinicalDatePopover()">&times;</button>
        </div>
        <div class="cdp-patient-sub">${this.escape(p.ten || '')} ${p.phong_giuong ? `· ${this.escape(p.phong_giuong)}` : ''}</div>
        <div class="cdp-body">
          <div id="cdpAbxList" class="cdp-abx-list">${rowsHtml}</div>
          <button type="button" class="cdp-add-abx-btn" onclick="window.patientController.addPopoverAbxRow()">+ Thêm kháng sinh</button>
        </div>
        <div class="cdp-footer">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.patientController.closeClinicalDatePopover()">Đóng</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.patientController.saveClinicalDatePopover()">Lưu</button>
        </div>
      `;
    }

    document.body.appendChild(pop);

    // Định vị thông minh cạnh phần tử vừa bấm (không tràn viewport)
    const rect = anchorEl?.getBoundingClientRect?.();
    const popRect = pop.getBoundingClientRect();
    let top = rect ? (rect.bottom + 6) : 120;
    let left = rect ? rect.left : Math.max(12, (window.innerWidth - popRect.width) / 2);

    if (left + popRect.width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popRect.width - 12);
    }
    if (top + popRect.height > window.innerHeight - 12) {
      top = Math.max(12, (rect ? rect.top - popRect.height - 6 : window.innerHeight - popRect.height - 12));
    }
    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(left)}px`;

    if (mode === 'admission') {
      const inp = document.getElementById('cdpAdmissionInput');
      inp?.addEventListener('change', () => this.updatePopoverPreview());
      this.updatePopoverPreview();
    } else if (mode === 'weight') {
      const inp = document.getElementById('cdpWeightInput');
      if (inp) {
        inp.focus();
        inp.select();
      }
    } else if (mode === 'dengue') {
      this.updatePopoverPreview();
    }

    this._clinicalPopoverOutsideHandler = (ev) => {
      if (!pop.contains(ev.target) && (!anchorEl || !anchorEl.contains(ev.target))) {
        this.closeClinicalDatePopover();
      }
    };
    this._clinicalPopoverKeyHandler = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this.closeClinicalDatePopover();
      } else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        this.saveClinicalDatePopover();
      }
    };
    setTimeout(() => {
      document.addEventListener('mousedown', this._clinicalPopoverOutsideHandler, true);
      document.addEventListener('keydown', this._clinicalPopoverKeyHandler, true);
    }, 0);
  }

  _buildPopoverAbxRowHtml(course = {}, idx = 0) {
    const id = this.escape(course.id || `abx_${Date.now()}_${idx}`);
    const name = this.escape(course.name || '');
    const startIso = this.parseClinicalDateToIso(course.start_date) || this.getTodayIso();
    const dayNum = this.calcCalendarDayNumber(startIso);
    const level = dayNum >= 14 ? 'danger' : (dayNum >= 7 ? 'warn' : (dayNum >= 1 ? 'normal' : 'neutral'));
    const dayLabel = dayNum >= 1 ? `N${dayNum}` : 'Dự kiến';
    return `
      <div class="cdp-abx-row" data-abx-id="${id}">
        <input type="text" class="form-control cdp-abx-name" list="commonAntibioticsDatalist"
          value="${name}" placeholder="Tên KS (tùy chọn)">
        <input type="date" class="form-control cdp-abx-date" value="${this.escape(startIso)}"
          onchange="window.patientController.updatePopoverAbxBadge(this)">
        <span class="abx-day-live-badge pill-abx-${level}">${this.escape(dayLabel)}</span>
        <button type="button" class="btn-abx-remove" title="Xóa"
          onclick="this.closest('.cdp-abx-row')?.remove()">&times;</button>
      </div>
    `;
  }

  addPopoverAbxRow() {
    const listEl = document.getElementById('cdpAbxList');
    if (!listEl) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = this._buildPopoverAbxRowHtml({
      id: `abx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: '',
      start_date: this.getTodayIso()
    }, listEl.children.length);
    const row = wrap.firstElementChild;
    if (row) {
      listEl.appendChild(row);
      row.querySelector('.cdp-abx-name')?.focus();
    }
  }

  updatePopoverAbxBadge(dateEl) {
    const row = dateEl?.closest('.cdp-abx-row');
    const badge = row?.querySelector('.abx-day-live-badge');
    if (!badge) return;
    const startIso = this.parseClinicalDateToIso(dateEl.value);
    badge.className = 'abx-day-live-badge';
    if (!startIso) {
      badge.classList.add('pill-abx-neutral');
      badge.textContent = '—';
      return;
    }
    const dayNum = this.calcCalendarDayNumber(startIso);
    const level = dayNum >= 14 ? 'danger' : (dayNum >= 7 ? 'warn' : (dayNum >= 1 ? 'normal' : 'neutral'));
    badge.classList.add(`pill-abx-${level}`);
    badge.textContent = dayNum >= 1 ? `N${dayNum}` : 'Dự kiến';
  }

  setPopoverDengueDay(dayNum) {
    const n = parseInt(dayNum, 10);
    if (!Number.isFinite(n) || n < 1) return;
    const dateEl = document.getElementById('cdpDengueDateInput');
    if (dateEl) dateEl.value = this.shiftIsoDate(this.getTodayIso(), -(n - 1));
    const customInput = document.getElementById('cdpDengueCustomDay');
    if (customInput && n <= 10 && document.activeElement !== customInput) {
      customInput.value = '';
    }
    this.updatePopoverPreview();
  }

  handlePopoverDengueCustomDayInput(rawVal) {
    const clean = String(rawVal || '').trim();
    if (!clean) return;
    const n = parseInt(clean, 10);
    if (!Number.isFinite(n) || n < 1 || n > 60) return;
    this.setPopoverDengueDay(n);
  }

  clearPopoverDengue() {
    const dateEl = document.getElementById('cdpDengueDateInput');
    const sessEl = document.getElementById('cdpDengueSessionSelect');
    const customInput = document.getElementById('cdpDengueCustomDay');
    if (dateEl) dateEl.value = '';
    if (sessEl) sessEl.value = '';
    if (customInput) customInput.value = '';
    this.updatePopoverPreview();
  }

  updatePopoverPreview() {
    const pop = document.getElementById('clinicalDatePopover');
    const preview = document.getElementById('cdpPreviewBox');
    if (!pop || !preview) return;
    const mode = pop.dataset.mode;

    if (mode === 'admission') {
      const iso = this.parseClinicalDateToIso(document.getElementById('cdpAdmissionInput')?.value || '');
      if (!iso) {
        preview.textContent = 'Chưa đặt ngày nhập viện';
        return;
      }
      const info = this.getAdmissionDateInfo({ ngay_nhap_vien: iso });
      preview.textContent = info ? info.tooltip : '';
    } else if (mode === 'dengue') {
      const iso = this.parseClinicalDateToIso(document.getElementById('cdpDengueDateInput')?.value || '');
      const sess = document.getElementById('cdpDengueSessionSelect')?.value || '';
      const btns = pop.querySelectorAll('#cdpQuickDays .cdp-day-btn');
      const customInput = document.getElementById('cdpDengueCustomDay');
      const customWrap = document.getElementById('cdpDengueCustomDayWrap');
      btns.forEach(b => b.classList.remove('active'));
      if (customWrap) customWrap.classList.remove('active');
      if (!iso) {
        if (customInput && document.activeElement !== customInput) customInput.value = '';
        preview.innerHTML = 'Chưa chọn ngày khởi phát sốt SXH';
        return;
      }
      const info = this.getDengueDayInfo({ dengue_onset_date: iso, dengue_onset_session: sess });
      if (!info) return;
      let matchedBtn = false;
      btns.forEach(b => {
        if (Number(b.dataset.day) === info.dayNum) {
          b.classList.add('active');
          matchedBtn = true;
        }
      });
      if (customInput) {
        if (!matchedBtn && info.dayNum >= 1) {
          if (document.activeElement !== customInput) customInput.value = String(info.dayNum);
          if (customWrap) customWrap.classList.add('active');
        } else if (document.activeElement !== customInput) {
          customInput.value = '';
        }
      }
      const todayShort = this.formatClinicalIsoToDMY(this.getTodayIso(), true);
      preview.innerHTML = info.dayNum >= 1
        ? `<span class="dengue-preview-pill pill-dengue-${info.level}">🦟 Hôm nay (${todayShort}): <strong>Ngày ${info.dayNum}</strong> · ${this.escape(info.phaseLabel)}</span>`
        : `Ngày khởi phát: ${this.escape(info.onsetDMY)}`;
    }
  }

  async saveClinicalDatePopover() {
    const pop = document.getElementById('clinicalDatePopover');
    if (!pop) return;
    const patientId = pop.dataset.patientId;
    const mode = pop.dataset.mode;
    const p = this.patientList.find(item => item.id === patientId);
    if (!p) {
      this.closeClinicalDatePopover();
      return;
    }

    const patch = {};
    if (mode === 'admission') {
      patch.ngay_nhap_vien = this.parseClinicalDateToIso(document.getElementById('cdpAdmissionInput')?.value || '');
    } else if (mode === 'weight') {
      const parsedW = this.parseWeightKg(document.getElementById('cdpWeightInput')?.value);
      patch.can_nang = parsedW;
      const nextVitals = { ...(p.vitals || {}) };
      if (parsedW !== null) nextVitals.weight = parsedW;
      else delete nextVitals.weight;
      patch.vitals = nextVitals;
    } else if (mode === 'dengue') {
      patch.dengue_onset_date = this.parseClinicalDateToIso(document.getElementById('cdpDengueDateInput')?.value || '');
      patch.dengue_onset_session = document.getElementById('cdpDengueSessionSelect')?.value || '';
      if (patch.dengue_onset_date && p.chan_doan && window.DiagnosisEngine) {
        const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
        const dayNum = this.calcCalendarDayNumber(patch.dengue_onset_date, refIso);
        if (dayNum >= 1) {
          const synced = window.DiagnosisEngine.syncDengueDayInText(p.chan_doan, dayNum);
          if (synced.changed) {
            patch.chan_doan = synced.text;
          }
        }
      }
    } else if (mode === 'antibiotic') {
      const rows = Array.from(pop.querySelectorAll('#cdpAbxList .cdp-abx-row'));
      const courses = [];
      rows.forEach((row, idx) => {
        const startIso = this.parseClinicalDateToIso(row.querySelector('.cdp-abx-date')?.value || '');
        if (!startIso) return;
        const name = String(row.querySelector('.cdp-abx-name')?.value || '').trim();
        courses.push({
          id: row.dataset.abxId || `abx_${Date.now()}_${idx}`,
          name,
          start_date: startIso
        });
      });
      patch.antibiotic_courses = courses;
    }

    this.closeClinicalDatePopover();
    await this.updatePatient(patientId, patch);
    if (window.updateSaveStatus) {
      const label = mode === 'admission'
        ? 'ngày nhập viện'
        : (mode === 'weight'
          ? 'cân nặng (CN)'
          : (mode === 'dengue' ? 'ngày bệnh SXH Dengue' : 'ngày sử dụng kháng sinh'));
      window.updateSaveStatus(`✓ Đã cập nhật ${label}`);
    }
  }

  // ==============================================================================
  // POPOVER BỔ SUNG NHANH 1 CHẠM & TRA CÚ PHÁP CỘT CHẨN ĐOÁN (DIAGNOSIS ENGINE)
  // ==============================================================================

  closeDiagnosisFixPopover() {
    const existing = document.getElementById('diagnosisFixPopover');
    if (existing) existing.remove();
    if (this._diagFixOutsideHandler) {
      document.removeEventListener('mousedown', this._diagFixOutsideHandler, true);
      this._diagFixOutsideHandler = null;
    }
    if (this._diagFixKeyHandler) {
      document.removeEventListener('keydown', this._diagFixKeyHandler, true);
      this._diagFixKeyHandler = null;
    }
  }

  _positionFloatingPopover(pop, anchorEl) {
    const rect = anchorEl?.getBoundingClientRect?.();
    const popRect = pop.getBoundingClientRect();
    let top = rect ? (rect.bottom + 6) : 120;
    let left = rect ? rect.left : Math.max(12, (window.innerWidth - popRect.width) / 2);

    if (left + popRect.width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popRect.width - 12);
    }
    if (top + popRect.height > window.innerHeight - 12) {
      top = Math.max(12, (rect ? rect.top - popRect.height - 6 : window.innerHeight - popRect.height - 12));
    }
    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(left)}px`;
  }

  openDiagnosisFixPopover(anchorEl, patientId, lineIndex, fixType, isModal = false) {
    if (!window.DiagnosisEngine) return;
    this.closeDiagnosisFixPopover();
    this.closeClinicalDatePopover?.();

    const DE = window.DiagnosisEngine;
    const pop = document.createElement('div');
    pop.id = 'diagnosisFixPopover';
    pop.className = 'clinical-date-popover diag-fix-popover';
    pop.dataset.patientId = patientId || '';
    pop.dataset.lineIndex = String(lineIndex);
    pop.dataset.fixType = fixType;
    pop.dataset.isModal = isModal ? '1' : '0';

    if (fixType === 'infection_source') {
      const sourceBtns = DE.INFECTION_SOURCES.map(s => `
        <button type="button" class="dfp-chip-btn"
          onclick="window.patientController.applyDiagnosisFixFromPopover('infection_source', { sourceText: '${this.escape(s.text)}', noPrefix: ${s.noPrefix ? 'true' : 'false'} })">
          ${this.escape(s.label)}
        </button>
      `).join('');

      pop.innerHTML = `
        <div class="cdp-header">
          <span class="cdp-title">🦠 Chọn nhanh ngõ vào nhiễm trùng</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeDiagnosisFixPopover()" aria-label="Đóng">&times;</button>
        </div>
        <div class="cdp-body">
          <label class="dfp-check-row">
            <input type="checkbox" id="dfpInfSuspected" checked>
            <span>Ghi dạng <strong>"nghĩ từ ..."</strong> (bỏ tích để ghi <strong>"từ ..."</strong>)</span>
          </label>
          <div class="dfp-chip-grid">${sourceBtns}</div>
          <div class="dfp-custom-row">
            <input type="text" id="dfpCustomSource" class="form-control cdp-input" placeholder="Hoặc gõ ngõ vào khác (VD: vết thương bàn chân)..."
              onkeydown="if(event.key==='Enter'){event.preventDefault(); window.patientController.applyDiagnosisFixFromPopover('infection_source', { custom: true });}">
            <button type="button" class="btn btn-primary btn-sm"
              onclick="window.patientController.applyDiagnosisFixFromPopover('infection_source', { custom: true })">Chèn</button>
          </div>
        </div>
      `;
    } else if (fixType === 'dengue_day') {
      const dayBtns = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `
        <button type="button" class="btn-quick-day ${n >= 4 && n <= 6 ? 'is-critical-day' : ''}"
          onclick="window.patientController.applyDiagnosisFixFromPopover('dengue_day', { dayNum: ${n} })">N${n}</button>
      `).join('');

      pop.innerHTML = `
        <div class="cdp-header">
          <span class="cdp-title">🦟 Chọn ngày bệnh SXH Dengue</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeDiagnosisFixPopover()" aria-label="Đóng">&times;</button>
        </div>
        <div class="cdp-body">
          <div class="dfp-mod-row">
            <span class="dfp-sub-label">Mốc trong ngày (tùy chọn):</span>
            <div class="dfp-mod-pills">
              <label class="dfp-radio-pill"><input type="radio" name="dfpDengueMod" value="" checked><span>Bình thường</span></label>
              <label class="dfp-radio-pill"><input type="radio" name="dfpDengueMod" value="đầu"><span>Đầu N...</span></label>
              <label class="dfp-radio-pill"><input type="radio" name="dfpDengueMod" value="giữa"><span>Giữa N...</span></label>
              <label class="dfp-radio-pill"><input type="radio" name="dfpDengueMod" value="cuối"><span>Cuối N...</span></label>
            </div>
          </div>
          <div class="cdp-quick-days">${dayBtns}</div>
          <div class="cdp-preview">Tự động điền N... vào Chẩn đoán &amp; kích hoạt nhảy ngày tự động mỗi 0h.</div>
        </div>
      `;
    } else if (fixType === 'dengue_severe_type') {
      const organChecks = DE.DENGUE_ORGAN_LIST.map(o => `
        <label class="dfp-organ-pill"><input type="checkbox" class="dfp-organ-cb" value="${this.escape(o)}"><span>${this.escape(o)}</span></label>
      `).join('');

      pop.innerHTML = `
        <div class="cdp-header">
          <span class="cdp-title">🚨 Chọn thể SXH Dengue nặng (có thể nhiều thể)</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeDiagnosisFixPopover()" aria-label="Đóng">&times;</button>
        </div>
        <div class="cdp-body">
          <label class="dfp-check-row"><input type="checkbox" class="dfp-sev-cb" value="shock"><span><strong>Thể sốc</strong> (Sốc SXH Dengue)</span></label>
          <label class="dfp-check-row"><input type="checkbox" class="dfp-sev-cb" value="organ" onchange="document.getElementById('dfpOrganPickerWrap').style.display = this.checked ? 'block' : 'none'"><span><strong>Thể suy tạng</strong> (chọn tạng suy bên dưới)</span></label>
          <div id="dfpOrganPickerWrap" class="dfp-organ-wrap" style="display: none;">
            <div class="dfp-chip-grid">${organChecks}</div>
            <input type="text" id="dfpCustomOrgan" class="form-control cdp-input" placeholder="Tạng khác (nếu có)..." style="margin-top: 6px;">
          </div>
          <label class="dfp-check-row"><input type="checkbox" class="dfp-sev-cb" value="bleeding"><span><strong>Thể xuất huyết nặng</strong></span></label>
        </div>
        <div class="cdp-footer">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.patientController.closeDiagnosisFixPopover()">Hủy</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.patientController.applyDiagnosisFixFromPopover('dengue_severe_type', {})">Chèn thể nặng</button>
        </div>
      `;
    } else if (fixType === 'dengue_organ') {
      const organChecks = DE.DENGUE_ORGAN_LIST.map(o => `
        <label class="dfp-organ-pill"><input type="checkbox" class="dfp-organ-cb" value="${this.escape(o)}"><span>${this.escape(o)}</span></label>
      `).join('');

      pop.innerHTML = `
        <div class="cdp-header">
          <span class="cdp-title">🚨 Ghi rõ tạng suy (SXHD thể suy tạng)</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeDiagnosisFixPopover()" aria-label="Đóng">&times;</button>
        </div>
        <div class="cdp-body">
          <div class="dfp-chip-grid">${organChecks}</div>
          <input type="text" id="dfpCustomOrgan" class="form-control cdp-input" placeholder="Hoặc gõ tên tạng (VD: gan, thận)..." style="margin-top: 6px;"
            onkeydown="if(event.key==='Enter'){event.preventDefault(); window.patientController.applyDiagnosisFixFromPopover('dengue_organ', {});}">
        </div>
        <div class="cdp-footer">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.patientController.closeDiagnosisFixPopover()">Hủy</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.patientController.applyDiagnosisFixFromPopover('dengue_organ', {})">Cập nhật</button>
        </div>
      `;
    } else if (DE.CORE_DISEASE_OPTIONS && DE.CORE_DISEASE_OPTIONS[fixType]) {
      const cfg = DE.CORE_DISEASE_OPTIONS[fixType];
      const btns = cfg.options.map(opt => `
        <button type="button" class="dfp-chip-btn"
          onclick="window.patientController.applyDiagnosisFixFromPopover('${this.escape(fixType)}', { value: '${this.escape(opt)}' })">
          ${this.escape(opt)}
        </button>
      `).join('');

      pop.innerHTML = `
        <div class="cdp-header">
          <span class="cdp-title">${this.escape(cfg.title)}</span>
          <button type="button" class="cdp-close" onclick="window.patientController.closeDiagnosisFixPopover()" aria-label="Đóng">&times;</button>
        </div>
        <div class="cdp-body">
          <div class="dfp-chip-grid">${btns}</div>
          <div class="dfp-custom-row">
            <input type="text" id="dfpCustomCoreVal" class="form-control cdp-input" placeholder="${this.escape(cfg.placeholder || 'Hoặc gõ nội dung khác...')}"
              onkeydown="if(event.key==='Enter'){event.preventDefault(); window.patientController.applyDiagnosisFixFromPopover('${this.escape(fixType)}', { custom: true });}">
            <button type="button" class="btn btn-primary btn-sm"
              onclick="window.patientController.applyDiagnosisFixFromPopover('${this.escape(fixType)}', { custom: true })">Chèn</button>
          </div>
        </div>
      `;
    }

    document.body.appendChild(pop);
    this._positionFloatingPopover(pop, anchorEl);

    this._diagFixOutsideHandler = (ev) => {
      if (!pop.contains(ev.target) && (!anchorEl || !anchorEl.contains(ev.target))) {
        this.closeDiagnosisFixPopover();
      }
    };
    this._diagFixKeyHandler = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this.closeDiagnosisFixPopover();
      }
    };
    setTimeout(() => {
      document.addEventListener('mousedown', this._diagFixOutsideHandler, true);
      document.addEventListener('keydown', this._diagFixKeyHandler, true);
    }, 0);
  }

  async applyDiagnosisFixFromPopover(fixType, opts = {}) {
    const pop = document.getElementById('diagnosisFixPopover');
    if (!pop || !window.DiagnosisEngine) return;

    const patientId = pop.dataset.patientId;
    const lineIndex = parseInt(pop.dataset.lineIndex, 10);
    const isModal = pop.dataset.isModal === '1';

    let payload = {};
    if (fixType === 'infection_source') {
      const suspected = !!document.getElementById('dfpInfSuspected')?.checked;
      const sourceText = opts.custom
        ? (document.getElementById('dfpCustomSource')?.value || '').trim()
        : (opts.sourceText || '');
      if (!sourceText) return;
      payload = { sourceText, suspected, noPrefix: !!opts.noPrefix };
    } else if (fixType === 'dengue_day') {
      const modRadio = pop.querySelector('input[name="dfpDengueMod"]:checked');
      payload = { dayNum: opts.dayNum, modifier: modRadio ? modRadio.value : '' };
    } else if (fixType === 'dengue_severe_type') {
      const types = Array.from(pop.querySelectorAll('.dfp-sev-cb:checked')).map(el => el.value);
      const organs = Array.from(pop.querySelectorAll('.dfp-organ-cb:checked')).map(el => el.value);
      const customOrg = (document.getElementById('dfpCustomOrgan')?.value || '').trim();
      if (customOrg) organs.push(customOrg);
      if (types.length === 0) return;
      payload = { types, organs };
    } else if (fixType === 'dengue_organ') {
      const organs = Array.from(pop.querySelectorAll('.dfp-organ-cb:checked')).map(el => el.value);
      const customOrg = (document.getElementById('dfpCustomOrgan')?.value || '').trim();
      if (customOrg) organs.push(customOrg);
      if (organs.length === 0) return;
      payload = { organs };
    } else if (window.DiagnosisEngine.CORE_DISEASE_OPTIONS?.[fixType]) {
      const val = opts.custom
        ? (document.getElementById('dfpCustomCoreVal')?.value || '').trim()
        : String(opts.value || '').trim();
      if (!val) return;
      payload = { value: val };
    }

    this.closeDiagnosisFixPopover();

    if (isModal) {
      const ta = document.getElementById('editDiagnosis');
      const rich = document.getElementById('editDiagnosisRich');
      if (!ta) return;
      let updated = window.DiagnosisEngine.applyQuickFixToLine(ta.value || '', lineIndex, fixType, payload);
      updated = window.DiagnosisEngine.normalizeDiagnosisText(updated);
      ta.value = updated;
      if (rich) rich.innerHTML = this.formatDiagnosisDisplay(updated);

      if (fixType === 'dengue_day' && payload.dayNum) {
        const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
        const inferred = window.DiagnosisEngine.extractDengueOnsetFromDiagnosis(updated, refIso);
        if (inferred && inferred.onsetIso) {
          const dateEl = document.getElementById('editDengueOnsetDate');
          const sessEl = document.getElementById('editDengueOnsetSession');
          if (dateEl) dateEl.value = inferred.onsetIso;
          if (sessEl && inferred.suggestedSession) sessEl.value = inferred.suggestedSession;
          this.handleModalDengueDateChange(true);
        }
      }
      this.updateModalDiagnosisMetricsPreview();
      return;
    }

    // Chế độ chỉnh trực tiếp trên Bảng / Thẻ Mobile
    const p = this.patientList.find(item => item.id === patientId);
    if (!p) return;

    let updated = window.DiagnosisEngine.applyQuickFixToLine(p.chan_doan || '', lineIndex, fixType, payload);
    updated = window.DiagnosisEngine.normalizeDiagnosisText(updated);

    const patch = { chan_doan: updated };
    if (fixType === 'dengue_day' && payload.dayNum) {
      const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
      const inferred = window.DiagnosisEngine.extractDengueOnsetFromDiagnosis(updated, refIso);
      if (inferred && inferred.onsetIso) {
        patch.dengue_onset_date = inferred.onsetIso;
        if (inferred.suggestedSession) patch.dengue_onset_session = inferred.suggestedSession;
      }
    }

    await this.updatePatient(patientId, patch);
    if (window.updateSaveStatus) {
      window.updateSaveStatus('✓ Đã bổ sung chi tiết Chẩn đoán');
    }
  }

  openDiagnosisSyntaxHelp(anchorEl) {
    this.closeDiagnosisFixPopover();
    this.closeClinicalDatePopover?.();

    const pop = document.createElement('div');
    pop.id = 'diagnosisFixPopover';
    pop.className = 'clinical-date-popover diag-fix-popover diag-syntax-help-pop';
    pop.innerHTML = `
      <div class="cdp-header">
        <span class="cdp-title">⚡ Cú pháp thông minh cột Chẩn đoán (A)</span>
        <button type="button" class="cdp-close" onclick="window.patientController.closeDiagnosisFixPopover()" aria-label="Đóng">&times;</button>
      </div>
      <div class="cdp-body diag-help-body">
        <div class="diag-help-sec">
          <div class="diag-help-title">1. Phân loại 03 nhóm (mỗi dòng 1 chẩn đoán)</div>
          <div><span class="diag-cat-tag diag-cat-primary">[Chính]</span> Gõ <code>c:</code> hoặc <code>chính:</code> (mặc định nếu không ghi)</div>
          <div><span class="diag-cat-tag diag-cat-acute">[Cấp]</span> Gõ <code>cấp:</code>, <code>vđ:</code> hoặc <code>+ </code> đầu dòng</div>
          <div><span class="diag-cat-tag diag-cat-chronic">[Kèm]</span> Gõ <code>kèm:</code>, <code>mạn:</code> hoặc <code>/ </code> đầu dòng</div>
        </div>
        <div class="diag-help-sec">
          <div class="diag-help-title">2. Chẩn đoán Theo dõi (chưa xác định)</div>
          <div>Gõ <code>TD</code>, <code>T/d</code> hoặc <code>Theo dõi</code> → không bắt buộc chi tiết</div>
          <div class="diag-help-ex">VD: <em>TD đái tháo đường típ 2</em> · <em>T/d SXHD</em></div>
        </div>
        <div class="diag-help-sec">
          <div class="diag-help-title">3. Chẩn đoán xác định (tự bung &amp; nhắc thiếu)</div>
          <div>• <code>NT</code> / <code>NTH</code> → cần rõ ngõ vào (VD: <em>NTH, nghĩ từ đường tiết niệu</em>)</div>
          <div>• <code>SXHD</code> → rõ ngày (<code>N5</code>, <code>cuối N5</code> → <strong>tự nhảy ngày 0h</strong>) + phân độ:</div>
          <div class="diag-help-sub">– Không ghi gì: tự hiểu không DHCB</div>
          <div class="diag-help-sub">– <code>có DHCB (...)</code>: có dấu hiệu cảnh báo</div>
          <div class="diag-help-sub">– <code>nặng</code>: rõ thể (thể sốc, thể suy tạng [tạng gì], thể xuất huyết nặng)</div>
          <div>• <code>VP</code> / <code>VPCD</code> / <code>VPBV</code> → rõ phân loại &amp; mức độ</div>
          <div>• <code>VGC</code> → rõ căn nguyên · <code>XG</code> → rõ Child-Pugh &amp; nguyên nhân</div>
          <div>• <code>VMN</code> → rõ căn nguyên · <code>VMTB</code> → rõ vị trí giải phẫu</div>
          <div>• <code>COPD đợt cấp</code> / <code>Cơn hen</code> → rõ mức độ (bệnh nền ổn định không nhắc)</div>
          <div>• <strong>Bệnh nền cần chú ý:</strong> <code>CKD</code> (rõ G1–G5) · <code>Suy tim</code> (NYHA/EF) · <code>VGB mạn</code> (điều trị) · <code>Cơn THA</code> · <code>DKA/HHS/Hạ ĐH</code></div>
        </div>
      </div>
    `;

    document.body.appendChild(pop);
    this._positionFloatingPopover(pop, anchorEl);

    this._diagFixOutsideHandler = (ev) => {
      if (!pop.contains(ev.target) && (!anchorEl || !anchorEl.contains(ev.target))) {
        this.closeDiagnosisFixPopover();
      }
    };
    this._diagFixKeyHandler = (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this.closeDiagnosisFixPopover();
      }
    };
    setTimeout(() => {
      document.addEventListener('mousedown', this._diagFixOutsideHandler, true);
      document.addEventListener('keydown', this._diagFixKeyHandler, true);
    }, 0);
  }

  saveLocalCache(options = {}) {
    const { doctor, isAll } = this.getEffectiveDoctor();
    const curIso = window.supabaseService ? window.supabaseService.formatDateToISO(this.currentDate) : this.currentDate;
    const isToday = (curIso === this.getTodayIso());

    if (isAll) {
      const partitionMap = {};
      const allDocs = window.authController?.getKnownDoctors?.() || [];
      allDocs.forEach(d => {
        if (d?.id) partitionMap[d.id] = [];
      });
      this.patientList.forEach(p => {
        let matchedDoc = null;
        if (window.supabaseService?.matchesDoctorWorkspace) {
          matchedDoc = allDocs.find(d => window.supabaseService.matchesDoctorWorkspace(p, d)) || null;
        }
        const dId = matchedDoc?.id || p.doctor_id || p.handover_by_id || 'doc_dongnh';
        if (!partitionMap[dId]) partitionMap[dId] = [];
        partitionMap[dId].push(p);
      });
      Object.keys(partitionMap).forEach(dId => {
        if (isToday) {
          localStorage.setItem(this.getDoctorSpaceKey(dId), JSON.stringify(partitionMap[dId]));
        }
        localStorage.setItem(this.getDoctorSpaceKey(dId, this.currentDate), JSON.stringify(partitionMap[dId]));
      });
    } else {
      // Chỉ lưu vào không gian riêng những ca thuộc bác sĩ hiện tại (tránh lưu nhầm ca vừa chuyển sang BS khác qua quickAssignDoctor)
      const scopedList = window.supabaseService?.matchesDoctorWorkspace
        ? this.patientList.filter(p => !p?.doctor_id || window.supabaseService.matchesDoctorWorkspace(p, doctor))
        : this.patientList;
      const key = this.getDoctorSpaceKey(doctor.id);
      if (isToday) {
        localStorage.setItem(key, JSON.stringify(scopedList));
        if (doctor.id === 'doc_dongnh' || window.authController?.isDongAdmin?.(doctor)) {
          localStorage.setItem(CONFIG.STORAGE_KEYS.PATIENT_DATA, JSON.stringify(scopedList));
        }
      }
      localStorage.setItem(this.getDoctorSpaceKey(doctor.id, this.currentDate), JSON.stringify(scopedList));
    }
    // Ghi nhớ mốc ngày hoạt động gần nhất theo từng tài khoản (trừ khi caller yêu cầu hoãn để không chặn auto-rollover offline)
    if (isToday && options.updateLastActiveDate !== false) {
      this.setLastActiveDate(this.getTodayIso(), isAll ? 'all' : doctor.id);
    }
    this.updateStorageHudUI();
  }

  // ==============================================================================
  // QUẢN LÝ NGÀY LÀM VIỆC & XEM LỊCH SỬ NGÀY CŨ (BẢO TOÀN DỮ LIỆU)
  // ==============================================================================
  async changeReportDate(targetDateStr) {
    if (!targetDateStr) return;
    // Đẩy hết các thay đổi đang gõ dở (debounce) của ngày hiện tại trước khi đổi sang ngày khác
    await this.flushPendingAutoSaves();
    const todayDMY = this.getTodayDMY();
    const todayIso = this.getTodayIso();

    // Chuẩn hóa sang DMY và ISO
    let cleanDMY = String(targetDateStr).trim();
    let isoDate = todayIso;

    if (window.supabaseService) {
      isoDate = window.supabaseService.formatDateToISO(cleanDMY);
      const [y, m, d] = isoDate.split('-');
      cleanDMY = `${d}/${m}/${y}`;
    }

    const isToday = (isoDate === todayIso);
    this.currentDate = cleanDMY;

    const repInput = document.getElementById('reportDate');
    if (repInput) repInput.value = cleanDMY;

    const nativePicker = document.getElementById('nativeDatePicker');
    if (nativePicker) nativePicker.value = isoDate;

    const mobSummaryDate = document.getElementById('mobileSummaryDate');
    if (mobSummaryDate) mobSummaryDate.innerText = cleanDMY;

    // Cập nhật nhãn badge hôm nay / ngày cũ
    const todayBadge = document.querySelector('.badge-today-pill');
    if (todayBadge) {
      if (isToday) {
        todayBadge.innerHTML = '<span class="today-dot" aria-hidden="true"></span>Hôm nay';
        todayBadge.title = 'Danh sách ngày hôm nay';
        todayBadge.classList.remove('badge-history-date');
      } else {
        todayBadge.innerHTML = '<span class="today-dot" aria-hidden="true"></span>Về hôm nay';
        todayBadge.title = `Đang xem lịch sử ${cleanDMY}. Bấm để quay về Hôm nay.`;
        todayBadge.classList.add('badge-history-date');
      }
    }

    if (window.medWardApp && typeof window.medWardApp.updatePrintDateNote === 'function') {
      window.medWardApp.updatePrintDateNote();
    }

    // Tải danh sách của ngày được chọn
    await this.reloadFromSource(true, cleanDMY);

    if (isToday) {
      if (window.showToast) window.showToast(`📅 Đang làm việc trên danh sách: Hôm nay (${todayDMY})`);
      if (window.updateSaveStatus) window.updateSaveStatus(`🟢 Hôm nay: ${todayDMY}`);
    } else {
      if (window.showToast) window.showToast(`📅 Đang xem danh sách ngày cũ: ${cleanDMY}`);
      if (window.updateSaveStatus) window.updateSaveStatus(`📅 Ngày cũ: ${cleanDMY}`);
    }
  }

  async goToToday() {
    await this.changeReportDate(this.getTodayDMY());
  }

  // TÍNH TOÁN DUNG LƯỢNG LƯU TRỮ 100MB CHO TỪNG TÀI KHOẢN (SAVE SLOT HUD)
  calculateDoctorStorageUsage(targetDocId = null) {
    const activeDoc = window.authController?.getActiveDoctor?.() || CONFIG.DEFAULT_DEMO_DOCTOR;
    const doc = targetDocId
      ? (window.authController?.getKnownDoctors?.()?.find(d => d.id === targetDocId || d.username === targetDocId) || { id: targetDocId, full_name: 'Bác sĩ', storage_limit_mb: 100 })
      : activeDoc;
    const docId = doc.id || 'doc_dongnh';

    const spaceKey = this.getDoctorSpaceKey(docId);
    const patientsJson = localStorage.getItem(spaceKey) || '[]';
    const patientsBytes = new Blob([patientsJson]).size;

    let logsBytes = 0;
    try {
      const allLogs = JSON.parse(localStorage.getItem(CONFIG.STORAGE_KEYS.HANDOVER_LOGS) || '[]');
      const docLogs = allLogs.filter(l => l.doctor_id === docId || l.doctor_name === doc.full_name || l.handover_by === doc.full_name);
      logsBytes = new Blob([JSON.stringify(docLogs)]).size;
    } catch (e) {}

    const profileBytes = new Blob([JSON.stringify(doc)]).size;
    const totalBytes = patientsBytes + logsBytes + profileBytes;
    const maxBytes = (doc.storage_limit_mb || CONFIG.STORAGE_LIMIT_MB || 100) * 1024 * 1024;
    const percentNum = (totalBytes / maxBytes) * 100;
    const remainingBytes = Math.max(0, maxBytes - totalBytes);

    let patientsCount = 0;
    try { patientsCount = JSON.parse(patientsJson).length; } catch (e) {}

    return {
      docId,
      docName: doc.full_name || 'Bác sĩ',
      role: doc.role || 'doctor',
      isAdmin: window.authController?.isDongAdmin?.(doc),
      totalBytes,
      maxBytes,
      percent: percentNum.toFixed(2),
      percentNum,
      usedFormatted: this.formatBytes(totalBytes),
      maxFormatted: '100 MB',
      remainingFormatted: this.formatBytes(remainingBytes),
      patientsCount,
      patientsBytesFormatted: this.formatBytes(patientsBytes),
      logsBytesFormatted: this.formatBytes(logsBytes),
      profileBytesFormatted: this.formatBytes(profileBytes),
      isNearLimit: percentNum >= 85,
      isFull: percentNum >= 99
    };
  }

  formatBytes(bytes) {
    if (!bytes || bytes === 0) return '0 KB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  // CẬP NHẬT GIAO DIỆN THANH CHỈ BÁO DUNG LƯỢNG 100MB (HEADER & WORKSPACE)
  updateStorageHudUI() {
    const stats = this.calculateDoctorStorageUsage();

    // 1. Header Storage Pill
    const hudEl = document.getElementById('headerStorageHud');
    const textEl = document.getElementById('headerStorageText');
    const barEl = document.getElementById('headerStorageBarFill');

    if (hudEl && textEl && barEl) {
      hudEl.style.display = 'inline-flex';
      textEl.innerText = `${stats.usedFormatted} / 100 MB`;
      const fillW = Math.max(2, Math.min(100, stats.percentNum * 20));
      barEl.style.width = `${fillW}%`;
      hudEl.setAttribute('data-tooltip', `🎮 Dung lượng tài khoản: ${stats.usedFormatted} / 100 MB (${stats.percent}%)\nSố bệnh nhân: ${stats.patientsCount} | Còn trống: ${stats.remainingFormatted}`);
    }

    // 2. Mobile summary storage
    const mobStorageText = document.getElementById('mobileSummaryStorageText');
    if (mobStorageText) {
      mobStorageText.innerText = `${stats.usedFormatted} / 100MB`;
    } else {
      const mobStorage = document.getElementById('mobileSummaryStorage');
      if (mobStorage) {
        mobStorage.innerText = `${stats.usedFormatted} / 100MB`;
      }
    }

    // 3. Workspace tab in AuthModal nếu đang mở
    const wsArea = document.getElementById('workspaceContentArea');
    if (window.authController && wsArea && document.getElementById('authModal')?.classList?.contains('active')) {
      window.authController.renderWorkspaceTab();
    }
  }

  async flushPendingAutoSaves() {
    this.flushActiveInput();
    const entries = Object.entries(this.autoSaveTimers || {});
    if (entries.length === 0) return;

    const { doctor, isAll } = this.getEffectiveDoctor();
    const dirtyIds = new Set();
    entries.forEach(([timerKey, timerId]) => {
      clearTimeout(timerId);
      delete this.autoSaveTimers[timerKey];
      const sepIdx = timerKey.indexOf('::');
      const pid = sepIdx >= 0 ? timerKey.slice(0, sepIdx) : timerKey.split('_')[0];
      if (pid) dirtyIds.add(pid);
    });

    if (dirtyIds.size > 0 && window.supabaseService) {
      const dirtyPatients = this.patientList.filter(p => dirtyIds.has(p.id));
      for (const p of dirtyPatients) {
        await window.supabaseService.savePatient(p, this.currentDate).catch(() => { });
      }
      void doctor;
      void isAll;
    }
  }

  async switchWorkspaceDoctor(docId) {
    await this.flushPendingAutoSaves();
    // Xóa toàn bộ trạng thái RAM tạm của không gian trước (tránh Ctrl+Z / patch Realtime / bộ lọc bị rò sang tài khoản mới)
    this.undoStack = [];
    this.pendingRealtimePatches = [];
    this._inlineEditBefore = new Map();
    this._pendingModalRender = false;
    this.collapsedRooms = new Set();
    this.currentFilterQuery = '';
    this.activeMobileFilter = 'all';
    const deskSearch = document.getElementById('searchInput');
    if (deskSearch) deskSearch.value = '';
    const mobSearch = document.getElementById('mobileSearchInput');
    if (mobSearch) mobSearch.value = '';
    const clearSearchBtn = document.getElementById('btnDesktopClearSearch');
    if (clearSearchBtn) clearSearchBtn.style.display = 'none';

    const activeDoc = window.authController?.getActiveDoctor?.() || CONFIG.DEFAULT_DEMO_DOCTOR;
    const isAdmin = window.authController?.isDongAdmin?.(activeDoc);

    if (!isAdmin && docId !== 'my_space' && docId !== activeDoc.id) {
      this.activeWorkspaceDoctorId = 'my_space';
    } else {
      this.activeWorkspaceDoctorId = docId;
    }

    await this.reloadFromSource(false);
  }

  // ==============================================================================
  // CHUẨN HÓA PHÒNG / GIƯỜNG NGẮN GỌN (VD: D1.14 - G03 -> D1.14-3, Phòng 14 Giường 3 -> 14-3)
  // Lọc sạch toàn bộ các từ: "DỊCH VỤ", "NHIEMDV", "KHOA NHIỄM DỊCH VỤ", "DV", v.v.
  // ==============================================================================
  cleanRoom(r) {
    if (!r) return '';
    let s = String(r).trim();
    const m = s.match(/(D1\.\d+)/i);
    if (m) return m[1].toUpperCase();
    s = s.replace(/^(?:KHOA\s*)?NHI[ỄE]M[\s_.-]*(?:D[ỊI]CH[\s_.-]*V[ỤU]|DV|CLY)?[\s_.:\/-]*/i, '');
    s = s.replace(/(?:D[ỊI]CH[\s_.-]*V[ỤU]|DICHVU|DỊCHVU|DV|CLY)[\s_.:\/-]*$/i, '');
    s = s.replace(/\b(?:D[ỊI]CH[\s_.-]*V[ỤU]|DICHVU|DỊCHVU|DV)\b/gi, '');
    s = s.replace(/^(?:Phòng|Buồng|Phong|Buong|P\.?|B\.?)[\s.:_-]*/i, '');
    s = s.replace(/^d1\./i, 'D1.').trim();
    return s;
  }

  cleanBed(b) {
    if (!b) return '';
    let s = String(b).trim();
    const m = s.match(/[-_Gg]0*([1-9]\d*)$/i) || s.match(/0*([1-9]\d*)$/);
    if (m) return m[1];
    return s;
  }

  cleanRoomBedString(str) {
    if (!str) return '';
    let s = String(str).trim();

    // 1. Loại bỏ các tiền tố khoa, đơn vị, dịch vụ thường gặp trong file xuất bệnh viện (HIS):
    s = s.replace(/^(?:KHOA\s*)?NHI[ỄE]M[\s_.-]*(?:D[ỊI]CH[\s_.-]*V[ỤU]|DV|CLY)?[\s_.:\/-]*/i, '');
    s = s.replace(/(?:D[ỊI]CH[\s_.-]*V[ỤU]|DICHVU|DỊCHVU|DV|CLY)[\s_.:\/-]*$/i, '');
    s = s.replace(/\b(?:KHOA\s*)?NHI[ỄE]M[\s_.-]*(?:D[ỊI]CH[\s_.-]*V[ỤU]|DV|CLY)?\b/gi, ' ');
    s = s.replace(/\b(?:D[ỊI]CH[\s_.-]*V[ỤU]|DICHVU|DỊCHVU)\b/gi, ' ');
    s = s.replace(/\bDV\b/gi, ' ');

    // Loại bỏ các tiền tố buồng / phòng
    s = s.replace(/^(?:Phòng|Buồng|Phong|Buong|P\.?|B\.?)[\s.:_-]*/i, '');
    s = s.replace(/^[\s_.:\/-]+/, '').replace(/[\s_.:\/-]+$/, '').trim();

    if (!s) return '';
    s = s.replace(/^d1\./i, 'D1.');

    // 2. Khớp dạng: Buồng/Phòng - Giường -> Phòng-Giường
    const match = s.match(/^([A-Za-z0-9.]+)\s*[-–—/,\s]\s*(?:(?:Giường|G\.?)\s*)?([0-9A-Za-z]+)$/i);
    if (match) {
      let room = this.cleanRoom(match[1]);
      let bed = this.cleanBed(match[2]);
      return bed ? `${room}-${bed}` : room;
    }

    // 3. Khớp dạng dính liền: D1.01-G03 hoặc D1.01-03 hoặc D1.01-3
    const match2 = s.match(/^([A-Za-z0-9.]+)-G?0*([0-9]+)$/i);
    if (match2) {
      let room = this.cleanRoom(match2[1]);
      let bed = this.cleanBed(match2[2]);
      return bed ? `${room}-${bed}` : room;
    }

    // 4. Khớp dạng 3 phân đoạn chấm: D1.01.01 -> D1.01-1 (D1.01 là phòng, 01 là giường)
    const matchDotBed = s.match(/^([A-Za-z0-9]+\.[0-9]+)\.G?0*([0-9]+)$/i);
    if (matchDotBed) {
      let room = this.cleanRoom(matchDotBed[1]);
      let bed = this.cleanBed(matchDotBed[2]);
      return bed ? `${room}-${bed}` : room;
    }

    // 5. Chỉ có Giường: Giường 03 -> G3
    const match3 = s.match(/^(?:Giường|G\.?)\s*[-_]?\s*0*([0-9]+[A-Za-z]?)$/i);
    if (match3) {
      return `G${match3[1]}`;
    }

    // 6. Chỉ có Phòng: D1.01, 14
    const match4 = s.match(/^([A-Za-z0-9.]+)$/i);
    if (match4) {
      return this.cleanRoom(match4[1]);
    }

    // Dọn dẹp dấu gạch ngang và số 0 thừa
    s = s.replace(/\s*[-–—]\s*/g, '-');
    s = s.replace(/-G0*([1-9]\d*)$/i, '-$1');
    s = s.replace(/-0+([1-9]\d*)$/i, '-$1');
    return s;
  }

  // TÁCH MÃ PHÒNG TỪ CHUỖI PHÒNG-GIƯỜNG (VD: D1.14-3 -> D1.14)
  extractRoomCode(phongGiuongStr) {
    if (!phongGiuongStr) return 'Chưa xếp phòng';
    const str = this.cleanRoomBedString(phongGiuongStr).trim();
    const parts = str.split(/[-–—/]/);
    if (parts.length > 1) {
      return parts[0].trim() || 'Chưa xếp phòng';
    }
    return str || 'Chưa xếp phòng';
  }

  // LẤY BỘ MÀU PHÂN LOẠI BUỒNG THEO MÃ BUỒNG (COLOR-CODED ROOMS)
  getRoomTheme(roomCode) {
    if (window.CONFIG && typeof window.CONFIG.getRoomColorTheme === 'function') {
      return window.CONFIG.getRoomColorTheme(roomCode);
    }
    return { name: 'cerulean', accent: '#0284c7', bg: '#f0f9ff', text: '#0369a1', border: '#bae6fd' };
  }

  // ==============================================================================
  // TÍNH NĂNG 2: XU HƯỚNG DENGUE (HCT & TIỂU CẦU TRENDLINE)
  // ==============================================================================
  isDenguePatient(p) {
    if (!p) return false;
    if (Array.isArray(p.dengue_trends) && p.dengue_trends.length > 0) return true;
    const cd = (p.chan_doan || '').toLowerCase();
    if (/\b(sxh|dengue|sốt\s*xuất\s*huyết|sot\s*xuat\s*huyet|cô\s*đặc\s*máu)\b/i.test(cd)) return true;
    const cls = (p.cls_hien_co || p.cls || '').toLowerCase();
    if ((cls.includes('hct') || cls.includes('hematocrit')) && (cls.includes('tc') || cls.includes('tiểu cầu') || cls.includes('tieu cau'))) return true;
    return false;
  }

  getPatientDengueTrends(p) {
    if (!p) return [];
    if (Array.isArray(p.dengue_trends) && p.dengue_trends.length > 0) {
      return p.dengue_trends;
    }
    // Tự động phân tích từ chuỗi kết quả CLS hiện có nếu chưa có mảng riêng
    const text = `${p.cls_hien_co || ''} ${p.cls || ''}`;
    const hctMatch = text.match(/(?:hct|hematocrit)\s*[:=]?\s*(\d{2}(?:\.\d)?)\s*%?/i);
    const tcMatch = text.match(/(?:tc|tiểu\s*cầu|tieu\s*cau)\s*[:=]?\s*(\d{1,3}(?:\.\d)?)\s*(?:k|nghìn|\.000)?/i);
    if (hctMatch && tcMatch) {
      const hct = parseFloat(hctMatch[1]);
      let tc = parseFloat(tcMatch[1]);
      if (tc < 10 && tc > 0) tc = tc * 100;
      return [{
        id: 'auto-base',
        date: this.currentDate || this.getTodayDMY(),
        time: '08:00',
        hct: hct,
        tc: tc,
        note: 'Mốc ban đầu'
      }];
    }
    return [];
  }

  calculateDengueDelta(trends) {
    if (!trends || trends.length === 0) return null;

    // Sắp xếp mốc theo thứ tự thời gian chuẩn xác
    const sorted = [...trends].sort((a, b) => {
      const parseTime = (item) => {
        const d = item.date || '';
        const t = item.time || '00:00';
        const dParts = d.split(/[\/\-]/);
        const day = dParts[0] || '01';
        const mon = dParts[1] || '01';
        return `2026-${mon.padStart(2, '0')}-${day.padStart(2, '0')}T${t}`;
      };
      return parseTime(a).localeCompare(parseTime(b));
    });

    const latest = sorted[sorted.length - 1];
    const first = sorted[0];
    const prev = sorted.length >= 2 ? sorted[sorted.length - 2] : null;

    const deltaHct = prev ? parseFloat((latest.hct - prev.hct).toFixed(1)) : null;
    const deltaTc = prev ? (latest.tc - prev.tc) : null;
    const percentRise = first.hct > 0 ? parseFloat(((latest.hct - first.hct) / first.hct * 100).toFixed(1)) : 0;

    const isHemoconcentration = percentRise >= 20 || latest.hct >= 45;
    const isSevereThrombocytopenia = latest.tc < 50;
    const isCriticalTc = latest.tc < 20;

    let alertHtml = '';
    if (isCriticalTc) {
      alertHtml = `<div class="trend-box-alert">🚨 BÁO ĐỘNG ĐỎ: Tiểu cầu < 20k (nguy cơ xuất huyết cao)!</div>`;
    } else if (isHemoconcentration) {
      alertHtml = `<div class="trend-box-alert">⚠️ CÔ ĐẶC MÁU (Hct ${latest.hct}% ${percentRise >= 20 ? '+'+percentRise+'%' : ''})!</div>`;
    } else if (isSevereThrombocytopenia) {
      alertHtml = `<div class="trend-box-alert">⚠️ Tiểu cầu thấp (< 50k)!</div>`;
    }

    return {
      latestHct: latest.hct,
      latestTc: latest.tc,
      deltaHct,
      deltaTc,
      percentRise,
      isHemoconcentration,
      isSevereThrombocytopenia,
      isCriticalTc,
      alertHtml
    };
  }

  renderDengueSparklineSvg(trends, width = 140, height = 36) {
    if (!trends || trends.length === 0) {
      return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><text x="50%" y="55%" text-anchor="middle" fill="#94a3b8" font-size="10">Chưa có mốc đo</text></svg>`;
    }

    if (trends.length === 1) {
      const pt = trends[0];
      return `
        <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
          <line x1="8" y1="${height/2}" x2="${width-8}" y2="${height/2}" stroke="#e2e8f0" stroke-dasharray="2,2" stroke-width="1"/>
          <circle cx="22" cy="${height/2 - 4}" r="3.5" fill="#f43f5e" />
          <circle cx="22" cy="${height/2 + 6}" r="3.5" fill="#0284c7" />
          <text x="32" y="${height/2 + 3}" fill="#64748b" font-size="9.5" font-weight="700">${pt.hct}% / ${pt.tc}k</text>
        </svg>
      `;
    }

    const padX = 10;
    const padY = 6;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;
    const n = trends.length;

    const minHct = 30;
    const maxHct = 55;
    const getYHct = (val) => padY + usableH - ((Math.max(minHct, Math.min(maxHct, val)) - minHct) / (maxHct - minHct)) * usableH;

    const minTc = 10;
    const maxTc = 200;
    const getYTc = (val) => padY + usableH - ((Math.max(minTc, Math.min(maxTc, val)) - minTc) / (maxTc - minTc)) * usableH;

    const getX = (idx) => padX + (idx / (n - 1)) * usableW;

    let dHct = '';
    let dTc = '';
    let dotsHct = '';
    let dotsTc = '';

    trends.forEach((t, i) => {
      const x = getX(i);
      const yH = getYHct(t.hct);
      const yT = getYTc(t.tc);

      if (i === 0) {
        dHct += `M ${x.toFixed(1)} ${yH.toFixed(1)}`;
        dTc += `M ${x.toFixed(1)} ${yT.toFixed(1)}`;
      } else {
        dHct += ` L ${x.toFixed(1)} ${yH.toFixed(1)}`;
        dTc += ` L ${x.toFixed(1)} ${yT.toFixed(1)}`;
      }

      const isLast = i === n - 1;
      dotsHct += `<circle cx="${x.toFixed(1)}" cy="${yH.toFixed(1)}" r="${isLast ? 3.5 : 2}" fill="#f43f5e" ${isLast ? 'stroke="#ffffff" stroke-width="1.5"' : ''}/>`;
      dotsTc += `<circle cx="${x.toFixed(1)}" cy="${yT.toFixed(1)}" r="${isLast ? 3.5 : 2}" fill="#0284c7" ${isLast ? 'stroke="#ffffff" stroke-width="1.5"' : ''}/>`;
    });

    const yWarn = getYHct(45);

    return `
      <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="overflow:visible;">
        <line x1="${padX}" y1="${yWarn.toFixed(1)}" x2="${(width-padX)}" y2="${yWarn.toFixed(1)}" stroke="#fecaca" stroke-dasharray="2,2" stroke-width="1" />
        <path d="${dHct}" fill="none" stroke="#f43f5e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${dTc}" fill="none" stroke="#0284c7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        ${dotsHct}
        ${dotsTc}
      </svg>
    `;
  }

  renderCardDengueTrendHtml(p) {
    const trends = this.getPatientDengueTrends(p);
    const delta = this.calculateDengueDelta(trends);
    const sparklineSvg = this.renderDengueSparklineSvg(trends, 130, 34);

    return `
      <div class="card-dengue-trend-box" onclick="event.stopPropagation(); window.patientController.openDengueTrendModal('${p.id}')">
        <div class="trend-box-header">
          <div class="trend-title-tag">
            <span class="trend-badge-pulse">📈</span>
            <strong>XU HƯỚNG SXH (Hct &amp; TC)</strong>
          </div>
          <button type="button" class="btn-trend-open" title="Xem &amp; nhập xu hướng SXH" aria-label="Xem chi tiết xu hướng SXH">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>
        </div>
        <div class="trend-box-content">
          <div class="trend-sparkline-wrap">
            ${sparklineSvg}
          </div>
          <div class="trend-metrics-row">
            <div class="trend-metric metric-hct ${delta && delta.isHemoconcentration ? 'alert-danger' : ''}">
              <span class="m-label">Hct</span>
              <span class="m-val">${delta ? delta.latestHct + '%' : '—'}</span>
              ${delta && delta.deltaHct !== null ? `<span class="m-delta ${delta.deltaHct > 0 ? 'up' : 'down'}">${delta.deltaHct > 0 ? '▲+' : '▼'}${delta.deltaHct}%</span>` : ''}
            </div>
            <div class="trend-metric metric-tc ${delta && delta.isSevereThrombocytopenia ? 'alert-danger' : ''}">
              <span class="m-label">TC</span>
              <span class="m-val">${delta ? delta.latestTc + 'k' : '—'}</span>
              ${delta && delta.deltaTc !== null ? `<span class="m-delta ${delta.deltaTc < 0 ? 'down' : 'up'}">${delta.deltaTc > 0 ? '▲+' : '▼'}${delta.deltaTc}k</span>` : ''}
            </div>
          </div>
        </div>
        ${delta && delta.alertHtml ? delta.alertHtml : ''}
      </div>
    `;
  }

  openDengueTrendModal(patientId) {
    this.currentTrendPatientId = patientId;
    const p = this.patientList.find(item => item.id === patientId);
    if (!p) return;

    this.renderDengueTrendModalBody(p);
    const modal = document.getElementById('dengueTrendModal');
    if (modal) modal.classList.add('active');
  }

  openDengueTrendModalFromDetail() {
    const pId = document.getElementById('editPatientId')?.value || this.currentEditingPatientId;
    if (pId) {
      this.openDengueTrendModal(pId);
    }
  }

  closeDengueTrendModal() {
    const modal = document.getElementById('dengueTrendModal');
    if (modal) modal.classList.remove('active');
  }

  renderDengueTrendModalBody(p) {
    const body = document.getElementById('dengueTrendModalBody');
    if (!body) return;

    const trends = this.getPatientDengueTrends(p);
    const delta = this.calculateDengueDelta(trends);
    const roomTheme = this.getRoomTheme(this.extractRoomCode(p.phong_giuong));
    const fullSvg = this.renderDengueFullChartSvg(trends, 520, 150);

    let clinicalGuidanceHtml = '';
    if (delta) {
      if (delta.isCriticalTc) {
        clinicalGuidanceHtml = `
          <div class="dengue-clinical-card alert-danger">
            <span style="font-size: 20px;">🚨</span>
            <div>
              <strong>BÁO ĐỘNG ĐỎ: Tiểu cầu < 20.000/µL</strong><br>
              Nguy cơ xuất huyết tự nhiên rất cao. Theo dõi sát tri giác, da niêm, phân, nước tiểu. Hạn chế tiêm bắp, lấy ven cẩn trọng, sẵn sàng chỉ định truyền khối tiểu cầu nếu có xuất huyết nặng.
            </div>
          </div>
        `;
      } else if (delta.isHemoconcentration) {
        clinicalGuidanceHtml = `
          <div class="dengue-clinical-card alert-danger">
            <span style="font-size: 20px;">⚠️</span>
            <div>
              <strong>CÔ ĐẶC MÁU RÕ RỆT (Hct: ${delta.latestHct}%, tăng ${delta.percentRise}% so với mốc đầu)</strong><br>
              Dấu hiệu cảnh báo thoát huyết tương theo phác đồ Bộ Y Tế. Đánh giá sinh hiệu, nước tiểu, xem xét bù dịch điện giải (Ringer Lactate) theo phác đồ SXH Dengue người lớn.
            </div>
          </div>
        `;
      } else if (delta.isSevereThrombocytopenia) {
        clinicalGuidanceHtml = `
          <div class="dengue-clinical-card alert-warning">
            <span style="font-size: 20px;">⚠️</span>
            <div>
              <strong>TIỂU CẦU GIẢM NẶNG (< 50.000/µL)</strong><br>
              Cần theo dõi dấu hiệu xuất huyết, dặn bệnh nhân nghỉ ngơi tuyệt đối tại giường, tránh va chạm chấn thương.
            </div>
          </div>
        `;
      } else {
        clinicalGuidanceHtml = `
          <div class="dengue-clinical-card alert-success">
            <span style="font-size: 20px;">✅</span>
            <div>
              <strong>Chỉ số trong ngưỡng theo dõi ổn định</strong><br>
              Hct hiện tại: ${delta.latestHct}%, Tiểu cầu: ${delta.latestTc}k. Tiếp tục theo dõi CTM + Hct theo giờ chỉ định.
            </div>
          </div>
        `;
      }
    }

    const now = new Date();
    const curTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const curDate = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}`;

    let tableRows = '';
    if (trends.length === 0) {
      tableRows = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 16px;">Chưa có dữ liệu theo dõi nào. Hãy thêm mốc đo đầu tiên ở form bên dưới!</td></tr>`;
    } else {
      trends.forEach((t, idx) => {
        tableRows += `
          <tr>
            <td style="font-weight: 700;">#${idx + 1}</td>
            <td>${this.escape(t.date || curDate)}</td>
            <td style="font-family: var(--font-mono, monospace); font-weight: 700;">${this.escape(t.time || '')}</td>
            <td style="color: #f43f5e; font-weight: 800; font-family: var(--font-mono, monospace);">${t.hct}%</td>
            <td style="color: #0284c7; font-weight: 800; font-family: var(--font-mono, monospace);">${t.tc}k</td>
            <td>${this.escape(t.note || '—')}</td>
            <td style="text-align: right;">
              <button type="button" class="btn-table-action action-delete" onclick="window.patientController.deleteDengueTrendPoint('${p.id}', '${t.id}')" title="Xóa mốc này">✕</button>
            </td>
          </tr>
        `;
      });
    }

    body.innerHTML = `
      <!-- THẺ THÔNG TIN BỆNH NHÂN -->
      <div class="dengue-modal-header-card" style="border-left: 5px solid ${roomTheme.accent};">
        <div class="dengue-patient-meta">
          <h3>${this.escape(p.ten || 'BỆNH NHÂN')} <span style="font-size: 13px; font-weight: 500; color: var(--text-muted);">${this.escape(p.nam_sinh_tuoi || '')}</span></h3>
          <p>🚪 Buồng/Giường: <strong>${this.escape(p.phong_giuong || 'Chưa xếp phòng')}</strong> • CĐ: <strong>${this.escape(p.chan_doan || 'Sốt xuất huyết Dengue')}</strong></p>
        </div>
        <div class="dengue-patient-tags">
          <span class="table-room-badge" style="border-color: ${roomTheme.border}; background: ${roomTheme.bg}; color: ${roomTheme.text};">
            ${this.escape(p.phong_giuong || 'P/G')}
          </span>
        </div>
      </div>

      <!-- BIỂU ĐỒ DIỄN TIẾN SVG PHÓNG TO -->
      <div class="dengue-chart-container">
        <div class="dengue-chart-header">
          <strong style="font-size: 13px; color: var(--text-main);">📈 Biểu Đồ Diễn Tiến Hct (%) &amp; Tiểu Cầu (k/µL)</strong>
          <div class="dengue-chart-legend">
            <div class="legend-item"><span class="legend-color-box hct"></span> <span>Hct (%) [Đỏ]</span></div>
            <div class="legend-item"><span class="legend-color-box tc"></span> <span>Tiểu Cầu (k/µL) [Xanh]</span></div>
          </div>
        </div>
        <div class="dengue-svg-wrapper">
          ${fullSvg}
        </div>
      </div>

      <!-- THẺ ĐÁNH GIÁ LÂM SÀNG -->
      ${clinicalGuidanceHtml}

      <!-- FORM THÊM MỐC ĐO NHANH -->
      <form class="dengue-add-form" onsubmit="event.preventDefault(); window.patientController.addDengueTrendPoint('${p.id}', this)">
        <div class="dengue-add-form-title">➕ Thêm Mốc Xét Nghiệm / Theo Dõi Mới:</div>
        <div class="dengue-form-grid">
          <div>
            <label style="font-size: 11px; font-weight: 700; display: block; margin-bottom: 2px;">Ngày:</label>
            <input type="text" name="trendDate" class="form-control form-control-sm" value="${curDate}" required style="font-size: 12px; padding: 5px 8px;">
          </div>
          <div>
            <label style="font-size: 11px; font-weight: 700; display: block; margin-bottom: 2px;">Giờ đo:</label>
            <input type="time" name="trendTime" class="form-control form-control-sm" value="${curTime}" required style="font-size: 12px; padding: 5px 8px;">
          </div>
          <div>
            <label style="font-size: 11px; font-weight: 700; display: block; margin-bottom: 2px; color: #f43f5e;">Hct (%):</label>
            <input type="number" step="0.1" min="15" max="75" name="trendHct" placeholder="VD: 44" class="form-control form-control-sm" required style="font-size: 12px; padding: 5px 8px; font-weight: 700; color: #f43f5e;">
          </div>
          <div>
            <label style="font-size: 11px; font-weight: 700; display: block; margin-bottom: 2px; color: #0284c7;">Tiểu cầu (k):</label>
            <input type="number" step="1" min="1" max="1000" name="trendTc" placeholder="VD: 65" class="form-control form-control-sm" required style="font-size: 12px; padding: 5px 8px; font-weight: 700; color: #0284c7;">
          </div>
          <div>
            <button type="submit" class="btn btn-primary btn-sm" style="font-size: 12px; padding: 6px 12px; font-weight: 700; white-space: nowrap;">
              ✓ Thêm Điểm
            </button>
          </div>
        </div>
      </form>

      <!-- BẢNG LỊCH SỬ CÁC LẦN ĐO -->
      <div class="dengue-table-wrap">
        <table class="dengue-points-table">
          <thead>
            <tr>
              <th style="width: 40px;">STT</th>
              <th style="width: 80px;">Ngày</th>
              <th style="width: 75px;">Giờ</th>
              <th style="width: 85px;">Hct (%)</th>
              <th style="width: 95px;">Tiểu Cầu (k)</th>
              <th>Ghi chú</th>
              <th style="width: 40px; text-align: right;">Xóa</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>
      </div>
    `;
  }

  renderDengueFullChartSvg(trends, width = 520, height = 150) {
    if (!trends || trends.length === 0) {
      return `
        <svg width="100%" height="${height}" viewBox="0 0 ${width} ${height}">
          <rect width="${width}" height="${height}" fill="transparent"/>
          <text x="${width/2}" y="${height/2}" text-anchor="middle" fill="#94a3b8" font-size="12">
            Chưa có điểm dữ liệu nào. Hãy nhập điểm đo ở form bên dưới.
          </text>
        </svg>
      `;
    }

    const padL = 40;
    const padR = 40;
    const padT = 15;
    const padB = 25;
    const usableW = width - padL - padR;
    const usableH = height - padT - padB;
    const n = trends.length;

    const minHct = 30;
    const maxHct = 55;
    const getYHct = (v) => padT + usableH - ((Math.max(minHct, Math.min(maxHct, v)) - minHct) / (maxHct - minHct)) * usableH;

    const minTc = 10;
    const maxTc = 200;
    const getYTc = (v) => padT + usableH - ((Math.max(minTc, Math.min(maxTc, v)) - minTc) / (maxTc - minTc)) * usableH;

    const getX = (i) => n === 1 ? padL + usableW / 2 : padL + (i / (n - 1)) * usableW;

    let gridSvg = '';
    [35, 40, 45, 50].forEach(hctLvl => {
      const y = getYHct(hctLvl);
      const isWarn = hctLvl === 45;
      gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="${isWarn ? '#fecaca' : '#f1f5f9'}" stroke-dasharray="${isWarn ? '3,3' : 'none'}" stroke-width="${isWarn ? 1.5 : 1}"/>`;
      gridSvg += `<text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="${isWarn ? '#f43f5e' : '#94a3b8'}" font-size="9" font-weight="${isWarn ? 700 : 500}">${hctLvl}%</text>`;
    });

    [50, 100, 150].forEach(tcLvl => {
      const y = getYTc(tcLvl);
      gridSvg += `<text x="${width - padR + 6}" y="${(y + 3).toFixed(1)}" text-anchor="start" fill="#0284c7" font-size="9" font-weight="600">${tcLvl}k</text>`;
    });

    let pathHct = '';
    let pathTc = '';
    let ptsSvg = '';

    trends.forEach((t, i) => {
      const x = getX(i);
      const yH = getYHct(t.hct);
      const yT = getYTc(t.tc);

      if (i === 0) {
        pathHct += `M ${x.toFixed(1)} ${yH.toFixed(1)}`;
        pathTc += `M ${x.toFixed(1)} ${yT.toFixed(1)}`;
      } else {
        pathHct += ` L ${x.toFixed(1)} ${yH.toFixed(1)}`;
        pathTc += ` L ${x.toFixed(1)} ${yT.toFixed(1)}`;
      }

      const labelTime = t.time || `${i+1}`;
      gridSvg += `<text x="${x.toFixed(1)}" y="${(height - 6).toFixed(1)}" text-anchor="middle" fill="#64748b" font-size="9.5" font-weight="600">${labelTime}</text>`;

      ptsSvg += `
        <circle cx="${x.toFixed(1)}" cy="${yH.toFixed(1)}" r="4" fill="#f43f5e" stroke="#ffffff" stroke-width="2"/>
        <text x="${x.toFixed(1)}" y="${(yH - 7).toFixed(1)}" text-anchor="middle" fill="#f43f5e" font-size="10" font-weight="800">${t.hct}%</text>
        <circle cx="${x.toFixed(1)}" cy="${yT.toFixed(1)}" r="4" fill="#0284c7" stroke="#ffffff" stroke-width="2"/>
        <text x="${x.toFixed(1)}" y="${(yT + 14).toFixed(1)}" text-anchor="middle" fill="#0284c7" font-size="10" font-weight="800">${t.tc}k</text>
      `;
    });

    return `
      <svg class="dengue-svg-chart" width="100%" height="${height}" viewBox="0 0 ${width} ${height}" style="overflow:visible;">
        ${gridSvg}
        <path d="${pathHct}" fill="none" stroke="#f43f5e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="${pathTc}" fill="none" stroke="#0284c7" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        ${ptsSvg}
      </svg>
    `;
  }

  addDengueTrendPoint(patientId, formEl) {
    const p = this.patientList.find(item => item.id === patientId);
    if (!p) return;

    const fd = new FormData(formEl);
    const dateVal = fd.get('trendDate')?.trim() || this.currentDate || this.getTodayDMY();
    const timeVal = fd.get('trendTime')?.trim() || '08:00';
    const hctVal = parseFloat(fd.get('trendHct'));
    const tcVal = parseFloat(fd.get('trendTc'));

    if (isNaN(hctVal) || isNaN(tcVal)) {
      alert('Vui lòng nhập đầy đủ giá trị số cho Hct và Tiểu cầu!');
      return;
    }

    if (!Array.isArray(p.dengue_trends)) {
      p.dengue_trends = this.getPatientDengueTrends(p);
    }

    const newPt = {
      id: 'dt_' + Date.now(),
      date: dateVal,
      time: timeVal,
      hct: hctVal,
      tc: tcVal,
      note: ''
    };

    p.dengue_trends.push(newPt);
    p.updated_at = new Date().toISOString();
    this.saveLocalCache();
    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate).catch(() => {});
    }
    this.renderDengueTrendModalBody(p);
    this.render();

    if (window.updateSaveStatus) {
      window.updateSaveStatus(`✓ Đã lưu mốc Hct ${hctVal}%, TC ${tcVal}k`);
    }
  }

  deleteDengueTrendPoint(patientId, pointId) {
    const p = this.patientList.find(item => item.id === patientId);
    if (!p || !Array.isArray(p.dengue_trends)) return;

    p.dengue_trends = p.dengue_trends.filter(pt => pt.id !== pointId);
    p.updated_at = new Date().toISOString();
    this.saveLocalCache();
    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate).catch(() => {});
    }
    this.renderDengueTrendModalBody(p);
    this.render();
  }

  syncTrendsToCls(patientId) {
    const pId = patientId || this.currentTrendPatientId;
    const p = this.patientList.find(item => item.id === pId);
    if (!p) return;

    const trends = this.getPatientDengueTrends(p);
    if (!trends || trends.length === 0) {
      alert('Chưa có dữ liệu xu hướng để đồng bộ!');
      return;
    }

    const summaryParts = trends.map(t => `${t.time ? t.time : ''}: Hct ${t.hct}%, TC ${t.tc}k`).join(' -> ');
    const trendStr = `[Diễn tiến Hct/TC]: ${summaryParts}`;

    let curClsHc = (p.cls_hien_co || '').trim();
    if (curClsHc.includes('[Diễn tiến Hct/TC]:')) {
      curClsHc = curClsHc.replace(/\[Diễn tiến Hct\/TC\]:[^\n]+/g, trendStr).trim();
    } else if (curClsHc) {
      curClsHc = `${curClsHc}\n${trendStr}`;
    } else {
      curClsHc = trendStr;
    }

    p.cls_hien_co = curClsHc;
    p.updated_at = new Date().toISOString();
    this.saveLocalCache();
    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate).catch(() => {});
    }
    this.render();

    const editClsHc = document.getElementById('editClsHienCo');
    if (editClsHc && document.getElementById('editPatientId')?.value === p.id) {
      editClsHc.value = curClsHc;
      this.syncModalRichEditorsFromTextareas();
    }

    alert('✓ Đã đồng bộ chuỗi xu hướng Hct & Tiểu cầu vào ô CLS Hiện Có thành công!');
  }

  // SẮP XẾP TỰ NHIÊN THEO BUỒNG & GIƯỜNG (NATURAL SORT)
  sortPatientsByRoomAndBed(notify = true, syncCloud = true) {
    this.patientList.sort((a, b) => {
      const roomA = a.phong_giuong || '';
      const roomB = b.phong_giuong || '';
      return roomA.localeCompare(roomB, undefined, {
        numeric: true,
        sensitivity: 'base'
      });
    });

    this.patientList.forEach((p, i) => p.sort_order = i);
    this.saveLocalCache();
    if (syncCloud && window.supabaseService) {
      const { doctor, isAll } = this.getEffectiveDoctor();
      window.supabaseService.syncBatchPatients(this.patientList, this.currentDate, { isFullReplace: false, doctor, isAll }).catch(err => {
        console.warn('Lỗi đồng bộ sắp xếp lên cloud:', err);
      });
    }
    this.render();

    if (notify && window.updateSaveStatus) {
      window.updateSaveStatus('✓ Đã sắp xếp danh sách theo thứ tự buồng & giường');
    }
  }

  // ==============================================================================
  // AUTO-SAVE VÀ XỬ LÝ CONTENTEDITABLE CELL
  // ==============================================================================
  handleCellInput(patientId, field, rawValue, el) {
    const idx = this.patientList.findIndex(p => p.id === patientId);
    if (idx === -1) return;

    // Ghi nhận trạng thái trước khi sửa lần đầu để hỗ trợ Hoàn tác (Ctrl+Z)
    const editKey = `${patientId}::${field}`;
    if (!this._isRestoringUndo && !this._inlineEditBefore.has(editKey)) {
      this._inlineEditBefore.set(editKey, {
        value: this.patientList[idx][field] || '',
        cls: this.patientList[idx].cls || '',
        handover_status: this.patientList[idx].handover_status || 'none'
      });
    }

    // 1. Cập nhật ngay lập tức vào bộ nhớ RAM
    this.patientList[idx][field] = rawValue;

    // Nếu sửa trực tiếp ô LS, CLS, Chẩn đoán (A), Tuổi hoặc Y lệnh: đồng bộ sinh hiệu & làm mới dải chỉ số + thang điểm realtime
    if (field === 'kham_lam_sang' || field === 'trieu_chung' || field === 'cls_hien_co' || field === 'chan_doan' || field === 'nam_sinh_tuoi' || field === 'y_lenh') {
      if (field === 'kham_lam_sang') {
        this.syncStructuredVitalsFromLsText(this.patientList[idx]);
      }
      if (this._liveMetricTimers?.[patientId]) {
        clearTimeout(this._liveMetricTimers[patientId]);
      }
      if (!this._liveMetricTimers) this._liveMetricTimers = {};
      const shouldRefreshVitals = (field === 'kham_lam_sang' || field === 'trieu_chung' || field === 'cls_hien_co');
      this._liveMetricTimers[patientId] = setTimeout(() => {
        if (shouldRefreshVitals) this.refreshRowVitalsStrip(patientId);
        this.refreshRowDiagnosisMetrics(patientId);
      }, 240);
    }

    // Nếu sửa CLS Hiện có hoặc Cần làm, tự động cập nhật trường tổng hợp cls
    if (field === 'cls_hien_co' || field === 'cls_can_lam') {
      const hc = (this.patientList[idx].cls_hien_co || '').trim();
      const cl = (this.patientList[idx].cls_can_lam || '').trim();
      if (hc && cl) {
        this.patientList[idx].cls = `[Hiện có]: ${hc}\n[Cần làm]: ${cl}`;
      } else if (cl) {
        this.patientList[idx].cls = `[Cần làm]: ${cl}`;
      } else {
        this.patientList[idx].cls = hc;
      }
    }

    // Tự động chuyển đổi trạng thái sang "Chờ thực hiện" (waiting_cls) khi có "CLS cần làm" hoặc "Thêm thuốc"
    if (field === 'cls_can_lam' || field === 'them_thuoc') {
      const p = this.patientList[idx];
      const hasPendingCls = (p.cls_can_lam && p.cls_can_lam.trim().length > 0);
      const hasExtraRx = (p.them_thuoc && p.them_thuoc.trim().length > 0);

      if (hasPendingCls || hasExtraRx) {
        if (!p.handover_status || p.handover_status === CONFIG.HANDOVER_STATUS.NONE || p.handover_status === CONFIG.HANDOVER_STATUS.RESOLVED) {
          p.handover_status = CONFIG.HANDOVER_STATUS.WAITING_CLS;
        }
      } else if (!hasPendingCls && !hasExtraRx && p.handover_status === CONFIG.HANDOVER_STATUS.WAITING_CLS) {
        p.handover_status = CONFIG.HANDOVER_STATUS.NONE;
      }

      // Đồng bộ trạng thái bung/thu gọn ngay khi gõ vào tầng CLS cần làm hoặc Thuốc bổ sung
      if (el) {
        const tierContainer = el.closest('.med-o-bottom-row, .med-tier.tier-rx');
        const hasVal = (rawValue || '').trim().length > 0;
        if (tierContainer) {
          tierContainer.classList.toggle('has-content', hasVal);
          tierContainer.classList.toggle('is-empty-tier', !hasVal);
          const badge = tierContainer.querySelector('.med-micro-badge');
          if (badge) badge.classList.toggle('active', hasVal);
        }
        el.classList.toggle(field === 'cls_can_lam' ? 'text-pending-highlight' : 'text-rx-highlight', hasVal);
      }
    }

    this.patientList[idx].updated_at = new Date().toISOString();

    // 2. Lưu ngay vào localStorage và đánh dấu pendingSync (bảo vệ trong khoảng debounce 800ms)
    this.saveLocalCache();
    window.supabaseService?.markPendingSync?.(patientId);

    // 3. Báo trạng thái đang lưu
    if (window.updateSaveStatus) {
      window.updateSaveStatus('🟡 Đang tự động lưu...', 'saving');
    }

    // 4. Debounce đồng bộ lên Supabase Cloud (800ms sau khi ngừng gõ)
    const timerKey = `${patientId}::${field}`;
    if (this.autoSaveTimers[timerKey]) {
      clearTimeout(this.autoSaveTimers[timerKey]);
    }

    this.autoSaveTimers[timerKey] = setTimeout(async () => {
      delete this.autoSaveTimers[timerKey];
      const targetPatient = this.patientList.find(p => p.id === patientId);
      if (!targetPatient) return;

      let res = null;
      if (window.supabaseService) {
        res = await window.supabaseService.savePatient(targetPatient, this.currentDate);
      }
      if (window.updateSaveStatus) {
        const timeStr = new Date().toLocaleTimeString('vi-VN');
        if (res && (res.error || res.offlineSaved)) {
          window.updateSaveStatus(`⚠️ Đã lưu offline (${timeStr})`, 'warning');
        } else {
          window.updateSaveStatus(`🟢 Đã tự động lưu (${timeStr})`, 'saved');
        }
      }
      if (el) {
        el.classList.add('saved-pulse');
        setTimeout(() => el.classList.remove('saved-pulse'), 700);
      }
    }, 800);
  }

  async handleCellBlur(patientId, field, value, el) {
    const timerKey = `${patientId}::${field}`;
    if (this.autoSaveTimers[timerKey]) {
      clearTimeout(this.autoSaveTimers[timerKey]);
      delete this.autoSaveTimers[timerKey];
    }

    let cleanVal = value.trim();

    // Tự động định dạng phòng/giường gọn gàng
    if (field === 'phong_giuong') {
      cleanVal = this.cleanRoomBedString(cleanVal);
      if (el && el.innerText !== cleanVal) {
        el.innerText = cleanVal;
      }
    } else if (field === 'nam_sinh_tuoi') {
      cleanVal = this.formatBirthYearAge(cleanVal);
      if (el && el.innerText !== cleanVal) {
        el.innerText = cleanVal;
      }
    } else if (CONFIG.expandMedicalText && (field === 'trieu_chung' || field === 'kham_lam_sang' || field === 'chan_doan' || field === 'y_lenh' || field === 'them_thuoc')) {
      cleanVal = CONFIG.expandMedicalText(cleanVal);
      if (field === 'chan_doan' && window.DiagnosisEngine) {
        cleanVal = window.DiagnosisEngine.normalizeDiagnosisText(cleanVal);
      }
      if (el) {
        el.innerHTML = cleanVal
          ? (field === 'chan_doan' ? this.formatDiagnosisDisplay(cleanVal) : this.formatClinicalDisplay(cleanVal))
          : '';
      }
    } else if (field === 'cls_hien_co') {
      cleanVal = this.normalizeClsText(cleanVal, false);
      if (el) {
        el.innerHTML = cleanVal ? this.formatClsDisplay(cleanVal) : '';
      }
    } else if (el && field === 'cls_can_lam') {
      el.innerHTML = cleanVal ? this.formatClsDisplay(cleanVal) : '';
    }

    const idx = this.patientList.findIndex(p => p.id === patientId);
    const beforeSnap = this._inlineEditBefore.get(timerKey);
    this._inlineEditBefore.delete(timerKey);

    if (idx !== -1) {
      this.patientList[idx][field] = cleanVal;

      if (beforeSnap && beforeSnap.value !== cleanVal && !this._isRestoringUndo) {
        const fieldLabel = this._getFieldDisplayLabel(field);
        const pName = this.patientList[idx].ten || 'người bệnh';
        this.pushUndoSnapshot({
          type: 'inline_edit',
          label: `Sửa ${fieldLabel} (${pName})`,
          patientId,
          field,
          prevValue: beforeSnap.value,
          prevCls: beforeSnap.cls,
          prevHandoverStatus: beforeSnap.handover_status,
          date: this.currentDate
        }, { showToast: true, duration: 8500 });
      }

      if (field === 'cls_hien_co' || field === 'cls_can_lam') {
        const hc = (this.patientList[idx].cls_hien_co || '').trim();
        const cl = (this.patientList[idx].cls_can_lam || '').trim();
        if (hc && cl) {
          this.patientList[idx].cls = `[Hiện có]: ${hc}\n[Cần làm]: ${cl}`;
        } else if (cl) {
          this.patientList[idx].cls = `[Cần làm]: ${cl}`;
        } else {
          this.patientList[idx].cls = hc;
        }
      }

      // Tự động kích hoạt / đồng bộ ngày bệnh SXH Dengue khi bác sĩ gõ "SXHD, N5" hoặc "cuối N5" ở cột Chẩn đoán
      if (field === 'chan_doan' && window.DiagnosisEngine) {
        const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
        const inferred = window.DiagnosisEngine.extractDengueOnsetFromDiagnosis(cleanVal, refIso);
        if (inferred && inferred.onsetIso) {
          const pObj = this.patientList[idx];
          if (pObj.dengue_onset_date !== inferred.onsetIso) {
            pObj.dengue_onset_date = inferred.onsetIso;
            if (inferred.suggestedSession && !pObj.dengue_onset_session) {
              pObj.dengue_onset_session = inferred.suggestedSession;
            }
            if (!pObj.clinical_dates || typeof pObj.clinical_dates !== 'object') {
              pObj.clinical_dates = {};
            }
            pObj.clinical_dates.dengue_onset_date = pObj.dengue_onset_date;
            pObj.clinical_dates.dengue_onset_session = pObj.dengue_onset_session || '';
          }
        }
        this.refreshRowDengueBar(patientId);
      }

      // Cập nhật tức thì dải sinh hiệu (LS) và dải chỉ số (ΔHct, qSOFA, SOFA, NEWS2, SIRS, MAP, SI...) ở đáy cột (A)
      if (field === 'kham_lam_sang') {
        this.syncStructuredVitalsFromLsText(this.patientList[idx]);
        this.refreshRowVitalsStrip(patientId);
      }
      if (field === 'cls_hien_co' || field === 'kham_lam_sang' || field === 'trieu_chung' || field === 'chan_doan' || field === 'y_lenh' || field === 'nam_sinh_tuoi') {
        this.refreshRowDiagnosisMetrics(patientId);
      }
      if (field === 'y_lenh' || field === 'them_thuoc' || field === 'cls_hien_co' || field === 'chan_doan' || field === 'nam_sinh_tuoi' || field === 'kham_lam_sang') {
        this.refreshRowTreatmentEnhancements(patientId);
      }

      this.patientList[idx].updated_at = new Date().toISOString();
      this.saveLocalCache();

      if (window.updateSaveStatus) {
        window.updateSaveStatus('🟡 Đang đồng bộ Cloud...', 'saving');
      }

      if (window.supabaseService) {
        const res = await window.supabaseService.savePatient(this.patientList[idx], this.currentDate);
        const timeStr = new Date().toLocaleTimeString('vi-VN');
        if (res && (res.error || res.offlineSaved)) {
          if (window.updateSaveStatus) window.updateSaveStatus(`⚠️ Đã lưu offline (${timeStr})`, 'warning');
        } else {
          if (window.updateSaveStatus) window.updateSaveStatus(`🟢 Đã lưu Cloud (${timeStr})`, 'saved');
        }
      }

      if (el) {
        el.classList.add('saved-pulse');
        setTimeout(() => el.classList.remove('saved-pulse'), 700);
      }
    }
  }

  // ==============================================================================
  // CLINICAL FORMATTING, HIGHLIGHTING, AUTO-NUMBERING & BOLD STYLING
  // ==============================================================================

  /**
   * Chuẩn hóa class cho thẻ <mark> highlight lâm sàng
   */
  normalizeMarkClass(attrStr = '') {
    const m = String(attrStr).match(/\bhl-(yellow|red|green|blue)\b/i);
    const color = m ? m[1].toLowerCase() : 'yellow';
    return `clinical-hl hl-${color}`;
  }

  /**
   * Tự động in đậm tiền tố danh sách đầu dòng (1. 2. 3... và gạch đầu dòng - ...)
   */
  formatListPrefixes(html, includeNumbers = true) {
    if (!html) return '';
    let formatted = String(html);
    if (includeNumbers) {
      // Yêu cầu khoảng trắng sau dấu . / ) để KHÔNG làm hỏng số thập phân (0.9%), huyết áp (120/70) hoặc ngày tháng (15/12)
      formatted = formatted.replace(/(^|[\r\n]|<br\s*\/?>|<div>)(?:<(b|strong)[^>]*>\s*(\d+[\.\/\)])\s*<\/\2>\s*|(\d+[\.\/\)])\s+)/gi, (m, p1, tag, pBold, pPlain) => {
        const prefix = pBold || pPlain;
        return `${p1}<b class="med-num-prefix" style="font-weight: 700;">${prefix} </b>`;
      });
    }
    formatted = formatted.replace(/(^|[\r\n]|<br\s*\/?>|<div>)(?:<(b|strong)[^>]*>\s*([-–•])\s*<\/\2>\s*|([-–•])\s+)/gi, (m, p1, tag, bBold, bPlain) => {
      const bullet = bBold || bPlain;
      return `${p1}<b class="med-bullet-prefix" style="font-weight: 700;">${bullet} </b>`;
    });
    return formatted;
  }

  /**
   * Định dạng hiển thị các trường lâm sàng (Triệu chứng, Khám LS, Chẩn đoán, Y lệnh, Thêm thuốc):
   * - Hỗ trợ highlight tùy ý (<mark class="clinical-hl hl-...">)
   * - Hỗ trợ in đậm (thẻ <b>, <strong> từ Ctrl+B)
   * - Tự động in đậm số thứ tự (1. 2. 3...) và gạch đầu dòng (- ...) ở đầu dòng
   */
  formatClinicalDisplay(text) {
    if (!text) return '';
    let str = String(text);
    const hasHtml = /<\/?(?:b|strong|i|em|u|mark|span|br|div|p)\b/i.test(str);
    const formatted = hasHtml ? this.sanitizeClinicalHtml(str) : this.escape(str);
    return this.formatListPrefixes(formatted, true);
  }

  /**
   * Định dạng riêng cho cột (A) Chẩn đoán:
   * - Giữ nguyên định dạng in đậm, highlight <mark>, số thứ tự & gạch đầu dòng
   * - Hiển thị nhãn phân nhóm [Chính] / [Cấp] / [Kèm], nhãn Theo dõi, ngày & phân độ SXH Dengue, ngõ vào NT/NTH
   */
  formatDiagnosisDisplay(text) {
    if (!text) return '';
    const base = this.formatClinicalDisplay(text);
    if (!window.DiagnosisEngine) return base;
    return base
      .split('\n')
      .map(line => window.DiagnosisEngine.formatDiagnosisHtmlLine(line))
      .join('\n');
  }

  /**
   * Cập nhật nhanh dải pill ngày SXH Dengue trên dòng bảng Desktop sau khi chỉnh sửa cột Chẩn đoán
   */
  refreshRowDengueBar(patientId) {
    const p = this.patientList.find(x => x.id === patientId);
    const row = document.querySelector(`#patientTableBody tr.patient-row[data-id="${patientId}"]`);
    if (!p || !row) return;
    const cdCell = row.querySelector('.med-cd-cell');
    if (!cdCell) return;
    const oldBar = cdCell.querySelector('.med-dengue-day-bar');
    const newHtml = this.renderDengueDayBarHtml(p, 'table');
    if (oldBar) {
      if (newHtml) {
        oldBar.outerHTML = newHtml;
      } else {
        oldBar.remove();
      }
    } else if (newHtml) {
      const metricsSlot = cdCell.querySelector('.med-a-metrics-slot');
      if (metricsSlot) {
        metricsSlot.insertAdjacentHTML('beforebegin', newHtml);
      } else {
        cdCell.insertAdjacentHTML('beforeend', newHtml);
      }
    }
  }

  /**
   * Định dạng Cột Cận Lâm Sàng (CLS):
   * - Giữ nguyên dữ liệu text thuần khi chỉnh sửa / copy (không chèn ký tự ảo vào contenteditable)
   * - Tự làm nổi bật tên CLS trước dấu ":", chuỗi diễn tiến (>, ->, =>, →), trị số mới nhất & mũi tên xu hướng qua CSS ::after
   * - Hiển thị hàng ngăn cách "------" thành đường kẻ mảnh giữa các nhóm CLS (Máu / HAH / Đặc biệt)
   */
  formatClsDisplay(text) {
    if (!text) return '';
    let str = String(text);
    const hasHtml = /<\/?(?:b|strong|i|em|u|mark|span|br|div|p)\b/i.test(str);
    const formatted = hasHtml ? this.sanitizeClinicalHtml(str) : this.escape(str);
    const withBullets = this.formatListPrefixes(formatted, false);

    return withBullets
      .split('\n')
      .map(line => this.formatClsDisplayLine(line))
      .join('\n');
  }

  formatClsDisplayLine(htmlLine) {
    const trimmed = htmlLine.trim();
    if (!trimmed) return htmlLine;

    // 1. Dòng ngăn cách "------" giữa các nhóm CLS
    if (/^[-–—]{3,}$/.test(trimmed)) {
      return '<span class="cls-sep-line">------</span>';
    }

    // Tách tiền tố gạch đầu dòng do formatListPrefixes tạo ra để KHÔNG làm mất định dạng màu/mũi tên CLS phía sau
    let bulletLead = '';
    let bodyLine = htmlLine;
    const bulletLeadMatch = htmlLine.match(/^(\s*<b\s+class="med-bullet-prefix"[^>]*>[^<]*<\/b>)/i);
    if (bulletLeadMatch) {
      bulletLead = bulletLeadMatch[1];
      bodyLine = htmlLine.slice(bulletLead.length);
    }

    // Bỏ qua xử lý phức tạp nếu phần nội dung có chứa thẻ HTML người dùng tự tô (<mark>, <b>...)
    if (/<(?:mark|b|strong|i|em|u)\b/i.test(bodyLine)) {
      return htmlLine;
    }

    // 2. Tách tên CLS trước dấu ":" đầu tiên
    const colonIdx = bodyLine.indexOf(':');
    if (colonIdx > 0 && colonIdx <= 44) {
      const rawPrefix = bodyLine.slice(0, colonIdx);
      const rest = bodyLine.slice(colonIdx + 1);
      const clsInfo = window.CLSParser?.getClsInfo?.(rawPrefix);
      const titleAttr = clsInfo
        ? ` title="${this.escape(`${clsInfo.code} — ${clsInfo.viName} (${clsInfo.unit || clsInfo.group})`)}"`
        : '';
      const labelHtml = `<span class="cls-key"${titleAttr}>${rawPrefix}:</span>`;
      return bulletLead + labelHtml + this.formatClsValuePart(rawPrefix, rest);
    }

    // 3. Làm nổi bật kết quả dương tính (+) trên dòng không có dấu ":"
    return bulletLead + bodyLine.replace(/(\(\+\))/g, '<span class="cls-pos-flag">$1</span>');
  }

  formatClsValuePart(rawLabel, escapedRest) {
    if (!escapedRest) return '';
    const arrowRegex = /\s*(?:=&gt;|-&gt;|&gt;|→)\s*/g;
    // Chỉ coi dấu > là mũi tên diễn tiến khi nằm ngoài ngoặc đơn và đứng ngay sau giá trị số/đơn vị (tránh nhận nhầm "(>2%)" hay "Ure: >15")
    const arrowMatches = [];
    {
      let m;
      while ((m = arrowRegex.exec(escapedRest)) !== null) {
        const before = escapedRest.slice(0, m.index);
        const openParens = (before.match(/\(/g) || []).length - (before.match(/\)/g) || []).length;
        if (openParens > 0) continue;
        const token = m[0].trim();
        if (token === '&gt;') {
          const trimmedBefore = before.trimEnd();
          if (!/[0-9%µμ)\]]$/.test(trimmedBefore)) continue;
        }
        arrowMatches.push({ index: m.index, text: m[0], end: arrowRegex.lastIndex });
      }
    }
    const hasTrendArrow = arrowMatches.length > 0;
    const labelKey = this.canonicalClsKey(rawLabel);

    const normalizeForEval = (num, rawSeg) => {
      if (num === null || !Number.isFinite(num)) return null;
      if (labelKey === 'plt' && num >= 2000) return num / 1000;
      if (labelKey === 'wbc' && num >= 500) return num / 1000;
      if (labelKey === 'hct' && num >= 0.1 && num <= 0.8) return num * 100;
      if (labelKey === 'hb' && num >= 35) return num / 10;
      if (labelKey === 'cre' && (num < 15 || /mg\s*\/\s*d?l/i.test(rawSeg || escapedRest))) return num * 88.4;
      if ((labelKey === 'bili' || labelKey === 'bili_tp') && /mg\s*\/\s*d?l/i.test(rawSeg || escapedRest)) return num * 17.1;
      if (labelKey === 'alb' && (num < 10 || /g\s*\/\s*dl/i.test(rawSeg || escapedRest))) return num * 10;
      return num;
    };

    if (hasTrendArrow) {
      // Tách các mốc số theo >, ->, =>, → hợp lệ
      const parts = [];
      let lastIdx = 0;
      for (const am of arrowMatches) {
        parts.push({ type: 'seg', text: escapedRest.slice(lastIdx, am.index) });
        parts.push({ type: 'arrow', text: am.text });
        lastIdx = am.end;
      }
      parts.push({ type: 'seg', text: escapedRest.slice(lastIdx) });

      const segIndices = [];
      parts.forEach((p, idx) => {
        if (p.type === 'seg') segIndices.push(idx);
      });

      const parsedNums = segIndices.map(si => {
        const raw = this.extractPrimaryNumber(parts[si].text, labelKey);
        return normalizeForEval(raw, parts[si].text);
      });
      const validNums = parsedNums.filter(n => n !== null);

      if (validNums.length >= 2) {
        const lastSegIdx = segIndices[segIndices.length - 1];
        const latestNum = parsedNums[parsedNums.length - 1];
        const prevNum = parsedNums[parsedNums.length - 2];
        const firstNum = validNums[0];
        const minNum = Math.min(...validNums);
        const maxNum = Math.max(...validNums);

        const lvl = this.evaluateClsSeverity(labelKey, latestNum);
        let trendBadge = '';
        if (latestNum !== null && prevNum !== null && latestNum !== prevNum) {
          const dir = latestNum > prevNum ? '↑' : '↓';
          if (labelKey === 'hct' && firstNum > 0 && minNum > 0) {
            const pct = ((latestNum - minNum) / minNum) * 100;
            const sign = pct >= 0 ? '+' : '';
            trendBadge = ` ${dir}${Math.abs(pct) >= 0.5 ? ` ${sign}${pct.toFixed(1)}%` : ''}`;
          } else if (labelKey === 'plt' && maxNum > 0 && minNum > 0) {
            const ref = latestNum < prevNum ? maxNum : minNum;
            const pct = ((latestNum - ref) / ref) * 100;
            const sign = pct >= 0 ? '+' : '';
            trendBadge = ` ${dir}${Math.abs(pct) >= 1 ? ` ${sign}${pct.toFixed(0)}%` : ''}`;
          } else if (labelKey === 'wbc' && prevNum > 0) {
            const pct = ((latestNum - prevNum) / prevNum) * 100;
            const sign = pct >= 0 ? '+' : '';
            trendBadge = Math.abs(pct) >= 15 ? ` ${dir} ${sign}${pct.toFixed(0)}%` : ` ${dir}`;
          } else {
            trendBadge = ` ${dir}`;
          }
        }

        // Tránh ảnh hưởng phần đơn vị phía sau số cuối (VD: "59 K/uL")
        return parts.map((p, idx) => {
          if (p.type === 'arrow') {
            return `<span class="cls-arrow">${p.text}</span>`;
          }
          if (idx === lastSegIdx && latestNum !== null) {
            return p.text.replace(
              /^(\s*)([0-9]+(?:[.,][0-9]+)*(?:\s*\/\s*[0-9]+(?:[.,][0-9]+)*)?)/,
              (_, sp, numStr) => `${sp}<span class="cls-latest cls-lvl-${lvl}"${trendBadge ? ` data-trend="${trendBadge}"` : ''}>${numStr}</span>`
            );
          }
          return `<span class="cls-old-val">${p.text}</span>`;
        }).join('');
      }
    }

    // Dòng đơn lẻ 1 giá trị (VD: "PLT: 38 K/uL" hoặc "Số lượng tiểu cầu: 45.000 /mm3" hoặc "NS1: (+)")
    let out = escapedRest.replace(/(\(\+\))/g, '<span class="cls-pos-flag">$1</span>');
    const singleRaw = this.extractPrimaryNumber(escapedRest, labelKey);
    const singleNum = normalizeForEval(singleRaw, escapedRest);
    if (singleNum !== null) {
      const lvl = this.evaluateClsSeverity(labelKey, singleNum);
      if (lvl === 'danger' || lvl === 'warn') {
        out = out.replace(
          /^(\s*)([0-9]+(?:[.,][0-9]+)*(?:\s*\/\s*[0-9]+(?:[.,][0-9]+)*)?)/,
          (_, sp, numStr) => `${sp}<span class="cls-latest cls-lvl-${lvl}">${numStr}</span>`
        );
      }
    }
    return out;
  }

  extractPrimaryNumber(seg, labelKey = '') {
    if (!seg) return null;
    const m = String(seg).trim().match(/^([0-9]+(?:[.,][0-9]+)*)/);
    if (!m) return null;
    const numStr = m[1];
    const thousandsKeys = new Set(['plt', 'wbc', 'ast', 'alt', 'ggt', 'ddimer', 'ferritin']);
    if (thousandsKeys.has(labelKey) && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(numStr)) {
      const val = parseFloat(numStr.replace(/[.,]/g, ''));
      return Number.isFinite(val) ? val : null;
    }
    const val = parseFloat(numStr.replace(',', '.'));
    return Number.isFinite(val) ? val : null;
  }

  canonicalClsKey(rawLabel) {
    if (window.CLSParser?.canonicalClsKey) {
      const k = window.CLSParser.canonicalClsKey(rawLabel);
      return k === 'bili_tp' ? 'bili' : k;
    }
    const clean = String(rawLabel || '')
      .replace(/\([^)]*\)/g, '')
      .replace(/^[-•\s]+/, '')
      .trim()
      .toLowerCase();
    if (/^(plt|tc|tiểu cầu|số lượng tiểu cầu)\b/.test(clean)) return 'plt';
    if (/^(hct|dung tích hồng cầu|hematocrit)\b/.test(clean)) return 'hct';
    if (/^(wbc|bc|bạch cầu|số lượng bạch cầu)\b/.test(clean)) return 'wbc';
    if (/^(hb|hgb|huyết sắc tố|hemoglobin)\b/.test(clean)) return 'hb';
    if (/^crp\b/.test(clean)) return 'crp';
    if (/^(pct|procalcitonin)\b/.test(clean)) return 'pct';
    if (/^(cre|creatinin)\b/.test(clean)) return 'cre';
    if (/^(bili|bilirubin)\b/.test(clean)) return 'bili';
    if (/^(ast|got)\b/.test(clean)) return 'ast';
    if (/^(alt|gpt)\b/.test(clean)) return 'alt';
    if (/^k\+?\b/.test(clean)) return 'k';
    if (/^na\+?\b/.test(clean)) return 'na';
    if (/^(lac|lactate)\b/.test(clean)) return 'lactate';
    return clean;
  }

  evaluateClsSeverity(key, val) {
    if (val === null || !Number.isFinite(val)) return 'normal';
    switch (key) {
      case 'plt':
        if (val < 50) return 'danger';
        if (val < 100) return 'warn';
        return 'ok';
      case 'hct':
        if (val >= 48) return 'danger';
        if (val >= 45) return 'warn';
        return 'normal';
      case 'wbc':
        if (val >= 15 || val < 3) return 'danger';
        if (val > 11 || val < 4) return 'warn';
        return 'normal';
      case 'hb':
        if (val < 8) return 'danger';
        if (val < 10) return 'warn';
        return 'normal';
      case 'crp':
        if (val >= 100) return 'danger';
        if (val >= 10) return 'warn';
        return 'normal';
      case 'pct':
        if (val >= 2) return 'danger';
        if (val >= 0.5) return 'warn';
        return 'normal';
      case 'cre':
        if (val >= 170) return 'danger';
        if (val >= 110) return 'warn';
        return 'normal';
      case 'ure':
        if (val >= 15) return 'danger';
        if (val > 7) return 'warn';
        return 'normal';
      case 'bili':
      case 'bili_tp':
        if (val >= 102) return 'danger';
        if (val >= 33) return 'warn';
        return 'normal';
      case 'ast':
      case 'alt':
        if (val >= 400) return 'danger';
        if (val >= 100) return 'warn';
        return 'normal';
      case 'alb':
        if (val < 25) return 'danger';
        if (val < 35) return 'warn';
        return 'normal';
      case 'glu':
        if (val >= 16.5 || val < 3.5) return 'danger';
        if (val >= 11.1 || val < 3.9) return 'warn';
        return 'normal';
      case 'k':
        if (val < 3.0 || val > 5.5) return 'danger';
        if (val < 3.5 || val > 5.0) return 'warn';
        return 'normal';
      case 'na':
        if (val < 125 || val > 150) return 'danger';
        if (val < 135 || val > 145) return 'warn';
        return 'normal';
      case 'ca':
        if (val < 1.9 || val > 2.8) return 'danger';
        if (val < 2.1 || val > 2.6) return 'warn';
        return 'normal';
      case 'hco3':
        if (val < 15) return 'danger';
        if (val < 20) return 'warn';
        return 'normal';
      case 'inr':
        if (val >= 2.5) return 'danger';
        if (val >= 1.5) return 'warn';
        return 'normal';
      case 'pf':
        if (val <= 200) return 'danger';
        if (val <= 300) return 'warn';
        return 'normal';
      case 'lactate':
        if (val >= 4) return 'danger';
        if (val >= 2) return 'warn';
        return 'normal';
      case 'cl':
        if (val < 90 || val > 115) return 'danger';
        if (val < 96 || val > 108) return 'warn';
        return 'normal';
      case 'ph':
        if (val < 7.25 || val > 7.55) return 'danger';
        if (val < 7.35 || val > 7.45) return 'warn';
        return 'normal';
      case 'pao2':
        if (val < 60) return 'danger';
        if (val < 80) return 'warn';
        return 'normal';
      case 'paco2':
        if (val >= 55 || val < 25) return 'danger';
        if (val > 45 || val < 35) return 'warn';
        return 'normal';
      case 'pt':
        if (val < 50) return 'danger';
        if (val < 70) return 'warn';
        return 'normal';
      case 'aptt':
        if (val >= 60) return 'danger';
        if (val >= 40) return 'warn';
        return 'normal';
      case 'ddimer':
        if (val >= 2000) return 'danger';
        if (val >= 500) return 'warn';
        return 'normal';
      case 'ferritin':
        if (val >= 1000) return 'danger';
        if (val >= 400) return 'warn';
        return 'normal';
      default:
        return 'normal';
    }
  }

  // ==============================================================================
  // BỘ CHUẨN HÓA CÚ PHÁP CLS (IN HOA TÊN CLS, MŨI TÊN >/->/=>, TÁCH NHÓM ------)
  // ==============================================================================

  normalizeClsLabel(rawLabel) {
    if (!rawLabel) return '';
    const leadingMatch = rawLabel.match(/^(\s*(?:[-•]\s*)?)(.*)$/);
    const leading = leadingMatch ? leadingMatch[1] : '';
    const body = (leadingMatch ? leadingMatch[2] : rawLabel).trim();
    if (!body) return rawLabel;

    // Tách phần chú thích trong ngoặc như "SA bụng (16/12)" hoặc "PLT (08h)"
    const parenMatch = body.match(/^([^(]+?)(\s*\([^)]*\))$/);
    const basePart = parenMatch ? parenMatch[1].trim() : body;
    const parenPart = parenMatch ? parenMatch[2] : '';

    const specialMap = {
      'bili tp/tt': 'Bili TP/TT',
      'bilirubin tp/tt': 'Bili TP/TT',
      'bili tp': 'Bili TP',
      'bili tt': 'Bili TT',
      'ast/alt': 'AST/ALT',
      'got/gpt': 'GOT/GPT',
      'ure/cre': 'Ure/Cre',
      'bun/cre': 'BUN/Cre',
      'na/k/cl': 'Na/K/Cl',
      'na/k': 'Na/K',
      'dgd': 'ĐGĐ',
      'đgđ': 'ĐGĐ',
      'pt/aptt': 'PT/aPTT',
      'pt/inr': 'PT/INR',
      'aptt': 'aPTT',
      'hb/hct': 'HB/HCT',
      'hct/plt': 'HCT/PLT',
      'hct/tc': 'HCT/TC',
      'cre': 'Cre',
      'creatinin': 'Cre',
      'ure': 'Ure',
      'alb': 'Alb',
      'albumin': 'Alb',
      'glu': 'Glu',
      'pro': 'Pro',
      'lactate': 'Lactate',
      'lac': 'Lactate',
      'ferritin': 'Ferritin',
      'd-dimer': 'D-dimer',
      'troponin': 'Troponin',
      'hbsag': 'HBsAg',
      'anti-hcv': 'Anti-HCV',
      'anti-hbs': 'Anti-HBs',
      'ns1': 'NS1',
      'igm': 'IgM',
      'igg': 'IgG',
      'egfr': 'eGFR',
      'crcl': 'CrCl',
      'hba1c': 'HbA1c',
      'echo': 'Echo',
      'plt': 'PLT',
      'wbc': 'WBC',
      'rbc': 'RBC',
      'hct': 'HCT',
      'hb': 'HB',
      'hgb': 'HGB',
      'neu': 'NEU',
      'lym': 'LYM',
      'eos': 'EOS',
      'mcv': 'MCV',
      'mch': 'MCH',
      'crp': 'CRP',
      'pct': 'PCT',
      'ast': 'AST',
      'alt': 'ALT',
      'ggt': 'GGT',
      'alp': 'ALP',
      'ldh': 'LDH',
      'ck': 'CK',
      'ck-mb': 'CK-MB',
      'inr': 'INR',
      'pt': 'PT',
      'bc': 'BC',
      'tc': 'TC',
      'hc': 'HC',
      'ctm': 'CTM',
      'shm': 'SHM',
      'kmdm': 'KMĐM',
      'kmđm': 'KMĐM',
      'hiv': 'HIV',
      'pcr': 'PCR',
      'afb': 'AFB',
      'dnt': 'DNT',
      'tptnt': 'TPTNT',
      'xq': 'XQ',
      'sa': 'SA',
      'ct': 'CT',
      'mri': 'MRI',
      'ecg': 'ECG',
      'na': 'Na+',
      'na+': 'Na+',
      'k': 'K+',
      'k+': 'K+',
      'cl': 'Cl-',
      'cl-': 'Cl-'
    };

    const lower = basePart.toLowerCase();
    if (specialMap[lower]) {
      return `${leading}${specialMap[lower]}${parenPart}`;
    }

    // Mã viết tắt ngắn không có khoảng trắng (VD: mpv, rdw, esr, g6pd) → IN HOA
    if (/^[a-z0-9\/+\-]{2,8}$/i.test(basePart)) {
      return `${leading}${basePart.toUpperCase()}${parenPart}`;
    }

    // Cụm từ nhiều chữ (VD: "sa bụng", "xq ngực", "cấy máu", "bili toàn phần")
    const acronyms = new Set(['xq', 'sa', 'ct', 'mri', 'ecg', 'pcr', 'hiv', 'ns1', 'dnt', 'afb', 'tptnt', 'ctm', 'đgđ', 'tp', 'tt', 'tp/tt', 'kmđm', 'igs', 'igm', 'igg']);
    const words = basePart.split(/\s+/).map((w, idx) => {
      const lw = w.toLowerCase();
      if (lw === 'igm') return 'IgM';
      if (lw === 'igg') return 'IgG';
      if (lw === 'hbsag') return 'HBsAg';
      if (acronyms.has(lw)) return w.toUpperCase();
      if (idx === 0) return w.charAt(0).toUpperCase() + w.slice(1);
      return w;
    });
    return `${leading}${words.join(' ')}${parenPart}`;
  }

  normalizeClsLine(rawLine) {
    if (!rawLine) return '';
    const trimmed = rawLine.trim();
    if (!trimmed) return '';

    // 1. Hàng ngăn cách
    if (/^[-–—]{3,}$/.test(trimmed)) {
      return '------';
    }

    // Không can thiệp vào dòng chứa thẻ HTML định dạng (<mark>, <b>...) để giữ nguyên tô màu người dùng
    if (/<(?:mark|b|strong|i|em|u)\b/i.test(rawLine)) {
      return rawLine;
    }

    let line = trimmed;

    // 2. Mở rộng cú pháp gõ siêu tắt bằng dấu cách (VD: "plt 81 50 31" -> "PLT: 81 > 50 > 31 K/uL")
    if (!line.includes(':')) {
      const shorthandMap = {
        plt: { name: 'PLT', unit: 'K/uL' },
        tc: { name: 'PLT', unit: 'K/uL' },
        wbc: { name: 'WBC', unit: 'K/uL' },
        bc: { name: 'WBC', unit: 'K/uL' },
        hct: { name: 'HCT', unit: '%' },
        hb: { name: 'HB', unit: 'g/dL' },
        hgb: { name: 'HGB', unit: 'g/dL' },
        crp: { name: 'CRP', unit: 'mg/L' },
        pct: { name: 'PCT', unit: 'ng/mL' },
        ast: { name: 'AST', unit: 'U/L' },
        alt: { name: 'ALT', unit: 'U/L' },
        'ast/alt': { name: 'AST/ALT', unit: 'U/L' },
        ggt: { name: 'GGT', unit: 'U/L' },
        cre: { name: 'Cre', unit: 'µmol/L' },
        ure: { name: 'Ure', unit: 'mmol/L' },
        'ure/cre': { name: 'Ure/Cre', unit: '' },
        'bili': { name: 'Bili TP', unit: 'µmol/L' },
        'bili tp/tt': { name: 'Bili TP/TT', unit: 'µmol/L' },
        k: { name: 'K+', unit: 'mmol/L' },
        na: { name: 'Na+', unit: 'mmol/L' },
        'na/k/cl': { name: 'Na/K/Cl', unit: 'mmol/L' },
        lac: { name: 'Lactate', unit: 'mmol/L' },
        inr: { name: 'INR', unit: '' }
      };

      const shortMatch = line.match(/^([a-zA-Z\/+]+(?:\s+tp\/tt)?)\s+((?:[0-9]+(?:[.,][0-9]+)?(?:\/[0-9]+(?:[.,][0-9]+)?){0,2})(?:\s+(?:(?:>|->|=>|→)\s*)?[0-9]+(?:[.,][0-9]+)?(?:\/[0-9]+(?:[.,][0-9]+)?){0,2})*)$/i);
      if (shortMatch) {
        const keyLower = shortMatch[1].trim().toLowerCase();
        const spec = shorthandMap[keyLower];
        if (spec) {
          const vals = shortMatch[2]
            .replace(/\s*(?:=>|->|>|→)\s*/g, ' ')
            .trim()
            .split(/\s+/);
          const unitStr = spec.unit ? ` ${spec.unit}` : '';
          return `${spec.name}: ${vals.join(' > ')}${unitStr}`;
        }
      }
    }

    // 3. Tự động đẩy đơn vị ra cuối nếu người dùng gõ nối "> 78" / "-> 78" / "=> 78" phía sau đơn vị
    // VD: "PLT: 81 > 59 K/uL > 78" -> "PLT: 81 > 59 > 78 K/uL"
    line = line.replace(
      /^(.+?)\s+(K\/uL|G\/L|%|g\/dL|g\/L|mg\/L|mg\/dL|ng\/mL|U\/L|UI\/L|µmol\/L|umol\/L|mmol\/L)\s*(>|->|=>|→)\s*([0-9]+(?:[.,][0-9]+)?(?:\s*\/\s*[0-9]+(?:[.,][0-9]+)?)?)\s*$/i,
      (_, prefix, unit, arrow, newVal) => `${prefix.trim()} ${arrow} ${newVal.trim()} ${unit}`
    );

    // 4. Chuẩn hóa tên CLS trước dấu ":"
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0 && colonIdx <= 38) {
      const rawLabel = line.slice(0, colonIdx);
      const rest = line.slice(colonIdx + 1);
      // Bỏ qua các thẻ hệ thống như [Hiện có]:
      if (!/^\[[^\]]+\]$/.test(rawLabel.trim())) {
        const normalizedLabel = this.normalizeClsLabel(rawLabel);
        line = `${normalizedLabel}:${rest}`;
      }
    }

    return line;
  }

  classifyClsLine(line) {
    const plain = this.stripHtmlPreserveNumbers(line || '').trim();
    if (!plain || /^[-–—]{3,}$/.test(plain)) return 'sep';

    // Nếu có tag cũ tường minh
    if (/^\[HAH\]/i.test(plain)) return 'hah';
    if (/^\[(ĐB|DB|VS|VI\s*SINH)\]/i.test(plain)) return 'special';
    if (/^\[(Máu|Mau)\]/i.test(plain)) return 'blood';

    // 1. Hình ảnh học (HAH)
    if (/^(?:[-•]\s*)?(?:xq\b|x[\-\s]?quang|sa\b|siêu\s*âm|ct\b|ct[\-\s]?scan|mri\b|ecg\b|điện\s*tim|đtđ|nội\s*soi|echo\b|doppler\b|cắt\s*lớp|cộng\s*hưởng)/i.test(plain)) {
      return 'hah';
    }

    // 2. CLS Đặc biệt (Vi sinh, huyết thanh, PCR, test nhanh, dịch cơ thể, GPB)
    if (/^(?:[-•]\s*)?(?:ns1\b|igm\b|igg\b|pcr\b|cấy(?:\s|$|:)|soi(?:\s|$|:)|afb\b|xpert\b|genexpert\b|hiv\b|hbsag\b|anti[\-\s]?hcv\b|anti[\-\s]?hbs\b|rpr\b|tpha\b|dnt\b|dịch\s*(?:não\s*tủy|màng\s*phổi|màng\s*bụng|báng|khớp)|tptnt\b|nước\s*tiểu|phân(?:\s|$|:)|gpb\b|sinh\s*thiết|test\s*nhanh|cúm(?:\s|$|:)|covid\b|sars|malaria|ký\s*sinh|huyết\s*thanh|vi\s*sinh)/i.test(plain)) {
      return 'special';
    }

    // 3. Mặc định là CLS máu (Huyết học, sinh hóa, đông máu, khí máu...)
    return 'blood';
  }

  normalizeClsText(text, forceAutoGroup = false) {
    if (!text) return '';
    const rawLines = String(text).replace(/\r\n/g, '\n').split('\n');
    const normalizedLines = rawLines
      .map(l => this.normalizeClsLine(l))
      .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''));

    // Xóa các dòng ngăn cách thừa ở đầu/cuối hoặc trùng nhau liên tiếp
    const cleaned = [];
    normalizedLines.forEach(l => {
      if (l === '------') {
        if (cleaned.length > 0 && cleaned[cleaned.length - 1] !== '------') {
          cleaned.push(l);
        }
      } else if (l) {
        cleaned.push(l);
      }
    });
    while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '------') {
      cleaned.pop();
    }

    const hasManualSep = cleaned.includes('------');
    const contentLines = cleaned.filter(l => l !== '------');
    if (contentLines.length <= 1) {
      return contentLines.join('\n');
    }

    // Nếu người dùng đã tự đặt ------ và không bấm ép phân nhóm, giữ nguyên bố cục của họ
    if (hasManualSep && !forceAutoGroup) {
      return cleaned.join('\n');
    }

    // Kiểm tra có từ >= 2 nhóm (Máu / HAH / Đặc biệt) không → tự gom và ngăn cách bằng ------
    const groups = { blood: [], hah: [], special: [] };
    contentLines.forEach(l => {
      const cat = this.classifyClsLine(l);
      const strippedLine = forceAutoGroup
        ? l.replace(/^\[(Máu|Mau|HAH|ĐB|DB)\]\s*/i, '')
        : l;
      if (groups[cat]) groups[cat].push(strippedLine);
      else groups.blood.push(strippedLine);
    });

    const nonEmptyGroups = [groups.blood, groups.hah, groups.special].filter(g => g.length > 0);
    if (nonEmptyGroups.length >= 2) {
      return nonEmptyGroups.map(g => g.join('\n')).join('\n------\n');
    }

    return cleaned.join('\n');
  }

  /**
   * Nút 1 chạm trong ô CLS bảng hoặc Modal:
   * - Nếu có >= 2 nhóm CLS (Máu / HAH / Đặc biệt) chưa tách -> tự động gom nhóm ngăn cách bằng ------
   * - Nếu chỉ có 1 nhóm -> chèn ngay dòng ngăn cách ------ ở cuối để người dùng gõ nhóm tiếp theo
   */
  autoSeparateClsInCell(editorEl, patientId) {
    if (!editorEl) return;
    const raw = this.getClinicalCellContent(editorEl);
    const grouped = this.normalizeClsText(raw, true);

    let nextVal = grouped;
    if (!grouped.includes('------')) {
      nextVal = grouped ? `${grouped}\n------\n` : '------\n';
    }

    editorEl.innerHTML = this.formatClsDisplay(nextVal);
    this.handleCellBlur(patientId, 'cls_hien_co', nextVal, editorEl);
    editorEl.focus();

    if (window.showToast) {
      window.showToast(
        grouped.includes('------')
          ? 'Đã tự động tách nhóm CLS bằng dòng ------'
          : 'Đã chèn dòng ngăn cách ------'
      );
    }
  }

  autoSeparateClsInModal() {
    this.syncAllTextareasFromModalRichEditors();
    const ta = document.getElementById('editClsHienCo');
    const rich = document.getElementById('editClsHienCoRich');
    if (!ta) return;

    const raw = ta.value || '';
    const grouped = this.normalizeClsText(raw, true);
    let nextVal = grouped;
    if (!grouped.includes('------')) {
      nextVal = grouped ? `${grouped}\n------\n` : '------\n';
    }

    ta.value = nextVal;
    if (rich) {
      rich.innerHTML = this.formatClsDisplay(nextVal);
      rich.focus();
    }
    this.updateModalDiagnosisMetricsPreview();

    if (window.showToast) {
      window.showToast(
        grouped.includes('------')
          ? 'Đã tự động tách nhóm CLS bằng dòng ------'
          : 'Đã chèn dòng ngăn cách ------'
      );
    }
  }

  // ==============================================================================
  // MẪU CLS THEO NHÓM BỆNH (BIỂU MẪU ĐIỀN KHUYẾT & NHẢY TAB THÔNG MINH)
  // ==============================================================================

  _foldTextForClsTemplate(str) {
    if (!str) return '';
    return String(str)
      .normalize('NFC')
      .replace(/[àáạảãâầấậẩẫăằắặẳẵ]/g, 'a')
      .replace(/[ÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴ]/g, 'a')
      .replace(/[èéẹẻẽêềếệểễ]/g, 'e')
      .replace(/[ÈÉẸẺẼÊỀẾỆỂỄ]/g, 'e')
      .replace(/[ìíịỉĩ]/g, 'i')
      .replace(/[ÌÍỊỈĨ]/g, 'i')
      .replace(/[òóọỏõôồốộổỗơờớợởỡ]/g, 'o')
      .replace(/[ÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠ]/g, 'o')
      .replace(/[ùúụủũưừứựửữ]/g, 'u')
      .replace(/[ÙÚỤỦŨƯỪỨỰỬỮ]/g, 'u')
      .replace(/[ỳýỵỷỹ]/g, 'y')
      .replace(/[ỲÝỴỶỸ]/g, 'y')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase();
  }

  getClsTemplatesList() {
    if (Array.isArray(CONFIG.CLS_TEMPLATES) && CONFIG.CLS_TEMPLATES.length > 0) {
      return CONFIG.CLS_TEMPLATES;
    }
    return CONFIG.loadClsTemplates ? CONFIG.loadClsTemplates() : [];
  }

  matchClsTemplatesForDiagnosis(diagnosisText) {
    const templates = this.getClsTemplatesList();
    const normDiag = this._foldTextForClsTemplate(diagnosisText || '');
    if (!normDiag.trim()) return [];
    const matchedIds = [];
    templates.forEach(tpl => {
      const kws = Array.isArray(tpl.keywords) ? tpl.keywords : [];
      const candidates = [...kws, tpl.name || '']
        .map(k => this._foldTextForClsTemplate(k).trim())
        .filter(Boolean);
      if (candidates.some(k => normDiag.includes(k))) {
        matchedIds.push(tpl.id);
      }
    });
    return matchedIds;
  }

  toggleClsTemplatesBar() {
    const bar = document.getElementById('modalClsTemplatesBar');
    const btn = document.getElementById('btnToggleClsTemplatesBar');
    if (!bar) return;
    const willCollapse = !bar.classList.contains('is-collapsed');
    bar.classList.toggle('is-collapsed', willCollapse);
    if (btn) btn.classList.toggle('is-active', !willCollapse);
    if (!willCollapse) {
      this.renderModalClsTemplatesBar();
    }
  }

  renderModalClsTemplatesBar() {
    const bar = document.getElementById('modalClsTemplatesBar');
    if (!bar) return;
    const templates = this.getClsTemplatesList();
    const diagText = document.getElementById('editDiagnosis')?.value || '';
    const matchedIds = new Set(this.matchClsTemplatesForDiagnosis(diagText));

    // Đưa các mẫu khớp chẩn đoán (A) lên đầu dải chip
    const ordered = [
      ...templates.filter(t => matchedIds.has(t.id)),
      ...templates.filter(t => !matchedIds.has(t.id))
    ];

    const chipsHtml = ordered.map(tpl => {
      const isSuggested = matchedIds.has(tpl.id);
      const preview = (tpl.lines || []).join(' | ');
      return `<button type="button" class="cls-tpl-chip ${isSuggested ? 'is-suggested' : ''}"
        onmousedown="event.preventDefault()"
        onclick="window.patientController.applyClsTemplateToModal('${this.escape(tpl.id)}')"
        title="Chèn mẫu ${this.escape(tpl.name)}: ${this.escape(preview)}">
        <span class="cls-tpl-chip-icon">${this.escape(tpl.icon || '🧪')}</span>
        <span>${this.escape(tpl.name)}</span>
        ${isSuggested ? '<span class="cls-tpl-suggest-dot" title="Gợi ý theo Chẩn đoán (A)">✨</span>' : ''}
      </button>`;
    }).join('');

    bar.innerHTML = `
      <div class="cls-tpl-bar-inner">
        <span class="cls-tpl-bar-label" title="Bấm 1 chạm để chèn khung CLS, sau đó dùng Tab để nhảy qua từng ô trống">Mẫu CLS:</span>
        <div class="cls-tpl-chips-wrap">
          ${chipsHtml}
          <button type="button" class="cls-tpl-chip cls-tpl-chip-manage"
            onmousedown="event.preventDefault()"
            onclick="window.patientController.openClsTemplateManagerModal()"
            title="Thêm, sửa hoặc xóa Mẫu CLS theo nhóm bệnh">⚙️ Tùy chỉnh</button>
        </div>
      </div>
    `;
  }

  applyClsTemplateToModal(templateId) {
    const templates = this.getClsTemplatesList();
    const tpl = templates.find(t => t.id === templateId);
    if (!tpl) return;

    this.syncAllTextareasFromModalRichEditors();
    const ta = document.getElementById('editClsHienCo');
    const rich = document.getElementById('editClsHienCoRich');
    if (!ta) return;

    const tplLines = (tpl.lines || []).map(l => String(l || '')).filter(l => l.trim().length > 0);
    if (tplLines.length === 0) return;

    const currentRaw = (ta.value || '').trim();
    let linesToInsert = tplLines;

    // Nếu ô đã có nội dung, chỉ chèn những dòng chưa có nhãn trùng để tránh lặp vô ý
    if (currentRaw) {
      const existingLabels = new Set(
        currentRaw.split('\n')
          .map(l => {
            const idx = l.indexOf(':');
            return idx > 0 ? this._foldTextForClsTemplate(l.slice(0, idx)).replace(/^[-•*\s]+/, '').trim() : '';
          })
          .filter(Boolean)
      );
      const filtered = tplLines.filter(l => {
        const idx = l.indexOf(':');
        if (idx <= 0) return true;
        const lbl = this._foldTextForClsTemplate(l.slice(0, idx)).replace(/^[-•*\s]+/, '').trim();
        return !existingLabels.has(lbl);
      });
      if (filtered.length > 0) {
        linesToInsert = filtered;
      }
    }

    const insertBlock = linesToInsert.join('\n');
    const nextVal = currentRaw ? `${currentRaw}\n${insertBlock}` : insertBlock;

    ta.value = nextVal;
    if (rich) {
      rich.innerHTML = this.formatClsDisplay(nextVal);
      rich.focus();
      // Đặt con trỏ vào ô trống đầu tiên của mẫu vừa chèn
      this.jumpToNextClsTemplateSlot(rich, false, true);
    }

    this.updateModalDiagnosisMetricsPreview();
    if (window.showToast) {
      window.showToast(`Đã chèn mẫu CLS "${tpl.name}" — bấm Tab để nhảy nhanh qua từng dòng`);
    }
  }

  _collectRichEditorTextMap(richEl) {
    const segments = [];
    let fullText = '';
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const txt = node.nodeValue || '';
        segments.push({ node, start: fullText.length, end: fullText.length + txt.length });
        fullText += txt;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.tagName === 'BR') {
          fullText += '\n';
        } else {
          const isBlock = /^(DIV|P|LI)$/.test(node.tagName);
          if (isBlock && fullText.length > 0 && !fullText.endsWith('\n')) {
            fullText += '\n';
          }
          for (let i = 0; i < node.childNodes.length; i++) {
            walk(node.childNodes[i]);
          }
          if (isBlock && !fullText.endsWith('\n')) {
            fullText += '\n';
          }
        }
      }
    };
    walk(richEl);
    return { fullText, segments };
  }

  _getCaretGlobalOffset(richEl, segments) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return -1;
    const range = sel.getRangeAt(0);
    if (!richEl.contains(range.startContainer)) return -1;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].node === range.startContainer) {
        return segments[i].start + range.startOffset;
      }
    }
    return -1;
  }

  _setCaretGlobalOffset(segments, targetOffset) {
    if (!segments.length) return false;
    let chosen = segments[segments.length - 1];
    let localOffset = chosen.end - chosen.start;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (targetOffset >= seg.start && targetOffset <= seg.end) {
        chosen = seg;
        localOffset = targetOffset - seg.start;
        break;
      }
    }
    try {
      const range = document.createRange();
      range.setStart(chosen.node, Math.max(0, Math.min(localOffset, chosen.node.nodeValue.length)));
      range.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    } catch (_) {
      return false;
    }
  }

  /**
   * Nhảy con trỏ đến vị trí trống tiếp theo trong mẫu CLS (VD: "WBC: | K/uL", "HCT: | %", "NS1Ag: |")
   * Trả về true nếu tìm thấy và đã nhảy, false để trình duyệt xử lý Tab mặc định.
   */
  jumpToNextClsTemplateSlot(richEl, reverse = false, fromStart = false) {
    if (!richEl) return false;
    const { fullText, segments } = this._collectRichEditorTextMap(richEl);
    if (!fullText || !segments.length) return false;

    const slots = [];
    // Khớp ":  <đơn vị>" (>=2 khoảng trắng trước chữ) hoặc ": " ở cuối dòng
    const slotRegex = /:([ \t]{2,})(?=\S)|:([ \t]*)(?=\n|$)/g;
    let match;
    while ((match = slotRegex.exec(fullText)) !== null) {
      const colonPos = match.index;
      const spaces = match[1] !== undefined ? match[1] : (match[2] || '');
      // Đặt con trỏ ngay sau ": " (1 khoảng trắng sau dấu hai chấm)
      const insertPos = colonPos + 1 + (spaces.length > 0 ? 1 : 0);
      slots.push(insertPos);
    }

    if (slots.length === 0) return false;

    if (fromStart) {
      return this._setCaretGlobalOffset(segments, slots[0]);
    }

    const curPos = this._getCaretGlobalOffset(richEl, segments);
    let nextSlot = null;
    if (reverse) {
      for (let i = slots.length - 1; i >= 0; i--) {
        if (slots[i] < curPos) {
          nextSlot = slots[i];
          break;
        }
      }
      if (nextSlot === null) nextSlot = slots[slots.length - 1];
    } else {
      for (let i = 0; i < slots.length; i++) {
        if (slots[i] > curPos) {
          nextSlot = slots[i];
          break;
        }
      }
      if (nextSlot === null) nextSlot = slots[0];
    }

    return this._setCaretGlobalOffset(segments, nextSlot);
  }

  /**
   * Tự động trích khung biểu mẫu từ đoạn CLS thực tế (xóa số liệu/kết quả, giữ nhãn & đơn vị)
   * VD: "WBC: 5.2 K/uL" -> "WBC:  K/uL", "HCT: 44%" -> "HCT:  %", "NS1Ag: Dương tính" -> "NS1Ag: "
   */
  extractTemplateLinesFromClsText(rawText) {
    if (!rawText) return [];
    const knownUnitRegex = /(K\/uL|G\/L|T\/L|10\^[0-9]+\/[a-zA-Z]+|mmol\/L|umol\/L|µmol\/L|mg\/dL|mg\/L|ng\/mL|pg\/mL|g\/dL|g\/L|U\/L|IU\/L|mL\/ph(?:út)?|mmHg|%)\s*$/i;
    const lines = String(rawText).replace(/\r\n/g, '\n').split('\n');
    const out = [];
    const seen = new Set();

    lines.forEach(line => {
      const clean = line.replace(/^[-•*\s]+/, '').trim();
      if (!clean || /^[-–—]{3,}$/.test(clean)) return;
      const colonIdx = clean.indexOf(':');
      let tplLine = '';
      if (colonIdx > 0) {
        const label = clean.slice(0, colonIdx).trim();
        const rest = clean.slice(colonIdx + 1).trim();
        const unitMatch = rest.match(knownUnitRegex);
        tplLine = unitMatch ? `${label}:  ${unitMatch[1]}` : `${label}: `;
      } else {
        tplLine = `${clean}: `;
      }
      const key = this._foldTextForClsTemplate(tplLine.split(':')[0]);
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(tplLine);
      }
    });
    return out;
  }

  openClsTemplateManagerModal() {
    const modal = document.getElementById('clsTemplateManagerModal');
    if (!modal) return;
    this.renderClsTemplateManagerList();
    this.startNewClsTemplateForm();
    modal.classList.add('active');
  }

  closeClsTemplateManagerModal() {
    const modal = document.getElementById('clsTemplateManagerModal');
    if (modal) modal.classList.remove('active');
    this.renderModalClsTemplatesBar();
  }

  renderClsTemplateManagerList() {
    const listEl = document.getElementById('clsTemplateManagerList');
    const badgeEl = document.getElementById('clsTplCountBadge');
    const templates = this.getClsTemplatesList();
    if (badgeEl) badgeEl.textContent = String(templates.length);
    if (!listEl) return;

    if (templates.length === 0) {
      listEl.innerHTML = '<div class="cls-tpl-empty">Chưa có mẫu nào. Bấm "+ Tạo mẫu mới" để thêm.</div>';
      return;
    }

    listEl.innerHTML = templates.map(tpl => {
      const linesPreview = (tpl.lines || []).slice(0, 4).join(' • ');
      const moreCount = (tpl.lines || []).length > 4 ? ` (+${tpl.lines.length - 4})` : '';
      return `
        <div class="cls-tpl-item">
          <div class="cls-tpl-item-main" onclick="window.patientController.editClsTemplateInModal('${this.escape(tpl.id)}')">
            <div class="cls-tpl-item-title">
              <span>${this.escape(tpl.icon || '🧪')} ${this.escape(tpl.name)}</span>
              <span class="cls-tpl-item-count">${(tpl.lines || []).length} dòng</span>
            </div>
            <div class="cls-tpl-item-preview">${this.escape(linesPreview)}${this.escape(moreCount)}</div>
          </div>
          <div class="cls-tpl-item-actions">
            <button type="button" class="btn-modal-tool" title="Chèn ngay vào CLS Hiện có"
              onclick="window.patientController.applyClsTemplateToModal('${this.escape(tpl.id)}'); window.patientController.closeClsTemplateManagerModal();">⚡</button>
            <button type="button" class="btn-modal-tool" title="Chỉnh sửa mẫu"
              onclick="window.patientController.editClsTemplateInModal('${this.escape(tpl.id)}')">✏️</button>
            <button type="button" class="btn-modal-tool" title="Xóa mẫu"
              onclick="window.patientController.deleteClsTemplateById('${this.escape(tpl.id)}')">🗑️</button>
          </div>
        </div>
      `;
    }).join('');
  }

  startNewClsTemplateForm() {
    const idEl = document.getElementById('clsTplEditId');
    const iconEl = document.getElementById('clsTplEditIcon');
    const nameEl = document.getElementById('clsTplEditName');
    const kwEl = document.getElementById('clsTplEditKeywords');
    const linesEl = document.getElementById('clsTplEditLines');
    const titleEl = document.getElementById('clsTplEditorTitle');

    if (idEl) idEl.value = '';
    if (iconEl) iconEl.value = '🧪';
    if (nameEl) nameEl.value = '';
    if (kwEl) kwEl.value = '';
    if (linesEl) linesEl.value = '';
    if (titleEl) titleEl.textContent = 'Tạo mẫu CLS mới';
  }

  editClsTemplateInModal(templateId) {
    const templates = this.getClsTemplatesList();
    const tpl = templates.find(t => t.id === templateId);
    if (!tpl) return;

    const idEl = document.getElementById('clsTplEditId');
    const iconEl = document.getElementById('clsTplEditIcon');
    const nameEl = document.getElementById('clsTplEditName');
    const kwEl = document.getElementById('clsTplEditKeywords');
    const linesEl = document.getElementById('clsTplEditLines');
    const titleEl = document.getElementById('clsTplEditorTitle');

    if (idEl) idEl.value = tpl.id;
    if (iconEl) iconEl.value = tpl.icon || '🧪';
    if (nameEl) nameEl.value = tpl.name || '';
    if (kwEl) kwEl.value = (tpl.keywords || []).join(', ');
    if (linesEl) linesEl.value = (tpl.lines || []).join('\n');
    if (titleEl) titleEl.textContent = `Chỉnh sửa: ${tpl.name}`;
  }

  captureCurrentClsAsTemplate() {
    this.syncAllTextareasFromModalRichEditors();
    const raw = document.getElementById('editClsHienCo')?.value || '';
    const extracted = this.extractTemplateLinesFromClsText(raw);
    if (extracted.length === 0) {
      if (window.showToast) window.showToast('Ô CLS Hiện có đang trống, chưa có dòng nào để lấy mẫu', 'warning');
      return;
    }
    const linesEl = document.getElementById('clsTplEditLines');
    if (linesEl) linesEl.value = extracted.join('\n');

    const nameEl = document.getElementById('clsTplEditName');
    const diagText = (document.getElementById('editDiagnosis')?.value || '').trim();
    if (nameEl && !nameEl.value.trim() && diagText) {
      const firstDiagLine = diagText.split('\n')[0].replace(/^[-•*\d./\s]+/, '').trim();
      if (firstDiagLine) nameEl.value = firstDiagLine.slice(0, 32);
    }

    if (window.showToast) {
      window.showToast(`Đã trích ${extracted.length} dòng khung CLS (tự xóa số liệu cũ)`);
    }
  }

  saveClsTemplateFromModal() {
    const idVal = document.getElementById('clsTplEditId')?.value?.trim() || '';
    const iconVal = document.getElementById('clsTplEditIcon')?.value?.trim() || '🧪';
    const nameVal = document.getElementById('clsTplEditName')?.value?.trim() || '';
    const kwRaw = document.getElementById('clsTplEditKeywords')?.value || '';
    const linesRaw = document.getElementById('clsTplEditLines')?.value || '';

    if (!nameVal) {
      if (window.showToast) window.showToast('Vui lòng nhập tên nhóm bệnh / biểu mẫu', 'warning');
      return;
    }
    const lines = linesRaw
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(l => l.replace(/\s+$/, ''))
      .filter(l => l.trim().length > 0)
      .map(l => (l.endsWith(':') ? `${l} ` : l));

    if (lines.length === 0) {
      if (window.showToast) window.showToast('Vui lòng nhập ít nhất 1 dòng chỉ số CLS', 'warning');
      return;
    }

    const keywords = kwRaw
      .split(/[,;]+/)
      .map(k => k.trim())
      .filter(Boolean);

    const list = [...this.getClsTemplatesList()];
    if (idVal) {
      const idx = list.findIndex(t => t.id === idVal);
      if (idx >= 0) {
        list[idx] = { ...list[idx], icon: iconVal, name: nameVal, keywords, lines };
      } else {
        list.push({ id: idVal, icon: iconVal, name: nameVal, keywords, lines });
      }
    } else {
      list.push({
        id: 'tpl_custom_' + Date.now(),
        icon: iconVal,
        name: nameVal,
        keywords,
        lines,
        isDefault: false
      });
    }

    CONFIG.saveClsTemplates(list);
    this.renderClsTemplateManagerList();
    this.renderModalClsTemplatesBar();
    this.startNewClsTemplateForm();
    if (window.showToast) window.showToast(`Đã lưu mẫu CLS "${nameVal}"`);
  }

  deleteClsTemplateById(templateId) {
    const list = this.getClsTemplatesList();
    const target = list.find(t => t.id === templateId);
    if (!target) return;
    if (!confirm(`Xóa mẫu CLS "${target.name}"?`)) return;
    const next = list.filter(t => t.id !== templateId);
    CONFIG.saveClsTemplates(next);
    this.renderClsTemplateManagerList();
    this.renderModalClsTemplatesBar();
    if (document.getElementById('clsTplEditId')?.value === templateId) {
      this.startNewClsTemplateForm();
    }
    if (window.showToast) window.showToast(`Đã xóa mẫu "${target.name}"`);
  }

  resetClsTemplatesToDefault() {
    if (!confirm('Khôi phục toàn bộ danh sách Mẫu CLS về mặc định?')) return;
    CONFIG.resetClsTemplates();
    this.renderClsTemplateManagerList();
    this.renderModalClsTemplatesBar();
    this.startNewClsTemplateForm();
    if (window.showToast) window.showToast('Đã khôi phục bộ Mẫu CLS mặc định');
  }

  // ==============================================================================
  // BỘ XỬ LÝ SỐ LIỆU TỰ ĐỘNG (ΔHct, ΔPLT, ΔWBC, qSOFA, SOFA, SIRS, CURB-65, NEWS2,
  // MAP, HIỆU ÁP, P/F, eGFR, Na+/Ca2+ HIỆU CHỈNH, AG) → GHI CHÚ (A)
  // Ủy quyền lõi nhận diện cho window.CLSParser (js/cls_parser.js)
  // ==============================================================================

  parseAgeNumber(ageStr) {
    if (window.CLSParser?.parseAgeNumber) {
      return window.CLSParser.parseAgeNumber(ageStr);
    }
    if (!ageStr) return null;
    const paren = String(ageStr).match(/\((\d{1,3})\)/);
    if (paren) return parseInt(paren[1], 10);
    const year = String(ageStr).match(/\b(19\d{2}|20\d{2})\b/);
    if (year) return new Date().getFullYear() - parseInt(year[1], 10);
    const num = String(ageStr).match(/\b(\d{1,3})\b/);
    return num ? parseInt(num[1], 10) : null;
  }

  extractClsSeries(clsText, options = {}) {
    if (window.CLSParser?.extractClsSeries) {
      return window.CLSParser.extractClsSeries(clsText || '', options);
    }
    return { _recognized: [] };
  }

  extractVitalsFromPatient(patient) {
    if (window.CLSParser?.extractVitals) {
      return window.CLSParser.extractVitals(patient);
    }
    return {};
  }

  computePatientClinicalMetrics(patient) {
    if (!patient) return [];
    if (window.CLSParser?.computeMetrics) {
      return window.CLSParser.computeMetrics(patient);
    }
    return [];
  }

  getDiagnosisSuggestedTools(patient, computedMetrics = null) {
    if (!patient) return [];
    if (window.CLSParser?.suggestToolsForDiagnosis) {
      return window.CLSParser.suggestToolsForDiagnosis(patient, computedMetrics);
    }
    return [];
  }

  classifyDiagnosisMetricGroup(item) {
    if (!item) return 'index';
    const key = String(item.key || '');
    const toolId = String(item.toolId || '');
    const shortText = String(item.short || '');

    // Các chỉ số biến thiên (ΔPLT, ΔHct, ΔWBC, ΔCre, ΔCRP, ΔPCT, ΔHb...) thuộc nhóm Chỉ số & xu hướng CLS
    if (key.startsWith('delta_') || shortText.startsWith('Δ')) {
      return 'index';
    }

    const scoreKeys = new Set([
      'qsofa', 'sofa', 'sirs', 'news2', 'curb65',
      'psi_port', 'ddis', 'aki_kdigo', 'meld', 'fib4'
    ]);
    if (scoreKeys.has(key)) return 'score';

    const scoreToolIds = new Set([
      'tool_qsofa', 'tool_sofa', 'tool_sirs', 'tool_news2',
      'tool_curb65', 'tool_psi_port', 'tool_ddis',
      'tool_dengue_classify', 'tool_dengue_fluid',
      'tool_centor', 'tool_mcisaac', 'tool_child_pugh',
      'tool_liver_score', 'tool_kdigo_aki', 'tool_chadsvasc',
      'tool_gbs', 'tool_glasgow'
    ]);
    if (scoreToolIds.has(toolId)) return 'score';

    return 'index';
  }

  renderDiagnosisMetricsFooter(patient, isModal = false) {
    const validationHtml = window.DiagnosisEngine
      ? window.DiagnosisEngine.renderValidationBarHtml(patient, isModal)
      : '';
    const metrics = this.computePatientClinicalMetrics(patient);
    const suggestions = this.getDiagnosisSuggestedTools(patient, metrics);
    if (!validationHtml && (!metrics || metrics.length === 0) && (!suggestions || suggestions.length === 0)) return '';

    const pid = patient.id || '';
    const renderComputedPill = (m) => `
      <button type="button" class="a-metric-pill a-metric-${m.level}"
        title="${this.escape(m.tooltip)}"
        onclick="event.stopPropagation(); window.clinicalHub?.openModal?.('${m.toolId}', '${pid}')">
        ${this.escape(m.short)}
      </button>
    `;

    const renderSuggestedPill = (s) => `
      <button type="button" class="a-metric-pill a-metric-suggest"
        title="${this.escape(s.tooltip)}"
        onclick="event.stopPropagation(); window.clinicalHub?.openModal?.('${s.toolId}', '${pid}')">
        <span class="a-metric-suggest-dot" aria-hidden="true">✦</span>${this.escape(s.short)}
      </button>
    `;

    const scoreComputed = (metrics || []).filter(m => this.classifyDiagnosisMetricGroup(m) === 'score');
    const scoreSuggested = (suggestions || []).filter(s => this.classifyDiagnosisMetricGroup(s) === 'score');
    const indexComputed = (metrics || []).filter(m => this.classifyDiagnosisMetricGroup(m) !== 'score');
    const indexSuggested = (suggestions || []).filter(s => this.classifyDiagnosisMetricGroup(s) !== 'score');

    const scorePillsHtml = scoreComputed.map(renderComputedPill).join('') + scoreSuggested.map(renderSuggestedPill).join('');
    const indexPillsHtml = indexComputed.map(renderComputedPill).join('') + indexSuggested.map(renderSuggestedPill).join('');

    const pinAction = isModal
      ? `window.patientController.applyMetricsNoteToModalDiagnosis()`
      : `event.stopPropagation(); window.patientController.applyMetricsNoteToDiagnosis('${pid}')`;

    const hasComputed = metrics && metrics.length > 0;
    const hasScores = Boolean(scorePillsHtml);
    const hasIndices = Boolean(indexPillsHtml);
    const hasMetricsOrSuggest = hasScores || hasIndices;
    const barTitle = hasComputed
      ? 'Thang điểm lâm sàng & Chỉ số CLS tự động tính từ (O) LS & CLS kèm gợi ý theo Chẩn đoán (A)'
      : 'Thang điểm & chỉ số gợi ý theo Chẩn đoán (A) — Bấm để mở & tự điền dữ liệu NB';

    const pinBtnHtml = hasComputed ? `
      <button type="button" class="btn-a-pin-metrics" onclick="${pinAction}"
        title="Ghi chú toàn bộ chỉ số đã tính vào cuối phần (A) Chẩn đoán">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/></svg>
        <span>Ghi (A)</span>
      </button>
    ` : '';

    const groupsHtml = [];
    if (hasScores) {
      groupsHtml.push(`
        <div class="med-a-metrics-group med-a-metrics-group-scores">
          <div class="med-a-metrics-group-head">
            <span class="med-a-metrics-group-label is-scores">Thang điểm</span>
            ${pinBtnHtml}
          </div>
          <div class="med-a-metrics-pills">${scorePillsHtml}</div>
        </div>
      `);
    }
    if (hasIndices) {
      groupsHtml.push(`
        <div class="med-a-metrics-group med-a-metrics-group-indices">
          <div class="med-a-metrics-group-head">
            <span class="med-a-metrics-group-label is-indices">Chỉ số CLS</span>
            ${!hasScores ? pinBtnHtml : ''}
          </div>
          <div class="med-a-metrics-pills">${indexPillsHtml}</div>
        </div>
      `);
    }

    const metricsBarHtml = hasMetricsOrSuggest ? `
      <div class="med-a-metrics-bar no-print" title="${barTitle}">
        ${groupsHtml.join('')}
      </div>
    ` : '';

    return `${validationHtml}${metricsBarHtml}`;
  }

  refreshRowDiagnosisMetrics(patientId) {
    const p = this.patientList.find(x => x.id === patientId);
    const row = document.querySelector(`#patientTableBody tr.patient-row[data-id="${patientId}"]`);
    if (!p || !row) return;
    const slot = row.querySelector('.med-a-metrics-slot');
    if (slot) {
      slot.innerHTML = this.renderDiagnosisMetricsFooter(p, false);
    }
  }

  buildMetricsDiagnosisLine(patient) {
    const metrics = this.computePatientClinicalMetrics(patient);
    if (!metrics.length) return '';
    return `— [Chỉ số]: ${metrics.map(m => m.note).join(' | ')}`;
  }

  mergeMetricsLineIntoDiagnosis(existingDiag, metricsLine) {
    if (!metricsLine) return existingDiag || '';
    const clean = String(existingDiag || '').trim();
    const lineRegex = /(?:^|\n)[—\-]\s*\[Chỉ số\]:[^\n]*/i;
    if (lineRegex.test(clean)) {
      return clean.replace(lineRegex, (match) => (match.startsWith('\n') ? `\n${metricsLine}` : metricsLine));
    }
    return clean ? `${clean}\n${metricsLine}` : metricsLine;
  }

  async applyMetricsNoteToDiagnosis(patientId) {
    const idx = this.patientList.findIndex(p => p.id === patientId);
    if (idx === -1) return;
    const p = this.patientList[idx];
    const metricsLine = this.buildMetricsDiagnosisLine(p);
    if (!metricsLine) return;

    const updated = this.mergeMetricsLineIntoDiagnosis(p.chan_doan, metricsLine);
    p.chan_doan = updated;
    p.updated_at = new Date().toISOString();
    this.saveLocalCache();

    // Cập nhật trực tiếp ô (A) trên bảng để không nhấp nháy
    const row = document.querySelector(`#patientTableBody tr.patient-row[data-id="${patientId}"]`);
    const cdEditor = row?.querySelector('.cd-editor');
    if (cdEditor) {
      cdEditor.innerHTML = this.formatClinicalDisplay(updated);
    } else {
      this.render();
    }

    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate).catch(() => {});
    }

    if (window.showToast) {
      window.showToast('Đã ghi chú chỉ số lâm sàng vào cuối phần (A) Chẩn đoán');
    }
  }

  applyMetricsNoteToModalDiagnosis() {
    this.syncAllTextareasFromModalRichEditors();
    const draftPatient = this.getModalDraftPatient();
    const metricsLine = this.buildMetricsDiagnosisLine(draftPatient);
    if (!metricsLine) return;

    const diagTa = document.getElementById('editDiagnosis');
    const diagRich = document.getElementById('editDiagnosisRich');
    if (!diagTa) return;

    const updated = this.mergeMetricsLineIntoDiagnosis(diagTa.value, metricsLine);
    diagTa.value = updated;
    if (diagRich) {
      diagRich.innerHTML = this.formatClinicalDisplay(updated);
    }
    if (window.showToast) {
      window.showToast('Đã chèn ghi chú chỉ số vào cuối phần (A) Chẩn đoán');
    }
  }

  getModalDraftPatient() {
    const id = document.getElementById('editPatientId')?.value || this.currentEditingPatientId || '';
    const base = this.patientList.find(x => x.id === id) || {};
    const modalVitals = this.collectModalVitals();
    const adminWeight = this.parseWeightKg(document.getElementById('editWeightKg')?.value);
    if (adminWeight !== null) modalVitals.weight = adminWeight;
    return {
      ...base,
      id,
      nam_sinh_tuoi: document.getElementById('editAgeYear')?.value || base.nam_sinh_tuoi || '',
      can_nang: adminWeight,
      trieu_chung: document.getElementById('editTrieuChung')?.value ?? base.trieu_chung ?? '',
      kham_lam_sang: document.getElementById('editKhamLamSang')?.value ?? base.kham_lam_sang ?? '',
      cls_hien_co: document.getElementById('editClsHienCo')?.value ?? base.cls_hien_co ?? '',
      chan_doan: document.getElementById('editDiagnosis')?.value ?? base.chan_doan ?? '',
      y_lenh: document.getElementById('editOrders')?.value ?? base.y_lenh ?? '',
      dengue_onset_date: document.getElementById('editDengueOnsetDate')?.value || base.dengue_onset_date || '',
      dengue_onset_session: document.getElementById('editDengueOnsetSession')?.value || base.dengue_onset_session || '',
      vitals: modalVitals
    };
  }

  renderClsRecognizedChips(clsText, dengueTrends = []) {
    const series = this.extractClsSeries(clsText || '', { dengueTrends });
    const items = Array.isArray(series._recognized) ? series._recognized : [];
    if (!items.length) return '';

    const chipsHtml = items.map(it => {
      const evalKey = it.key === 'bili_tp' ? 'bili' : it.key;
      const lvl = this.evaluateClsSeverity(evalKey, it.latest);
      const clsLvl = lvl === 'danger' ? 'cls-rec-danger' : (lvl === 'warn' ? 'cls-rec-warn' : 'cls-rec-ok');
      const valDisplay = it.values.length >= 2
        ? `${it.values[0]}→${it.latest}`
        : `${it.latest}`;
      const unitStr = it.unit ? ` ${it.unit}` : '';
      const tip = `${it.code} = ${it.viName}${it.derived ? ' (tự quy đổi)' : ''}: ${it.values.join(' → ')}${unitStr}`;
      return `<span class="cls-rec-chip ${clsLvl}" title="${this.escape(tip)}"><b>${this.escape(it.code)}</b> ${this.escape(valDisplay)}${unitStr ? `<small>${this.escape(unitStr)}</small>` : ''}</span>`;
    }).join('');

    return `
      <div class="cls-recognized-bar no-print">
        <span class="cls-rec-label" title="Hệ thống tự động nhận diện từ tên tiếng Việt, tiếng Anh hoặc mã HIS để tính chỉ số">🔬 Nhận diện (${items.length}):</span>
        <div class="cls-rec-chips">${chipsHtml}</div>
        <button type="button" class="cls-rec-dict-btn" onclick="window.clinicalHub?.openClsDictionaryModal?.()" title="Xem &amp; tùy chỉnh từ điển nhận diện CLS">📖 Từ điển</button>
      </div>
    `;
  }

  scheduleModalMetricsPreview(delayMs = 180) {
    clearTimeout(this._modalMetricsPreviewTimer);
    this._modalMetricsPreviewTimer = setTimeout(() => {
      this.updateModalDiagnosisMetricsPreview();
    }, delayMs);
  }

  updateModalDiagnosisMetricsPreview() {
    const draft = this.getModalDraftPatient();
    const slot = document.getElementById('modalDiagnosisMetricsBar');
    if (slot) {
      slot.innerHTML = this.renderDiagnosisMetricsFooter(draft, true);
    }
    const clsSlot = document.getElementById('modalClsRecognizedBar');
    if (clsSlot) {
      clsSlot.innerHTML = this.renderClsRecognizedChips(draft.cls_hien_co || '', draft.dengue_trends || []);
    }
    const vitalsSlot = document.getElementById('modalVitalsScoresBar');
    if (vitalsSlot) {
      vitalsSlot.innerHTML = this._renderVitalScorePillsHtml(draft, draft.id || '', false);
    }
    this.renderModalClsTemplatesBar();
  }

  /**
   * Sanitize an toàn mã HTML lâm sàng (giữ thẻ định dạng & <mark> highlight, thoát ký tự < lạc)
   */
  sanitizeClinicalHtml(html) {
    if (!html) return '';
    let clean = String(html);
    clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
    clean = clean.replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '');
    // Gỡ bỏ thẻ in đậm tự động cũ cho [...] nếu còn sót trong dữ liệu cũ
    clean = clean.replace(/<b\s+class="cls-bracket-tag"[^>]*>([\s\S]*?)<\/b>/gi, '$1');

    // Chỉ giữ các thẻ lâm sàng cho phép và TÁI TẠO thẻ sạch không thuộc tính nguy hiểm (chống XSS mọi dạng on*=)
    const allowedTagRegex = /<(\/)?(b|strong|i|em|u|mark|span|br|div|p)(?:\s[^<>]*)?\/?>/gi;
    let out = '';
    let lastIndex = 0;
    let match;
    while ((match = allowedTagRegex.exec(clean)) !== null) {
      if (match.index > lastIndex) {
        out += clean.slice(lastIndex, match.index).replace(/</g, '&lt;');
      }
      const rawTag = match[0];
      const isClose = !!match[1];
      const tagName = match[2].toLowerCase();
      if (tagName === 'mark') {
        out += isClose ? '</mark>' : `<mark class="${this.normalizeMarkClass(rawTag)}">`;
      } else if (tagName === 'br') {
        out += '<br>';
      } else if (isClose) {
        out += `</${tagName}>`;
      } else {
        // Chỉ giữ class an toàn cho <b>/<span> nếu có
        const clsMatch = rawTag.match(/\bclass\s*=\s*["']([a-zA-Z0-9_\-\s]+)["']/i);
        const safeCls = clsMatch && (tagName === 'b' || tagName === 'span') ? ` class="${clsMatch[1].trim()}"` : '';
        out += `<${tagName}${safeCls}>`;
      }
      lastIndex = allowedTagRegex.lastIndex;
    }
    if (lastIndex < clean.length) {
      out += clean.slice(lastIndex).replace(/</g, '&lt;');
    }
    return out;
  }

  /**
   * Chuyển đổi văn bản HTML thành thuần chữ nhưng GIỮ NGUYÊN số thứ tự và cấu trúc dòng
   * Rất quan trọng khi chép sang Bệnh án điện tử (HIS/EMR) không bị mất số
   */
  stripHtmlPreserveNumbers(html) {
    if (!html) return '';
    let str = String(html);
    str = str.replace(/<br\s*\/?>/gi, '\n');
    str = str.replace(/<\/div>/gi, '\n');
    str = str.replace(/<\/p>/gi, '\n');
    // Chỉ loại bỏ thẻ HTML thật, KHÔNG xóa dấu so sánh lâm sàng như "SpO2 < 93% -> thở O2" hay "CRT < 2s ... SpO2 > 95%"
    str = str.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, '');
    str = str.replace(/&nbsp;/gi, ' ');
    str = str.replace(/&amp;/gi, '&');
    str = str.replace(/&lt;/gi, '<');
    str = str.replace(/&gt;/gi, '>');
    str = str.replace(/&quot;/gi, '"');
    return str.split('\n').map(l => l.trim()).filter((l, i, arr) => l || (i > 0 && arr[i - 1])).join('\n').trim();
  }

  /**
   * Lấy nội dung có thể lưu trữ từ contenteditable cell / modal rich editor:
   * Giữ lại thẻ <b> / <strong> (Ctrl+B) và <mark class="clinical-hl hl-..."> (Highlight),
   * chuyển <br>/<div> thành \n
   */
  getClinicalCellContent(el) {
    if (!el) return '';
    let html = el.innerHTML;
    html = html.replace(/<br\s*\/?>/gi, '\n');
    html = html.replace(/<div>\s*<br\s*\/?>\s*<\/div>/gi, '\n');
    html = html.replace(/<div>/gi, '\n').replace(/<\/div>/gi, '');
    html = html.replace(/<p>/gi, '\n').replace(/<\/p>/gi, '');
    html = html.replace(/<b\s+class="med-num-prefix"[^>]*>([\s\S]*?)<\/b>/gi, '$1');
    html = html.replace(/<b\s+class="med-bullet-prefix"[^>]*>([\s\S]*?)<\/b>/gi, '$1');
    html = html.replace(/<b\s+class="cls-bracket-tag"[^>]*>([\s\S]*?)<\/b>/gi, '$1');
    html = html.replace(/<mark\b([^>]*)>/gi, (m, attrs) => `<mark class="${this.normalizeMarkClass(attrs)}">`);
    html = html.replace(/<(?!\/?(?:b|strong|i|em|u|mark)\b)[^>]+>/gi, '');
    html = html.replace(/<mark\b[^>]*>\s*<\/mark>/gi, '');
    html = html.replace(/&nbsp;/gi, ' ');
    html = html.replace(/&amp;/gi, '&');
    html = html.replace(/&lt;/gi, '<');
    html = html.replace(/&gt;/gi, '>');
    html = html.replace(/&quot;/gi, '"');
    return html.trim();
  }

  // ==============================================================================
  // MODAL RICH EDITORS (ĐỒNG BỘ WYSIWYG GIỮA POPUP MODAL VÀ BACKING TEXTAREA)
  // ==============================================================================

  initModalRichEditors() {
    const richEditors = document.querySelectorAll('.modal-rich-editor[data-textarea-id]');
    richEditors.forEach(richEl => {
      if (richEl.dataset.richBound === '1') return;
      richEl.dataset.richBound = '1';

      richEl.addEventListener('input', () => {
        this.syncTextareaFromRichEditor(richEl);
        const field = richEl.dataset.field;
        if (field === 'chan_doan') {
          this.renderModalClsTemplatesBar();
        }
        if (field === 'cls_hien_co' || field === 'kham_lam_sang' || field === 'trieu_chung' || field === 'chan_doan' || field === 'y_lenh') {
          this.scheduleModalMetricsPreview(180);
        }
      });

      richEl.addEventListener('blur', () => {
        const taId = richEl.dataset.textareaId;
        const field = richEl.dataset.field;
        const isCls = field === 'cls_hien_co' || field === 'cls_can_lam';
        const isDiag = field === 'chan_doan';
        let cleanVal = this.getClinicalCellContent(richEl);
        if (field === 'cls_hien_co' && cleanVal) {
          cleanVal = this.normalizeClsText(cleanVal, false);
        } else if (!isCls && CONFIG.expandMedicalText && cleanVal) {
          cleanVal = CONFIG.expandMedicalText(cleanVal);
        }
        if (isDiag && cleanVal && window.DiagnosisEngine) {
          cleanVal = window.DiagnosisEngine.normalizeDiagnosisText(cleanVal);
        }
        const ta = taId ? document.getElementById(taId) : null;
        if (ta) ta.value = cleanVal;
        richEl.innerHTML = cleanVal
          ? (isCls ? this.formatClsDisplay(cleanVal) : (isDiag ? this.formatDiagnosisDisplay(cleanVal) : this.formatClinicalDisplay(cleanVal)))
          : '';
        // Đồng bộ ngày bệnh SXH Dengue sang Modal Tracker khi gõ "SXHD, N5"
        if (isDiag && cleanVal && window.DiagnosisEngine) {
          const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
          const inferred = window.DiagnosisEngine.extractDengueOnsetFromDiagnosis(cleanVal, refIso);
          if (inferred && inferred.onsetIso) {
            const dateEl = document.getElementById('editDengueOnsetDate');
            const sessEl = document.getElementById('editDengueOnsetSession');
            if (dateEl && dateEl.value !== inferred.onsetIso) {
              dateEl.value = inferred.onsetIso;
              if (sessEl && inferred.suggestedSession && !sessEl.value) {
                sessEl.value = inferred.suggestedSession;
              }
              this.handleModalDengueDateChange(true);
            }
          }
        }
        if (field === 'cls_hien_co' || field === 'kham_lam_sang' || field === 'trieu_chung' || field === 'chan_doan' || field === 'y_lenh') {
          this.updateModalDiagnosisMetricsPreview();
        }
      });

      richEl.addEventListener('paste', (e) => {
        e.preventDefault();
        const plain = (e.clipboardData || window.clipboardData)?.getData('text/plain') || '';
        if (plain) {
          document.execCommand('insertText', false, plain);
        }
        this.syncTextareaFromRichEditor(richEl);
        const field = richEl.dataset.field;
        if (field === 'cls_hien_co' || field === 'kham_lam_sang' || field === 'trieu_chung' || field === 'chan_doan' || field === 'y_lenh') {
          this.updateModalDiagnosisMetricsPreview();
        }
      });

      richEl.addEventListener('keydown', (e) => {
        this.handleClinicalKeyDown(e, null, richEl.dataset.field || '', richEl);
      });
    });
  }

  syncTextareaFromRichEditor(richEl) {
    if (!richEl) return;
    const taId = richEl.dataset.textareaId;
    const ta = taId ? document.getElementById(taId) : null;
    if (ta) {
      ta.value = this.getClinicalCellContent(richEl);
    }
  }

  syncAllTextareasFromModalRichEditors() {
    document.querySelectorAll('.modal-rich-editor[data-textarea-id]').forEach(richEl => {
      this.syncTextareaFromRichEditor(richEl);
    });
  }

  syncModalRichEditorsFromTextareas() {
    document.querySelectorAll('.modal-rich-editor[data-textarea-id]').forEach(richEl => {
      const taId = richEl.dataset.textareaId;
      const ta = taId ? document.getElementById(taId) : null;
      if (!ta) return;
      const val = (ta.value || '').trim();
      const field = richEl.dataset.field;
      const isCls = field === 'cls_hien_co' || field === 'cls_can_lam';
      const isDiag = field === 'chan_doan';
      richEl.innerHTML = val
        ? (isCls ? this.formatClsDisplay(val) : (isDiag ? this.formatDiagnosisDisplay(val) : this.formatClinicalDisplay(val)))
        : '';
    });
  }

  // ==============================================================================
  // FLOATING HIGHLIGHT & FORMAT TOOLBAR + RANGE HIGHLIGHT ENGINE
  // ==============================================================================

  initClinicalFormatToolbar() {
    if (this._formatToolbarBound) return;
    this._formatToolbarBound = true;

    const getEditorFromNode = (node) => {
      if (!node) return null;
      const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      return el?.closest?.('.med-cell-editor, .modal-rich-editor') || null;
    };

    const handleSelectionUpdate = () => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) {
        this.hideFloatingFormatToolbar();
        return;
      }
      const range = sel.getRangeAt(0);
      const editorEl = getEditorFromNode(range.commonAncestorContainer);
      if (!editorEl) {
        this.hideFloatingFormatToolbar();
        return;
      }

      if (!sel.isCollapsed && sel.toString().trim().length > 0) {
        this.lastClinicalSelection = { el: editorEl, range: range.cloneRange() };
        this.scheduleFloatingFormatToolbar(range);
      } else {
        const startEl = range.startContainer.nodeType === Node.TEXT_NODE
          ? range.startContainer.parentElement
          : range.startContainer;
        const markEl = startEl?.closest?.('mark');
        if (markEl && editorEl.contains(markEl)) {
          this.lastClinicalSelection = { el: editorEl, range: range.cloneRange() };
        }
        this.hideFloatingFormatToolbar();
      }
    };

    document.addEventListener('selectionchange', handleSelectionUpdate);
    document.addEventListener('mouseup', (e) => {
      if (e.target.closest('#clinicalFormatToolbar')) return;
      setTimeout(handleSelectionUpdate, 15);
    });
    document.addEventListener('touchend', (e) => {
      if (e.target.closest('#clinicalFormatToolbar')) return;
      setTimeout(handleSelectionUpdate, 40);
    });
    document.addEventListener('mousedown', (e) => {
      if (!e.target.closest('#clinicalFormatToolbar') && !e.target.closest('.btn-modal-hl') && !e.target.closest('.btn-micro-hl')) {
        this.hideFloatingFormatToolbar();
      }
    });
    window.addEventListener('scroll', () => this.hideFloatingFormatToolbar(), true);
  }

  scheduleFloatingFormatToolbar(range) {
    if (this._formatToolbarTimer) clearTimeout(this._formatToolbarTimer);
    this._formatToolbarTimer = setTimeout(() => {
      this.showFloatingFormatToolbarForRange(range);
    }, 60);
  }

  showFloatingFormatToolbarForRect(rect, preferBelow = false) {
    const toolbar = document.getElementById('clinicalFormatToolbar');
    if (!toolbar || !rect) return;

    toolbar.classList.add('visible');
    const tbW = toolbar.offsetWidth || 210;
    const tbH = toolbar.offsetHeight || 38;
    const pad = 8;

    let left = rect.left + rect.width / 2 - tbW / 2;
    left = Math.max(pad, Math.min(window.innerWidth - tbW - pad, left));

    let top = preferBelow ? rect.bottom + 8 : rect.top - tbH - 8;
    if (!preferBelow && top < pad) {
      top = rect.bottom + 8;
    } else if (preferBelow && top + tbH > window.innerHeight - pad) {
      top = Math.max(pad, rect.top - tbH - 8);
    }

    toolbar.style.left = `${Math.round(left)}px`;
    toolbar.style.top = `${Math.round(top)}px`;
  }

  showFloatingFormatToolbarForRange(range) {
    if (!range) return;
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;
    // Trên thiết bị cảm ứng / màn hình nhỏ, đặt dưới vùng chọn để không đụng menu Copy/Paste mặc định
    const isTouchViewport = window.matchMedia?.('(pointer: coarse)')?.matches || window.innerWidth < 768;
    this.showFloatingFormatToolbarForRect(rect, isTouchViewport);
  }

  hideFloatingFormatToolbar() {
    if (this._formatToolbarTimer) {
      clearTimeout(this._formatToolbarTimer);
      this._formatToolbarTimer = null;
    }
    const toolbar = document.getElementById('clinicalFormatToolbar');
    if (toolbar) toolbar.classList.remove('visible');
  }

  resolveEditorAndRange(preferredEditor = null) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0);
      const containerEl = r.commonAncestorContainer.nodeType === Node.TEXT_NODE
        ? r.commonAncestorContainer.parentElement
        : r.commonAncestorContainer;
      const activeEditor = containerEl?.closest?.('.med-cell-editor, .modal-rich-editor');
      if (activeEditor && (!preferredEditor || activeEditor === preferredEditor)) {
        return { editorEl: activeEditor, range: r };
      }
    }
    if (this.lastClinicalSelection && this.lastClinicalSelection.el?.isConnected) {
      const saved = this.lastClinicalSelection;
      if (!preferredEditor || saved.el === preferredEditor) {
        return { editorEl: saved.el, range: saved.range.cloneRange() };
      }
    }
    return null;
  }

  notifyEditorMutated(editorEl) {
    if (!editorEl) return;
    if (editorEl.classList.contains('modal-rich-editor')) {
      this.syncTextareaFromRichEditor(editorEl);
      return;
    }
    if (editorEl.classList.contains('med-cell-editor')) {
      const row = editorEl.closest('tr[data-id]');
      const patientId = editorEl.dataset.patientId || row?.dataset?.id;
      const field = editorEl.dataset.field;
      if (patientId && field) {
        this.handleCellInput(patientId, field, this.getClinicalCellContent(editorEl), editorEl);
      }
    }
  }

  openCellHighlightPicker(btnEl, patientId, field) {
    const cell = btnEl?.closest('.med-tier, .med-o-pane, .med-o-bottom-row, .med-cd-cell, td');
    const editorEl = cell?.querySelector('.med-cell-editor');
    this.openHighlightPickerForEditor(btnEl, editorEl);
  }

  openModalHighlightPicker(btnEl, textareaId) {
    const richEl = document.getElementById(`${textareaId}Rich`);
    this.openHighlightPickerForEditor(btnEl, richEl);
  }

  openHighlightPickerForEditor(btnEl, editorEl) {
    if (!editorEl) return;
    const resolved = this.resolveEditorAndRange(editorEl);
    if (!resolved) {
      if (window.showToast) {
        window.showToast('💡 Bôi đen đoạn nội dung muốn làm nổi bật rồi bấm 🖍️ (hoặc Alt+H)', 'info');
      }
      editorEl.focus();
      return;
    }

    const { range } = resolved;
    const startEl = range.startContainer.nodeType === Node.TEXT_NODE
      ? range.startContainer.parentElement
      : range.startContainer;
    const insideMark = startEl?.closest?.('mark');

    if (range.collapsed && !(insideMark && editorEl.contains(insideMark))) {
      if (window.showToast) {
        window.showToast('💡 Bôi đen đoạn nội dung muốn làm nổi bật rồi bấm 🖍️ (hoặc Alt+H)', 'info');
      }
      editorEl.focus();
      return;
    }

    // Khôi phục vùng chọn để người dùng thấy rõ đoạn sắp tô màu
    editorEl.focus();
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    this.lastClinicalSelection = { el: editorEl, range: range.cloneRange() };

    const anchorRect = btnEl ? btnEl.getBoundingClientRect() : range.getBoundingClientRect();
    this.showFloatingFormatToolbarForRect(anchorRect, true);
  }

  applyHighlightFromToolbar(color) {
    const resolved = this.resolveEditorAndRange();
    if (!resolved) {
      this.hideFloatingFormatToolbar();
      return;
    }
    const { editorEl, range } = resolved;
    editorEl.focus();
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    this.applyHighlightToRange(editorEl, range, color);
    this.notifyEditorMutated(editorEl);
    if (color === 'none') {
      this.hideFloatingFormatToolbar();
    }
  }

  toggleHighlightFromShortcut(preferredEditor = null) {
    const resolved = this.resolveEditorAndRange(preferredEditor);
    if (!resolved) return;
    const { editorEl, range } = resolved;

    const startEl = range.startContainer.nodeType === Node.TEXT_NODE
      ? range.startContainer.parentElement
      : range.startContainer;
    const insideMark = startEl?.closest?.('mark');

    let targetColor = 'yellow';
    if (range.collapsed) {
      if (insideMark && editorEl.contains(insideMark)) {
        targetColor = 'none';
      } else {
        if (window.showToast) {
          window.showToast('💡 Bôi đen đoạn chữ trước khi bấm Alt+H để highlight!', 'info');
        }
        return;
      }
    } else {
      const slices = this.getSelectedTextSlices(editorEl, range);
      const allHighlighted = slices.length > 0 && slices.every(s => {
        const p = s.node.parentElement;
        return Boolean(p?.closest?.('mark'));
      });
      if (allHighlighted) targetColor = 'none';
    }

    this.applyHighlightToRange(editorEl, range, targetColor);
    this.notifyEditorMutated(editorEl);
    this.hideFloatingFormatToolbar();
  }

  boldFromToolbar() {
    const resolved = this.resolveEditorAndRange();
    if (!resolved) return;
    const { editorEl, range } = resolved;
    editorEl.focus();
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    document.execCommand('bold', false, null);
    const updatedSel = window.getSelection();
    if (updatedSel && updatedSel.rangeCount > 0) {
      this.lastClinicalSelection = { el: editorEl, range: updatedSel.getRangeAt(0).cloneRange() };
    }
    this.notifyEditorMutated(editorEl);
  }

  getSelectedTextSlices(editorEl, range) {
    const slices = [];
    const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      const len = node.nodeValue.length;
      if (len === 0) continue;

      let start = 0;
      let end = len;
      try {
        if (node === range.startContainer) {
          start = range.startOffset;
        } else if (range.comparePoint(node, 0) < 0) {
          continue;
        }
        if (node === range.endContainer) {
          end = range.endOffset;
        } else if (range.comparePoint(node, len) > 0) {
          continue;
        }
      } catch (e) {
        continue;
      }

      if (end > start) {
        slices.push({ node, start, end });
      }
    }
    return slices;
  }

  unwrapElementKeepChildren(el) {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) {
      parent.insertBefore(el.firstChild, el);
    }
    parent.removeChild(el);
  }

  applyHighlightToRange(editorEl, range, color = 'yellow') {
    if (!editorEl || !range) return;

    // Trường hợp con trỏ nằm trong thẻ <mark> sẵn có (không bôi đen)
    if (range.collapsed) {
      const startEl = range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentElement
        : range.startContainer;
      const existingMark = startEl?.closest?.('mark');
      if (existingMark && editorEl.contains(existingMark)) {
        if (color === 'none') {
          this.unwrapElementKeepChildren(existingMark);
        } else {
          existingMark.className = `clinical-hl hl-${color}`;
        }
        editorEl.normalize();
      }
      return;
    }

    const slices = this.getSelectedTextSlices(editorEl, range);
    if (slices.length === 0) return;

    const touchedNodes = [];

    slices.forEach(({ node, start, end }) => {
      if (!node.isConnected) return;
      let midNode = node;
      if (end < midNode.nodeValue.length) {
        midNode.splitText(end);
      }
      if (start > 0) {
        midNode = midNode.splitText(start);
      }

      const existingMark = midNode.parentElement?.closest?.('mark');
      if (!existingMark || !editorEl.contains(existingMark)) {
        if (color !== 'none') {
          const mark = document.createElement('mark');
          mark.className = `clinical-hl hl-${color}`;
          midNode.parentNode.insertBefore(mark, midNode);
          mark.appendChild(midNode);
        }
        touchedNodes.push(midNode);
        return;
      }

      // Đã nằm trong một thẻ <mark>
      if (color !== 'none' && existingMark.classList.contains(`hl-${color}`)) {
        touchedNodes.push(midNode);
        return;
      }

      // Tách thẻ <mark> hiện có thành trái / giữa / phải để không làm mất thẻ <b> lồng bên trong
      const leftRange = document.createRange();
      leftRange.setStart(existingMark, 0);
      leftRange.setEnd(midNode, 0);
      const leftFrag = leftRange.extractContents();

      const rightRange = document.createRange();
      rightRange.setStart(midNode, midNode.nodeValue.length);
      rightRange.setEnd(existingMark, existingMark.childNodes.length);
      const rightFrag = rightRange.extractContents();

      const oldClass = existingMark.className || 'clinical-hl hl-yellow';
      const parent = existingMark.parentNode;

      if (leftFrag.textContent.length > 0) {
        const leftMark = document.createElement('mark');
        leftMark.className = oldClass;
        leftMark.appendChild(leftFrag);
        parent.insertBefore(leftMark, existingMark);
      }

      if (rightFrag.textContent.length > 0) {
        const rightMark = document.createElement('mark');
        rightMark.className = oldClass;
        rightMark.appendChild(rightFrag);
        parent.insertBefore(rightMark, existingMark.nextSibling);
      }

      if (color === 'none') {
        this.unwrapElementKeepChildren(existingMark);
      } else {
        existingMark.className = `clinical-hl hl-${color}`;
      }

      touchedNodes.push(midNode);
    });

    // Dọn dẹp & gộp các thẻ <mark> cùng màu nằm liền kề
    const marks = Array.from(editorEl.querySelectorAll('mark'));
    marks.forEach(m => {
      if (!m.isConnected) return;
      if (!m.textContent) {
        this.unwrapElementKeepChildren(m);
        return;
      }
      let prev = m.previousSibling;
      while (prev && prev.nodeType === Node.TEXT_NODE && prev.nodeValue === '') {
        prev.remove();
        prev = m.previousSibling;
      }
      if (prev && prev.nodeType === Node.ELEMENT_NODE && prev.tagName === 'MARK' && prev.className === m.className) {
        while (m.firstChild) {
          prev.appendChild(m.firstChild);
        }
        m.remove();
      }
    });

    editorEl.normalize();

    // Khôi phục vùng bôi đen trên đoạn vừa thao tác
    const validNodes = touchedNodes.filter(n => n.isConnected);
    if (validNodes.length > 0) {
      const firstNode = validNodes[0];
      const lastNode = validNodes[validNodes.length - 1];
      const newRange = document.createRange();
      newRange.setStart(firstNode, 0);
      newRange.setEnd(lastNode, lastNode.nodeValue.length);
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
      this.lastClinicalSelection = { el: editorEl, range: newRange.cloneRange() };
    }
  }

  /**
   * Bật / Tắt định dạng danh sách đầu dòng ('number': 1. 2. 3... | 'bullet': - ...)
   */
  toggleListFormat(text, mode = 'number') {
    const isBulletMode = mode === 'bullet';
    const defaultPrefix = isBulletMode ? '- ' : '1. ';
    if (!text || !text.trim()) return defaultPrefix;

    const lines = text.split(/\r?\n/);
    const nonEmptyLines = lines.filter(l => l.trim().length > 0);
    if (nonEmptyLines.length === 0) return defaultPrefix;

    const numRegex = /^\s*(?:<(b|strong)[^>]*>\s*\d+[\.\/\)]\s*<\/\1>\s*|\d+[\.\/\)]\s+|\d+[\.\/\)]\s*$)/i;
    const bulletRegex = /^\s*(?:<(b|strong)[^>]*>\s*[-–—*•+]\s*<\/\1>\s*|[-–—*•+](?:\s+|$))\s*/i;
    const targetRegex = isBulletMode ? bulletRegex : numRegex;
    const activeCount = nonEmptyLines.filter(l => targetRegex.test(l)).length;
    const isActive = activeCount >= Math.ceil(nonEmptyLines.length * 0.5);

    if (isActive) {
      return lines.map(line => line.replace(targetRegex, '').trim()).join('\n');
    }

    let cur = 1;
    return lines.map(line => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      const clean = trimmed.replace(bulletRegex, '').replace(numRegex, '');
      if (isBulletMode) {
        return `- ${clean}`;
      }
      const res = `${cur}. ${clean}`;
      cur++;
      return res;
    }).join('\n');
  }

  /**
   * Bật / Tắt đánh số tuần tự (Numbering toggle giống Word)
   */
  toggleNumbering(text) {
    return this.toggleListFormat(text, 'number');
  }

  /**
   * Bật / Tắt gạch đầu dòng (- ...) giống Word
   */
  toggleBullets(text) {
    return this.toggleListFormat(text, 'bullet');
  }

  /**
   * Áp dụng định dạng danh sách (số thứ tự / gạch đầu dòng) cho một ô trên bảng Desktop
   */
  toggleCellListFormat(el, patientId, field, mode = 'number') {
    if (!el) return;
    const p = this.patientList.find(x => x.id === patientId);
    if (!p) return;

    const currentVal = this.getClinicalCellContent(el) || p[field] || '';
    const newVal = this.toggleListFormat(currentVal, mode);

    p[field] = newVal;
    if (field === 'cls_hien_co' || field === 'cls_can_lam') {
      const hc = (p.cls_hien_co || '').trim();
      const cl = (p.cls_can_lam || '').trim();
      if (hc && cl) p.cls = `[Hiện có]: ${hc}\n[Cần làm]: ${cl}`;
      else if (cl) p.cls = `[Cần làm]: ${cl}`;
      else p.cls = hc;
    }
    p.updated_at = new Date().toISOString();
    this.saveLocalCache();

    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate);
    }

    const isCls = field === 'cls_hien_co' || field === 'cls_can_lam';
    el.innerHTML = newVal
      ? (isCls ? this.formatClsDisplay(newVal) : this.formatClinicalDisplay(newVal))
      : '';
    el.classList.add('saved-pulse');
    setTimeout(() => el.classList.remove('saved-pulse'), 700);

    el.focus();
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    const fieldLabels = {
      trieu_chung: 'Triệu chứng',
      kham_lam_sang: 'Khám LS',
      cls_hien_co: 'CLS hiện có',
      cls_can_lam: 'CLS cần làm',
      chan_doan: 'Chẩn đoán',
      y_lenh: 'Y lệnh',
      them_thuoc: 'Thêm thuốc'
    };
    const label = fieldLabels[field] || 'nội dung';
    if (window.showToast) {
      const msg = mode === 'bullet'
        ? `• Đã cập nhật gạch đầu dòng (- ) cho ${label}!`
        : `🔢 Đã cập nhật đánh số (1. 2. 3...) cho ${label}!`;
      window.showToast(msg, 'info');
    }
  }

  /**
   * Đánh số nhanh cho một ô trên bảng Desktop
   */
  toggleCellNumbering(el, patientId, field) {
    return this.toggleCellListFormat(el, patientId, field, 'number');
  }

  /**
   * Gạch đầu dòng nhanh cho một ô trên bảng Desktop
   */
  toggleCellBullets(el, patientId, field) {
    return this.toggleCellListFormat(el, patientId, field, 'bullet');
  }

  /**
   * Sao chép trường lâm sàng sang clipboard để dán Bệnh án điện tử (giữ nguyên số thứ tự)
   */
  copyClinicalField(patientId, field) {
    const p = this.patientList.find(x => x.id === patientId);
    if (!p) return;
    const val = p[field] || '';
    const plainText = this.stripHtmlPreserveNumbers(val);
    const htmlFormatted = (field === 'cls_hien_co' || field === 'cls_can_lam')
      ? this.formatClsDisplay(val)
      : this.formatClinicalDisplay(val);

    const label = field === 'chan_doan' ? 'Chẩn đoán' : (field === 'y_lenh' ? 'Y lệnh' : (field === 'them_thuoc' ? 'Thêm thuốc' : (field === 'kham_lam_sang' ? 'Khám LS' : (field === 'trieu_chung' ? 'Triệu chứng' : 'CLS'))));

    if (navigator.clipboard && window.ClipboardItem) {
      try {
        const textBlob = new Blob([plainText], { type: 'text/plain' });
        const htmlBlob = new Blob([htmlFormatted], { type: 'text/html' });
        navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': textBlob,
            'text/html': htmlBlob
          })
        ]).then(() => {
          if (window.showToast) window.showToast(`📋 Đã chép ${label} (giữ nguyên số & in đậm) để dán Bệnh án điện tử!`, 'success');
        }).catch(() => {
          this.fallbackCopyToClipboard(plainText, label);
        });
        return;
      } catch (err) {}
    }
    this.fallbackCopyToClipboard(plainText, label);
  }

  fallbackCopyToClipboard(text, label) {
    const execLegacyCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.top = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (window.showToast) {
          window.showToast(ok ? `📋 Đã chép ${label}!` : `⚠️ Không thể tự sao chép ${label}, vui lòng chọn và Ctrl+C`, ok ? 'success' : 'warning');
        }
      } catch (err) {
        if (window.showToast) window.showToast(`⚠️ Trình duyệt chặn quyền sao chép ${label}`, 'warning');
      }
    };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        if (window.showToast) window.showToast(`📋 Đã chép ${label} (giữ nguyên số thứ tự) để dán Bệnh án!`, 'success');
      }).catch(execLegacyCopy);
    } else {
      execLegacyCopy();
    }
  }

  /**
   * Bật / Tắt đánh số hoặc gạch đầu dòng trong Modal chi tiết (Rich Editor + Backing Textarea)
   */
  toggleTextareaListFormat(textareaId, mode = 'number') {
    const ta = document.getElementById(textareaId);
    const richEl = document.getElementById(`${textareaId}Rich`);
    if (!ta) return;

    const toastMsg = mode === 'bullet'
      ? '• Đã cập nhật gạch đầu dòng (- ) giống Word!'
      : '🔢 Đã cập nhật đánh số (1, 2, 3...) giống Word!';

    if (richEl) {
      const currentVal = this.getClinicalCellContent(richEl);
      const toggled = this.toggleListFormat(currentVal, mode);
      ta.value = toggled;
      const field = richEl.dataset.field;
      const isCls = field === 'cls_hien_co' || field === 'cls_can_lam';
      richEl.innerHTML = toggled
        ? (isCls ? this.formatClsDisplay(toggled) : this.formatClinicalDisplay(toggled))
        : '';
      richEl.focus();
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(richEl);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (window.showToast) window.showToast(toastMsg, 'info');
      return;
    }

    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const val = ta.value;

    if (start !== end) {
      const sel = val.slice(start, end);
      const toggled = this.toggleListFormat(sel, mode);
      ta.value = val.slice(0, start) + toggled + val.slice(end);
      ta.selectionStart = start;
      ta.selectionEnd = start + toggled.length;
    } else {
      const toggled = this.toggleListFormat(val, mode);
      ta.value = toggled;
      ta.selectionStart = ta.selectionEnd = ta.value.length;
    }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
    if (window.showToast) window.showToast(toastMsg, 'info');
  }

  /**
   * Đánh số thứ tự trong Modal chi tiết (Rich Editor + Backing Textarea)
   */
  toggleTextareaNumbering(textareaId) {
    return this.toggleTextareaListFormat(textareaId, 'number');
  }

  /**
   * Gạch đầu dòng trong Modal chi tiết (Rich Editor + Backing Textarea)
   */
  toggleTextareaBullets(textareaId) {
    return this.toggleTextareaListFormat(textareaId, 'bullet');
  }

  /**
   * In đậm đoạn bôi đen trong Modal Rich Editor / Textarea
   */
  boldSelectionInTextarea(textareaId) {
    const richEl = document.getElementById(`${textareaId}Rich`);
    if (richEl) {
      const resolved = this.resolveEditorAndRange(richEl);
      if (resolved) {
        richEl.focus();
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(resolved.range);
        }
        document.execCommand('bold', false, null);
        this.syncTextareaFromRichEditor(richEl);
        return;
      }
      richEl.focus();
      document.execCommand('bold', false, null);
      this.syncTextareaFromRichEditor(richEl);
      return;
    }

    const ta = document.getElementById(textareaId);
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const val = ta.value;

    if (start !== end) {
      const sel = val.slice(start, end);
      let wrapped;
      if (sel.startsWith('<b>') && sel.endsWith('</b>')) {
        wrapped = sel.slice(3, -4);
      } else {
        wrapped = `<b>${sel}</b>`;
      }
      ta.value = val.slice(0, start) + wrapped + val.slice(end);
      ta.selectionStart = start;
      ta.selectionEnd = start + wrapped.length;
    } else {
      const insert = '<b></b>';
      ta.value = val.slice(0, start) + insert + val.slice(end);
      ta.selectionStart = ta.selectionEnd = start + 3;
    }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
  }

  /**
   * Chép nội dung từ Modal sang Clipboard (thuần chữ giữ số thứ tự)
   */
  copyTextareaContent(textareaId, label) {
    const richEl = document.getElementById(`${textareaId}Rich`);
    if (richEl) this.syncTextareaFromRichEditor(richEl);
    const ta = document.getElementById(textareaId);
    if (!ta) return;
    const plainText = this.stripHtmlPreserveNumbers(ta.value);
    this.fallbackCopyToClipboard(plainText, label);
  }

  /**
   * Chèn nhanh nhãn CLS như [Máu], [Sinh hóa] vào Modal
   */
  insertClsTag(textareaId, tag) {
    const ta = document.getElementById(textareaId);
    const richEl = document.getElementById(`${textareaId}Rich`);
    if (richEl) {
      richEl.focus();
      const sel = window.getSelection();
      const inEditor = sel && sel.rangeCount > 0 && richEl.contains(sel.getRangeAt(0).commonAncestorContainer);
      if (inEditor) {
        document.execCommand('insertText', false, `${tag} `);
      } else {
        const cur = this.getClinicalCellContent(richEl);
        const updated = cur ? `${cur} ${tag} ` : `${tag} `;
        richEl.innerHTML = this.formatClsDisplay(updated);
      }
      this.syncTextareaFromRichEditor(richEl);
      return;
    }

    if (!ta) return;
    const pos = ta.selectionStart;
    const val = ta.value;
    const prefix = pos > 0 && val[pos - 1] !== '\n' && val[pos - 1] !== ' ' ? ' ' : '';
    const insert = `${prefix}${tag} `;
    ta.value = val.slice(0, pos) + insert + val.slice(pos);
    ta.selectionStart = ta.selectionEnd = pos + insert.length;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
  }

  /**
   * Chèn nhanh nhãn CLS như [Máu] vào ô Desktop Table
   */
  insertClsTagToCell(el, patientId, field, tag) {
    if (!el) return;
    const p = this.patientList.find(x => x.id === patientId);
    if (!p) return;
    const current = (this.getClinicalCellContent(el) || p[field] || '').trim();
    const updated = current ? `${current} ${tag}` : `${tag}`;
    p[field] = updated;
    if (field === 'cls_hien_co' || field === 'cls_can_lam') {
      const hc = (p.cls_hien_co || '').trim();
      const cl = (p.cls_can_lam || '').trim();
      if (hc && cl) p.cls = `[Hiện có]: ${hc}\n[Cần làm]: ${cl}`;
      else if (cl) p.cls = `[Cần làm]: ${cl}`;
      else p.cls = hc;
    }
    p.updated_at = new Date().toISOString();
    this.saveLocalCache();
    if (window.supabaseService) window.supabaseService.savePatient(p, this.currentDate);
    el.innerHTML = this.formatClsDisplay(updated);
    el.focus();
  }

  /**
   * Lấy văn bản trước vị trí con trỏ trong contenteditable (giữ nguyên xuống dòng từ <br>/<div>/\n)
   */
  getTextBeforeCaret(el, range) {
    const preRange = range.cloneRange();
    preRange.selectNodeContents(el);
    preRange.setEnd(range.endContainer, range.endOffset);
    const tmp = document.createElement('div');
    tmp.appendChild(preRange.cloneContents());
    tmp.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
    tmp.querySelectorAll('div, p').forEach(block => {
      block.before('\n');
    });
    return tmp.textContent || '';
  }

  /**
   * Nút micro Gạch đầu dòng (- ...) cho ô trên bảng Desktop
   */
  renderBulletMicroBtn(patientId, field, containerSelector) {
    return `<button type="button" class="btn-micro-tool" title="Gạch đầu dòng (- ...) giống Word (Alt+B)" aria-label="Gạch đầu dòng" onclick="event.stopPropagation(); window.patientController.toggleCellBullets(this.closest('${containerSelector}').querySelector('.med-cell-editor'), '${patientId}', '${field}')"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><line x1="2" y1="4" x2="3.8" y2="4"/><line x1="6.5" y1="4" x2="14" y2="4"/><line x1="2" y1="8" x2="3.8" y2="8"/><line x1="6.5" y1="8" x2="14" y2="8"/><line x1="2" y1="12" x2="3.8" y2="12"/><line x1="6.5" y1="12" x2="14" y2="12"/></svg></button>`;
  }

  renderMicroSvg(iconName) {
    const svgs = {
      number: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>`,
      highlight: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l-6 6v3h9l3-3"/><path d="M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>`,
      copy: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
      divider: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="3" y1="12" x2="8" y2="12"/><line x1="10" y1="12" x2="14" y2="12"/><line x1="16" y1="12" x2="21" y2="12"/></svg>`,
      blood: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>`,
      transfer: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 11 12 6 7 11"/><line x1="12" y1="6" x2="12" y2="18"/></svg>`
    };
    return svgs[iconName] || '';
  }

  /**
   * Xử lý phím Enter & phím tắt giống Word trên ô chỉnh sửa trực tiếp (Desktop Table & Modal Rich Editor)
   */
  handleClinicalKeyDown(e, patientId, field, el) {
    const isModalRich = el?.classList?.contains('modal-rich-editor');

    // 1. Phím Escape hoặc Ctrl+Enter: Trên bảng thì thoát ô; trong Modal thì nhường app.js xử lý đóng/lưu modal
    if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) {
      if (!isModalRich) {
        e.preventDefault();
        e.stopPropagation();
        el.blur();
      }
      return;
    }

    // 1b. Phím Tab / Shift+Tab trong ô CLS Hiện có: nhảy nhanh qua các vị trí trống của Mẫu CLS
    if (e.key === 'Tab' && isModalRich && field === 'cls_hien_co') {
      if (this.jumpToNextClsTemplateSlot(el, e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }

    // 2. Phím Alt+N hoặc Ctrl+Shift+7: Đánh số thứ tự
    if ((e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'n' || e.key === 'N')) || ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === '7' || e.key === '&'))) {
      e.preventDefault();
      e.stopPropagation();
      if (isModalRich && el.dataset.textareaId) {
        this.toggleTextareaNumbering(el.dataset.textareaId);
      } else {
        this.toggleCellNumbering(el, patientId, field);
      }
      return;
    }

    // 2b. Phím Alt+B hoặc Ctrl+Shift+8: Gạch đầu dòng (- ...)
    if ((e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'b' || e.key === 'B')) || ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === '8' || e.key === '*'))) {
      e.preventDefault();
      e.stopPropagation();
      if (isModalRich && el.dataset.textareaId) {
        this.toggleTextareaBullets(el.dataset.textareaId);
      } else {
        this.toggleCellBullets(el, patientId, field);
      }
      return;
    }

    // 3. Phím Alt+H hoặc Ctrl+Shift+H: Highlight đoạn bôi đen (hoặc bỏ highlight)
    if ((e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'h' || e.key === 'H')) || ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'h' || e.key === 'H'))) {
      e.preventDefault();
      e.stopPropagation();
      this.toggleHighlightFromShortcut(el);
      return;
    }

    // 4. Phím Ctrl+B / Cmd+B: In đậm
    if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
      setTimeout(() => this.notifyEditorMutated(el), 0);
      return;
    }

    // 5. Xử lý Enter giống Word (Auto-numbering & Auto-bullets)
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !sel.isCollapsed) return;

      const range = sel.getRangeAt(0);
      const textBefore = this.getTextBeforeCaret(el, range);

      const lines = textBefore.split(/\r?\n/);
      const curLine = lines[lines.length - 1] || '';

      // Yêu cầu khoảng trắng sau dấu . / ) (hoặc hết dòng) để không kích hoạt trên "120/70 mmHg" hay "0.9% NaCl"
      const numMatch = curLine.match(/^(\s*)(\d+)([\.\/\)])(\s+|$)(.*)$/);
      const bulletMatch = !numMatch ? curLine.match(/^(\s*)([-–•])(\s+)(.*)$/) : null;
      if (numMatch || bulletMatch) {
        e.preventDefault();
        const rest = numMatch ? numMatch[5] : bulletMatch[4];

        if (!rest.trim()) {
          // Thoát đánh số / gạch đầu dòng khi ấn Enter ở dòng trống
          const rawContent = this.getClinicalCellContent(el);
          const allLines = rawContent.split(/\r?\n/);
          if (allLines.length > 0) {
            const targetIdx = Math.min(lines.length - 1, allLines.length - 1);
            const stripRegex = numMatch
              ? /^\s*(?:<(b|strong)[^>]*>\s*\d+[\.\/\)]\s*<\/\1>\s*|\d+[\.\/\)]\s+|\d+[\.\/\)]\s*$)/i
              : /^\s*(?:<(b|strong)[^>]*>\s*[-–—*•+]\s*<\/\1>\s*|[-–—*•+](?:\s+|$))\s*/i;
            allLines[targetIdx] = allLines[targetIdx].replace(stripRegex, '');
            const cleanNew = allLines.join('\n');
            const isCls = field === 'cls_hien_co' || field === 'cls_can_lam';
            el.innerHTML = cleanNew
              ? (isCls ? this.formatClsDisplay(cleanNew) : this.formatClinicalDisplay(cleanNew))
              : '';
            if (isModalRich) {
              this.syncTextareaFromRichEditor(el);
            } else {
              this.handleCellInput(patientId, field, cleanNew, el);
            }
            const newRange = document.createRange();
            newRange.selectNodeContents(el);
            newRange.collapse(false);
            sel.removeAllRanges();
            sel.addRange(newRange);
          }
        } else {
          let htmlToInsert;
          if (numMatch) {
            const nextNum = parseInt(numMatch[2], 10) + 1;
            const sep = numMatch[3];
            htmlToInsert = `<br><b class="med-num-prefix" style="font-weight: 700;">${nextNum}${sep} </b>`;
          } else {
            const indent = bulletMatch[1] || '';
            const bulletChar = bulletMatch[2];
            htmlToInsert = `<br>${indent}<b class="med-bullet-prefix" style="font-weight: 700;">${bulletChar} </b>`;
          }
          document.execCommand('insertHTML', false, htmlToInsert);
          if (isModalRich) {
            this.syncTextareaFromRichEditor(el);
          } else {
            this.handleCellInput(patientId, field, this.getClinicalCellContent(el), el);
          }
        }
      }
    }
  }

  // ==============================================================================
  // BẢNG THEO DÕI RIÊNG CHO TỪNG BÁC SĨ (DOCTOR WORKSPACE)
  // ==============================================================================
  handleDoctorFilterChange(val) {
    const isLoggedIn = !!window.authController?.isLoggedIn;
    if (!isLoggedIn) {
      window.authController?.showGateOverlay?.();
      return;
    }

    this.currentDoctorFilter = 'my_patients';
    try {
      localStorage.setItem('medward_doctor_filter', 'my_patients');
    } catch (e) {}

    const activeDoc = window.authController?.getActiveDoctor?.();
    const docName = activeDoc ? activeDoc.full_name : 'BS. Nguyễn Hữu Đông';

    // Cập nhật tiêu đề bảng theo dõi
    const titleEl = document.querySelector('.main-title');
    const subTitleEl = document.querySelector('.sub-title');
    const wsText = document.getElementById('currentWorkspaceText');
    if (titleEl) {
      titleEl.innerText = CONFIG.DEFAULT_META.title;
      if (subTitleEl) subTitleEl.innerText = `(Không gian điều trị riêng: ${docName} • ${activeDoc?.department || 'Khoa Nhiễm'})`;
      if (wsText) wsText.innerText = docName;
    }

    this.render();
  }

  updateDoctorFilterDropdown() {
    const { doctor, isAll, isAdmin } = this.getEffectiveDoctor();
    const activeDoc = window.authController?.getActiveDoctor?.() || CONFIG.DEFAULT_DEMO_DOCTOR;
    const subTitleEl = document.querySelector('.sub-title');
    const wsText = document.getElementById('currentWorkspaceText');

    let labelText = '';
    if (isAll) {
      labelText = '🌐 Toàn Khoa (Tất cả BS)';
      if (subTitleEl) subTitleEl.innerText = `(🌐 Toàn Khoa: Giám sát toàn bộ người bệnh • Quản trị viên: ${activeDoc.full_name})`;
    } else {
      const roleBadge = doctor.role === 'admin' ? '👑 ' : '🩺 ';
      labelText = `${roleBadge}${doctor.full_name}`;
      if (subTitleEl) subTitleEl.innerText = `(Không gian điều trị riêng: ${doctor.full_name} • ${doctor.role === 'admin' ? 'Quản trị viên' : 'Bác sĩ điều trị'} • 100MB)`;
    }

    if (wsText) {
      wsText.innerHTML = `
        <span style="font-weight: 700;">${this.escape(labelText)}</span>
        ${isAdmin ? '<span style="font-size: 10px; margin-left: 4px; opacity: 0.8;" title="Chuyển không gian làm việc">▾</span>' : ''}
      `;
      wsText.style.cursor = 'pointer';
      wsText.onclick = () => {
        if (isAdmin) {
          window.patientController.openAdminWorkspaceSwitcherModal();
        } else {
          window.authController.openAuthModal('workspace');
        }
      };
    }

    // Cập nhật danh sách gợi ý bác sĩ vào datalist
    const datalist = document.getElementById('doctorListDatalist');
    if (datalist && window.authController?.getKnownDoctors) {
      const knownDocs = window.authController.getKnownDoctors();
      datalist.innerHTML = knownDocs.map(d => `<option value="${this.escape(d.full_name)}">${this.escape(d.title || 'Bác sĩ')} • ${this.escape(d.department || 'Khoa Nhiễm')}</option>`).join('');
    }
  }

  // MODAL CHUYỂN ĐỔI KHÔNG GIAN DÀNH CHO ADMIN
  openAdminWorkspaceSwitcherModal() {
    const modal = document.getElementById('adminWorkspaceModal');
    const container = document.getElementById('adminWorkspaceListContainer');
    if (!modal || !container) return;

    const activeDoc = window.authController?.getActiveDoctor?.() || CONFIG.DEFAULT_DEMO_DOCTOR;
    const allDocs = window.authController?.getKnownDoctors?.() || [CONFIG.DEFAULT_DEMO_DOCTOR];
    const currentMode = this.activeWorkspaceDoctorId || 'my_space';
    const isAllSelected = currentMode === 'all';

    let html = `
      <!-- Nút Toàn Khoa -->
      <div class="admin-ws-item admin-ws-item-all ${isAllSelected ? 'selected' : ''}"
           onclick="window.patientController.switchWorkspaceDoctor('all'); window.patientController.closeAdminWorkspaceSwitcherModal();">
        <div class="admin-ws-item-left">
          <div class="admin-ws-avatar ws-avatar-all">🌐</div>
          <div>
            <div class="admin-ws-name">
              <span>Toàn Khoa (Tất cả Bác sĩ)</span>
              <span class="admin-ws-badge badge-all">Tổng quan</span>
            </div>
            <div class="admin-ws-sub">Giám sát toàn bộ người bệnh đang theo dõi trong khoa</div>
          </div>
        </div>
        <span class="admin-ws-chevron">➔</span>
      </div>

      <div class="admin-ws-section-label">Không gian riêng từng tài khoản (100MB / ID):</div>
    `;

    allDocs.forEach(d => {
      const stats = this.calculateDoctorStorageUsage(d.id);
      const isSelected = (currentMode === d.id) || (currentMode === 'my_space' && d.id === activeDoc.id);
      const isDong = window.authController?.isDongAdmin?.(d);

      html += `
        <div class="admin-ws-item ${isSelected ? 'selected' : ''}"
             onclick="window.patientController.switchWorkspaceDoctor('${d.id}'); window.patientController.closeAdminWorkspaceSwitcherModal();">
          <div class="admin-ws-item-left">
            <div class="admin-ws-avatar ${isDong ? 'ws-avatar-admin' : 'ws-avatar-doc'}">
              ${window.authController?.getInitials?.(d.full_name) || 'BS'}
            </div>
            <div>
              <div class="admin-ws-name">
                <span>${this.escape(d.full_name)}</span>
                ${isDong ? '<span class="admin-ws-badge badge-admin">Admin</span>' : ''}
                ${isSelected ? '<span class="admin-ws-badge badge-current">Đang chọn</span>' : ''}
              </div>
              <div class="admin-ws-sub">
                Tài khoản: <strong>${this.escape(d.username || '')}</strong> • ${this.escape(d.department || 'Khoa Nhiễm')}
              </div>
            </div>
          </div>
          <div class="admin-ws-item-right">
            <div class="admin-ws-count">${stats.patientsCount} người bệnh</div>
            <div class="admin-ws-storage">💾 ${stats.usedFormatted} / 100MB</div>
          </div>
        </div>
      `;
    });

    container.innerHTML = html;
    modal.classList.add('active');
  }

  closeAdminWorkspaceSwitcherModal() {
    const modal = document.getElementById('adminWorkspaceModal');
    if (modal) modal.classList.remove('active');
  }

  quickAssignDoctor(patientId, event) {
    if (event) event.stopPropagation();
    const idx = this.patientList.findIndex(p => p.id === patientId);
    if (idx === -1) return;

    const allDocs = window.authController?.getKnownDoctors?.() || [CONFIG.DEFAULT_DEMO_DOCTOR];
    const currentDoc = this.patientList[idx].doctor_name || this.patientList[idx].handover_by || '';

    // Luân chuyển sang bác sĩ tiếp theo trong danh sách khoa
    const currentIdx = allDocs.findIndex(d => d.full_name === currentDoc || d.username === currentDoc);
    const nextDoc = allDocs[(currentIdx + 1) % allDocs.length];
    const newDocName = nextDoc.full_name;

    const { doctor: effectiveDoc, isAll } = this.getEffectiveDoctor();
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const targetPatient = this.patientList[idx];
    targetPatient.doctor_id = nextDoc.id || 'doc_dongnh';
    targetPatient.doctor_name = newDocName;
    targetPatient.handover_by = newDocName;
    if (uuidRegex.test(targetPatient.doctor_id)) {
      targetPatient.user_id = targetPatient.doctor_id;
    }
    targetPatient.updated_at = new Date().toISOString();

    window.supabaseService.savePatient(targetPatient, this.currentDate).catch(err => {
      console.warn('Lỗi đồng bộ chuyển bác sĩ lên cloud:', err);
    });

    this.saveLocalCache();
    this.updateDoctorFilterDropdown();
    this.render();
    if (window.showToast) {
      window.showToast(`✓ Đã chuyển người bệnh sang BS: ${newDocName}`);
    }
  }

  // ==============================================================================
  // TÍNH NĂNG CHUYỂN ĐỔI NGÀY MỚI (BẢO TOÀN DỮ LIỆU - KHÔNG XÓA - KHÔNG THAY ĐỔI)
  // ==============================================================================
  
  // 1. DỌN CACHE NGÀY CŨ TRONG LOCALSTORAGE (CHỈ XÓA CÁC NGÀY < cutoffIso, GIỮ HÔM NAY & HÔM QUA)
  cleanupLegacyOldDateStorage() {
    // Chỉ dọn cục bộ khi được gọi tường minh qua cleanupOldLocalDateCache(cutoffIso)
  }

  cleanupOldLocalDateCache(cutoffIso) {
    if (!cutoffIso || !/^\d{4}-\d{2}-\d{2}$/.test(cutoffIso)) return 0;
    const prefix = CONFIG.STORAGE_KEYS.DOCTOR_SPACE_PREFIX || 'medward_doc_space_';
    const keysToDelete = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(prefix)) continue;

        let keyIso = null;
        const dmyMatch = key.match(/_(\d{2})_(\d{2})_(\d{4})$/);
        const ymdMatch = key.match(/_(\d{4})_(\d{2})_(\d{2})$/);
        if (dmyMatch) {
          keyIso = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
        } else if (ymdMatch) {
          keyIso = `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
        }

        if (keyIso && keyIso < cutoffIso) {
          keysToDelete.push(key);
        }
      }

      keysToDelete.forEach(k => {
        try { localStorage.removeItem(k); } catch (e) {}
      });

      if (keysToDelete.length > 0) {
        this.updateStorageHudUI();
      }
    } catch (e) {
      console.warn('Lưu ý dọn cache ngày cũ cục bộ:', e);
    }
    return keysToDelete.length;
  }

  // 2. NHẬN DIỆN NGƯỜI BỆNH ĐÃ XUẤT VIỆN / RA VIỆN / XIN VỀ / CHUYỂN VIỆN
  isDischargedPatient(p) {
    if (!p) return false;
    if (p.is_discharged === true) return true;
    if (p.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED) return true;
    const text = `${p.chan_doan || ''} ${p.y_lenh || ''} ${p.them_thuoc || ''} ${p.handover_issues || ''} ${p.handover_actions || ''} ${p.phong_giuong || ''} ${p.ghi_chu || ''}`.toLowerCase();
    return /ra\s*vi[ệe]n|xu[ấa]t\s*vi[ệe]n|chuy[ểe]n\s*vi[ệe]n|xin\s*v[ềe]|t[ửu]\s*vong|tr[ốo]n\s*vi[ệe]n|cho\s*v[ềe]|\brv\b|\bxv\b/i.test(text);
  }

  // 3. KHÔNG TỰ ĐỘNG TĂNG SỐ NGÀY BỆNH (GIỮ NGUYÊN CHẨN ĐOÁN GỐC CỦA BÁC SĨ)
  smartIncrementIllnessDay(diagnosis, diffDays = 1) {
    return diagnosis || '';
  }

  // Alias để bảo đảm tương thích với code cũ
  incrementIllnessDay(diagnosis) {
    return this.smartIncrementIllnessDay(diagnosis, 1);
  }

  // 4. KHÔNG TỰ ĐỘNG TĂNG SỐ NGÀY KHÁNG SINH & THUỐC (GIỮ NGUYÊN Y LỆNH GỐC CỦA BÁC SĨ)
  smartIncrementMedicationDay(orders, diffDays = 1) {
    return orders || '';
  }

  // 5. THỰC THI CHUYỂN ĐỔI NGÀY MỚI (LỌC THEO CÁC CA BỆNH ĐƯỢC CHỌN)
  async performSmartDailyRollover(diffDays = 1, fromDateStr = '', toDateStr = '', manualTrigger = false, selectedIds = null) {
    if (window.authController && !window.authController.isLoggedIn) {
      return;
    }

    const todayIso = this.getTodayIso();
    const todayDMY = this.getTodayDMY();

    if (!this.patientList || this.patientList.length === 0) {
      this.setLastActiveDate(todayIso);
      return;
    }

    // Nếu có selectedIds (chuyển ngày từ modal), chỉ giữ lại các bệnh nhân được chọn.
    // Nếu là chuyển ngày tự động (manualTrigger === false), loại bỏ ca đã xuất viện để đồng nhất với Cloud rollover.
    let sourceList = this.patientList;
    const removedTodayIds = [];
    const unselectedUids = new Set();
    if (selectedIds && selectedIds instanceof Set) {
      sourceList.forEach(p => {
        if (!selectedIds.has(p.id)) {
          if (p?.patient_uid) unselectedUids.add(String(p.patient_uid).toLowerCase());
          if (p?.id) unselectedUids.add(String(p.id).toLowerCase());
          const prevIso = p.report_date && window.supabaseService?.formatDateToISO
            ? window.supabaseService.formatDateToISO(p.report_date)
            : p.report_date;
          // CHỈ xóa mềm trên Cloud nếu bản ghi bị bỏ chọn đã thuộc NGÀY HÔM NAY (không xóa lịch sử ngày cũ!)
          if (prevIso === todayIso) {
            removedTodayIds.push(p.id);
          }
        }
      });
      sourceList = sourceList.filter(p => selectedIds.has(p.id));
    } else if (!manualTrigger) {
      sourceList = sourceList.filter(p => !p.is_deleted && p.is_discharged !== true && p.handover_status !== CONFIG.HANDOVER_STATUS.DISCHARGED);
    }

    const useDateSnapshot = !!window.supabaseService?.supportsPatientUidCol;
    const nowIso = new Date().toISOString();

    const activePatients = sourceList.map((p) => {
      const prevDateIso = p.report_date && window.supabaseService?.formatDateToISO
        ? window.supabaseService.formatDateToISO(p.report_date)
        : p.report_date;
      const shouldCloneRow = useDateSnapshot && prevDateIso !== todayIso;
      const stableUid = p.patient_uid || p.id;
      // Bảo toàn 100% dữ liệu lâm sàng: Tạo dòng mới cho ngày hôm nay (giữ nguyên dòng ngày cũ trên Cloud)
      const nextRow = {
        ...p,
        id: shouldCloneRow ? (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID()) : p.id,
        patient_uid: stableUid,
        report_date: todayIso,
        version: shouldCloneRow ? 1 : (p.version || 1),
        created_at: shouldCloneRow ? nowIso : (p.created_at || nowIso),
        chan_doan: p.chan_doan || '',
        y_lenh: p.y_lenh || '',
        them_thuoc: p.them_thuoc || '',
        handover_status: p.handover_status || 'none',
        handover_issues: p.handover_issues || '',
        handover_actions: p.handover_actions || '',
        updated_at: nowIso
      };
      if (shouldCloneRow && !manualTrigger) {
        nextRow._isRolloverClone = true;
      } else {
        delete nextRow._isRolloverClone;
      }
      return nextRow;
    });

    // Cập nhật mốc ngày hoạt động & DOM trước khi lưu cache cục bộ để không ghi đè cache ngày cũ
    this.setLastActiveDate(todayIso);
    this.syncDateDisplayToToday();

    // Cập nhật danh sách ngày hôm nay
    this.patientList = activePatients;
    this.saveLocalCache();

    // Đồng bộ lên Supabase Cloud
    if (window.supabaseService) {
      const { doctor, isAll } = this.getEffectiveDoctor();
      // Chỉ soft-delete các ca đã thuộc ngày hôm nay mà người dùng chủ động bỏ chọn -> bảo toàn lịch sử ngày cũ
      if (removedTodayIds.length > 0) {
        for (const remId of removedTodayIds) {
          await window.supabaseService.deletePatient(remId).catch(() => {});
        }
      }
      if (manualTrigger) {
        this.patientList.forEach(p => {
          if (p?.id) {
            window.supabaseService.clearDeletedTombstone?.(p.id);
            window.supabaseService.clearPendingDelete?.(p.id);
          }
        });
      }
      // Chuyển ngày thủ công (từ modal): ghi đè sạch danh sách ngày hôm nay trong workspace hiện tại
      // để không bị trộn lẫn với dữ liệu cũ/lỗi đã tồn tại trên ngày hôm nay (giữ nguyên vẹn lịch sử ngày cũ!).
      // Chuyển ngày tự động (offline fallback): giữ isFullReplace: false để không đè ca mới từ thiết bị khác.
      const syncRes = await window.supabaseService.syncBatchPatients(this.patientList, todayIso, {
        isFullReplace: !!manualTrigger,
        doctor,
        isAll
      }).catch(err => {
        console.warn('Lỗi đồng bộ ngày hôm nay lên Cloud:', err);
        return null;
      });
      if (syncRes && !syncRes.offlineSaved && !syncRes.error) {
        this.patientList.forEach(p => { delete p._isRolloverClone; });
        if (!manualTrigger && Array.isArray(syncRes.data) && syncRes.data.length > 0) {
          const existingIds = new Set(this.patientList.map(p => String(p.id).toLowerCase()));
          const existingUids = new Set(this.patientList.filter(p => p.patient_uid).map(p => String(p.patient_uid).toLowerCase()));
          const removedSet = new Set(removedTodayIds.map(id => String(id).toLowerCase()));
          let mergedNewFromCloud = false;
          for (const cp of syncRes.data) {
            if (!cp || !cp.id || cp.is_deleted) continue;
            const cId = String(cp.id).toLowerCase();
            const cUid = cp.patient_uid ? String(cp.patient_uid).toLowerCase() : null;
            if (existingIds.has(cId) || (cUid && existingUids.has(cUid))) continue;
            if (removedSet.has(cId) || unselectedUids.has(cId) || (cUid && unselectedUids.has(cUid))) continue;
            this.normalizePatientClsAndOrders(cp);
            this.patientList.push(cp);
            existingIds.add(cId);
            if (cUid) existingUids.add(cUid);
            mergedNewFromCloud = true;
          }
          if (mergedNewFromCloud) {
            this.patientList.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
          }
        }
        // Lưu lại localStorage sau khi syncBatchPatients ánh xạ ID chuẩn & phiên bản từ Cloud
        this.saveLocalCache();
      }
      window.supabaseService.setWorkDayStatus(todayIso, 'active', this.patientList.length);
    }

    this.render();
    this.updateDoctorFilterDropdown();
    this.updateStorageHudUI();

    const noticeTitle = manualTrigger ? '⏭️ CHUYỂN NGÀY THÀNH CÔNG' : '🌅 CẬP NHẬT NGÀY MỚI';
    const msg = `Hôm nay: ${todayDMY}\n• Đã cập nhật danh sách ${this.patientList.length} người bệnh sang ngày mới`;

    if (window.showToast) {
      window.showToast({
        title: noticeTitle,
        message: msg,
        type: 'success',
        duration: 5000
      });
    } else if (window.updateSaveStatus) {
      window.updateSaveStatus(`✓ ${noticeTitle}: Cập nhật ${this.patientList.length} người bệnh`);
    }
  }

  // 6. KIỂM TRA CHUYỂN ĐỔI KHI KHỞI ĐỘNG (NẾU MỞ APP VÀO NGÀY MỚI)
  async checkAndExecuteAutoRollover() {
    if (window.authController && !window.authController.isLoggedIn) {
      return;
    }

    const todayIso = this.getTodayIso();
    const lastActive = this.getLastActiveDate();
    if (!lastActive) {
      this.setLastActiveDate(todayIso);
      return;
    }

    if (lastActive !== todayIso) {
      // Nếu Cloud đã tải và chuyển ngày xong cho hôm nay (mọi ca đã có report_date === todayIso),
      // chỉ cập nhật mốc ngày hoạt động, không đẩy batch lặp lại lần 2
      const hasLegacyDateRow = (this.patientList || []).some(p => {
        const pIso = p?.report_date && window.supabaseService?.formatDateToISO
          ? window.supabaseService.formatDateToISO(p.report_date)
          : p?.report_date;
        return !pIso || pIso !== todayIso;
      });
      if (window.supabaseService?.isCloudEnabled && window.supabaseService?.client && !hasLegacyDateRow) {
        this.setLastActiveDate(todayIso);
        return;
      }

      console.log(`🌅 [Auto Rollover] Phát hiện ngày mới: ${lastActive} ➔ ${todayIso}. Đang chuyển đổi thông minh...`);
      const d1 = new Date(lastActive);
      const d2 = new Date(todayIso);
      let diffDays = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
      if (isNaN(diffDays) || diffDays < 1) diffDays = 1;
      await this.performSmartDailyRollover(diffDays, lastActive, todayIso, false);
    }
  }

  // 7. THEO DÕI 0H REALTIME (KHI BÁC SĨ MỞ MÁY QUA ĐÊM) — DÙNG SINGLE-FLIGHT LOCK CHỐNG CHẠY SONG SONG
  async checkMidnightRollover() {
    if (window.authController && !window.authController.isLoggedIn) {
      return false;
    }
    if (this._midnightRolloverPromise) {
      return this._midnightRolloverPromise;
    }
    this._midnightRolloverPromise = (async () => {
      try {
        return await this._checkMidnightRolloverImpl();
      } finally {
        this._midnightRolloverPromise = null;
      }
    })();
    return this._midnightRolloverPromise;
  }

  async _checkMidnightRolloverImpl() {
    const todayIso = this.getTodayIso();
    const todayDMY = this.getTodayDMY();
    const lastActive = this.getLastActiveDate();
    if (lastActive && lastActive !== todayIso) {
      console.log(`⏰ [Midnight Watcher] Vừa qua 0h sang ngày mới: ${lastActive} ➔ ${todayIso}`);
      const d1 = new Date(lastActive);
      const d2 = new Date(todayIso);
      let diffDays = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
      if (isNaN(diffDays) || diffDays < 1) diffDays = 1;
      try {
        // Đẩy nốt các thay đổi đang gõ dở (nếu có) trước khi sang ngày mới
        await this.flushPendingAutoSaves?.().catch(() => {});

        const prevViewingIso = window.supabaseService?.formatDateToISO
          ? window.supabaseService.formatDateToISO(this.currentDate)
          : this.currentDate;
        const isOnline = (typeof navigator === 'undefined' || navigator.onLine !== false);
        let rolledViaCloud = false;

        // Nếu đang online với Cloud: Tải & rollover chuẩn từ Cloud (tránh lấy RAM cũ trên tab mở qua đêm đè lên dữ liệu mới từ điện thoại/máy khác!)
        if (window.supabaseService?.isCloudEnabled && window.supabaseService?.client && isOnline) {
          this.syncDateDisplayToToday();
          const reloadRes = await this.reloadFromSource(false, todayDMY);
          if (reloadRes?.fromCloud) {
            rolledViaCloud = true;
            this.setLastActiveDate(todayIso);
            if (window.showToast) {
              window.showToast({
                title: '🌅 ĐÃ SANG NGÀY MỚI',
                message: `Hôm nay: ${todayDMY} • Đã đồng bộ danh sách ${this.patientList.length} người bệnh từ Cloud.`,
                type: 'success',
                duration: 5000
              });
            }
          }
        }

        if (!rolledViaCloud) {
          // Chế độ Offline (hoặc Cloud tạm mất kết nối lúc qua 0h):
          // Nếu đang mở xem 1 ngày lịch sử cũ trước 0h, nạp lại danh sách gần nhất thay vì rollover ngày lịch sử đó
          if (prevViewingIso && prevViewingIso < lastActive) {
            const { doctor, isAll } = this.getEffectiveDoctor();
            if (!isAll && doctor?.id) {
              this.patientList = this.loadDoctorPatients(doctor.id, null);
            }
          }
          await this.performSmartDailyRollover(diffDays, lastActive, todayIso, false);
        }

        if (window.authController?.isLoggedIn && window.supabaseService?.maybeAutoPurgeOldData) {
          setTimeout(() => {
            window.supabaseService.maybeAutoPurgeOldData().catch(() => {});
          }, 2000);
        }
        return true;
      } catch (e) { }
      return false;
    }
    // Kể cả khi chưa cần rollover, nếu đã sang ngày dương lịch mới -> tự động re-render để nhảy ngày SXH & Kháng sinh
    if (this._lastRenderedIsoDate && this._lastRenderedIsoDate !== todayIso) {
      this.render();
    }
    return false;
  }

  openNextDayModal() {
    const modal = document.getElementById('nextDayModal');
    if (!modal) return;

    const currDateStr = this.getTodayDMY();
    const sourceDateStr = this.formatReportDateDisplay ? this.formatReportDateDisplay('dmy') : this.getTodayDMY();
    const targetDateStr = this.getTodayDMY();
    const currDateSpan = document.getElementById('nextDayCurrentDate');
    if (currDateSpan) currDateSpan.innerText = sourceDateStr;

    const targetInput = document.getElementById('nextDayTargetDate');
    if (targetInput) targetInput.value = targetDateStr;

    this.renderNextDayPatientList();
    modal.classList.add('active');
  }

  closeNextDayModal() {
    const modal = document.getElementById('nextDayModal');
    if (modal) modal.classList.remove('active');
  }

  renderNextDayPatientList() {
    const tbody = document.getElementById('nextDayPatientTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    let selectedCount = 0;

    this.patientList.forEach((p) => {
      const isDischarged = p.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED;
      const isChecked = true; // Mặc định chọn tất cả bệnh nhân, không tự ý loại bỏ ca nào
      selectedCount++;

      const tr = document.createElement('tr');
      if (isDischarged) tr.classList.add('row-discharged');

      tr.innerHTML = `
        <td style="text-align: center;">
          <input type="checkbox" class="chk-next-day-patient" data-id="${p.id}" ${isChecked ? 'checked' : ''} onchange="window.patientController.updateNextDaySelectedCount()">
        </td>
        <td><strong>${this.escape(p.phong_giuong || '—')}</strong></td>
        <td><strong>${this.escape(p.ten || '—')}</strong></td>
        <td><small>🩺 ${this.escape(p.doctor_name || p.handover_by || 'Chưa phân')}</small></td>
        <td>
          <div class="diag-preview-old">${this.escape(p.chan_doan || '—')}</div>
          ${p.y_lenh ? `<div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 3px;">💊 Y lệnh: ${this.escape(p.y_lenh)}</div>` : ''}
        </td>
        <td style="text-align: center;">
          ${isDischarged ? '<span class="print-status-tag badge-discharged" style="font-size: 11px;">🏠 Xuất viện</span>' : '<span class="badge-inpatient">Nội trú</span>'}
        </td>
      `;
      tbody.appendChild(tr);
    });

    const totalEl = document.getElementById('nextDayTotalCount');
    const selEl = document.getElementById('nextDaySelectedCount');
    if (totalEl) totalEl.innerText = this.patientList.length;
    if (selEl) selEl.innerText = selectedCount;
  }

  updateNextDaySelectedCount() {
    const checked = document.querySelectorAll('.chk-next-day-patient:checked').length;
    const selEl = document.getElementById('nextDaySelectedCount');
    if (selEl) selEl.innerText = checked;
  }

  toggleAllNextDayPatients(select) {
    document.querySelectorAll('.chk-next-day-patient').forEach(chk => {
      chk.checked = select;
    });
    this.updateNextDaySelectedCount();
  }

  handleDischargeFilterToggle(checked) {
    this.renderNextDayPatientList();
  }

  async executeNextDayRollover() {
    const checkedCheckboxes = Array.from(document.querySelectorAll('.chk-next-day-patient:checked'));
    const selectedIds = new Set(checkedCheckboxes.map(cb => cb.dataset.id));

    if (this.patientList.length > 0 && selectedIds.size === 0) {
      alert('Vui lòng chọn ít nhất một người bệnh để chuyển sang ngày mới!');
      return;
    }

    // Chuyển đổi thông minh với danh sách ID người bệnh được tích chọn
    await this.performSmartDailyRollover(1, this.currentDate, this.getTodayIso(), true, selectedIds);
    this.closeNextDayModal();
  }

  // ==============================================================================
  // CRUD CƠ BẢN
  // ==============================================================================
  flushActiveInput() {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      try {
        document.activeElement.blur();
      } catch (e) {}
    }
  }

  openAddPatientModal() {
    this.flushActiveInput();
    if (!window.authController?.isLoggedIn) {
      window.authController?.showGateOverlay?.();
      return;
    }
    const modal = document.getElementById('patientDetailModal');
    if (!modal) return;

    this.currentEditingPatientId = null;
    const { doctor } = this.getEffectiveDoctor();
    const myDocName = doctor.full_name || 'BS. Nguyễn Hữu Đông';

    const titleEl = modal.querySelector('.modal-title');
    if (titleEl) titleEl.innerText = '➕ Tiếp Nhận Người Bệnh Mới';

    document.getElementById('editPatientId').value = '';
    document.getElementById('editRoomBed').value = '';
    document.getElementById('editFullName').value = '';
    const ageInput = document.getElementById('editAgeYear');
    if (ageInput) {
      ageInput.value = '';
      const badge = document.getElementById('calcAgeBadge');
      if (badge) badge.innerText = '';
    }
    const admitInput = document.getElementById('editAdmissionDate');
    if (admitInput) {
      admitInput.value = this.getTodayIso();
      this.handleModalAdmissionDateChange();
    }
    const weightInput = document.getElementById('editWeightKg');
    if (weightInput) weightInput.value = '';
    const dengueDateEl = document.getElementById('editDengueOnsetDate');
    if (dengueDateEl) dengueDateEl.value = '';
    const dengueSessEl = document.getElementById('editDengueOnsetSession');
    if (dengueSessEl) dengueSessEl.value = '';
    this.handleModalDengueDateChange();
    this.renderModalAntibioticRows([]);
    this.clearModalVitals();
    const docInput = document.getElementById('editDoctorName');
    if (docInput) docInput.value = myDocName;
    if (document.getElementById('editTrieuChung')) document.getElementById('editTrieuChung').value = '';
    if (document.getElementById('editKhamLamSang')) document.getElementById('editKhamLamSang').value = '';
    document.getElementById('editDiagnosis').value = '';
    if (document.getElementById('editClsHienCo')) document.getElementById('editClsHienCo').value = '';
    if (document.getElementById('editClsCanLam')) document.getElementById('editClsCanLam').value = '';
    document.getElementById('editOrders').value = '';
    if (document.getElementById('editThemThuoc')) document.getElementById('editThemThuoc').value = '';
    document.getElementById('editHandoverStatus').value = CONFIG.HANDOVER_STATUS.NONE;
    document.getElementById('editHandoverIssues').value = '';
    document.getElementById('editHandoverActions').value = '';
    this.syncModalRichEditorsFromTextareas();
    this.updateModalDiagnosisMetricsPreview();

    modal.classList.add('active');
    setTimeout(() => {
      const roomInput = document.getElementById('editRoomBed');
      if (roomInput) roomInput.focus();
    }, 120);
  }

  async addPatient(patientData = {}) {
    this.flushActiveInput();
    if (!window.authController?.isLoggedIn) {
      window.authController?.showGateOverlay?.();
      return;
    }

    const { doctor } = this.getEffectiveDoctor();
    const myDocName = doctor.full_name || 'BS. Nguyễn Hữu Đông';
    const myDocId = doctor.id || 'doc_dongnh';

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const currentIsoDate = window.supabaseService ? window.supabaseService.formatDateToISO(this.currentDate) : this.currentDate;
    const newPatient = {
      id: (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID()),
      report_date: currentIsoDate,
      user_id: uuidRegex.test(myDocId) ? myDocId : null,
      doctor_id: myDocId,
      doctor_name: myDocName,
      handover_by_id: uuidRegex.test(myDocId) ? myDocId : null,
      handover_by: myDocName,
      phong_giuong: this.cleanRoomBedString(patientData.phong_giuong || 'D1.14-1'),
      ten: (patientData.ten || 'BỆNH NHÂN MỚI').trim(),
      nam_sinh_tuoi: (patientData.nam_sinh_tuoi || '').trim(),
      ngay_nhap_vien: this.parseClinicalDateToIso(patientData.ngay_nhap_vien || ''),
      can_nang: this.parseWeightKg(patientData.can_nang ?? patientData.vitals?.weight),
      dengue_onset_date: this.parseClinicalDateToIso(patientData.dengue_onset_date || ''),
      dengue_onset_session: String(patientData.dengue_onset_session || '').trim(),
      antibiotic_courses: Array.isArray(patientData.antibiotic_courses) ? patientData.antibiotic_courses : [],
      vitals: (patientData.vitals && typeof patientData.vitals === 'object') ? patientData.vitals : {},
      trieu_chung: (patientData.trieu_chung || '').trim(),
      kham_lam_sang: (patientData.kham_lam_sang || '').trim(),
      chan_doan: (patientData.chan_doan || '').trim(),
      cls: (patientData.cls || '').trim(),
      cls_hien_co: (patientData.cls_hien_co || patientData.cls || '').trim(),
      cls_can_lam: (patientData.cls_can_lam || '').trim(),
      y_lenh: (patientData.y_lenh || '').trim(),
      them_thuoc: (patientData.them_thuoc || '').trim(),
      handover_status: patientData.handover_status || CONFIG.HANDOVER_STATUS.NONE,
      handover_issues: patientData.handover_issues || '',
      handover_actions: patientData.handover_actions || '',
      handover_at: patientData.handover_at || null,
      sort_order: this.patientList.length,
      is_discharged: patientData.is_discharged === true || (patientData.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED),
      is_deleted: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    this.normalizeClinicalDatesOnPatient(newPatient);

    this.patientList.push(newPatient);
    this.saveLocalCache();
    this.updateDoctorFilterDropdown();
    this.render();

    // Async lưu lên cloud
    await window.supabaseService.savePatient(newPatient, this.currentDate);
    return newPatient;
  }

  insertRowAfter(patientId) {
    if (!window.authController?.isLoggedIn) {
      window.authController?.showGateOverlay?.();
      return;
    }

    const idx = this.patientList.findIndex(p => p.id === patientId);
    const baseRoom = idx >= 0 ? this.cleanRoomBedString(this.patientList[idx].phong_giuong) : 'D1.14-1';
    const { doctor } = this.getEffectiveDoctor();
    const myDoc = doctor.full_name || 'BS. Nguyễn Hữu Đông';
    const myDocId = doctor.id || 'doc_dongnh';

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const currentIsoDate = window.supabaseService ? window.supabaseService.formatDateToISO(this.currentDate) : this.currentDate;
    const newP = {
      id: (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID()),
      report_date: currentIsoDate,
      user_id: uuidRegex.test(myDocId) ? myDocId : null,
      doctor_id: myDocId,
      doctor_name: myDoc,
      handover_by_id: uuidRegex.test(myDocId) ? myDocId : null,
      handover_by: myDoc,
      phong_giuong: baseRoom,
      ten: 'BỆNH NHÂN MỚI',
      nam_sinh_tuoi: '',
      trieu_chung: '',
      kham_lam_sang: '',
      chan_doan: '',
      cls: '',
      cls_hien_co: '',
      cls_can_lam: '',
      y_lenh: '',
      them_thuoc: '',
      handover_status: CONFIG.HANDOVER_STATUS.NONE,
      handover_issues: '',
      handover_actions: '',
      sort_order: idx + 1,
      is_discharged: false,
      is_deleted: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    this.normalizeClinicalDatesOnPatient(newP);

    if (idx >= 0) {
      this.patientList.splice(idx + 1, 0, newP);
    } else {
      this.patientList.push(newP);
    }

    // Đánh lại sort_order liên tục để dòng vừa chèn không bị nhảy thứ tự sau đồng bộ
    this.patientList.forEach((item, i) => {
      item.sort_order = i;
    });

    this.saveLocalCache();
    const { doctor: insertDoc, isAll: insertIsAll } = this.getEffectiveDoctor();
    window.supabaseService.syncBatchPatients(this.patientList, this.currentDate, {
      isFullReplace: false,
      doctor: insertDoc,
      isAll: insertIsAll
    }).catch(err => {
      console.warn('Lỗi đồng bộ thêm dòng lên cloud:', err);
    });
    this.updateDoctorFilterDropdown();
    this.render();
  }

  async updatePatient(patientId, fields) {
    const idx = this.patientList.findIndex(p => p.id === patientId);
    if (idx === -1) return;

    if (fields.phong_giuong) {
      fields.phong_giuong = this.cleanRoomBedString(fields.phong_giuong);
    }
    if (fields.chan_doan && CONFIG.expandMedicalText) {
      fields.chan_doan = CONFIG.expandMedicalText(fields.chan_doan);
    }

    const updated = {
      ...this.patientList[idx],
      ...fields,
      report_date: this.patientList[idx].report_date || (window.supabaseService ? window.supabaseService.formatDateToISO(this.currentDate) : this.currentDate),
      updated_at: new Date().toISOString()
    };
    this.normalizeClinicalDatesOnPatient(updated);

    this.patientList[idx] = updated;
    if (this.pendingRealtimePatches && this.pendingRealtimePatches.length > 0) {
      this.pendingRealtimePatches = this.pendingRealtimePatches.filter(patch => {
        const rec = (patch?.new && Object.keys(patch.new).length > 0) ? patch.new : patch?.old;
        return !rec || rec.id !== patientId;
      });
    }
    this._pendingModalRender = false;
    this.saveLocalCache();
    this.render();

    // Async lưu lên cloud
    await window.supabaseService.savePatient(updated, this.currentDate);
  }

  async deletePatient(patientId) {
    const origIndex = this.patientList.findIndex(p => p.id === patientId);
    const patient = origIndex !== -1 ? this.patientList[origIndex] : null;
    const pName = patient ? patient.ten : 'người bệnh này';

    if (confirm(`Bạn có chắc chắn muốn xóa bệnh nhân "${pName}" không?`)) {
      const snapshot = patient ? this._cloneForUndo(patient) : null;
      this.patientList = this.patientList.filter(p => p.id !== patientId);
      this.saveLocalCache();
      this.updateDoctorFilterDropdown();
      this.render();

      await window.supabaseService.deletePatient(patientId);
      if (window.updateSaveStatus) {
        window.updateSaveStatus('✓ Đã xóa bệnh nhân khỏi danh sách');
      }

      if (snapshot && !this._isRestoringUndo) {
        this.pushUndoSnapshot({
          type: 'delete_patient',
          label: `Đã xóa "${pName}"`,
          patient: snapshot,
          index: origIndex,
          date: this.currentDate
        }, { showToast: true, duration: 10000 });
      }
    }
  }

  // ==============================================================================
  // CƠ CHẾ HOÀN TÁC (UNDO - CTRL+Z / TOAST) CHỐNG THAO TÁC NHẦM TRỰC ĐÊM
  // ==============================================================================
  _cloneForUndo(data) {
    try {
      return JSON.parse(JSON.stringify(data));
    } catch {
      return null;
    }
  }

  _getFieldDisplayLabel(field) {
    const labels = {
      phong_giuong: 'Buồng/Giường',
      ten: 'Họ tên',
      nam_sinh_tuoi: 'Năm sinh/Tuổi',
      trieu_chung: 'Triệu chứng (S)',
      kham_lam_sang: 'Lâm sàng (O)',
      chan_doan: 'Chẩn đoán (A)',
      cls_hien_co: 'CLS hiện có',
      cls_can_lam: 'CLS cần làm',
      y_lenh: 'Y lệnh (P)',
      them_thuoc: 'Thêm thuốc'
    };
    return labels[field] || field;
  }

  canUndo() {
    return Array.isArray(this.undoStack) && this.undoStack.length > 0 && !this._isRestoringUndo;
  }

  pushUndoSnapshot(entry, { showToast = true, duration = 10000 } = {}) {
    if (!entry || this._isRestoringUndo) return null;
    const undoId = 'undo_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const fullEntry = {
      ...entry,
      id: undoId,
      createdAt: Date.now()
    };
    this.undoStack.push(fullEntry);
    if (this.undoStack.length > this._maxUndoEntries) {
      this.undoStack.shift();
    }

    if (showToast && window.showToast) {
      window.showToast({
        title: '↩ CÓ THỂ HOÀN TÁC',
        message: `${entry.label || 'Thao tác vừa thực hiện'}. Bấm Hoàn tác hoặc Ctrl+Z để khôi phục.`,
        type: 'undo',
        icon: '↩️',
        duration,
        actionText: '↩ Hoàn tác (Ctrl+Z)',
        onAction: () => {
          this.undoLastAction(undoId);
        }
      });
    }
    return undoId;
  }

  async undoLastAction(targetUndoId = null) {
    if (!this.undoStack || this.undoStack.length === 0 || this._isRestoringUndo) {
      if (window.showToast) window.showToast('ℹ️ Không có thao tác nào để hoàn tác.');
      return false;
    }

    let entryIdx = this.undoStack.length - 1;
    if (targetUndoId) {
      const foundIdx = this.undoStack.findIndex(item => item.id === targetUndoId);
      if (foundIdx === -1) return false;
      entryIdx = foundIdx;
    }

    const [entry] = this.undoStack.splice(entryIdx, 1);
    if (!entry) return false;

    this._isRestoringUndo = true;
    try {
      const targetDate = entry.date || this.currentDate;

      if (entry.type === 'delete_patient' && entry.patient) {
        const restored = this._cloneForUndo(entry.patient);
        if (!restored) return false;
        restored.is_deleted = false;
        restored.updated_at = new Date().toISOString();

        window.supabaseService?.clearDeletedTombstone?.(restored.id);
        const alreadyIdx = this.patientList.findIndex(p => p.id === restored.id);
        if (alreadyIdx === -1) {
          const insertAt = Math.max(0, Math.min(entry.index ?? this.patientList.length, this.patientList.length));
          this.patientList.splice(insertAt, 0, restored);
        } else {
          this.patientList[alreadyIdx] = restored;
        }

        this.saveLocalCache();
        this.updateDoctorFilterDropdown();
        this.render();
        if (window.supabaseService) {
          await window.supabaseService.savePatient(restored, targetDate).catch(() => {});
        }
        if (window.showToast) {
          window.showToast(`✓ Đã hoàn tác: Khôi phục người bệnh "${restored.ten}"!`);
        }
        return true;
      }

      if (entry.type === 'replace_list' && Array.isArray(entry.prevList)) {
        const restoredList = this._cloneForUndo(entry.prevList) || [];
        const nowIso = new Date().toISOString();
        restoredList.forEach(p => {
          if (!p) return;
          p.is_deleted = false;
          p.updated_at = nowIso;
          if (p.id) window.supabaseService?.clearDeletedTombstone?.(p.id);
        });

        this.patientList = restoredList;
        this.sortPatientsByRoomAndBed(false, false);
        this.saveLocalCache();
        this.updateDoctorFilterDropdown();
        this.render();

        if (window.supabaseService?.syncBatchPatients) {
          const { doctor, isAll } = this.getEffectiveDoctor();
          await window.supabaseService.syncBatchPatients(this.patientList, targetDate, {
            isFullReplace: true,
            doctor,
            isAll
          }).catch(() => {});
        }
        if (window.showToast) {
          window.showToast(`✓ Đã hoàn tác: Khôi phục danh sách trước đó (${restoredList.length} người bệnh)!`);
        }
        return true;
      }

      if (entry.type === 'inline_edit' && entry.patientId && entry.field) {
        const idx = this.patientList.findIndex(p => p.id === entry.patientId);
        if (idx === -1) {
          if (window.showToast) window.showToast('⚠️ Không tìm thấy người bệnh để hoàn tác ô vừa sửa.');
          return false;
        }
        const p = this.patientList[idx];
        p[entry.field] = entry.prevValue ?? '';
        if (entry.field === 'cls_hien_co' || entry.field === 'cls_can_lam') {
          p.cls = entry.prevCls ?? p.cls;
        }
        if (entry.prevHandoverStatus !== undefined) {
          p.handover_status = entry.prevHandoverStatus;
        }
        if (entry.field === 'kham_lam_sang') {
          this.syncStructuredVitalsFromLsText(p);
        }
        p.updated_at = new Date().toISOString();

        this.saveLocalCache();
        this.render();
        if (window.supabaseService) {
          await window.supabaseService.savePatient(p, targetDate).catch(() => {});
        }
        if (window.showToast) {
          window.showToast(`✓ Đã hoàn tác: ${entry.label}`);
        }
        return true;
      }

      return false;
    } finally {
      this._isRestoringUndo = false;
    }
  }

  async clearAll() {
    if (!window.authController?.isLoggedIn) {
      window.authController?.showGateOverlay?.();
      return;
    }

    if (confirm('Bạn có chắc chắn muốn xóa TOÀN BỘ danh sách bệnh nhân hiện tại không? Thao tác này không thể hoàn tác.')) {
      const { doctor, isAll } = this.getEffectiveDoctor();
      const idsToDelete = this.patientList.map(p => p.id).filter(Boolean);
      this.patientList = [];
      this.saveLocalCache();
      this.updateDoctorFilterDropdown();
      this.render();

      if (window.supabaseService) {
        idsToDelete.forEach(pid => {
          window.supabaseService.clearPendingSync(pid);
          window.supabaseService.markDeletedTombstone(pid);
        });
        const targetDateStr = this.getCurrentDateString();
        const targetIso = window.supabaseService.formatDateToISO(targetDateStr);
        await window.supabaseService.clearAllPatients(targetDateStr, doctor, isAll).catch(() => {});
        if (typeof window.supabaseService.setWorkDayStatus === 'function') {
          window.supabaseService.setWorkDayStatus(targetIso, 'active', 0).catch(() => {});
        }
      }
      if (window.updateSaveStatus) {
        window.updateSaveStatus('✓ Đã xóa trắng danh sách');
      }
    }
  }

  // ==============================================================================
  // XỬ LÝ NHẬP EXCEL
  // ==============================================================================
  extractYearFromCell(val) {
    if (!val) return '';
    if (val instanceof Date) return String(val.getFullYear());
    if (typeof val === 'number' && val > 10000 && val < 60000) {
      const d = new Date((val - 25569) * 86400 * 1000);
      return String(d.getFullYear());
    }
    const s = String(val).trim();
    const m = s.match(/\b(19\d\d|20\d\d)\b/);
    if (m) return m[1];
    if (/^\d{4}$/.test(s)) return s;
    return '';
  }

  scoreHeaderRow(row) {
    if (!row || !Array.isArray(row)) return 0;
    let score = 0;
    let hasName = false;
    for (const cell of row) {
      const c = String(cell || '').toLowerCase().trim();
      if (!c) continue;
      if (c === 'stt' || c === 'tt' || c.includes('số tt') || c.includes('số thứ tự') || c === 'no' || c === 'no.') score += 2;
      if (c === 'họ và tên' || c === 'họ tên' || c === 'họ & tên' || c === 'tên' || c === 'người bệnh' || c === 'bệnh nhân' ||
          c.includes('họ tên') || c.includes('họ và tên') || c.includes('tên nb') || c.includes('tên bn') ||
          (c.includes('người bệnh') && !c.includes('mã')) || (c.includes('bệnh nhân') && !c.includes('mã')) ||
          c === 'nb' || c === 'bn' || c.includes('patient') || c.includes('full name')) {
        score += 4;
        hasName = true;
      }
      if (c.includes('phòng') || c.includes('buồng') || c.includes('giường') || c === 'p' || c === 'g' || c === 'b' || c === 'p/g' || c === 'b/g' || c === 'room' || c === 'bed') score += 2;
      if (c.includes('năm sinh') || c.includes('ngày sinh') || c.includes('tuổi') || c === 'ns' || c === 'dob' || c === 'age') score += 2;
      if (c.includes('chẩn đoán') || c.includes('chan doan') || c === 'cđ' || c === 'cd' || c === 'dx' || c.includes('bệnh chính') || c.includes('icd')) score += 2;
      if ((c.includes('y lệnh') || c.includes('y lenh') || c === 'yl' || c.includes('điều trị')) &&
          !c.includes('bác sĩ') && !c.includes('bác sỹ') && !c.includes('bs') && !c.includes('khoa') &&
          !c.includes('kết quả') && !c.includes('số ngày') && !c.includes('sơ kết') && !c.includes('hướng điều trị')) score += 2;
      if (c.includes('bác sĩ') || c.includes('bác sỹ') || c === 'bs' || c.includes('bs điều trị')) score += 2;
      if (c.includes('cls') || c.includes('xét nghiệm') || c.includes('cận lâm sàng')) score += 2;
      if (c.includes('triệu chứng') || c.includes('cơ năng') || c === 'trieu_chung' || c === 's') score += 2;
      if (c.includes('khám') || c.includes('thực thể') || c === 'kham_lam_sang' || c === 'o') score += 2;
      if (c.includes('mã nb') || c.includes('mã bn') || c.includes('mã ba') || c.includes('mã người bệnh') || c.includes('mã hồ sơ')) score += 2;
      if (c.includes('giới tính') || c === 'giới' || c === 'phái') score += 1;
    }
    return hasName ? score + 3 : score;
  }

  parseExcelRawRows(rows) {
    if (!rows || rows.length === 0) return [];

    let bestHeaderIdx = -1;
    let maxScore = 0;
    const maxScanRows = Math.min(rows.length, 60);

    for (let r = 0; r < maxScanRows; r++) {
      const score = this.scoreHeaderRow(rows[r]);
      if (score > maxScore) {
        maxScore = score;
        bestHeaderIdx = r;
      }
    }

    if (bestHeaderIdx === -1 || maxScore < 3) {
      bestHeaderIdx = rows.findIndex(r => Array.isArray(r) && r.some(c => String(c).trim().length > 0));
      if (bestHeaderIdx === -1) return [];
    }

    const headerRow = rows[bestHeaderIdx].map(c => String(c || '').toLowerCase().trim());

    // Nhận diện cột Tên Người Bệnh (ưu tiên tiêu đề rõ ràng, tránh nhầm cột "Mã người bệnh")
    let tenIdx = headerRow.findIndex(c =>
      c === 'họ và tên' || c === 'họ tên' || c === 'họ & tên' || c === 'họ tên nb' || c === 'họ tên bn' ||
      c === 'họ và tên nb' || c === 'họ và tên bn' || c === 'họ tên người bệnh' || c === 'họ và tên người bệnh' ||
      c === 'họ tên bệnh nhân' || c === 'họ và tên bệnh nhân' || c === 'tên nb' || c === 'tên bn' ||
      c === 'tên người bệnh' || c === 'tên bệnh nhân' || c === 'patient name' || c === 'full name'
    );
    if (tenIdx === -1) {
      tenIdx = headerRow.findIndex(c => (c.includes('họ tên') || c.includes('họ và tên') || c.includes('tên nb') || c.includes('tên bn')) && !c.includes('mã'));
    }
    if (tenIdx === -1) {
      tenIdx = headerRow.findIndex(c => c === 'người bệnh' || c === 'bệnh nhân' || c === 'nb' || c === 'bn' || c === 'patient');
    }
    if (tenIdx === -1) {
      tenIdx = headerRow.findIndex(c => (c.includes('người bệnh') || c.includes('bệnh nhân')) && !c.includes('mã') && !c.includes('loại') && !c.includes('trạng thái') && !c.includes('đối tượng'));
    }
    if (tenIdx === -1) {
      tenIdx = headerRow.findIndex(c => c === 'tên' || c === 'name');
    }

    const mapping = {
      ho: headerRow.findIndex(c => c === 'họ' || c === 'họ và đệm' || c === 'họ và chữ đệm' || c === 'họ và tên đệm' || c === 'họ lót' || c === 'họ đệm'),
      ten: tenIdx,
      phong: headerRow.findIndex(c => (c === 'phòng' || c === 'buồng' || c === 'p' || c === 'b' || ((c.includes('phòng') || c.includes('buồng')) && !c.includes('giường')))),
      giuong: headerRow.findIndex(c => (c === 'giường' || c === 'g' || (c.includes('giường') && !c.includes('phòng') && !c.includes('buồng')))),
      phong_giuong: headerRow.findIndex(c => c === 'p/g' || c === 'b/g' || c === 'p-g' || c === 'b-g' || c.includes('buồng - giường') || c.includes('phòng - giường') || c.includes('buồng/giường') || c.includes('phòng/giường') || c.includes('buồng giường') || c.includes('phòng giường')),
      ngay_sinh: headerRow.findIndex(c => c === 'ns' || c === 'dob' || c.includes('ngày sinh')),
      tuoi: headerRow.findIndex(c => c === 'tuổi' || c === 'age' || (c.includes('tuổi') && !c.includes('năm sinh') && !c.includes('ngày sinh'))),
      nam_sinh_tuoi: headerRow.findIndex(c => c.includes('năm sinh / tuổi') || c.includes('năm sinh/tuổi') || c.includes('ns (tuổi)') || c.includes('ns/tuổi') || ((c.includes('năm sinh') || c.includes('ns')) && c.includes('tuổi'))),
      nam_sinh: headerRow.findIndex(c => c === 'năm sinh' || (c.includes('năm sinh') && !c.includes('tuổi'))),
      ngay_nhap_vien: headerRow.findIndex(c =>
        c === 'ngày nhập viện' || c === 'ngay nhap vien' || c === 'ngày vào viện' || c === 'ngay vao vien' ||
        c === 'ngày vv' || c === 'ngày nv' || c === 'nhập viện' || c === 'vào viện' ||
        c.includes('ngày nhập viện') || c.includes('ngày vào viện') ||
        c.includes('ngày giờ vào viện') || c.includes('ngày giờ nhập viện') ||
        c.includes('admission')
      ),
      dengue_onset_date: headerRow.findIndex(c =>
        c.includes('ngày sốt sxh') || c.includes('ngày khởi phát sxh') || c.includes('ngày bệnh sxh')
      ),
      antibiotic_courses: headerRow.findIndex(c =>
        c.includes('kháng sinh & ngày dùng') || c.includes('kháng sinh (ngày bắt đầu)')
      ),
      chan_doan: (() => {
        let idx = headerRow.findIndex(c =>
          c === 'chẩn đoán' || c === 'chan doan' || c === 'chẩn đoán xác định' || c === 'chẩn đoán hiện tại' ||
          c === 'chẩn đoán vào viện' || c === 'chẩn đoán ra viện' || c === 'chẩn đoán sơ bộ' || c === 'chẩn đoán khoa' ||
          c === 'cđ' || c === 'cd' || c === 'dx' || c.includes('chẩn đoán') || c.includes('chan doan')
        );
        if (idx === -1) idx = headerRow.findIndex(c => c.includes('bệnh chính') || c.includes('tên bệnh') || c.includes('bệnh kèm') || c.includes('lý do vào viện'));
        if (idx === -1) idx = headerRow.findIndex(c => c === 'icd' || c.includes('mã bệnh') || c.includes('mã icd') || c.includes('icd10') || c.includes('icd-10'));
        if (idx === -1) idx = headerRow.findIndex(c => c === 'a' || c === 'diagnosis');
        return idx;
      })(),
      huong_dieu_tri: headerRow.findIndex(c => c.includes('hướng điều trị')),
      y_lenh: headerRow.findIndex(c => (c === 'yl' || c.includes('y lệnh') || c.includes('y lenh') || c.includes('điều trị')) &&
        !c.includes('bác sĩ') && !c.includes('bác sỹ') && !c.includes('bs') && !c.includes('khoa') &&
        !c.includes('kết quả') && !c.includes('số ngày') && !c.includes('sơ kết') && !c.includes('hướng điều trị')),
      them_thuoc: headerRow.findIndex(c => c.includes('thêm thuốc') || c.includes('them thuoc') || c.includes('bổ sung thuốc') || c === 'them_thuoc'),
      bac_si: headerRow.findIndex(c => c === 'bs' || c === 'bác sĩ' || c === 'bác sỹ' || c.includes('bác sĩ') || c.includes('bác sỹ') || c.includes('bs điều trị')),
      ma_nb: headerRow.findIndex(c => c.includes('mã người bệnh') || c.includes('mã nb') || c.includes('mã bn') || c.includes('mã ba') || c.includes('mã hồ sơ')),
      cls_hien_co: headerRow.findIndex(c => c.includes('hiện có') || c === 'cls_hien_co'),
      // Fix: loại trừ cột "Xử trí / Cần làm tiếp" để không bị bắt nhầm thành CLS Cần làm
      cls_can_lam: headerRow.findIndex(c => (c.includes('cần làm') || c === 'cls_can_lam') && !c.includes('xử trí') && !c.includes('làm tiếp')),
      cls: headerRow.findIndex(c => c === 'cls' || c === 'xn' || c === 'lab' || c.includes('cận lâm sàng') || c.includes('xét nghiệm')),
      // Fix: thêm nhận diện cột 'Triệu chứng' (đã được export từ phiên bản mới)
      trieu_chung: headerRow.findIndex(c => c === 'trieu_chung' || c === 'triệu chứng' || c === 'triệu chứng (s)' || c === 'cơ năng' || c.includes('triệu chứng') || c === 's'),
      // Fix: thêm nhận diện cột 'Khám lâm sàng' (đã được export từ phiên bản mới)
      kham_lam_sang: headerRow.findIndex(c => c === 'kham_lam_sang' || c === 'khám lâm sàng' || c === 'khám lâm sàng (o)' || c === 'thực thể' || c === 'khám' || c.includes('khám lâm sàng') || c.includes('thực thể') || c === 'o'),
      trang_thai_bg: headerRow.findIndex(c => c.includes('trạng thái bàn giao') || c === 'bàn giao'),
      van_de_td: headerRow.findIndex(c => c.includes('vấn đề tồn đọng') || c.includes('tồn đọng')),
      xu_tri_tiep: headerRow.findIndex(c => c.includes('xử trí / cần làm tiếp') || c.includes('cần làm tiếp') || c.includes('xử trí tiếp'))
    };

    const activeDoc = window.authController?.getActiveDoctor?.();
    const myDoc = activeDoc ? activeDoc.full_name : 'BS. Nguyễn Hữu Đông';
    const results = [];

    for (let r = bestHeaderIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !Array.isArray(row)) continue;

      // 1. Họ và tên người bệnh
      let tenVal = '';
      if (mapping.ho !== -1 && mapping.ten !== -1 && mapping.ho !== mapping.ten) {
        const ho = String(row[mapping.ho] || '').trim();
        const ten = String(row[mapping.ten] || '').trim();
        tenVal = [ho, ten].filter(Boolean).join(' ');
      } else if (mapping.ten !== -1) {
        tenVal = String(row[mapping.ten] || '').trim();
      }

      if (!tenVal) continue;
      const lowerTen = tenVal.toLowerCase();
      if (lowerTen.includes('tổng cộng') || lowerTen === 'họ và tên' || lowerTen === 'họ tên' || lowerTen === 'họ tên nb') continue;

      // 2. Buồng / Giường
      let phongGiuongVal = '';
      if (mapping.phong_giuong !== -1 && row[mapping.phong_giuong]) {
        phongGiuongVal = this.cleanRoomBedString(row[mapping.phong_giuong]);
      } else {
        const p = mapping.phong !== -1 ? String(row[mapping.phong] || '').trim() : '';
        const g = mapping.giuong !== -1 ? String(row[mapping.giuong] || '').trim() : '';
        if (p && g) {
          const rp = this.cleanRoom(p);
          const bg = this.cleanBed(g);
          phongGiuongVal = bg ? `${rp}-${bg}` : rp;
        } else if (p) {
          phongGiuongVal = this.cleanRoom(p);
        } else if (g) {
          phongGiuongVal = this.cleanBed(g);
        }
      }
      if (!phongGiuongVal) phongGiuongVal = 'D1.01-1';

      // 3. Năm sinh / Tuổi
      let namSinhTuoiVal = '';
      if (mapping.nam_sinh_tuoi !== -1 && row[mapping.nam_sinh_tuoi]) {
        namSinhTuoiVal = String(row[mapping.nam_sinh_tuoi]).trim();
      } else {
        const nsRaw = (mapping.ngay_sinh !== -1 && row[mapping.ngay_sinh])
          ? row[mapping.ngay_sinh]
          : (mapping.nam_sinh !== -1 ? row[mapping.nam_sinh] : '');
        const t = mapping.tuoi !== -1 ? String(row[mapping.tuoi] || '').trim() : '';
        const nam = this.extractYearFromCell(nsRaw);
        const curYear = new Date().getFullYear();

        if (nam && t) {
          namSinhTuoiVal = `${nam} (${t})`;
        } else if (nam && !t) {
          const calcAge = curYear - parseInt(nam);
          namSinhTuoiVal = `${nam} (${calcAge})`;
        } else if (t) {
          namSinhTuoiVal = /tu[ổo]i/i.test(t) ? `(${t})` : `(${t} tuổi)`;
        }
      }

      // 4. Chẩn đoán (không lấy cột Mã NB làm chẩn đoán)
      let cdVal = mapping.chan_doan !== -1 ? String(row[mapping.chan_doan] || '').trim() : '';
      if (!cdVal && mapping.huong_dieu_tri !== -1 && row[mapping.huong_dieu_tri]) {
        cdVal = String(row[mapping.huong_dieu_tri]).trim();
      }

      // 5. Cận lâm sàng (CLS)
      let clsHcVal = mapping.cls_hien_co !== -1 ? String(row[mapping.cls_hien_co] || '').trim() : '';
      let clsClVal = mapping.cls_can_lam !== -1 ? String(row[mapping.cls_can_lam] || '').trim() : '';
      let clsVal = mapping.cls !== -1 ? String(row[mapping.cls] || '').trim() : '';
      if (!clsHcVal && clsVal) {
        if (clsVal.includes('[Hiện có]:') || clsVal.includes('[Cần làm]:')) {
          const hcMatch = clsVal.match(/\[Hiện có\]:\s*([\s\S]*?)(?=\n\[Cần làm\]:|$)/i);
          const clMatch = clsVal.match(/\[Cần làm\]:\s*([\s\S]*?)$/i);
          clsHcVal = hcMatch ? hcMatch[1].trim() : '';
          if (clMatch) clsClVal = clMatch[1].trim();
        } else {
          clsHcVal = clsVal;
        }
      }

      // 6. Y lệnh & Thêm thuốc
      let ylVal = mapping.y_lenh !== -1 ? String(row[mapping.y_lenh] || '').trim() : '';
      let themThuocVal = mapping.them_thuoc !== -1 ? String(row[mapping.them_thuoc] || '').trim() : '';
      if (ylVal && ylVal.includes('[Thêm thuốc]:')) {
        const parts = ylVal.split(/\[Thêm thuốc\]:/i);
        ylVal = parts[0].trim();
        if (!themThuocVal && parts[1]) themThuocVal = parts[1].trim();
      }

      // Không để tên Bác sĩ bị nạp nhầm vào Y lệnh
      if (ylVal) {
        const ylLower = ylVal.toLowerCase();
        if (ylLower.startsWith('bs.') || ylLower.startsWith('bs ') || ylLower === 'bác sĩ điều trị' || ylLower === 'bs điều trị') {
          ylVal = '';
        }
      }

      // 7. Bác sĩ điều trị
      let docVal = (mapping.bac_si !== -1 && row[mapping.bac_si]) ? String(row[mapping.bac_si]).trim() : myDoc;
      if (!docVal) docVal = myDoc;
      // Chuẩn hóa tên bác sĩ nếu có tiền tố tài khoản HIS (VD: "baoht - Hồ Thế Bảo" -> "BS. Hồ Thế Bảo")
      docVal = docVal.replace(/^[a-z0-9_]+\s*[-–—:]\s*/i, '').trim();
      if (docVal && !/^(?:bs\.?\b|bác\s*sĩ|ths\.?\s*bs|ts\.?\s*bs|ck[12]\b|p\.?gs)/i.test(docVal)) {
        docVal = `BS. ${docVal}`;
      }

      // 8. Trạng thái bàn giao (Nhận diện đủ 7 trạng thái, khớp với text export)
      let hoStatus = CONFIG.HANDOVER_STATUS.NONE;
      if (mapping.trang_thai_bg !== -1 && row[mapping.trang_thai_bg]) {
        const stStr = String(row[mapping.trang_thai_bg]).toLowerCase().trim();
        if (stStr.includes('nguy kịch') || stStr.includes('báo động đỏ') || stStr.includes('critical') || stStr.includes('nặng')) {
          hoStatus = CONFIG.HANDOVER_STATUS.CRITICAL;
        } else if (stStr.includes('bàn giao') || stStr.includes('theo dõi') || stStr.includes('pending') || stStr.includes('tồn đọng')) {
          hoStatus = CONFIG.HANDOVER_STATUS.PENDING;
        } else if (stStr.includes('lưu ý') || stStr.includes('ghi chú') || stStr.includes('note') || stStr.includes('chú ý')) {
          hoStatus = CONFIG.HANDOVER_STATUS.NOTE;
        } else if (stStr.includes('cls') || stStr.includes('xét nghiệm') || stStr.includes('chờ kết quả') || stStr.includes('waiting_cls')) {
          hoStatus = CONFIG.HANDOVER_STATUS.WAITING_CLS;
        } else if (stStr.includes('đã xong') || stStr.includes('đã xử trí') || stStr.includes('resolved') || stStr.includes('ổn')) {
          hoStatus = CONFIG.HANDOVER_STATUS.RESOLVED;
        } else if (stStr.includes('xuất viện') || stStr.includes('ra viện') || stStr.includes('discharged')) {
          hoStatus = CONFIG.HANDOVER_STATUS.DISCHARGED;
        }
      }
      const hoIssues = mapping.van_de_td !== -1 ? String(row[mapping.van_de_td] || '').trim() : '';
      const hoActions = mapping.xu_tri_tiep !== -1 ? String(row[mapping.xu_tri_tiep] || '').trim() : '';

      if (CONFIG.expandMedicalText) {
        cdVal = CONFIG.expandMedicalText(cdVal);
      }

      let combinedCls = '';
      if (clsHcVal && clsClVal) combinedCls = `[Hiện có]: ${clsHcVal}\n[Cần làm]: ${clsClVal}`;
      else if (clsClVal) combinedCls = `[Cần làm]: ${clsClVal}`;
      else combinedCls = clsHcVal;

      let trieuChungVal = mapping.trieu_chung !== -1 ? String(row[mapping.trieu_chung] || '').trim() : '';
      let khamLsVal = mapping.kham_lam_sang !== -1 ? String(row[mapping.kham_lam_sang] || '').trim() : '';

      // 9. Ngày nhập viện, Ngày khởi phát SXH Dengue & Kháng sinh
      const ngayNhapVienVal = mapping.ngay_nhap_vien !== -1
        ? this.parseClinicalDateToIso(row[mapping.ngay_nhap_vien])
        : '';
      let dengueOnsetVal = '';
      let dengueSessionVal = '';
      if (mapping.dengue_onset_date !== -1 && row[mapping.dengue_onset_date]) {
        const rawDengue = String(row[mapping.dengue_onset_date]).trim();
        dengueOnsetVal = this.parseClinicalDateToIso(rawDengue);
        if (!dengueOnsetVal) {
          const dayMatch = rawDengue.match(/(?:^|\b)(?:n|ng[àa]y)\s*(\d{1,2})\b/i);
          if (dayMatch) {
            const parsedDay = parseInt(dayMatch[1], 10);
            if (parsedDay >= 1 && parsedDay <= 60) {
              dengueOnsetVal = this.shiftIsoDate(this.getTodayIso(), -(parsedDay - 1));
            }
          }
        }
        const lowD = rawDengue.toLowerCase();
        if (lowD.includes('sáng')) dengueSessionVal = 'sang';
        else if (lowD.includes('trưa')) dengueSessionVal = 'trua';
        else if (lowD.includes('chiều')) dengueSessionVal = 'chieu';
        else if (lowD.includes('tối')) dengueSessionVal = 'toi';
      }
      const antibioticCoursesVal = [];
      if (mapping.antibiotic_courses !== -1 && row[mapping.antibiotic_courses]) {
        const rawAbxStr = String(row[mapping.antibiotic_courses]).trim();
        rawAbxStr.split(/[;\n]+/).forEach((part, aIdx) => {
          const seg = part.trim();
          if (!seg) return;
          const dateIso = this.parseClinicalDateToIso(seg);
          if (!dateIso) return;
          const colonIdx = seg.indexOf(':');
          let abxName = colonIdx > 0 ? seg.slice(0, colonIdx).trim() : '';
          if (abxName.toUpperCase() === 'KS') abxName = '';
          antibioticCoursesVal.push({
            id: `abx_imp_${r}_${aIdx}`,
            name: abxName,
            start_date: dateIso
          });
        });
      }

      const parsedItem = {
        id: (CONFIG.generateUUID ? CONFIG.generateUUID() : crypto.randomUUID()),
        phong_giuong: phongGiuongVal,
        ten: tenVal,
        nam_sinh_tuoi: namSinhTuoiVal,
        ngay_nhap_vien: ngayNhapVienVal,
        dengue_onset_date: dengueOnsetVal,
        dengue_onset_session: dengueSessionVal,
        antibiotic_courses: antibioticCoursesVal,
        trieu_chung: trieuChungVal,
        kham_lam_sang: khamLsVal,
        chan_doan: cdVal,
        cls: combinedCls,
        cls_hien_co: clsHcVal,
        cls_can_lam: clsClVal,
        y_lenh: ylVal,
        them_thuoc: themThuocVal,
        doctor_name: docVal,
        handover_by: docVal,
        handover_status: hoStatus,
        is_discharged: hoStatus === CONFIG.HANDOVER_STATUS.DISCHARGED,
        handover_issues: hoIssues,
        handover_actions: hoActions,
        sort_order: r,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      this.normalizeClinicalDatesOnPatient(parsedItem);
      results.push(parsedItem);
    }

    return results;
  }

  // ==============================================================================
  // LỌC DANH SÁCH BỆNH NHÂN (HỖ TRỢ MOBILE FILTER CHIPS & TÌM KIẾM)
  // ==============================================================================
  getFilteredPatients() {
    let list = this.patientList;

    // Lọc theo Mobile Filter Chip nếu có
    if (this.activeMobileFilter && this.activeMobileFilter !== 'all') {
      if (this.activeMobileFilter === 'none') {
        list = list.filter(p => !p.handover_status || p.handover_status === CONFIG.HANDOVER_STATUS.NONE);
      } else if (this.activeMobileFilter === 'critical') {
        list = list.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL);
      } else if (this.activeMobileFilter === 'pending') {
        list = list.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.PENDING);
      } else if (this.activeMobileFilter === 'waiting_cls') {
        list = list.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.WAITING_CLS);
      } else if (this.activeMobileFilter === 'note') {
        list = list.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.NOTE);
      } else if (this.activeMobileFilter === 'discharged') {
        list = list.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED);
      } else if (this.activeMobileFilter === 'duplicate') {
        const dupIds = this.getDuplicatePatientIds();
        list = list.filter(p => dupIds.has(p.id));
      } else if (this.activeMobileFilter.startsWith('room:')) {
        const targetRoom = this.activeMobileFilter.replace('room:', '');
        list = list.filter(p => this.extractRoomCode(p.phong_giuong) === targetRoom);
      }
    }

    const q = this.currentFilterQuery.toLowerCase().trim();
    if (!q) return list;

    const toSearchText = (val) => this.stripHtmlPreserveNumbers(val || '').toLowerCase();

    return list.filter(p => {
      return (p.phong_giuong || '').toLowerCase().includes(q) ||
             (p.ten || '').toLowerCase().includes(q) ||
             (p.doctor_name || '').toLowerCase().includes(q) ||
             toSearchText(p.trieu_chung).includes(q) ||
             toSearchText(p.kham_lam_sang).includes(q) ||
             toSearchText(p.chan_doan).includes(q) ||
             toSearchText(p.cls_hien_co).includes(q) ||
             toSearchText(p.cls_can_lam).includes(q) ||
             toSearchText(p.cls).includes(q) ||
             toSearchText(p.y_lenh).includes(q) ||
             toSearchText(p.them_thuoc).includes(q) ||
             (p.handover_issues || '').toLowerCase().includes(q) ||
             (p.handover_actions || '').toLowerCase().includes(q);
    });
  }

  // ==============================================================================
  // RENDER GIAO DIỆN CHÍNH
  // ==============================================================================
  render() {
    const filtered = this.getFilteredPatients();

    // Cập nhật bộ đếm desktop
    const totalEl = document.getElementById('patientCount');
    if (totalEl) {
      totalEl.innerText = filtered.length;
    }

    // Cập nhật dải chỉ số KPI lâm sàng (Đếm trực tiếp chính xác từng trạng thái)
    const totalCount = this.patientList.length;
    const criticalCount = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL).length;
    const pendingCount = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.PENDING).length;
    const stableCount = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.NONE || !p.handover_status).length;

    const deskTot = document.getElementById('desktopStatTotal');
    if (deskTot) deskTot.innerText = totalCount;
    const deskCrit = document.getElementById('desktopStatCritical');
    if (deskCrit) deskCrit.innerText = criticalCount;
    const deskPend = document.getElementById('desktopStatPending');
    if (deskPend) deskPend.innerText = pendingCount;
    const deskStab = document.getElementById('desktopStatStable');
    if (deskStab) deskStab.innerText = stableCount;

    // Cập nhật badge số ca cần bàn giao trên nút Toolbar
    const handoverTotal = criticalCount + pendingCount;
    const toolbarHoBadge = document.getElementById('toolbarHandoverBadge');
    if (toolbarHoBadge) {
      if (handoverTotal > 0) {
        toolbarHoBadge.innerText = handoverTotal;
        toolbarHoBadge.style.display = 'inline-flex';
      } else {
        toolbarHoBadge.innerText = '0';
        toolbarHoBadge.style.display = 'none';
      }
    }

    // Đánh dấu KPI pill đang kích hoạt
    document.querySelectorAll('.kpi-pill').forEach(pill => pill.classList.remove('active'));
    if (this.activeMobileFilter === 'all') {
      document.querySelector('.kpi-pill-total')?.classList.add('active');
    } else if (this.activeMobileFilter === 'critical') {
      document.querySelector('.kpi-pill-critical')?.classList.add('active');
    } else if (this.activeMobileFilter === 'pending') {
      document.querySelector('.kpi-pill-pending')?.classList.add('active');
    } else if (this.activeMobileFilter === 'none') {
      document.querySelector('.kpi-pill-stable')?.classList.add('active');
    }

    // Cập nhật Header Pill Badge
    if (window.authController && window.authController.updateHeaderPill) {
      window.authController.updateHeaderPill(filtered.length, this.patientList.length);
    }

    // Cập nhật badge lọc trùng trên thanh công cụ
    this.updateDuplicateBadge();

    // Cập nhật thanh tóm tắt Mobile (Mobile Clinical Header)
    this.updateMobileSummaryBar();

    // Cập nhật Mobile Filter Chips
    this.renderMobileFilterChips();

    // Ghi nhận ngày dương lịch vừa render để tự động nhảy ngày qua 0h
    this._lastRenderedIsoDate = this.getTodayIso();

    // Render Bảng Desktop
    this.renderDesktopTable(filtered);

    // Render Thẻ Mobile
    this.renderMobileCards(filtered);

    // Kiểm tra empty state
    const emptyMsg = document.getElementById('emptyMessage');
    if (emptyMsg) {
      emptyMsg.style.display = 'none';
    }
  }

  // CẬP NHẬT THANH TÓM TẮT TRÊN MOBILE CLINICAL HEADER
  updateMobileSummaryBar() {
    const totalEl = document.getElementById('mobileSummaryTotal');
    const critEl = document.getElementById('mobileSummaryCritical');
    const pendEl = document.getElementById('mobileSummaryPending');
    const dateEl = document.getElementById('mobileSummaryDate');

    const total = this.patientList.length;
    const critical = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL).length;
    const pending = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.PENDING).length;

    if (totalEl) totalEl.innerText = total;
    if (critEl) critEl.innerText = critical;
    if (pendEl) pendEl.innerText = pending;

    if (dateEl) {
      dateEl.innerText = this.formatReportDateDisplay('dm');
    }
  }

  // RENDER DẢI FILTER CHIP TRÊN MOBILE, TABLET & LAPTOP
  renderMobileFilterChips() {
    const mobileContainer = document.getElementById('mobileFilterChips');
    const desktopContainer = document.getElementById('desktopFilterChips');
    if (!mobileContainer && !desktopContainer) return;

    const total = this.patientList.length;
    const critical = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL).length;
    const pending = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.PENDING).length;
    const waitingCls = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.WAITING_CLS).length;
    const noteCount = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.NOTE).length;
    const discharged = this.patientList.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED).length;

    // Lấy danh sách các buồng hiện có
    const rooms = {};
    this.patientList.forEach(p => {
      const r = this.extractRoomCode(p.phong_giuong);
      if (r && r !== 'Chưa xếp phòng') {
        rooms[r] = (rooms[r] || 0) + 1;
      }
    });
    const sortedRooms = Object.keys(rooms).sort();

    const generateChipsHtml = (btnClass) => {
      let html = `
        <button type="button" class="${btnClass} ${this.activeMobileFilter === 'all' ? 'active' : ''}" onclick="window.patientController.setMobileFilter('all')">
          <span>Tất cả</span>
          <span class="chip-count">${total}</span>
        </button>
      `;

      if (critical > 0) {
        html += `
          <button type="button" class="${btnClass} chip-critical ${this.activeMobileFilter === 'critical' ? 'active' : ''}" onclick="window.patientController.setMobileFilter('critical')">
            <span class="chip-status-dot dot-critical" aria-hidden="true"></span>
            <span>Báo động đỏ</span>
            <span class="chip-count">${critical}</span>
          </button>
        `;
      }

      if (pending > 0) {
        html += `
          <button type="button" class="${btnClass} chip-pending ${this.activeMobileFilter === 'pending' ? 'active' : ''}" onclick="window.patientController.setMobileFilter('pending')">
            <span class="chip-status-dot dot-pending" aria-hidden="true"></span>
            <span>Cần bàn giao</span>
            <span class="chip-count">${pending}</span>
          </button>
        `;
      }

      if (waitingCls > 0) {
        html += `
          <button type="button" class="${btnClass} chip-waiting-cls ${this.activeMobileFilter === 'waiting_cls' ? 'active' : ''}" onclick="window.patientController.setMobileFilter('waiting_cls')">
            <span class="chip-status-dot dot-waiting" aria-hidden="true"></span>
            <span>Chờ thực hiện</span>
            <span class="chip-count">${waitingCls}</span>
          </button>
        `;
      }

      if (noteCount > 0) {
        html += `
          <button type="button" class="${btnClass} chip-note ${this.activeMobileFilter === 'note' ? 'active' : ''}" onclick="window.patientController.setMobileFilter('note')">
            <span class="chip-status-dot dot-note" aria-hidden="true"></span>
            <span>Lưu ý</span>
            <span class="chip-count">${noteCount}</span>
          </button>
        `;
      }

      if (discharged > 0) {
        html += `
          <button type="button" class="${btnClass} chip-discharged ${this.activeMobileFilter === 'discharged' ? 'active' : ''}" onclick="window.patientController.setMobileFilter('discharged')">
            <span class="chip-status-dot dot-discharged" aria-hidden="true"></span>
            <span>Xuất viện</span>
            <span class="chip-count">${discharged}</span>
          </button>
        `;
      }

      if (sortedRooms.length > 0) {
        html += `<span class="filter-chip-sep" aria-hidden="true"></span>`;
      }

      sortedRooms.forEach(room => {
        const chipKey = `room:${room}`;
        const theme = this.getRoomTheme(room);
        const isActive = this.activeMobileFilter === chipKey;
        const roomPatients = this.patientList.filter(p => this.extractRoomCode(p.phong_giuong) === room);
        const hasCrit = roomPatients.some(p => p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL);
        const hasPend = roomPatients.some(p => p.handover_status === CONFIG.HANDOVER_STATUS.PENDING);

        let alertBadge = '';
        if (hasCrit) {
          alertBadge = `<span class="room-alert-dot dot-critical" title="Buồng có ca Báo động đỏ"></span>`;
        } else if (hasPend) {
          alertBadge = `<span class="room-alert-dot dot-pending" title="Buồng có ca Cần bàn giao"></span>`;
        }

        const activeStyle = isActive
          ? `background: ${theme.accent}; color: #ffffff; border-color: ${theme.accent}; box-shadow: 0 2px 6px ${theme.accent}66; font-weight: 700;`
          : `border-left: 3px solid ${theme.accent};`;

        html += `
          <button type="button" class="${btnClass} ${isActive ? 'active' : ''}" style="${activeStyle}" data-filter="${this.escape(chipKey)}" onclick="window.patientController.setMobileFilter(this.dataset.filter)">
            <span class="room-ruler-dot" style="background-color: ${isActive ? '#ffffff' : theme.accent};"></span>
            <span>${this.escape(room)}</span>
            <span class="room-ruler-count">${rooms[room]}</span>
            ${alertBadge}
          </button>
        `;
      });

      // Chip lọc người bệnh trùng lặp (nếu có ca trùng)
      const dupCount = this.getDuplicatePatientIds().size;
      if (dupCount > 0) {
        html += `
          <button type="button" class="${btnClass} chip-duplicate ${this.activeMobileFilter === 'duplicate' ? 'active' : ''}" onclick="window.patientController.setMobileFilter('duplicate')" title="Lọc xem các người bệnh trùng Họ tên & Năm sinh">
            <span class="chip-status-dot dot-critical" aria-hidden="true"></span>
            <span>Trùng lặp</span>
            <span class="chip-count">${dupCount}</span>
          </button>
        `;
      }
      return html;
    };

    if (mobileContainer) {
      mobileContainer.innerHTML = generateChipsHtml('mobile-filter-chip');
    }
    if (desktopContainer) {
      desktopContainer.innerHTML = generateChipsHtml('clinical-filter-chip');
    }
  }

  setMobileFilter(filterKey) {
    this.activeMobileFilter = filterKey;
    this.render();
  }

  // TÌM KIẾM TRÊN MOBILE
  handleMobileSearch(query) {
    this.currentFilterQuery = query || '';
    const clearBtn = document.getElementById('btnMobileClearSearch');
    if (clearBtn) {
      clearBtn.style.display = query ? 'flex' : 'none';
    }
    // Đồng bộ ô search desktop nếu có
    const deskSearch = document.getElementById('searchInput');
    if (deskSearch && deskSearch.value !== query) {
      deskSearch.value = query;
    }
    this.render();
  }

  clearMobileSearch() {
    const input = document.getElementById('mobileSearchInput');
    if (input) input.value = '';
    this.handleMobileSearch('');
  }

  // CHUYỂN ĐỔI CHẾ ĐỘ XEM TRÊN MOBILE / TABLET / LAPTOP
  toggleMobileViewMode() {
    if (window.medWardApp && window.medWardApp.toggleViewMode) {
      window.medWardApp.toggleViewMode();
    }
  }

  applyMobileViewMode() {
    // Được đồng bộ tự động qua MedWardApp.setupResponsiveAndViews()
  }

  scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  renderDesktopTable(filtered) {
    const tbody = document.getElementById('patientTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (filtered.length === 0) {
      if (this.patientList.length === 0) {
        const { doctor } = this.getEffectiveDoctor();
        tbody.innerHTML = `
          <tr class="empty-table-row">
            <td colspan="7" class="empty-table-cell">
              <div class="empty-workspace-banner">
                <div class="empty-banner-icon empty-banner-svg" aria-hidden="true">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect><line x1="12" y1="11" x2="12" y2="17"></line><line x1="9" y1="14" x2="15" y2="14"></line></svg>
                </div>
                <div class="empty-banner-title">
                  Không gian điều trị: ${this.escape(doctor.full_name)}
                </div>
                <div class="empty-banner-desc">
                  Chưa có người bệnh nào trong ca trực hôm nay. Dữ liệu được cách ly độc lập theo tài khoản (<strong>100MB / ID</strong>).
                </div>
                <div class="empty-banner-actions-inline">
                  <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('excelFileInput').click()">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="12" y1="18" x2="12" y2="12"></line><polyline points="9 15 12 12 15 15"></polyline></svg>
                    <span>Nạp từ Excel (.xlsx)</span>
                  </button>
                  <button type="button" class="btn btn-primary btn-sm" onclick="window.patientController.openAddPatientModal()" style="font-weight: 700;">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                    <span>Tiếp nhận người bệnh đầu tiên (Ctrl+N)</span>
                  </button>
                </div>
              </div>
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = `
        <tr class="empty-table-row">
          <td colspan="7" class="empty-table-cell">
            <div class="empty-filter-banner">
              <div class="empty-banner-icon empty-banner-svg" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
              </div>
              <div class="empty-banner-title">Không tìm thấy người bệnh phù hợp bộ lọc</div>
              <div class="empty-banner-desc">Thử chọn <strong>Tất cả</strong>, xóa từ khóa tìm kiếm hoặc bấm <strong>+ Thêm NB (Ctrl+N)</strong>.</div>
            </div>
          </td>
        </tr>
      `;
      return;
    }

    let lastRoomCode = null;
    const roomStats = {};
    const hasSearchQuery = Boolean(this.currentFilterQuery && this.currentFilterQuery.length > 0);
    if (this.isGroupedByRoom) {
      filtered.forEach(item => {
        const rCode = this.extractRoomCode(item.phong_giuong);
        if (!roomStats[rCode]) {
          roomStats[rCode] = { count: 0, critical: 0, pending: 0, waitingCls: 0 };
        }
        roomStats[rCode].count += 1;
        if (item.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL) roomStats[rCode].critical += 1;
        else if (item.handover_status === CONFIG.HANDOVER_STATUS.PENDING) roomStats[rCode].pending += 1;
        else if (item.handover_status === CONFIG.HANDOVER_STATUS.WAITING_CLS) roomStats[rCode].waitingCls += 1;
      });
    }

    filtered.forEach((p, idx) => {
      this.normalizePatientClsAndOrders(p);
      const roomCode = this.extractRoomCode(p.phong_giuong);
      const roomTheme = this.getRoomTheme(roomCode);
      const isDengue = this.isDenguePatient(p);
      const delta = isDengue ? this.calculateDengueDelta(this.getPatientDengueTrends(p)) : null;
      const isRoomCollapsed = Boolean(this.isGroupedByRoom && !hasSearchQuery && this.collapsedRooms && this.collapsedRooms.has(roomCode));

      // Nhóm buồng thông minh (hiển thị tóm tắt ca nặng & cho phép thu gọn/mở rộng)
      if (this.isGroupedByRoom && !hasSearchQuery) {
        if (roomCode !== lastRoomCode) {
          lastRoomCode = roomCode;
          const st = roomStats[roomCode] || { count: 1, critical: 0, pending: 0, waitingCls: 0 };
          const groupTr = document.createElement('tr');
          groupTr.className = `room-group-row${isRoomCollapsed ? ' is-collapsed' : ''}`;
          groupTr.dataset.room = roomCode;
          groupTr.setAttribute('role', 'button');
          groupTr.setAttribute('aria-expanded', isRoomCollapsed ? 'false' : 'true');
          groupTr.title = 'Bấm để thu gọn hoặc mở rộng buồng này';
          groupTr.style.borderLeft = `4px solid ${roomTheme.accent}`;
          groupTr.addEventListener('click', () => this.toggleRoomCollapse(roomCode));

          const alertChips = [
            st.critical > 0 ? `<span class="room-stat-pill stat-critical"><span class="room-stat-dot"></span>${st.critical} Báo động đỏ</span>` : '',
            st.pending > 0 ? `<span class="room-stat-pill stat-pending"><span class="room-stat-dot"></span>${st.pending} Bàn giao</span>` : '',
            st.waitingCls > 0 ? `<span class="room-stat-pill stat-waiting"><span class="room-stat-dot"></span>${st.waitingCls} Chờ CLS</span>` : ''
          ].filter(Boolean).join('');

          groupTr.innerHTML = `
            <td colspan="7">
              <div class="room-group-bar">
                <div class="room-group-left">
                  <span class="room-group-chevron no-print" aria-hidden="true">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
                  </span>
                  <span class="room-group-color-pill" style="background: ${roomTheme.accent}; color: #ffffff;">BUỒNG ${this.escape(roomCode)}</span>
                  <span class="room-badge-count">${st.count} NB</span>
                </div>
                ${alertChips ? `<div class="room-group-stats no-print">${alertChips}</div>` : ''}
              </div>
            </td>
          `;
          tbody.appendChild(groupTr);
        }
      }

      const statusCfg = CONFIG.STATUS_CONFIG[p.handover_status] || CONFIG.STATUS_CONFIG.none;
      const isCritical = p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL;
      const isPending = p.handover_status === CONFIG.HANDOVER_STATUS.PENDING;

      const tr = document.createElement('tr');
      tr.className = `patient-row ${isCritical ? 'row-critical' : (isPending ? 'row-pending' : '')}${isRoomCollapsed ? ' is-room-collapsed' : ''}`;
      tr.dataset.id = p.id;
      tr.dataset.room = roomCode;
      tr.title = 'Nhấn vào Tên/Hành chính để xem chi tiết / Chuột phải để mở Menu';

      // Chỉ mở Modal Chi tiết khi nhấp vào Cột Hành chính (Tên, Buồng-Giường, Tuổi) hoặc Cột STT
      // TUYỆT ĐỐI KHÔNG mở modal khi nhấp vào các ô nhập liệu lâm sàng (LS, CLS, CĐ, Y lệnh, Triệu chứng, Trạng thái) hoặc các nút
      tr.addEventListener('click', (e) => {
        if (
          e.target.closest('.col-s') || 
          e.target.closest('.col-o') || 
          e.target.closest('.col-a') || 
          e.target.closest('.col-p') || 
          e.target.closest('.col-handover') || 
          e.target.closest('.med-cell-editor') || 
          e.target.closest('button') || 
          e.target.closest('.icon-status-btn')
        ) {
          return;
        }
        const adminCell = e.target.closest('.col-admin') || e.target.closest('.col-stt');
        if (adminCell) {
          window.patientController.openPatientDetailModal(p.id);
        }
      });

      // Bắt sự kiện Right-Click mở Context Menu thao tác
      tr.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        window.patientController.showRowContextMenu(e, p.id);
      });

      tr.innerHTML = `
        <td class="col-stt">${idx + 1}</td>
        
        <!-- CỘT 2: HÀNH CHÍNH (P/G, HỌ TÊN, NS, NGÀY NHẬP VIỆN) -->
        <td class="col-admin" style="border-left: 3.5px solid ${roomTheme.accent};">
          <div class="med-admin-cell">
            <span class="med-admin-room" style="--room-bg: ${roomTheme.bg}; --room-text: ${roomTheme.text}; --room-border: ${roomTheme.border}; --room-dark-bg: ${roomTheme.darkBg || 'rgba(12, 74, 110, 0.35)'}; --room-dark-text: ${roomTheme.darkText || '#7dd3fc'}; --room-dark-border: ${roomTheme.darkBorder || roomTheme.accent}; background: var(--room-bg); color: var(--room-text); border-color: var(--room-border);" title="Buồng - Giường">${this.escape(p.phong_giuong || 'Chưa xếp')}</span>
            <span class="med-admin-name" title="Họ và tên người bệnh">${this.escape(p.ten || '')}</span>
            <span class="med-admin-age" title="Năm sinh / Tuổi">${this.escape(p.nam_sinh_tuoi || '')}</span>
            ${this.renderAdminAdmissionHtml(p)}
            ${this.renderAdminWeightHtml(p)}
          </div>
        </td>

        <!-- CỘT 3: (S) TRIỆU CHỨNG CƠ NĂNG -->
        <td class="col-s">
          <div class="med-s-cell">
            <div class="med-tier-header med-cell-tools-header no-print">
              <div class="med-cell-tools no-print">
                ${this.renderBulletMicroBtn(p.id, 'trieu_chung', '.col-s')}
                <button type="button" class="btn-micro-tool btn-micro-hl" title="Highlight đoạn bôi đen (Alt+H)" aria-label="Highlight" onmousedown="event.preventDefault()" onclick="event.stopPropagation(); window.patientController.openCellHighlightPicker(this, '${p.id}', 'trieu_chung')">${this.renderMicroSvg('highlight')}</button>
                <button type="button" class="btn-micro-tool" title="Chép Triệu chứng sang Bệnh án" aria-label="Chép Triệu chứng" onclick="event.stopPropagation(); window.patientController.copyClinicalField('${p.id}', 'trieu_chung')">${this.renderMicroSvg('copy')}</button>
              </div>
            </div>
            <div class="med-cell-editor col-editable s-editor" contenteditable="true"
                 data-patient-id="${p.id}" data-field="trieu_chung"
                 data-placeholder="Triệu chứng cơ năng, bệnh sử..."
                 oninput="window.patientController.handleCellInput('${p.id}', 'trieu_chung', window.patientController.getClinicalCellContent(this), this)"
                 onkeydown="window.patientController.handleClinicalKeyDown(event, '${p.id}', 'trieu_chung', this)"
                 onblur="window.patientController.handleCellBlur('${p.id}', 'trieu_chung', window.patientController.getClinicalCellContent(this), this)">${this.formatClinicalDisplay(p.trieu_chung || '')}</div>
          </div>
        </td>

        <!-- CỘT 4: (O) THỰC THỂ & CẬN LÂM SÀNG (CHIA 2 CỘT LS/CLS TRÊN + 1 DÒNG CLS CẦN LÀM DƯỚI) -->
        <td class="col-o col-cls-dual">
          <div class="med-o-cell">
            <div class="med-o-top-row">
              <div class="med-o-pane med-o-ls" onclick="this.querySelector('.med-cell-editor')?.focus()">
                <div class="med-tier-header">
                  <div class="med-tier-header-left">
                    <span class="med-micro-badge badge-ls">LS</span>
                    <button type="button" class="btn-ls-vitals-pill no-print"
                      title="Ghi nhận sinh hiệu (Mạch, HA, NT, T°, SpO₂, Tri giác) &amp; tự động tính NEWS2, qSOFA, SIRS, SOFA, MAP, SI"
                      onclick="event.stopPropagation(); window.patientController.openVitalsPopover(this, '${p.id}')">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>
                      <span>Sinh hiệu</span>
                    </button>
                  </div>
                  <div class="med-cell-tools no-print">
                    ${this.renderBulletMicroBtn(p.id, 'kham_lam_sang', '.med-o-pane')}
                    <button type="button" class="btn-micro-tool btn-micro-hl" title="Highlight đoạn bôi đen (Alt+H)" aria-label="Highlight" onmousedown="event.preventDefault()" onclick="event.stopPropagation(); window.patientController.openCellHighlightPicker(this, '${p.id}', 'kham_lam_sang')">${this.renderMicroSvg('highlight')}</button>
                    <button type="button" class="btn-micro-tool" title="Chép Khám LS sang Bệnh án" aria-label="Chép Khám lâm sàng" onclick="event.stopPropagation(); window.patientController.copyClinicalField('${p.id}', 'kham_lam_sang')">${this.renderMicroSvg('copy')}</button>
                  </div>
                </div>
                <div class="med-cell-editor col-editable" contenteditable="true"
                     data-patient-id="${p.id}" data-field="kham_lam_sang"
                     data-placeholder="Khám LS, sinh hiệu..."
                     oninput="window.patientController.handleCellInput('${p.id}', 'kham_lam_sang', window.patientController.getClinicalCellContent(this), this)"
                     onkeydown="window.patientController.handleClinicalKeyDown(event, '${p.id}', 'kham_lam_sang', this)"
                     onblur="window.patientController.handleCellBlur('${p.id}', 'kham_lam_sang', window.patientController.getClinicalCellContent(this), this)">${this.formatClinicalDisplay(p.kham_lam_sang || '')}</div>
                <div class="med-vitals-strip-slot">${this.renderVitalsStripHtml(p, 'table')}</div>
              </div>
              <div class="med-o-pane med-o-cls" onclick="this.querySelector('.med-cell-editor')?.focus()">
                <div class="med-tier-header">
                  <span class="med-micro-badge badge-cls">CLS</span>
                  <div class="med-cell-tools no-print">
                    <button type="button" class="btn-micro-tool" title="Tự tách nhóm CLS (Máu / HAH / Đặc biệt) hoặc chèn dòng ------" aria-label="Tách nhóm CLS bằng dòng kẻ" onclick="event.stopPropagation(); window.patientController.autoSeparateClsInCell(this.closest('.med-o-pane').querySelector('.med-cell-editor'), '${p.id}')">${this.renderMicroSvg('divider')}</button>
                    ${this.renderBulletMicroBtn(p.id, 'cls_hien_co', '.med-o-pane')}
                    <button type="button" class="btn-micro-tool btn-micro-hl" title="Highlight đoạn bôi đen (Alt+H)" aria-label="Highlight" onmousedown="event.preventDefault()" onclick="event.stopPropagation(); window.patientController.openCellHighlightPicker(this, '${p.id}', 'cls_hien_co')">${this.renderMicroSvg('highlight')}</button>
                    <button type="button" class="btn-micro-tool" title="Chép CLS Hiện có" aria-label="Chép CLS hiện có" onclick="event.stopPropagation(); window.patientController.copyClinicalField('${p.id}', 'cls_hien_co')">${this.renderMicroSvg('copy')}</button>
                  </div>
                </div>
                <div class="med-cell-editor col-editable" contenteditable="true"
                     data-patient-id="${p.id}" data-field="cls_hien_co"
                     data-placeholder="Kết quả CLS..."
                     oninput="window.patientController.handleCellInput('${p.id}', 'cls_hien_co', window.patientController.getClinicalCellContent(this), this)"
                     onkeydown="window.patientController.handleClinicalKeyDown(event, '${p.id}', 'cls_hien_co', this)"
                     onblur="window.patientController.handleCellBlur('${p.id}', 'cls_hien_co', window.patientController.getClinicalCellContent(this), this)">${this.formatClsDisplay(p.cls_hien_co || '')}</div>
              </div>
            </div>
            <div class="med-o-bottom-row ${p.cls_can_lam ? 'has-content' : 'is-empty-tier'}" onclick="this.querySelector('.med-cell-editor')?.focus()">
              <div class="med-tier-header">
                <span class="med-micro-badge badge-pending ${p.cls_can_lam ? 'active' : ''}">Cần làm</span>
                <div class="med-cell-tools no-print">
                  ${p.cls_can_lam ? `
                    <button type="button" class="btn-micro-tool btn-micro-transfer" title="Đã có kết quả: Chuyển vào CLS Hiện Có" aria-label="Chuyển sang CLS hiện có" onclick="event.stopPropagation(); window.patientController.transferPendingClsToPresent('${p.id}')">${this.renderMicroSvg('transfer')}</button>
                  ` : ''}
                  ${this.renderBulletMicroBtn(p.id, 'cls_can_lam', '.med-o-bottom-row')}
                  <button type="button" class="btn-micro-tool btn-micro-hl" title="Highlight đoạn bôi đen (Alt+H)" aria-label="Highlight" onmousedown="event.preventDefault()" onclick="event.stopPropagation(); window.patientController.openCellHighlightPicker(this, '${p.id}', 'cls_can_lam')">${this.renderMicroSvg('highlight')}</button>
                  <button type="button" class="btn-micro-tool" title="Chép CLS Cần làm sang Bệnh án" aria-label="Chép CLS cần làm" onclick="event.stopPropagation(); window.patientController.copyClinicalField('${p.id}', 'cls_can_lam')">${this.renderMicroSvg('copy')}</button>
                </div>
              </div>
              <div class="med-cell-editor col-editable ${p.cls_can_lam ? 'text-pending-highlight' : ''}" contenteditable="true"
                   data-patient-id="${p.id}" data-field="cls_can_lam"
                   data-placeholder="+ Chỉ định CLS cần làm..."
                   oninput="window.patientController.handleCellInput('${p.id}', 'cls_can_lam', window.patientController.getClinicalCellContent(this), this)"
                   onkeydown="window.patientController.handleClinicalKeyDown(event, '${p.id}', 'cls_can_lam', this)"
                   onblur="window.patientController.handleCellBlur('${p.id}', 'cls_can_lam', window.patientController.getClinicalCellContent(this), this)">${this.formatClsDisplay(p.cls_can_lam || '')}</div>
            </div>
          </div>
        </td>

        <!-- CỘT 5: (A) CHẨN ĐOÁN & VẤN ĐỀ -->
        <td class="col-a col-cd-wrap">
          <div class="med-cd-cell">
            <div class="med-tier-header med-cd-header no-print">
              <div class="med-cell-tools no-print">
                <button type="button" class="btn-micro-tool btn-micro-dengue" title="Chọn ngày bệnh SXH Dengue (tự nhảy ngày)" aria-label="Ngày bệnh SXH Dengue" onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'dengue')"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"></path></svg></button>
                <button type="button" class="btn-micro-tool btn-micro-diag-help" title="Tra nhanh cú pháp Chẩn đoán ([Chính], [Cấp], [Kèm], TD, NT/NTH, SXHD)" aria-label="Cú pháp Chẩn đoán" onclick="event.stopPropagation(); window.patientController.openDiagnosisSyntaxHelp(this)">?</button>
                <button type="button" class="btn-micro-tool" title="Đánh số 1, 2, 3... (Alt+N)" aria-label="Đánh số thứ tự" onclick="event.stopPropagation(); window.patientController.toggleCellNumbering(this.closest('.med-cd-cell').querySelector('.med-cell-editor'), '${p.id}', 'chan_doan')">${this.renderMicroSvg('number')}</button>
                ${this.renderBulletMicroBtn(p.id, 'chan_doan', '.med-cd-cell')}
                <button type="button" class="btn-micro-tool btn-micro-hl" title="Highlight đoạn bôi đen (Alt+H)" aria-label="Highlight" onmousedown="event.preventDefault()" onclick="event.stopPropagation(); window.patientController.openCellHighlightPicker(this, '${p.id}', 'chan_doan')">${this.renderMicroSvg('highlight')}</button>
                <button type="button" class="btn-micro-tool" title="Chép Chẩn đoán sang Bệnh án" aria-label="Chép Chẩn đoán" onclick="event.stopPropagation(); window.patientController.copyClinicalField('${p.id}', 'chan_doan')">${this.renderMicroSvg('copy')}</button>
              </div>
            </div>
            <div class="med-cell-editor col-editable cd-editor" contenteditable="true"
                 data-patient-id="${p.id}" data-field="chan_doan"
                 data-placeholder="Chẩn đoán (VD: C: SXHD, N5, có DHCB | Cấp: ... | Kèm: ĐTĐ type 2)"
                 oninput="window.patientController.handleCellInput('${p.id}', 'chan_doan', window.patientController.getClinicalCellContent(this), this)"
                 onkeydown="window.patientController.handleClinicalKeyDown(event, '${p.id}', 'chan_doan', this)"
                 onblur="window.patientController.handleCellBlur('${p.id}', 'chan_doan', window.patientController.getClinicalCellContent(this), this)">${this.formatDiagnosisDisplay(p.chan_doan || '')}</div>
            ${this.renderDengueDayBarHtml(p, 'table')}
            <div class="med-a-metrics-slot">${this.renderDiagnosisMetricsFooter(p, false)}</div>
          </div>
        </td>

        <!-- CỘT 6: (P) Y LỆNH & ĐIỀU TRỊ (2 PHẦN: ĐIỀU TRỊ HIỆN CÓ & THÊM THUỐC) -->
        <td class="col-p col-yl-dual">
          <div class="med-dual-cell">
            <div class="med-tier tier-orders" onclick="this.querySelector('.med-cell-editor')?.focus()">
              <div class="med-tier-header med-cell-tools-header no-print">
                <div class="med-cell-tools no-print">
                  <button type="button" class="btn-micro-tool btn-micro-abx" title="Chọn ngày bắt đầu Kháng sinh (tự tính ngày lên)" aria-label="Theo dõi ngày kháng sinh" onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'antibiotic')"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"></path><path d="m8.5 8.5 7 7"></path></svg></button>
                  <button type="button" class="btn-micro-tool" title="Đánh số 1, 2, 3... (Alt+N)" aria-label="Đánh số thứ tự" onclick="event.stopPropagation(); window.patientController.toggleCellNumbering(this.closest('.med-tier').querySelector('.med-cell-editor'), '${p.id}', 'y_lenh')">${this.renderMicroSvg('number')}</button>
                  ${this.renderBulletMicroBtn(p.id, 'y_lenh', '.med-tier')}
                  <button type="button" class="btn-micro-tool btn-micro-hl" title="Highlight đoạn bôi đen (Alt+H)" aria-label="Highlight" onmousedown="event.preventDefault()" onclick="event.stopPropagation(); window.patientController.openCellHighlightPicker(this, '${p.id}', 'y_lenh')">${this.renderMicroSvg('highlight')}</button>
                  <button type="button" class="btn-micro-tool" title="Chép Y lệnh" aria-label="Chép Y lệnh" onclick="event.stopPropagation(); window.patientController.copyClinicalField('${p.id}', 'y_lenh')">${this.renderMicroSvg('copy')}</button>
                </div>
              </div>
              <div class="med-cell-editor col-editable" contenteditable="true"
                   data-patient-id="${p.id}" data-field="y_lenh"
                   data-placeholder="Y lệnh điều trị, thuốc, dịch truyền..."
                   oninput="window.patientController.handleCellInput('${p.id}', 'y_lenh', window.patientController.getClinicalCellContent(this), this)"
                   onkeydown="window.patientController.handleClinicalKeyDown(event, '${p.id}', 'y_lenh', this)"
                   onblur="window.patientController.handleCellBlur('${p.id}', 'y_lenh', window.patientController.getClinicalCellContent(this), this)">${this.formatClinicalDisplay(p.y_lenh || '')}</div>
              <div class="med-abx-slot">${this.renderAntibioticBarHtml(p, 'table')}</div>
            </div>
            <div class="med-tier-divider"></div>
            <div class="med-tier tier-rx ${p.them_thuoc ? 'has-content' : 'is-empty-tier'}" onclick="this.querySelector('.med-cell-editor')?.focus()">
              <div class="med-tier-header">
                <span class="med-micro-badge badge-rx ${p.them_thuoc ? 'active' : ''}">Bổ sung</span>
                <div class="med-cell-tools no-print">
                  ${p.them_thuoc ? `
                    <button type="button" class="btn-micro-tool btn-micro-transfer" title="Đã duyệt: Chuyển thuốc bổ sung vào Y Lệnh" aria-label="Chuyển thuốc vào Y lệnh" onclick="event.stopPropagation(); window.patientController.transferExtraRxToOrders('${p.id}')">${this.renderMicroSvg('transfer')}</button>
                  ` : ''}
                  <button type="button" class="btn-micro-tool" title="Đánh số thuốc" aria-label="Đánh số thứ tự" onclick="event.stopPropagation(); window.patientController.toggleCellNumbering(this.closest('.med-tier').querySelector('.med-cell-editor'), '${p.id}', 'them_thuoc')">${this.renderMicroSvg('number')}</button>
                  ${this.renderBulletMicroBtn(p.id, 'them_thuoc', '.med-tier')}
                  <button type="button" class="btn-micro-tool btn-micro-hl" title="Highlight đoạn bôi đen (Alt+H)" aria-label="Highlight" onmousedown="event.preventDefault()" onclick="event.stopPropagation(); window.patientController.openCellHighlightPicker(this, '${p.id}', 'them_thuoc')">${this.renderMicroSvg('highlight')}</button>
                  <button type="button" class="btn-micro-tool" title="Chép thuốc bổ sung" aria-label="Chép thuốc bổ sung" onclick="event.stopPropagation(); window.patientController.copyClinicalField('${p.id}', 'them_thuoc')">${this.renderMicroSvg('copy')}</button>
                </div>
              </div>
              <div class="med-cell-editor col-editable ${p.them_thuoc ? 'text-rx-highlight' : ''}" contenteditable="true"
                   data-patient-id="${p.id}" data-field="them_thuoc"
                   data-placeholder="+ Bổ sung thuốc mới..."
                   oninput="window.patientController.handleCellInput('${p.id}', 'them_thuoc', window.patientController.getClinicalCellContent(this), this)"
                   onkeydown="window.patientController.handleClinicalKeyDown(event, '${p.id}', 'them_thuoc', this)"
                   onblur="window.patientController.handleCellBlur('${p.id}', 'them_thuoc', window.patientController.getClinicalCellContent(this), this)">${this.formatClinicalDisplay(p.them_thuoc || '')}</div>
            </div>
            <div class="med-p-alerts-slot no-print">${this.renderTreatmentNotesHtml(p, 'table')}</div>
          </div>
        </td>

        <!-- CỘT 7: TRẠNG THÁI & BÀN GIAO -->
        <td class="col-handover">
          <button class="icon-status-btn ${statusCfg.badgeClass}" onclick="event.stopPropagation(); window.handoverController.openHandoverModal('${p.id}')" data-tooltip="${statusCfg.label}">
            ${statusCfg.icon}
          </button>
          ${p.handover_issues ? `<span class="handover-mini-icon" onclick="event.stopPropagation(); window.handoverController.openHandoverModal('${p.id}')" data-tooltip="${this.escape(p.handover_issues)}">${p.handover_status === CONFIG.HANDOVER_STATUS.NOTE ? '📝' : '⚠️'}</span>` : ''}
          <div class="print-handover-view">
            <span class="print-status-tag ${statusCfg.badgeClass}">${statusCfg.label || 'Bình thường'}</span>
            ${p.handover_issues ? `<div class="print-issue-text">${p.handover_status === CONFIG.HANDOVER_STATUS.NOTE ? '📝' : '⚠️'} ${this.escape(p.handover_issues)}</div>` : ''}
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  // ==============================================================================
  // ĐIỀU HƯỚNG BẰNG BÀN PHÍM TRÊN BẢNG LÂM SÀNG (KEYBOARD ROW NAVIGATION)
  // ==============================================================================
  navigateTableRow(direction) {
    const rows = Array.from(document.querySelectorAll('#patientTableBody tr.patient-row'));
    if (rows.length === 0) return null;
    const currentIdx = rows.findIndex(r => r.classList.contains('keyboard-focused-row'));
    let newIdx = 0;
    if (currentIdx === -1) {
      newIdx = direction > 0 ? 0 : rows.length - 1;
    } else {
      newIdx = currentIdx + direction;
      if (newIdx < 0) newIdx = 0;
      if (newIdx >= rows.length) newIdx = rows.length - 1;
    }
    rows.forEach(r => r.classList.remove('keyboard-focused-row'));
    const targetRow = rows[newIdx];
    if (targetRow) {
      targetRow.classList.add('keyboard-focused-row');
      targetRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return targetRow.dataset.id;
    }
    return null;
  }

  getSelectedRowPatientId() {
    const row = document.querySelector('#patientTableBody tr.patient-row.keyboard-focused-row');
    return row ? row.dataset.id : null;
  }

  clearRowFocus() {
    document.querySelectorAll('#patientTableBody tr.patient-row.keyboard-focused-row').forEach(r => {
      r.classList.remove('keyboard-focused-row');
    });
  }

  // ==============================================================================
  // RENDER CHẾ ĐỘ THẺ NGƯỜI BỆNH TRÊN THIẾT BỊ DI ĐỘNG (MOBILE CARDS VIEW)
  // ==============================================================================
  renderMobileCards(filtered) {
    const container = document.getElementById('mobileCardContainer');
    if (!container) return;
    container.innerHTML = '';

    if (filtered.length === 0) {
      if (this.patientList.length === 0) {
        const { doctor } = this.getEffectiveDoctor();
        container.innerHTML = `
          <div class="empty-mobile-banner empty-mobile-workspace">
            <div class="empty-banner-icon empty-banner-svg" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect><line x1="12" y1="11" x2="12" y2="17"></line><line x1="9" y1="14" x2="15" y2="14"></line></svg>
            </div>
            <div class="empty-banner-title">Không gian riêng: ${this.escape(doctor.full_name)}</div>
            <div class="empty-banner-desc">Chưa có người bệnh nào trong ca trực hôm nay (100MB/ID độc lập).</div>
            <div class="empty-banner-actions">
              <button class="btn btn-secondary btn-sm btn-empty-excel" onclick="document.getElementById('excelFileInput').click()">
                Nhập từ file Excel (.xlsx)
              </button>
              <button class="btn btn-secondary btn-sm btn-empty-backup" onclick="window.patientController.openExportBackupModal()">
                Sao lưu / Xuất file
              </button>
              <button class="btn btn-primary btn-sm" onclick="window.patientController.openAddPatientModal()" style="font-weight: 700;">
                + Tiếp nhận người bệnh đầu tiên
              </button>
            </div>
          </div>
        `;
        return;
      }

      container.innerHTML = `
        <div class="empty-mobile-banner empty-mobile-filter">
          <div class="empty-banner-icon empty-banner-svg" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          </div>
          <div class="empty-banner-title">Không tìm thấy người bệnh phù hợp</div>
          <div class="empty-banner-desc">Chạm <strong>Tất cả</strong> hoặc <strong>+ Thêm NB</strong> để tiếp nhận mới.</div>
          <div class="empty-banner-actions">
            <button class="btn btn-secondary btn-sm btn-empty-excel" onclick="document.getElementById('excelFileInput').click()">
              Nhập từ file Excel (.xlsx)
            </button>
            <button class="btn btn-primary btn-sm" onclick="window.patientController.openAddPatientModal()" style="font-weight: 700;">
              + Thêm NB mới
            </button>
          </div>
        </div>
      `;
      return;
    }

    filtered.forEach((p) => {
      this.normalizePatientClsAndOrders(p);
      const isCritical = p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL;
      const isPending = p.handover_status === CONFIG.HANDOVER_STATUS.PENDING;
      const isNote = p.handover_status === CONFIG.HANDOVER_STATUS.NOTE;
      const isWaitingCls = p.handover_status === CONFIG.HANDOVER_STATUS.WAITING_CLS;
      const isDischarged = p.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED;
      const isResolved = p.handover_status === CONFIG.HANDOVER_STATUS.RESOLVED;
      const roomCode = this.extractRoomCode(p.phong_giuong);
      const roomTheme = this.getRoomTheme(roomCode);

      let cardStatusClass = 'card-status-none';
      let statusPillHtml = '';
      if (isCritical) {
        cardStatusClass = 'card-critical';
        statusPillHtml = `<span class="card-status-pill status-critical"><span class="card-status-dot"></span>Báo động đỏ</span>`;
      } else if (isPending) {
        cardStatusClass = 'card-pending';
        statusPillHtml = `<span class="card-status-pill status-pending"><span class="card-status-dot"></span>Cần bàn giao</span>`;
      } else if (isNote) {
        cardStatusClass = 'card-note';
        statusPillHtml = `<span class="card-status-pill status-note"><span class="card-status-dot"></span>Lưu ý</span>`;
      } else if (isWaitingCls) {
        cardStatusClass = 'card-waiting-cls';
        statusPillHtml = `<span class="card-status-pill status-waiting-cls"><span class="card-status-dot"></span>Chờ CLS</span>`;
      } else if (isDischarged) {
        cardStatusClass = 'card-discharged';
        statusPillHtml = `<span class="card-status-pill status-discharged"><span class="card-status-dot"></span>Xuất viện</span>`;
      } else if (isResolved) {
        cardStatusClass = 'card-resolved';
        statusPillHtml = `<span class="card-status-pill status-resolved"><span class="card-status-dot"></span>Đã xong</span>`;
      } else {
        statusPillHtml = `<span class="card-status-pill status-none"><span class="card-status-dot"></span>Ổn định</span>`;
      }

      const adm = this.getAdmissionDateInfo(p);
      const admitBadgeHtml = adm
        ? `<button type="button" class="card-admit-badge" title="${this.escape(adm.tooltip)}" onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'admission')">NV ${this.escape(adm.shortDMY)}</button>`
        : '';

      const w = this.parseWeightKg(p?.can_nang ?? p?.clinical_dates?.can_nang ?? p?.vitals?.weight);
      const weightBadgeHtml = (w !== null)
        ? (() => {
            const dw = Number.isInteger(w) ? String(w) : w.toFixed(1);
            return `<button type="button" class="card-weight-badge" title="Cân nặng ${dw} kg · Bấm để sửa" onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'weight')">${dw}kg</button>`;
          })()
        : `<button type="button" class="card-weight-badge is-empty" title="Nhập cân nặng (kg)" onclick="event.stopPropagation(); window.patientController.openClinicalDatePopover(this, '${p.id}', 'weight')">+ CN</button>`;

      const vitalsHtml = this.renderVitalsStripHtml(p, 'mobile');
      const dengueBarHtml = this.renderDengueDayBarHtml(p, 'mobile');
      const metricsFooterHtml = this.renderDiagnosisMetricsFooter(p, false);
      const abxBarHtml = this.renderAntibioticBarHtml(p, 'mobile');
      const treatmentNotesHtml = this.renderTreatmentNotesHtml(p, 'mobile');

      const hasUrgentStrips = Boolean(p.cls_can_lam || p.them_thuoc || p.handover_issues || p.handover_actions);
      const stayLabel = (adm && adm.stayDays >= 1) ? `Ngày điều trị thứ ${adm.stayDays}` : 'Xem chi tiết hồ sơ';

      const card = document.createElement('div');
      card.className = `mobile-patient-card ${cardStatusClass}`;
      card.dataset.id = p.id;
      card.setAttribute('tabindex', '0');

      card.innerHTML = `
        <!-- HEADER THẺ: BUỒNG GIƯỜNG, METADATA & TRẠNG THÁI -->
        <div class="card-header" onclick="window.patientController.openPatientDetailModal('${p.id}')">
          <div class="card-header-left">
            <div class="card-room-badge" style="--room-bg: ${roomTheme.bg}; --room-text: ${roomTheme.text}; --room-border: ${roomTheme.border}; --room-dark-bg: ${roomTheme.darkBg || 'rgba(12, 74, 110, 0.35)'}; --room-dark-text: ${roomTheme.darkText || '#7dd3fc'}; --room-dark-border: ${roomTheme.darkBorder || roomTheme.accent}; background: var(--room-bg); color: var(--room-text); border-color: var(--room-border);">
              <span class="card-room-dot" style="background: ${roomTheme.accent};"></span>
              <span>${this.escape(p.phong_giuong || 'Chưa xếp phòng')}</span>
            </div>
            <div class="card-meta-pills">
              ${admitBadgeHtml}
              ${weightBadgeHtml}
            </div>
          </div>
          ${statusPillHtml}
        </div>

        <!-- THÂN THẺ: ĐỊNH DANH, CHẨN ĐOÁN & LÂM SÀNG -->
        <div class="card-body" onclick="window.patientController.openPatientDetailModal('${p.id}')">
          <div class="card-identity-row">
            <h3 class="patient-name">${this.escape(p.ten || 'BỆNH NHÂN CHƯA TÊN')}</h3>
            ${p.nam_sinh_tuoi ? `<span class="patient-age">${this.escape(p.nam_sinh_tuoi)}</span>` : ''}
          </div>

          <div class="card-diagnosis-section">
            <div class="card-section-label">Chẩn đoán &amp; Vấn đề</div>
            <div class="card-diagnosis-text">${this.formatDiagnosisDisplay(p.chan_doan || 'Chưa có chẩn đoán')}</div>
            ${(dengueBarHtml || metricsFooterHtml) ? `<div class="card-diagnosis-badges">${dengueBarHtml}${metricsFooterHtml}</div>` : ''}
          </div>

          ${vitalsHtml ? `<div class="card-vitals-wrap">${vitalsHtml}</div>` : ''}

          ${p.trieu_chung ? `
            <div class="card-s-strip">
              <span class="card-s-tag">(S)</span>
              <span class="card-s-text">${this.formatClinicalDisplay(p.trieu_chung)}</span>
            </div>
          ` : ''}

          <!-- 2 CỘT LÂM SÀNG PHẲNG: (O) CLS & (P) Y LỆNH -->
          <div class="card-clinical-grid">
            <div class="card-clinical-col card-col-o">
              <div class="card-col-header">
                <span class="card-col-dot dot-o"></span>
                <span>(O) Thực thể &amp; CLS</span>
              </div>
              <div class="card-col-body">
                ${p.kham_lam_sang ? `<div class="card-ls-line"><span class="card-inline-key key-ls">LS:</span> ${this.formatClinicalDisplay(p.kham_lam_sang)}</div>` : ''}
                <div class="card-cls-line">${p.kham_lam_sang ? `<span class="card-inline-key key-cls">CLS:</span> ` : ''}${this.formatClsDisplay(p.cls_hien_co || '—')}</div>
              </div>
            </div>

            <div class="card-clinical-col card-col-p">
              <div class="card-col-header">
                <span class="card-col-dot dot-p"></span>
                <span>(P) Y lệnh &amp; Điều trị</span>
              </div>
              <div class="card-col-body">
                <div class="card-yl-line">${this.formatClinicalDisplay(p.y_lenh || '—')}</div>
                ${abxBarHtml ? `<div class="card-abx-wrap">${abxBarHtml}</div>` : ''}
                ${treatmentNotesHtml ? `<div class="card-p-notes-wrap">${treatmentNotesHtml}</div>` : ''}
              </div>
            </div>
          </div>

          <!-- DẢI VIỆC CẦN LÀM & BÀN GIAO (KHÔNG BỊ CẮT LINE-CLAMP) -->
          ${hasUrgentStrips ? `
            <div class="card-urgent-strips">
              ${p.cls_can_lam ? `
                <div class="card-urgent-item urgent-cls">
                  <span class="urgent-label">CLS cần làm</span>
                  <span class="urgent-value">${this.formatClsDisplay(p.cls_can_lam)}</span>
                </div>
              ` : ''}
              ${p.them_thuoc ? `
                <div class="card-urgent-item urgent-med">
                  <span class="urgent-label">Thêm thuốc</span>
                  <span class="urgent-value">${this.formatClinicalDisplay(p.them_thuoc)}</span>
                </div>
              ` : ''}
              ${(p.handover_issues || p.handover_actions) ? (
                isNote ? `
                  <div class="card-urgent-item urgent-note">
                    <span class="urgent-label">Lưu ý</span>
                    <span class="urgent-value">
                      ${p.handover_issues ? `<span>${this.escape(p.handover_issues)}</span>` : ''}
                      ${(p.handover_issues && p.handover_actions) ? ' · ' : ''}
                      ${p.handover_actions ? `<em>Cần làm: ${this.escape(p.handover_actions)}</em>` : ''}
                    </span>
                  </div>
                ` : `
                  <div class="card-urgent-item urgent-handover">
                    <span class="urgent-label">Bàn giao</span>
                    <span class="urgent-value">
                      ${p.handover_issues ? `<span>${this.escape(p.handover_issues)}</span>` : ''}
                      ${(p.handover_issues && p.handover_actions) ? ' · ' : ''}
                      ${p.handover_actions ? `<em>Cần làm: ${this.escape(p.handover_actions)}</em>` : ''}
                    </span>
                  </div>
                `
              ) : ''}
            </div>
          ` : ''}
        </div>

        <!-- CHÂN THẺ: THÔNG TIN PHỤ & HÀNH ĐỘNG NHANH -->
        <div class="card-actions-row">
          <button type="button" class="card-footer-meta" onclick="window.patientController.openPatientDetailModal('${p.id}')" title="Mở hồ sơ chi tiết">
            <span>${this.escape(stayLabel)}</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>
          <div class="card-footer-buttons">
            <button type="button" class="card-btn-action btn-handover" title="Bàn giao ca trực" data-tooltip="Bàn giao ca trực" aria-label="Bàn giao ca trực" onclick="window.handoverController.openHandoverModal('${p.id}')">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
            </button>
            <button type="button" class="card-btn-action btn-zalo" title="Copy gửi Zalo" data-tooltip="Copy gửi Zalo" aria-label="Copy gửi Zalo" onclick="window.patientController.copySinglePatientZalo('${p.id}')">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2"></path></svg>
            </button>
            <button type="button" class="card-btn-action" title="Chi tiết bệnh nhân" data-tooltip="Chi tiết bệnh nhân" aria-label="Chi tiết bệnh nhân" onclick="window.patientController.openPatientDetailModal('${p.id}')">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
            </button>
            <button type="button" class="card-btn-action btn-danger" title="Xóa người bệnh" data-tooltip="Xóa người bệnh" aria-label="Xóa người bệnh" onclick="window.patientController.deletePatient('${p.id}')">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            </button>
          </div>
        </div>
      `;

      container.appendChild(card);
    });
  }

  // ==============================================================================
  // TỰ ĐỘNG TÍNH TUỔI TỪ NĂM SINH
  // ==============================================================================
  formatBirthYearAge(val) {
    if (!val) return '';
    const s = String(val).trim();
    if (!s) return '';

    const curYear = new Date().getFullYear();

    // 1. Nếu đã có dạng "1985 (41)" hoặc "1985 (41 tuổi)"
    const fullMatch = s.match(/^(\d{4})\s*\(([^)]+)\)$/);
    if (fullMatch) {
      const y = parseInt(fullMatch[1], 10);
      if (y >= 1900 && y <= curYear) {
        const expectedAge = curYear - y;
        return `${y} (${expectedAge})`;
      }
      return s;
    }

    // 2. Nếu người dùng nhập 4 chữ số năm sinh (VD: "1985", "2003", "1956")
    const yearMatch = s.match(/\b(19\d{2}|20\d{2})\b/);
    if (yearMatch) {
      const y = parseInt(yearMatch[1], 10);
      if (y >= 1900 && y <= curYear) {
        const age = curYear - y;
        return `${y} (${age})`;
      }
    }

    // 3. Nếu người dùng nhập ngày tháng năm sinh (VD: "15/08/1985", "1985-08-15")
    const dateMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dateMatch) {
      const y = parseInt(dateMatch[3], 10);
      if (y >= 1900 && y <= curYear) {
        const age = curYear - y;
        return `${y} (${age})`;
      }
    }

    // 4. Nếu người dùng chỉ nhập số tuổi (VD: "41 tuổi", "41t", hoặc số nguyên)
    const ageMatch = s.match(/^(\d{1,3})\s*(?:tuổi|t)?$/i);
    if (ageMatch) {
      const age = parseInt(ageMatch[1], 10);
      if (age >= 0 && age <= 125) {
        const estYear = curYear - age;
        return `${estYear} (${age})`;
      }
    }

    return s;
  }

  handleAgeYearInput(inputEl) {
    if (!inputEl) return;
    const val = inputEl.value.trim();
    const badge = document.getElementById('calcAgeBadge');
    if (!badge) return;

    if (!val) {
      badge.textContent = '';
      badge.className = 'calc-age-badge';
      this.scheduleModalMetricsPreview?.(180);
      return;
    }

    const curYear = new Date().getFullYear();

    // 1. Kiểm tra nếu có năm sinh 4 chữ số
    const yearMatch = val.match(/\b(19\d{2}|20\d{2})\b/);
    if (yearMatch) {
      const y = parseInt(yearMatch[1], 10);
      if (y >= 1900 && y <= curYear) {
        const age = curYear - y;
        badge.textContent = `⚡ Tuổi: ${age}`;
        badge.className = 'calc-age-badge has-age';
        this.scheduleModalMetricsPreview?.(180);
        return;
      }
    }

    // 2. Nếu người dùng nhập số tuổi
    const ageMatch = val.match(/^(\d{1,3})\s*(?:tuổi|t)?$/i);
    if (ageMatch) {
      const age = parseInt(ageMatch[1], 10);
      if (age >= 0 && age <= 125) {
        const estYear = curYear - age;
        badge.textContent = `⚡ Năm sinh: ${estYear}`;
        badge.className = 'calc-age-badge has-age';
        this.scheduleModalMetricsPreview?.(180);
        return;
      }
    }

    badge.textContent = '';
    badge.className = 'calc-age-badge';
    this.scheduleModalMetricsPreview?.(180);
  }

  handleAgeYearBlur(inputEl) {
    if (!inputEl) return;
    const val = inputEl.value.trim();
    if (!val) return;
    const formatted = this.formatBirthYearAge(val);
    if (formatted) {
      inputEl.value = formatted;
      this.handleAgeYearInput(inputEl);
    }
  }

  // ==============================================================================
  // MODAL CHI TIẾT NGƯỜI BỆNH
  // ==============================================================================
  insertQuickTag(elementId, text) {
    const el = document.getElementById(elementId);
    if (!el) return;
    if (el.value.trim().length > 0) {
      el.value = el.value.trim() + '; ' + text;
    } else {
      el.value = text;
    }
    el.focus();
  }

  populateDetailModalFields(p) {
    if (!p) return;
    this.normalizePatientClsAndOrders(p);

    const idEl = document.getElementById('editPatientId');
    if (idEl) idEl.value = p.id || '';
    const rbEl = document.getElementById('editRoomBed');
    if (rbEl) rbEl.value = p.phong_giuong || '';
    const fnEl = document.getElementById('editFullName');
    if (fnEl) fnEl.value = p.ten || '';

    const ageInput = document.getElementById('editAgeYear');
    if (ageInput) {
      ageInput.value = p.nam_sinh_tuoi || '';
      this.handleAgeYearInput(ageInput);
    }
    const admitInput = document.getElementById('editAdmissionDate');
    if (admitInput) {
      admitInput.value = p.ngay_nhap_vien || '';
      this.handleModalAdmissionDateChange();
    }
    const weightInput = document.getElementById('editWeightKg');
    if (weightInput) {
      const wVal = this.parseWeightKg(p.can_nang ?? p.clinical_dates?.can_nang ?? p.vitals?.weight);
      weightInput.value = wVal !== null ? String(wVal) : '';
    }
    const dengueDateEl = document.getElementById('editDengueOnsetDate');
    if (dengueDateEl) dengueDateEl.value = p.dengue_onset_date || '';
    const dengueSessEl = document.getElementById('editDengueOnsetSession');
    if (dengueSessEl) dengueSessEl.value = p.dengue_onset_session || '';
    this.handleModalDengueDateChange();
    this.renderModalAntibioticRows(p.antibiotic_courses || []);
    const docInput = document.getElementById('editDoctorName');
    if (docInput) docInput.value = p.doctor_name || p.handover_by || '';

    // Dọn sạch nếu Chẩn đoán bị dính Mã NB trước đây
    if (p.chan_doan && /^\[Mã\s*(?:NB|BN|BA|hồ\s*sơ):\s*[^\]]+\]$/i.test(p.chan_doan.trim())) {
      p.chan_doan = '';
    }

    if (document.getElementById('editTrieuChung')) {
      document.getElementById('editTrieuChung').value = p.trieu_chung || '';
    }
    if (document.getElementById('editKhamLamSang')) {
      document.getElementById('editKhamLamSang').value = p.kham_lam_sang || '';
    }
    this.populateModalVitals(p);

    const diagInput = document.getElementById('editDiagnosis');
    if (diagInput) diagInput.value = p.chan_doan || '';
    
    if (document.getElementById('editClsHienCo')) {
      document.getElementById('editClsHienCo').value = p.cls_hien_co || '';
    }
    if (document.getElementById('editClsCanLam')) {
      document.getElementById('editClsCanLam').value = p.cls_can_lam || '';
    }
    const ordInput = document.getElementById('editOrders');
    if (ordInput) ordInput.value = p.y_lenh || '';
    if (document.getElementById('editThemThuoc')) {
      document.getElementById('editThemThuoc').value = p.them_thuoc || '';
    }
    const statusSelect = document.getElementById('editHandoverStatus');
    if (statusSelect) {
      const currentStatus = p.handover_status || CONFIG.HANDOVER_STATUS.NONE;
      const hasOption = Array.from(statusSelect.options).some(opt => opt.value === currentStatus);
      if (!hasOption && currentStatus) {
        const opt = document.createElement('option');
        opt.value = currentStatus;
        const cfg = CONFIG.STATUS_CONFIG[currentStatus] || {};
        opt.textContent = `${cfg.icon || '⚠️'} ${cfg.label || currentStatus}`;
        statusSelect.appendChild(opt);
      }
      statusSelect.value = currentStatus;
      this.onDetailStatusChange(currentStatus);
    }
    const issInput = document.getElementById('editHandoverIssues');
    if (issInput) issInput.value = p.handover_issues || '';
    const actInput = document.getElementById('editHandoverActions');
    if (actInput) actInput.value = p.handover_actions || '';
    this.syncModalRichEditorsFromTextareas();
    this.updateModalDiagnosisMetricsPreview();
  }

  showModalRemoteUpdateNotice(record) {
    const alertBox = document.getElementById('modalRemoteUpdateAlert');
    if (!alertBox) return;

    const timeStr = new Date().toLocaleTimeString('vi-VN');
    const docName = record.doctor_name || record.handover_by || 'BS khác';

    alertBox.innerHTML = `
      <div class="remote-update-banner">
        <div class="remote-update-text">
          <span class="pulse-icon">⚡</span>
          <span><strong>Dữ liệu vừa cập nhật từ thiết bị khác</strong> (${this.escape(timeStr)} · ${this.escape(docName)})</span>
        </div>
        <button type="button" class="btn-remote-reload" onclick="window.patientController.reloadCurrentModalData()">
          Nạp dữ liệu mới
        </button>
      </div>
    `;
    alertBox.style.display = 'block';
  }

  reloadCurrentModalData() {
    const id = document.getElementById('editPatientId')?.value || this.currentEditingPatientId;
    if (!id) return;
    const p = this.patientList.find(x => x.id === id);
    if (!p) return;

    this.populateDetailModalFields(p);

    const alertBox = document.getElementById('modalRemoteUpdateAlert');
    if (alertBox) {
      alertBox.innerHTML = `
        <div class="remote-update-banner success">
          <span>✓ Đã nạp thành công dữ liệu mới nhất từ thiết bị khác!</span>
        </div>
      `;
      setTimeout(() => {
        alertBox.style.display = 'none';
      }, 2500);
    }
  }

  openPatientDetailModal(patientId) {
    this.currentEditingPatientId = patientId;
    const p = this.patientList.find(item => item.id === patientId);
    if (!p) return;

    const modal = document.getElementById('patientDetailModal');
    if (!modal) return;

    const titleEl = modal.querySelector('.modal-title');
    if (titleEl) titleEl.innerText = '🩺 Chi Tiết Người Bệnh';

    const alertBox = document.getElementById('modalRemoteUpdateAlert');
    if (alertBox) {
      alertBox.style.display = 'none';
      alertBox.innerHTML = '';
    }

    this.populateDetailModalFields(p);
    modal.classList.add('active');
  }

  closePatientDetailModal() {
    this.currentEditingPatientId = null;
    const editIdEl = document.getElementById('editPatientId');
    if (editIdEl) editIdEl.value = '';
    const modal = document.getElementById('patientDetailModal');
    if (modal) modal.classList.remove('active');
    const alertBox = document.getElementById('modalRemoteUpdateAlert');
    if (alertBox) {
      alertBox.style.display = 'none';
      alertBox.innerHTML = '';
    }
    this.flushPendingRealtimePatches?.();
    if (this._pendingModalRender) {
      this._pendingModalRender = false;
      this.render();
    }
  }

  // CẬP NHẬT NHÃN ĐỘNG THEO TRẠNG THÁI NGƯỜI BỆNH TRONG MODAL CHI TIẾT
  onDetailStatusChange(status) {
    const lblIssues = document.getElementById('lblEditHandoverIssues');
    const txtIssues = document.getElementById('editHandoverIssues');
    const lblActions = document.getElementById('lblEditHandoverActions');
    const txtActions = document.getElementById('editHandoverActions');

    if (status === CONFIG.HANDOVER_STATUS.NOTE) {
      if (lblIssues) lblIssues.innerHTML = '📝 Nội dung ghi chú / Lưu ý:';
      if (txtIssues) txtIssues.placeholder = 'Ghi chú những điều cần lưu ý cho người bệnh này (dị ứng, chế độ ăn, theo dõi đặc biệt, người nhà...)...';
      if (lblActions) lblActions.innerHTML = '🎯 Dặn dò / Hành động kèm theo (nếu có):';
      if (txtActions) txtActions.placeholder = 'Dặn dò hoặc hành động kèm theo nếu cần...';
    } else if (status === CONFIG.HANDOVER_STATUS.WAITING_CLS) {
      if (lblIssues) lblIssues.innerHTML = '⏳ Chỉ định / Thuốc đang chờ thực hiện:';
      if (txtIssues) txtIssues.placeholder = 'Các chỉ định CLS hoặc thuốc đang chờ thực hiện...';
      if (lblActions) lblActions.innerHTML = '🎯 Hướng xử trí tiếp theo:';
      if (txtActions) txtActions.placeholder = 'Kế hoạch điều trị hoặc theo dõi tiếp...';
    } else if (status === CONFIG.HANDOVER_STATUS.PENDING || status === CONFIG.HANDOVER_STATUS.CRITICAL) {
      if (lblIssues) lblIssues.innerHTML = '⚠️ Vấn đề lâm sàng tồn đọng:';
      if (txtIssues) txtIssues.placeholder = 'Vấn đề lâm sàng tồn đọng...';
      if (lblActions) lblActions.innerHTML = '🎯 Y lệnh &amp; Hành động tua trực cần xử trí:';
      if (txtActions) txtActions.placeholder = 'Y lệnh &amp; hành động ca trực...';
    } else {
      if (lblIssues) lblIssues.innerHTML = '📝 Ghi chú / Vấn đề lưu ý (nếu có):';
      if (txtIssues) txtIssues.placeholder = 'Ghi chú lưu ý thêm cho người bệnh (tùy chọn)...';
      if (lblActions) lblActions.innerHTML = '🎯 Y lệnh &amp; Hành động tua trực cần xử trí:';
      if (txtActions) txtActions.placeholder = 'Y lệnh &amp; hành động ca trực...';
    }
  }

  savePatientFromDetailModal() {
    this.syncAllTextareasFromModalRichEditors();
    const id = document.getElementById('editPatientId')?.value || '';

    let cdVal = (document.getElementById('editDiagnosis')?.value || '').trim();
    let trieuChungVal = (document.getElementById('editTrieuChung')?.value || '').trim();
    let khamLsVal = (document.getElementById('editKhamLamSang')?.value || '').trim();
    let clsHcVal = (document.getElementById('editClsHienCo')?.value || '').trim();
    let clsClVal = (document.getElementById('editClsCanLam')?.value || '').trim();
    let ylVal = (document.getElementById('editOrders')?.value || '').trim();
    let themThuocVal = (document.getElementById('editThemThuoc')?.value || '').trim();

    if (CONFIG.expandMedicalText) {
      cdVal = CONFIG.expandMedicalText(cdVal);
      trieuChungVal = CONFIG.expandMedicalText(trieuChungVal);
      khamLsVal = CONFIG.expandMedicalText(khamLsVal);
      ylVal = CONFIG.expandMedicalText(ylVal);
      if (themThuocVal) themThuocVal = CONFIG.expandMedicalText(themThuocVal);
    }

    if (cdVal && window.DiagnosisEngine) {
      cdVal = window.DiagnosisEngine.normalizeDiagnosisText(cdVal);
    }

    if (clsHcVal) {
      clsHcVal = this.normalizeClsText(clsHcVal, false);
    }

    let combinedCls = '';
    if (clsHcVal && clsClVal) {
      combinedCls = `[Hiện có]: ${clsHcVal}\n[Cần làm]: ${clsClVal}`;
    } else if (clsClVal) {
      combinedCls = `[Cần làm]: ${clsClVal}`;
    } else {
      combinedCls = clsHcVal;
    }

    const existingPatient = this.patientList.find(x => x.id === id);
    const docVal = document.getElementById('editDoctorName')?.value?.trim() || existingPatient?.doctor_name || this.getEffectiveDoctor()?.doctor?.full_name || '';
    const matchedKnownDoc = (window.authController?.getKnownDoctors?.() || []).find(
      d => (d.full_name || '').trim().toLowerCase() === docVal.trim().toLowerCase()
    );
    const resolvedDoctorId = matchedKnownDoc?.id || existingPatient?.doctor_id || this.getEffectiveDoctor()?.doctor?.id || 'doc_dongnh';
    const ageYearInput = document.getElementById('editAgeYear');
    let rawAgeYear = ageYearInput ? ageYearInput.value.trim() : '';
    const formattedAgeYear = this.formatBirthYearAge(rawAgeYear);
    if (ageYearInput && formattedAgeYear) ageYearInput.value = formattedAgeYear;

    const selectedStatus = document.getElementById('editHandoverStatus')?.value || CONFIG.HANDOVER_STATUS.NONE;
    let finalStatus = selectedStatus;

    // Tự động chuyển đổi sang "Chờ thực hiện" nếu có CLS cần làm hoặc Thêm thuốc mà trạng thái đang là Ổn định hoặc Đã xong
    const hasPendingCls = (clsClVal && clsClVal.trim().length > 0);
    const hasExtraRx = (themThuocVal && themThuocVal.trim().length > 0);

    if (hasPendingCls || hasExtraRx) {
      if (!selectedStatus || selectedStatus === CONFIG.HANDOVER_STATUS.NONE || selectedStatus === CONFIG.HANDOVER_STATUS.RESOLVED) {
        finalStatus = CONFIG.HANDOVER_STATUS.WAITING_CLS;
      }
    } else if (!hasPendingCls && !hasExtraRx && selectedStatus === CONFIG.HANDOVER_STATUS.WAITING_CLS) {
      finalStatus = CONFIG.HANDOVER_STATUS.NONE;
    }

    const admitDateVal = this.parseClinicalDateToIso(document.getElementById('editAdmissionDate')?.value || '');
    const weightVal = this.parseWeightKg(document.getElementById('editWeightKg')?.value);
    let dengueOnsetVal = this.parseClinicalDateToIso(document.getElementById('editDengueOnsetDate')?.value || '');
    let dengueSessionVal = String(document.getElementById('editDengueOnsetSession')?.value || '').trim();
    if (!dengueOnsetVal && cdVal && window.DiagnosisEngine) {
      const refIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
      const inferred = window.DiagnosisEngine.extractDengueOnsetFromDiagnosis(cdVal, refIso);
      if (inferred && inferred.onsetIso) {
        dengueOnsetVal = inferred.onsetIso;
        if (!dengueSessionVal && inferred.suggestedSession) {
          dengueSessionVal = inferred.suggestedSession;
        }
      }
    }
    const antibioticCoursesVal = this.collectModalAntibioticCourses();
    const vitalsVal = this.collectModalVitals();
    if (weightVal !== null) {
      vitalsVal.weight = weightVal;
    } else if (vitalsVal && 'weight' in vitalsVal) {
      delete vitalsVal.weight;
    }

    const updateData = {
      phong_giuong: this.cleanRoomBedString((document.getElementById('editRoomBed')?.value || '').trim()),
      ten: (document.getElementById('editFullName')?.value || '').trim(),
      nam_sinh_tuoi: formattedAgeYear,
      ngay_nhap_vien: admitDateVal,
      can_nang: weightVal,
      dengue_onset_date: dengueOnsetVal,
      dengue_onset_session: dengueOnsetVal ? dengueSessionVal : '',
      antibiotic_courses: antibioticCoursesVal,
      vitals: vitalsVal,
      doctor_id: resolvedDoctorId,
      doctor_name: docVal,
      trieu_chung: trieuChungVal,
      kham_lam_sang: khamLsVal,
      chan_doan: cdVal,
      cls: combinedCls,
      cls_hien_co: clsHcVal,
      cls_can_lam: clsClVal,
      y_lenh: ylVal,
      them_thuoc: themThuocVal,
      handover_status: finalStatus,
      handover_issues: (document.getElementById('editHandoverIssues')?.value || '').trim(),
      handover_actions: (document.getElementById('editHandoverActions')?.value || '').trim()
    };

    if (docVal && !updateData.handover_by) {
      updateData.handover_by = docVal;
    }

    if (updateData.handover_status === CONFIG.HANDOVER_STATUS.PENDING || updateData.handover_status === CONFIG.HANDOVER_STATUS.WAITING_CLS || updateData.handover_status === CONFIG.HANDOVER_STATUS.NOTE || updateData.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL) {
      const activeDoc = window.authController?.getActiveDoctor?.() || window.authController?.currentUser;
      updateData.handover_by = activeDoc?.full_name || docVal || 'Bác sĩ điều trị';
      updateData.handover_at = new Date().toISOString();
    } else if (updateData.handover_status === CONFIG.HANDOVER_STATUS.RESOLVED) {
      const activeDoc = window.authController?.getActiveDoctor?.() || window.authController?.currentUser;
      updateData.handover_resolved_at = new Date().toISOString();
      updateData.handover_resolved_by = activeDoc?.full_name || docVal || 'Bác sĩ trực';
    }

    updateData.is_discharged = (updateData.handover_status === CONFIG.HANDOVER_STATUS.DISCHARGED);

    if (!id) {
      if (!updateData.ten) updateData.ten = 'BỆNH NHÂN MỚI';

      // Kiểm tra trùng lặp: Họ tên & Năm sinh
      const existingDup = this.findFirstDuplicate(updateData.ten, updateData.nam_sinh_tuoi, null);
      if (existingDup) {
        this.showDuplicateConfirmModal(updateData, existingDup, () => {
          // Người dùng chọn vẫn tiếp tục thêm mới
          this.addPatient(updateData);
          this.closePatientDetailModal();
          if (window.showToast) {
            window.showToast(`✓ Đã tiếp nhận người bệnh "${updateData.ten}"!`);
          }
        }, () => {
          // Người dùng chọn mở ca đã có để cập nhật
          this.closePatientDetailModal();
          this.openPatientDetailModal(existingDup.id);
        });
        return;
      }

      this.addPatient(updateData);
      this.closePatientDetailModal();
      if (window.showToast) {
        window.showToast(`✓ Đã tiếp nhận người bệnh "${updateData.ten}"!`);
      }
      return;
    }

    // Trường hợp cập nhật bệnh nhân: kiểm tra xem có trùng với người bệnh KHÁC không
    const otherDup = this.findFirstDuplicate(updateData.ten, updateData.nam_sinh_tuoi, id);
    if (otherDup) {
      this.showDuplicateConfirmModal(updateData, otherDup, () => {
        // Vẫn tiếp tục lưu cập nhật
        this.updatePatient(id, updateData);
        this.updateDoctorFilterDropdown();
        this.closePatientDetailModal();
        if (window.updateSaveStatus) {
          window.updateSaveStatus('✓ Đã cập nhật thông tin người bệnh');
        }
      }, () => {
        // Mở ca trùng kia
        this.closePatientDetailModal();
        this.openPatientDetailModal(otherDup.id);
      });
      return;
    }

    this.updatePatient(id, updateData);
    this.updateDoctorFilterDropdown();
    this.closePatientDetailModal();
    if (window.updateSaveStatus) {
      window.updateSaveStatus('✓ Đã cập nhật thông tin người bệnh');
    }
  }

  // ==============================================================================
  // TÍNH NĂNG COPY DIỄN TIẾN BỆNH MỖI NGÀY THEO CHUẨN SOAP BỆNH VIỆN
  // ==============================================================================
  generateDailySoapText(patient) {
    if (!patient) return '';
    const p = { ...patient };
    this.normalizePatientClsAndOrders(p);

    let lines = [];
    const plain = (v) => this.stripHtmlPreserveNumbers(v || '').trim();

    // (S) Triệu chứng cơ năng
    lines.push('(S)');
    const tcPlain = plain(p.trieu_chung);
    if (tcPlain) {
      lines.push(tcPlain);
    } else {
      lines.push('Tỉnh táo, không sốt, ăn uống được');
    }

    // (O) Khám thực thể & Cận lâm sàng
    lines.push('(O)');
    const klsPlain = plain(p.kham_lam_sang);
    if (klsPlain) {
      lines.push(klsPlain);
    } else {
      lines.push('Bệnh nhân tỉnh, tiếp xúc tốt\nDa niêm hồng, chi ấm, mạch rõ\nTim đều, phổi trong, bụng mềm');
    }

    const clsHcPlain = plain(p.cls_hien_co);
    if (clsHcPlain) {
      lines.push('CLS:');
      const clsLines = clsHcPlain.split('\n');
      clsLines.forEach(l => {
        const trL = l.trim();
        if (!trL) return;
        if (/^[-–—]{3,}$/.test(trL)) {
          lines.push('------');
        } else {
          lines.push(trL.startsWith('-') ? trL : `- ${trL}`);
        }
      });
    }

    // (A) Chẩn đoán & Vấn đề
    lines.push('(A)');
    const cdPlain = plain(p.chan_doan);
    if (cdPlain) {
      lines.push(cdPlain);
    } else {
      lines.push('Theo dõi diễn tiến ổn định');
    }

    // (P) Y lệnh & Điều trị
    lines.push('(P)');
    const ylPlain = plain(p.y_lenh);
    if (ylPlain) {
      lines.push(ylPlain);
    }
    const rxPlain = plain(p.them_thuoc);
    if (rxPlain) {
      lines.push(`[Thêm thuốc]: ${rxPlain}`);
    }
    const clsClPlain = plain(p.cls_can_lam);
    if (clsClPlain) {
      lines.push(`Chỉ định cận lâm sàng:\n${clsClPlain}`);
    }

    return lines.join('\n');
  }

  copyDailySoapProgress(patientId) {
    let p = null;
    if (patientId) {
      p = this.patientList.find(item => item.id === patientId);
    }
    if (!p && this.currentEditingPatientId) {
      p = this.patientList.find(item => item.id === this.currentEditingPatientId);
    }
    if (!p) return;

    // Chỉ đọc trực tiếp từ modal khi Modal Chi tiết đang thực sự mở (tránh lấy dữ liệu cũ từ modal đã đóng)
    const detailModal = document.getElementById('patientDetailModal');
    const isDetailModalOpen = !!(detailModal && detailModal.classList.contains('active'));
    const modalId = document.getElementById('editPatientId')?.value;
    if (isDetailModalOpen && modalId && modalId === p.id) {
      this.syncAllTextareasFromModalRichEditors();
      const readField = (elId, fallback) => {
        const el = document.getElementById(elId);
        return el ? el.value.trim() : fallback;
      };
      p = {
        ...p,
        trieu_chung: readField('editTrieuChung', p.trieu_chung),
        kham_lam_sang: readField('editKhamLamSang', p.kham_lam_sang),
        chan_doan: readField('editDiagnosis', p.chan_doan),
        cls_hien_co: readField('editClsHienCo', p.cls_hien_co),
        cls_can_lam: readField('editClsCanLam', p.cls_can_lam),
        y_lenh: readField('editOrders', p.y_lenh),
        them_thuoc: readField('editThemThuoc', p.them_thuoc)
      };
    }

    const text = this.generateDailySoapText(p);

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        if (window.showToast) {
          window.showToast({
            title: '📄 ĐÃ SAO CHÉP DIỄN TIẾN BỆNH (SOAP)',
            message: `Đã copy diễn tiến ca "${p.ten || 'NB'}" ra clipboard, dán trực tiếp vào bệnh án!`,
            type: 'success',
            icon: '📄'
          });
        }
      }).catch(() => {
        this.fallbackCopyToClipboard(text, 'diễn tiến bệnh (SOAP)');
      });
    } else {
      this.fallbackCopyToClipboard(text, 'diễn tiến bệnh (SOAP)');
    }
  }

  // ==============================================================================
  // CHUYỂN NỘI DUNG TỰ ĐỘNG TỪ "CLS CẦN LÀM" -> "CLS HIỆN CÓ" & "THÊM THUỐC" -> "Y LỆNH"
  // ==============================================================================
  async transferPendingClsToPresent(patientId) {
    const idx = this.patientList.findIndex(p => p.id === patientId);
    if (idx === -1) return;
    const p = this.patientList[idx];
    const pending = (p.cls_can_lam || '').trim();
    if (!pending) return;

    const currentPresent = (p.cls_hien_co || '').trim();
    const newPresent = currentPresent ? `${currentPresent}\n${pending}` : pending;

    p.cls_hien_co = newPresent;
    p.cls_can_lam = '';
    p.cls = newPresent;

    // Kiểm tra xem còn mục chờ thực hiện nào không (nếu không còn thêm thuốc thì chuyển về Ổn định)
    if ((!p.them_thuoc || !p.them_thuoc.trim()) && p.handover_status === CONFIG.HANDOVER_STATUS.WAITING_CLS) {
      p.handover_status = CONFIG.HANDOVER_STATUS.NONE;
    }

    p.updated_at = new Date().toISOString();
    this.saveLocalCache();
    this.render();

    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate).catch(() => {});
    }

    if (window.showToast) {
      window.showToast({
        title: '☑️ ĐÃ CHUYỂN VÀO CLS HIỆN CÓ',
        message: `Đã cập nhật chỉ định sang CLS hiện có cho người bệnh ${p.ten || ''}`,
        type: 'success',
        icon: '🔬'
      });
    }
  }

  async transferExtraRxToOrders(patientId) {
    const idx = this.patientList.findIndex(p => p.id === patientId);
    if (idx === -1) return;
    const p = this.patientList[idx];
    const extra = (p.them_thuoc || '').trim();
    if (!extra) return;

    const currentOrders = (p.y_lenh || '').trim();
    const newOrders = currentOrders ? `${currentOrders}\n${extra}` : extra;

    p.y_lenh = newOrders;
    p.them_thuoc = '';

    // Kiểm tra xem còn mục chờ thực hiện nào không (nếu không còn CLS cần làm thì chuyển về Ổn định)
    if ((!p.cls_can_lam || !p.cls_can_lam.trim()) && p.handover_status === CONFIG.HANDOVER_STATUS.WAITING_CLS) {
      p.handover_status = CONFIG.HANDOVER_STATUS.NONE;
    }

    p.updated_at = new Date().toISOString();
    this.saveLocalCache();
    this.render();

    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate).catch(() => {});
    }

    if (window.showToast) {
      window.showToast({
        title: '☑️ ĐÃ NHẬP VÀO Y LỆNH ĐIỀU TRỊ',
        message: `Đã đưa thuốc bổ sung vào Y lệnh điều trị chính cho người bệnh ${p.ten || ''}`,
        type: 'success',
        icon: '💊'
      });
    }
  }

  transferPendingClsToPresentInModal() {
    this.syncAllTextareasFromModalRichEditors();
    const pendingEl = document.getElementById('editClsCanLam');
    const presentEl = document.getElementById('editClsHienCo');
    if (!pendingEl || !presentEl) return;

    const pending = pendingEl.value.trim();
    if (!pending) {
      if (window.showToast) window.showToast('Không có nội dung CLS cần làm để chuyển!');
      return;
    }

    const present = presentEl.value.trim();
    presentEl.value = present ? `${present}\n${pending}` : pending;
    pendingEl.value = '';
    this.syncModalRichEditorsFromTextareas();
    this.updateModalDiagnosisMetricsPreview();

    // Kiểm tra trạng thái nếu không còn thêm thuốc thì chuyển select về Ổn định
    const extraRx = document.getElementById('editThemThuoc')?.value.trim();
    const statusSelect = document.getElementById('editHandoverStatus');
    if (!extraRx && statusSelect && statusSelect.value === CONFIG.HANDOVER_STATUS.WAITING_CLS) {
      statusSelect.value = CONFIG.HANDOVER_STATUS.NONE;
      this.onDetailStatusChange(CONFIG.HANDOVER_STATUS.NONE);
    }

    if (window.showToast) {
      window.showToast('☑️ Đã chuyển nội dung sang ô CLS Hiện có!');
    }
  }

  transferExtraRxToOrdersInModal() {
    this.syncAllTextareasFromModalRichEditors();
    const extraEl = document.getElementById('editThemThuoc');
    const ordersEl = document.getElementById('editOrders');
    if (!extraEl || !ordersEl) return;

    const extra = extraEl.value.trim();
    if (!extra) {
      if (window.showToast) window.showToast('Không có thuốc bổ sung để nhập vào Y lệnh!');
      return;
    }

    const orders = ordersEl.value.trim();
    ordersEl.value = orders ? `${orders}\n${extra}` : extra;
    extraEl.value = '';
    this.syncModalRichEditorsFromTextareas();

    // Kiểm tra trạng thái nếu không còn CLS cần làm thì chuyển select về Ổn định
    const pendingCls = document.getElementById('editClsCanLam')?.value.trim();
    const statusSelect = document.getElementById('editHandoverStatus');
    if (!pendingCls && statusSelect && statusSelect.value === CONFIG.HANDOVER_STATUS.WAITING_CLS) {
      statusSelect.value = CONFIG.HANDOVER_STATUS.NONE;
      this.onDetailStatusChange(CONFIG.HANDOVER_STATUS.NONE);
    }

    if (window.showToast) {
      window.showToast('☑️ Đã chuyển thuốc vào Y lệnh điều trị chính!');
    }
  }

  // ==============================================================================
  // TÍNH NĂNG SMART SOAP PASTE: BÓC TÁCH NỘI DUNG TỰ ĐỘNG
  // ==============================================================================
  openSmartSoapPasteModal() {
    const modal = document.getElementById('smartSoapModal');
    if (modal) {
      const input = document.getElementById('smartSoapInput');
      if (input) input.value = '';
      modal.classList.add('active');
      setTimeout(() => input?.focus(), 100);
    }
  }

  closeSmartSoapPasteModal() {
    const modal = document.getElementById('smartSoapModal');
    if (modal) modal.classList.remove('active');
  }

  parseSoapText(text) {
    if (!text || typeof text !== 'string') return {};

    const result = {
      trieu_chung: '',
      kham_lam_sang: '',
      cls_hien_co: '',
      cls_can_lam: '',
      chan_doan: '',
      y_lenh: '',
      them_thuoc: ''
    };

    let normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // Loại bỏ các dòng tiêu đề tổng quát ở đầu văn bản (như "DIỄN TIẾN BỆNH", "SOAP LÂM SÀNG", "PHIẾU ĐIỀU TRỊ"...)
    normalized = normalized.replace(/^\s*(?:DIỄN TIẾN BỆNH|DIỄN BIẾN BỆNH|DIỄN TIẾN LÂM SÀNG|DIỄN BIẾN LÂM SÀNG|DIỄN TIẾN|DIỄN BIẾN|DIEN TIEN BENH|DIEN BIEN BENH|SOAP LÂM SÀNG|BỆNH ÁN HẰNG NGÀY)\s*[:\-]?\s*$/gim, '').trim();

    // Hỗ trợ trường hợp người dùng dán SOAP trên một dòng hoặc không ngắt dòng trước (S), (O), (A), (P)
    normalized = normalized.replace(/([^\n\d\.\-\*\+\/])\s+((?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?[\(\[\{【]\s*[SOAPsoap]\s*[\)\]\}】])/g, '$1\n$2');

    const lines = normalized.split('\n');
    const isPrefixMatch = (line, regex) => regex.test(line.trim());

    // Tránh nhận nhầm tên vi khuẩn viết tắt (S. aureus, P. aeruginosa, A. baumannii, O. tsutsugamushi) và chỉ số P/F: thành đầu mục SOAP
    const genusGuard = '(?!\\s*(?:aureus|suis|pneumoniae|pyogenes|epidermidis|typhi|paratyphi|aeruginosa|baumannii|tsutsugamushi|maltophilia)\\b)';
    // (S) - Triệu chứng cơ năng / Subjective
    const sRegex = new RegExp(`^(?:(?:\\d+[\\.\\/\\)-]|\\*|-|•)\\s*)?(?:[\\(\\[\\{【]\\s*S\\s*[\\)\\]\\}】]|S\\s*[:\\-]|S\\.(?=${genusGuard}(?:\\s|$))|S\\/(?=\\s|$)|S\\s*\\)|S(?=\\s*$)|triệu chứng(?: cơ năng)?\\s*[:\\-]|bệnh sử\\s*[:\\-]|tiền sử\\s*[:\\-]|\\(S\\)\\s*triệu chứng)`, 'i');

    // (O) - Khám thực thể / Objective
    const oRegex = new RegExp(`^(?:(?:\\d+[\\.\\/\\)-]|\\*|-|•)\\s*)?(?:[\\(\\[\\{【]\\s*O\\s*[\\)\\]\\}】]|O\\s*[:\\-]|O\\.(?=${genusGuard}(?:\\s|$))|O\\/(?=\\s|$)|O\\s*\\)|O(?=\\s*$)|khám thực thể(?:\\s*&.*)?\\s*[:\\-]|khám lâm sàng\\s*[:\\-]|khám toàn thân\\s*[:\\-]|khám\\s*[:\\-]|thực thể\\s*[:\\-]|\\(O\\)\\s*khám)`, 'i');

    // (A) - Chẩn đoán / Assessment
    const aRegex = new RegExp(`^(?:(?:\\d+[\\.\\/\\)-]|\\*|-|•)\\s*)?(?:[\\(\\[\\{【]\\s*A\\s*[\\)\\]\\}】]|A\\s*[:\\-]|A\\.(?=${genusGuard}(?:\\s|$))|A\\/(?=\\s|$)|A\\s*\\)|A(?=\\s*$)|chẩn đoán(?:\\s*xác định|\\s*sơ bộ|\\s*&.*)?\\s*[:\\-]|đánh giá(?:\\s*&.*)?\\s*[:\\-]|vấn đề(?:\\s*lâm sàng)?\\s*[:\\-]|\\(A\\)\\s*chẩn đoán)`, 'i');

    // (P) - Kế hoạch & Y lệnh / Plan (không khớp "P/F: 250")
    const pRegex = new RegExp(`^(?:(?:\\d+[\\.\\/\\)-]|\\*|-|•)\\s*)?(?:[\\(\\[\\{【]\\s*P\\s*[\\)\\]\\}】]|P\\s*[:\\-]|P\\.(?=${genusGuard}(?:\\s|$))|P\\/(?!\\s*F\\b)(?=\\s|$)|P\\s*\\)|P(?=\\s*$)|kế hoạch(?:\\s*điều trị|\\s*&.*)?\\s*[:\\-]|y lệnh(?:\\s*điều trị|\\s*thuốc|\\s*&.*)?\\s*[:\\-]|điều trị\\s*[:\\-]|hướng xử trí\\s*[:\\-]|xử trí\\s*[:\\-]|\\(P\\)\\s*y lệnh)`, 'i');

    // Thêm thuốc
    const rxExtraRegex = /^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:\[\s*thêm thuốc\s*\]\s*[:\-]?|thêm thuốc\s*[:\-]|thuốc bổ sung\s*[:\-]|thuốc thêm\s*[:\-])/i;

    // CLS Cần làm (chỉ định CLS)
    const clsPendingRegex = /^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:chỉ định (?:cận lâm sàng|cls)|cls cần làm|cận lâm sàng cần làm|đề nghị (?:cls|cận lâm sàng)|làm cls|làm xét nghiệm|làm xn)/i;

    // CLS Hiện có (kết quả CLS) - kiểm tra sau khi loại trừ CLS Cần làm
    const clsHcRegex = /^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:[\(\[\{【]\s*CLS\s*[\)\]\}】]|CLS\b|cận lâm sàng|kết quả (?:cls|xét nghiệm|xn)|xét nghiệm\s*[:\-]|xn\s*[:\-])/i;

    function stripHeaderFromLine(line, matchedType) {
      let cleaned = line.trim();
      if (matchedType === 'S') {
        cleaned = cleaned.replace(/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:[\(\[\{【]\s*S\s*[\)\]\}】]|S\s*[:\.\-\/]|S\s*\)|S(?=\s*$)|triệu chứng(?: cơ năng)?\s*[:\-]|bệnh sử\s*[:\-]|tiền sử\s*[:\-]|\(S\)\s*triệu chứng)\s*/i, '');
      } else if (matchedType === 'O') {
        cleaned = cleaned.replace(/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:[\(\[\{【]\s*O\s*[\)\]\}】]|O\s*[:\.\-\/]|O\s*\)|O(?=\s*$)|khám thực thể(?:\s*&.*)?\s*[:\-]|khám lâm sàng\s*[:\-]|khám toàn thân\s*[:\-]|khám\s*[:\-]|thực thể\s*[:\-]|\(O\)\s*khám)\s*/i, '');
      } else if (matchedType === 'CLS_HC') {
        if (/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:CLS|cận lâm sàng|kết quả (?:cls|xét nghiệm)|xét nghiệm)\s*[:\.\-\/]?\s*$/i.test(cleaned)) {
          return '';
        }
        if (/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:CLS|cận lâm sàng|kết quả (?:cls|xét nghiệm)|xét nghiệm)\s*[:\.\-]\s+/i.test(cleaned)) {
          cleaned = cleaned.replace(/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:CLS|cận lâm sàng|kết quả (?:cls|xét nghiệm)|xét nghiệm)\s*[:\.\-]\s*/i, '');
        }
      } else if (matchedType === 'A') {
        cleaned = cleaned.replace(/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:[\(\[\{【]\s*A\s*[\)\]\}】]|A\s*[:\.\-\/]|A\s*\)|A(?=\s*$)|chẩn đoán(?:\s*xác định|\s*sơ bộ|\s*&.*)?\s*[:\-]|đánh giá(?:\s*&.*)?\s*[:\-]|vấn đề(?:\s*lâm sàng)?\s*[:\-]|\(A\)\s*chẩn đoán)\s*/i, '');
      } else if (matchedType === 'P') {
        cleaned = cleaned.replace(/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:[\(\[\{【]\s*P\s*[\)\]\}】]|P\s*[:\.\-\/]|P\s*\)|P(?=\s*$)|kế hoạch(?:\s*điều trị|\s*&.*)?\s*[:\-]|y lệnh(?:\s*điều trị|\s*thuốc|\s*&.*)?\s*[:\-]|điều trị\s*[:\-]|hướng xử trí\s*[:\-]|xử trí\s*[:\-]|\(P\)\s*y lệnh)\s*/i, '');
      } else if (matchedType === 'CLS_CL') {
        if (/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:chỉ định (?:cận lâm sàng|cls)|cls cần làm|cận lâm sàng cần làm|đề nghị (?:cls|cận lâm sàng))\s*[:\-]?\s*$/i.test(cleaned)) {
          return '';
        }
        if (/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:chỉ định (?:cận lâm sàng|cls)|cls cần làm|cận lâm sàng cần làm|đề nghị (?:cls|cận lâm sàng))\s*[:\-]\s*/i.test(cleaned)) {
          cleaned = cleaned.replace(/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:chỉ định (?:cận lâm sàng|cls)|cls cần làm|cận lâm sàng cần làm|đề nghị (?:cls|cận lâm sàng))\s*[:\-]\s*/i, '');
        }
      } else if (matchedType === 'RX_EXTRA') {
        cleaned = cleaned.replace(/^(?:(?:\d+[\.\/\)-]|\*|-|•)\s*)?(?:\[\s*thêm thuốc\s*\]\s*[:\-]?|thêm thuốc\s*[:\-]|thuốc bổ sung\s*[:\-]|thuốc thêm\s*[:\-])\s*/i, '');
      }
      return cleaned;
    }

    const sections = {
      trieu_chung: [],
      kham_lam_sang: [],
      cls_hien_co: [],
      cls_can_lam: [],
      chan_doan: [],
      y_lenh: [],
      them_thuoc: []
    };

    let currentSection = null;

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      // Bỏ qua dòng trống nếu chưa vào section nào
      if (!trimmed && !currentSection) continue;

      // 1. Kiểm tra S
      if (isPrefixMatch(trimmed, sRegex)) {
        currentSection = 'trieu_chung';
        const rem = stripHeaderFromLine(trimmed, 'S');
        if (rem) sections.trieu_chung.push(rem);
        continue;
      }

      // 2. Kiểm tra O
      if (isPrefixMatch(trimmed, oRegex)) {
        currentSection = 'kham_lam_sang';
        const rem = stripHeaderFromLine(trimmed, 'O');
        if (rem) sections.kham_lam_sang.push(rem);
        continue;
      }

      // 3. Kiểm tra A
      if (isPrefixMatch(trimmed, aRegex)) {
        currentSection = 'chan_doan';
        const rem = stripHeaderFromLine(trimmed, 'A');
        if (rem) sections.chan_doan.push(rem);
        continue;
      }

      // 4. Kiểm tra các nhánh phụ (Thêm thuốc, CLS cần làm)
      if (isPrefixMatch(trimmed, rxExtraRegex)) {
        currentSection = 'them_thuoc';
        const rem = stripHeaderFromLine(trimmed, 'RX_EXTRA');
        if (rem) sections.them_thuoc.push(rem);
        continue;
      }

      if (isPrefixMatch(trimmed, clsPendingRegex)) {
        currentSection = 'cls_can_lam';
        const rem = stripHeaderFromLine(trimmed, 'CLS_CL');
        if (rem) sections.cls_can_lam.push(rem);
        continue;
      }

      // 5. Kiểm tra CLS hiện có (sau khi đã loại trừ CLS Cần làm)
      if (isPrefixMatch(trimmed, clsHcRegex)) {
        currentSection = 'cls_hien_co';
        const rem = stripHeaderFromLine(trimmed, 'CLS_HC');
        if (rem) sections.cls_hien_co.push(rem);
        continue;
      }

      // 6. Kiểm tra P
      if (isPrefixMatch(trimmed, pRegex)) {
        currentSection = 'y_lenh';
        const rem = stripHeaderFromLine(trimmed, 'P');
        if (rem) sections.y_lenh.push(rem);
        continue;
      }

      // Nếu không khớp header nào: gán dòng này vào section hiện tại
      if (currentSection) {
        sections[currentSection].push(rawLine);
      } else {
        // Nếu chưa có section nào mà đã có chữ, mặc định đưa vào khám lâm sàng
        sections.kham_lam_sang.push(rawLine);
      }
    }

    let hasAnyKey = false;
    for (const key of Object.keys(sections)) {
      result[key] = sections[key].join('\n').trim();
      if (result[key]) hasAnyKey = true;
    }

    if (!hasAnyKey && normalized.trim()) {
      result.kham_lam_sang = normalized.trim();
    }

    return result;
  }

  applySmartSoapPaste() {
    const input = document.getElementById('smartSoapInput');
    if (!input || !input.value.trim()) {
      if (window.showToast) window.showToast('Vui lòng dán nội dung diễn tiến trước!');
      return;
    }

    const parsed = this.parseSoapText(input.value);

    // Điền vào các ô của Detail Modal
    if (parsed.trieu_chung && document.getElementById('editTrieuChung')) {
      document.getElementById('editTrieuChung').value = parsed.trieu_chung;
    }
    if (parsed.kham_lam_sang && document.getElementById('editKhamLamSang')) {
      document.getElementById('editKhamLamSang').value = parsed.kham_lam_sang;
    }
    if (parsed.cls_hien_co && document.getElementById('editClsHienCo')) {
      document.getElementById('editClsHienCo').value = parsed.cls_hien_co;
    }
    if (parsed.cls_can_lam && document.getElementById('editClsCanLam')) {
      document.getElementById('editClsCanLam').value = parsed.cls_can_lam;
    }
    if (parsed.chan_doan && document.getElementById('editDiagnosis')) {
      document.getElementById('editDiagnosis').value = parsed.chan_doan;
    }
    if (parsed.y_lenh && document.getElementById('editOrders')) {
      document.getElementById('editOrders').value = parsed.y_lenh;
    }
    if (parsed.them_thuoc && document.getElementById('editThemThuoc')) {
      document.getElementById('editThemThuoc').value = parsed.them_thuoc;
    }
    this.syncModalRichEditorsFromTextareas();

    this.closeSmartSoapPasteModal();

    if (window.showToast) {
      window.showToast({
        title: '⚡ TỰ ĐỘNG BÓC TÁCH SOAP THÀNH CÔNG',
        message: 'Đã phân tách nội dung vào các ô (S), (O), (A), (P). Bạn có thể kiểm tra và bấm Lưu!',
        type: 'success',
        icon: '✨'
      });
    }
  }

  // ==============================================================================
  // MENU THAO TÁC NHANH (CONTEXT MENU) THAY THẾ CỘT THAO TÁC RIÊNG
  // ==============================================================================
  showRowContextMenu(event, patientId) {
    const p = this.patientList.find(x => x.id === patientId);
    if (!p) return;

    // Xóa menu cũ nếu đang mở
    this.closeRowContextMenu();

    const menu = document.createElement('div');
    menu.id = 'activeRowContextMenu';
    menu.className = 'med-context-menu';

    menu.innerHTML = `
      <div style="padding: 4px 8px; font-size: 11px; font-weight: 800; color: var(--primary-accent); border-bottom: 1px solid var(--border); margin-bottom: 4px;">
        👤 ${this.escape(p.ten || 'Người bệnh')} (${this.escape(p.phong_giuong || 'P/G')})
      </div>
      <div class="med-context-item" onclick="window.patientController.openPatientDetailModal('${p.id}'); window.patientController.closeRowContextMenu();">
        <span>✏️</span> <span>Sửa Chi Tiết (SOAP)</span>
      </div>
      <div class="med-context-item" onclick="window.patientController.copyDailySoapProgress('${p.id}'); window.patientController.closeRowContextMenu();">
        <span>📄</span> <span>Copy Diễn Tiến (SOAP)</span>
      </div>
      <div class="med-context-item" onclick="window.patientController.copySinglePatientZalo('${p.id}'); window.patientController.closeRowContextMenu();">
        <span>📋</span> <span>Copy Bàn Giao Zalo</span>
      </div>
      <div class="med-context-item" onclick="window.handoverController.openHandoverModal('${p.id}'); window.patientController.closeRowContextMenu();">
        <span>🔔</span> <span>Đổi Trạng Thái / Bàn Giao</span>
      </div>
      <div class="med-context-divider"></div>
      <div class="med-context-item" onclick="window.patientController.insertRowAfter('${p.id}'); window.patientController.closeRowContextMenu();">
        <span>➕</span> <span>Thêm dòng bên dưới</span>
      </div>
      <div class="med-context-item danger" onclick="window.patientController.deletePatient('${p.id}'); window.patientController.closeRowContextMenu();">
        <span>🗑️</span> <span>Xóa Người Bệnh</span>
      </div>
    `;

    document.body.appendChild(menu);

    // Tính toán tọa độ hiển thị trong màn hình
    const x = Math.min(event.clientX, window.innerWidth - 230);
    const y = Math.min(event.clientY, window.innerHeight - 270);
    menu.style.left = `${Math.max(10, x)}px`;
    menu.style.top = `${Math.max(10, y)}px`;

    // Đóng khi click ra ngoài (lưu tham chiếu để gỡ listener sạch khi đóng từ nút trong menu)
    const onOutsideClick = (e) => {
      if (!menu.contains(e.target)) {
        this.closeRowContextMenu();
      }
    };
    this._contextMenuOutsideHandler = onOutsideClick;
    this._contextMenuAttachTimer = setTimeout(() => {
      document.addEventListener('click', onOutsideClick);
      document.addEventListener('contextmenu', onOutsideClick);
    }, 50);
  }

  closeRowContextMenu() {
    if (this._contextMenuAttachTimer) {
      clearTimeout(this._contextMenuAttachTimer);
      this._contextMenuAttachTimer = null;
    }
    if (this._contextMenuOutsideHandler) {
      document.removeEventListener('click', this._contextMenuOutsideHandler);
      document.removeEventListener('contextmenu', this._contextMenuOutsideHandler);
      this._contextMenuOutsideHandler = null;
    }
    const existing = document.getElementById('activeRowContextMenu');
    if (existing) existing.remove();
  }

  // ==============================================================================
  // TÍNH NĂNG COPY QUA ZALO CHO NGƯỜI BỆNH
  // ==============================================================================
  copySinglePatientZalo(patientId) {
    if (window.handoverController) {
      window.handoverController.copySinglePatientZalo(patientId);
    }
  }

  copyCurrentPatientZalo() {
    if (!this.currentEditingPatientId) return;
    const p = this.patientList.find(item => item.id === this.currentEditingPatientId);
    if (!p) return;

    this.syncAllTextareasFromModalRichEditors();
    const chanDoan = document.getElementById('editDiagnosis')?.value.trim();
    const clsHcVal = document.getElementById('editClsHienCo') ? document.getElementById('editClsHienCo').value.trim() : '';
    const clsClVal = document.getElementById('editClsCanLam') ? document.getElementById('editClsCanLam').value.trim() : '';
    const ylVal = document.getElementById('editOrders')?.value.trim();
    const themThuocVal = document.getElementById('editThemThuoc') ? document.getElementById('editThemThuoc').value.trim() : '';
    const hoStatus = document.getElementById('editHandoverStatus')?.value;
    const hoIssues = document.getElementById('editHandoverIssues')?.value.trim();
    const hoActions = document.getElementById('editHandoverActions')?.value.trim();

    const readModalVal = (elId, fallback) => {
      const el = document.getElementById(elId);
      return el ? el.value.trim() : fallback;
    };

    const tempP = {
      ...p,
      chan_doan: readModalVal('editDiagnosis', p.chan_doan),
      cls_hien_co: readModalVal('editClsHienCo', p.cls_hien_co),
      cls_can_lam: readModalVal('editClsCanLam', p.cls_can_lam),
      y_lenh: readModalVal('editOrders', p.y_lenh),
      them_thuoc: readModalVal('editThemThuoc', p.them_thuoc),
      handover_status: hoStatus || p.handover_status,
      handover_issues: hoIssues !== undefined ? hoIssues : p.handover_issues,
      handover_actions: hoActions !== undefined ? hoActions : p.handover_actions
    };

    if (window.handoverController) {
      const text = window.handoverController.formatPatientZaloText(tempP, true);
      window.handoverController.copyText(text, `📋 Đã sao chép người bệnh ${p.ten || ''} qua Zalo!`);
    }
  }

  // ==============================================================================
  // IN CHO ĐIỀU DƯỠNG (PHIẾU Y LỆNH & CLS CẦN LÀM)
  // ==============================================================================
  openNursePrintModal() {
    if (!window.authController?.isLoggedIn) {
      window.authController?.showGateOverlay?.();
      return;
    }
    const modal = document.getElementById('nursePrintModal');
    if (!modal) return;

    this.renderNursePrintPreview();
    modal.classList.add('active');
  }

  closeNursePrintModal() {
    const modal = document.getElementById('nursePrintModal');
    if (modal) modal.classList.remove('active');
  }

  renderNursePrintPreview() {
    const container = document.getElementById('nursePrintArea');
    if (!container) return;

    this.patientList.forEach(p => this.normalizePatientClsAndOrders(p));

    // Đếm số người bệnh có chỉ định cần làm (CLS cần làm hoặc Thêm thuốc)
    const pendingPatients = this.patientList.filter(p => {
      const hasCls = Boolean(p.cls_can_lam && p.cls_can_lam.trim());
      const hasRx = Boolean(p.them_thuoc && p.them_thuoc.trim());
      return hasCls || hasRx;
    });

    const countEl = document.getElementById('nursePendingCount');
    if (countEl) countEl.innerText = pendingPatients.length;

    const onlyPending = document.getElementById('nurseFilterOnlyPending')?.checked ?? true;
    const targetList = onlyPending ? pendingPatients : this.patientList;

    const reportIso = this.parseClinicalDateToIso(this.currentDate) || this.getTodayIso();
    const reportDateObj = new Date(`${reportIso}T00:00:00`);
    const todayStr = !isNaN(reportDateObj.getTime())
      ? reportDateObj.toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit' })
      : new Date().toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit' });
    const nowTimeStr = new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit'
    });

    if (targetList.length === 0) {
      container.innerHTML = `
        <div class="nurse-empty-state">
          <div style="font-size: 36px; margin-bottom: 8px;">🎉</div>
          <div style="font-size: 15px; font-weight: 700; color: #15803d; margin-bottom: 4px;">Hiện tại không có chỉ định mới cần thực hiện!</div>
          <div style="font-size: 13px; color: var(--text-muted);">
            Tất cả người bệnh trong danh sách chưa có chỉ định <strong>CLS cần làm</strong> hoặc <strong>Thêm thuốc</strong> mới.
          </div>
          <div style="margin-top: 14px;">
            <button class="btn btn-secondary btn-sm" onclick="document.getElementById('nurseFilterOnlyPending').checked = false; window.patientController.renderNursePrintPreview();">
              Xem toàn bộ danh sách (${this.patientList.length} người bệnh)
            </button>
          </div>
        </div>
      `;
      return;
    }

    let rowsHtml = '';
    targetList.forEach((p, idx) => {
      const clsCanLamHtml = p.cls_can_lam && p.cls_can_lam.trim()
        ? `<div class="nurse-item-cls"><span class="nurse-bullet">🔬</span> ${this.formatClsDisplay(p.cls_can_lam)}</div>`
        : `<span class="nurse-item-empty">—</span>`;

      const themThuocHtml = p.them_thuoc && p.them_thuoc.trim()
        ? `<div class="nurse-item-rx"><span class="nurse-bullet">💊</span> <strong>${this.formatClinicalDisplay(p.them_thuoc)}</strong></div>`
        : `<span class="nurse-item-empty">—</span>`;

      rowsHtml += `
        <tr>
          <td class="nurse-col-stt">${idx + 1}</td>
          <td class="nurse-col-room">${this.escape(p.phong_giuong || '—')}</td>
          <td class="nurse-col-name">${this.escape(p.ten || '—')}</td>
          <td class="nurse-col-birth">${this.escape(p.nam_sinh_tuoi || '—')}</td>
          <td class="nurse-col-cls">${clsCanLamHtml}</td>
          <td class="nurse-col-rx">${themThuocHtml}</td>
        </tr>
      `;
    });

    container.innerHTML = `
      <div class="nurse-sheet-content">
        <!-- Tiêu đề và ngày in phiếu điều dưỡng nhỏ gọn -->
        <div class="nurse-print-header">
          <span class="nurse-print-title">📋 PHIẾU Y LỆNH &amp; CHỈ ĐỊNH CLS CHO ĐIỀU DƯỠNG</span>
          <span class="nurse-print-date">Ngày: ${todayStr} • ${nowTimeStr}</span>
        </div>
        <table class="nurse-table">
          <thead>
            <tr>
              <th style="width: 35px; text-align: center;">STT</th>
              <th style="width: 85px; text-align: center;">Phòng/Giường</th>
              <th style="width: 160px;">Họ và Tên NB</th>
              <th style="width: 80px; text-align: center;">Năm sinh (Tuổi)</th>
              <th style="width: 42%;">🔬 CLS CẦN LÀM (XN / CĐHA)</th>
              <th style="width: 42%;">💊 THÊM THUỐC / Y LỆNH MỚI</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }

  printPatientTable() {
    this.executePrint(() => {
      if (window.medWardApp?.updatePrintDateNote) {
        window.medWardApp.updatePrintDateNote();
      }
    });
  }

  printNurseWorklist() {
    this.renderNursePrintPreview();
    const modal = document.getElementById('nursePrintModal');
    if (modal && !modal.classList.contains('active')) {
      modal.classList.add('active');
    }
    this.executePrint(null, 'print-nurse-mode');
  }

  executePrint(beforePrintFn, modeClass = null) {
    const isDark = document.body.classList.contains('dark-theme') || document.documentElement.classList.contains('dark-theme');
    
    // 1. Tạm ẩn thông báo toast nếu đang hiển thị
    const toastContainer = document.getElementById('toastContainer');
    const prevToastDisplay = toastContainer ? toastContainer.style.display : '';
    if (toastContainer) toastContainer.style.display = 'none';

    // 2. Chuyển tạm thời khỏi giao diện đêm để không dính nền đen và chữ trắng
    if (isDark) {
      document.body.classList.remove('dark-theme');
      document.documentElement.classList.remove('dark-theme');
    }

    // 3. Kích hoạt class chế độ in chuyên biệt
    if (modeClass) {
      document.body.classList.add(modeClass);
    }

    if (typeof beforePrintFn === 'function') {
      beforePrintFn();
    }

    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      if (modeClass) document.body.classList.remove(modeClass);
      if (isDark) {
        document.body.classList.add('dark-theme');
        document.documentElement.classList.add('dark-theme');
      }
      if (toastContainer) toastContainer.style.display = prevToastDisplay;
      window.removeEventListener('afterprint', restore);
    };

    window.addEventListener('afterprint', restore);

    setTimeout(() => {
      window.print();
    }, 120);

    // Fallback an toàn đủ dài cho hộp thoại in bất đồng bộ trên điện thoại
    setTimeout(restore, 20000);
  }

  copyNurseWorklistZalo() {
    this.patientList.forEach(p => this.normalizePatientClsAndOrders(p));
    const onlyPending = document.getElementById('nurseFilterOnlyPending')?.checked ?? true;
    
    let targetList = this.patientList;
    if (onlyPending) {
      targetList = this.patientList.filter(p => {
        return Boolean(p.cls_can_lam && p.cls_can_lam.trim()) || Boolean(p.them_thuoc && p.them_thuoc.trim());
      });
    }

    if (targetList.length === 0) {
      if (window.showToast) window.showToast('ℹ️ Không có người bệnh nào có CLS cần làm hoặc Thêm thuốc');
      else if (window.updateSaveStatus) window.updateSaveStatus('ℹ️ Không có người bệnh nào có CLS cần làm hoặc Thêm thuốc', 'warning');
      return;
    }

    const dateStr = this.formatReportDateDisplay('dm');

    let text = `📋 Y LỆNH (${dateStr})\n\n`;

    targetList.forEach((p, idx) => {
      const ten = (p.ten || 'BỆNH NHÂN').toUpperCase();
      const ns = p.nam_sinh_tuoi || '—';
      const phong = p.phong_giuong || 'Chưa xếp phòng';
      const cd = this.stripHtmlPreserveNumbers(p.chan_doan || '') || 'Chưa ghi';

      let issues = [];
      const clsClPlain = this.stripHtmlPreserveNumbers(p.cls_can_lam || '');
      const themThuocPlain = this.stripHtmlPreserveNumbers(p.them_thuoc || '');
      const ylPlain = this.stripHtmlPreserveNumbers(p.y_lenh || '');
      if (clsClPlain) {
        issues.push('CLS: ' + clsClPlain);
      }
      if (themThuocPlain) {
        issues.push('Thuốc thêm: ' + themThuocPlain);
      }
      if (issues.length === 0 && ylPlain) {
        issues.push('Y lệnh: ' + ylPlain);
      }
      const vanDe = issues.length > 0 ? issues.join('; ') : 'Thực hiện y lệnh thường quy';

      text += `${idx + 1}. - BN: ${ten}\n- Năm sinh: ${ns}\n- Phòng: ${phong}\n- CĐ: ${cd}\n- Vấn đề: ${vanDe}\n\n`;
    });

    if (window.handoverController && window.handoverController.copyText) {
      window.handoverController.copyText(text.trim(), '📋 Đã sao chép y lệnh Điều dưỡng qua Zalo!');
    } else {
      navigator.clipboard.writeText(text.trim()).then(() => {
        if (window.showToast) window.showToast('📋 Đã sao chép y lệnh Điều dưỡng qua Zalo!');
      });
    }
  }

  // ==============================================================================
  // TÍNH NĂNG XUẤT FILE EXCEL (.XLSX) VÀ FILE .CSV DỰ PHÒNG CHỐNG MẤT DỮ LIỆU
  // ==============================================================================
  openExportBackupModal() {
    const modal = document.getElementById('exportBackupModal');
    if (!modal) return;
    const countEl = document.getElementById('exportBackupPatientCount');
    if (countEl) {
      countEl.innerText = this.patientList ? this.patientList.length : 0;
    }
    modal.classList.add('active');
  }

  closeExportBackupModal() {
    const modal = document.getElementById('exportBackupModal');
    if (modal) modal.classList.remove('active');
  }

  getExportFilename(extension = 'xlsx') {
    const dateStr = this.formatReportDateDisplay('dmy-dash');

    const { doctor } = this.getEffectiveDoctor();
    const docSlug = (doctor?.username || 'bacsi').replace(/[^a-zA-Z0-9_]/g, '');
    return `DanhSachNguoiBenh_${docSlug}_${dateStr}.${extension}`;
  }

  getExportDataRows() {
    this.patientList.forEach(p => this.normalizePatientClsAndOrders(p));

    // Bảng ánh xạ đầy đủ 7 trạng thái bàn giao → text xuất file
    const HANDOVER_STATUS_LABEL = {
      [CONFIG.HANDOVER_STATUS.CRITICAL]:    '🚨 Nguy kịch (Báo động đỏ)',
      [CONFIG.HANDOVER_STATUS.PENDING]:     '⏳ Cần bàn giao / Theo dõi sát',
      [CONFIG.HANDOVER_STATUS.NOTE]:        '📝 Lưu ý / Ghi chú',
      [CONFIG.HANDOVER_STATUS.WAITING_CLS]: '🔬 Chờ kết quả CLS',
      [CONFIG.HANDOVER_STATUS.RESOLVED]:    '✅ Đã xử trí / Ổn định',
      [CONFIG.HANDOVER_STATUS.DISCHARGED]:  '🏠 Xuất viện / Ra viện',
    };

    return this.patientList.map((p, idx) => {
      const trangThaiGiao = HANDOVER_STATUS_LABEL[p.handover_status] || 'Bình thường';
      const admitInfo = this.getAdmissionDateInfo(p);
      const dengueInfo = this.getDengueDayInfo(p);
      const abxList = this.getAntibioticCoursesInfo(p);
      const dengueExport = dengueInfo
        ? `${dengueInfo.onsetDMY}${dengueInfo.sessionLabel ? ` (${dengueInfo.sessionLabel})` : ''} - ${dengueInfo.dayText}`
        : '';
      const abxExport = abxList
        .map(c => `${c.displayName}: ${c.startDMY} (${c.dayText})`)
        .join('; ');

      return {
        'STT': idx + 1,
        'Buồng - Giường': p.phong_giuong || '',
        'Họ và tên': p.ten || '',
        'Năm sinh / Tuổi': p.nam_sinh_tuoi || '',
        'Ngày nhập viện': admitInfo ? admitInfo.dmy : '',
        'Triệu chứng': this.stripHtmlPreserveNumbers(p.trieu_chung || ''),
        'Khám lâm sàng': this.stripHtmlPreserveNumbers(p.kham_lam_sang || ''),
        'Chẩn đoán': this.stripHtmlPreserveNumbers(p.chan_doan || ''),
        'Ngày sốt SXH': dengueExport,
        'CLS Hiện có': this.stripHtmlPreserveNumbers(p.cls_hien_co || p.cls || ''),
        'CLS Cần làm': this.stripHtmlPreserveNumbers(p.cls_can_lam || ''),
        'Y lệnh điều trị': this.stripHtmlPreserveNumbers(p.y_lenh || ''),
        'Kháng sinh & Ngày dùng': abxExport,
        'Thêm thuốc': this.stripHtmlPreserveNumbers(p.them_thuoc || ''),
        'Trạng thái bàn giao': trangThaiGiao,
        'Vấn đề tồn đọng': p.handover_issues || '',
        'Xử trí / Cần làm tiếp': p.handover_actions || '',
        'Bác sĩ điều trị': p.doctor_name || 'BS. Nguyễn Hữu Đông'
      };
    });
  }

  exportToExcel() {
    if (!this.patientList || this.patientList.length === 0) {
      if (window.showToast) window.showToast('⚠️ Danh sách hiện đang trống, chưa có người bệnh để xuất file!');
      return;
    }

    const filename = this.getExportFilename('xlsx');
    const rows = this.getExportDataRows();

    try {
      if (typeof XLSX !== 'undefined') {
        const worksheet = XLSX.utils.json_to_sheet(rows);

        // Tự động căn chỉnh độ rộng cột thẩm mỹ
        const colWidths = [
          { wch: 6 },  // STT
          { wch: 16 }, // Buồng - Giường
          { wch: 25 }, // Họ và tên
          { wch: 16 }, // Năm sinh / Tuổi
          { wch: 15 }, // Ngày nhập viện
          { wch: 28 }, // Triệu chứng
          { wch: 28 }, // Khám lâm sàng
          { wch: 38 }, // Chẩn đoán
          { wch: 24 }, // Ngày sốt SXH
          { wch: 32 }, // CLS Hiện có
          { wch: 24 }, // CLS Cần làm
          { wch: 36 }, // Y lệnh điều trị
          { wch: 30 }, // Kháng sinh & Ngày dùng
          { wch: 22 }, // Thêm thuốc
          { wch: 24 }, // Trạng thái bàn giao
          { wch: 32 }, // Vấn đề tồn đọng
          { wch: 32 }, // Xử trí / Cần làm tiếp
          { wch: 22 }  // Bác sĩ điều trị
        ];
        worksheet['!cols'] = colWidths;

        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'DS_NguoiBenh');
        XLSX.writeFile(workbook, filename);

        if (window.showToast) {
          window.showToast(`✓ Đã tải file sao lưu Excel: ${filename}`);
        }
      } else {
        // Fallback sang CSV nếu thư viện XLSX chưa nạp kịp
        this.exportToCSV();
      }
    } catch (err) {
      console.error('Lỗi xuất Excel:', err);
      // Fallback xuất CSV chống mất dữ liệu
      this.exportToCSV();
    }
  }

  exportToCSV() {
    if (!this.patientList || this.patientList.length === 0) {
      if (window.showToast) window.showToast('⚠️ Danh sách hiện đang trống, chưa có người bệnh để xuất file!');
      return;
    }

    const filename = this.getExportFilename('csv');
    const rows = this.getExportDataRows();
    if (rows.length === 0) return;

    const headers = Object.keys(rows[0]);
    
    // Định dạng CSV chuẩn với BOM (\uFEFF) để Excel mở hiển thị đúng tiếng Việt có dấu
    let csvContent = '\uFEFF';
    csvContent += headers.map(h => `"${h.replace(/"/g, '""')}"`).join(',') + '\r\n';

    rows.forEach(row => {
      const line = headers.map(header => {
        let val = row[header];
        if (val === null || val === undefined) val = '';
        val = String(val).replace(/"/g, '""');
        return `"${val}"`;
      }).join(',');
      csvContent += line + '\r\n';
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    if (window.showToast) {
      window.showToast(`✓ Đã tải file sao lưu CSV: ${filename}`);
    }
  }

  // ==============================================================================
  // TÍNH NĂNG LỌC TRÙNG BỆNH NHÂN DỰA VÀO: HỌ & TÊN + NĂM SINH
  // ==============================================================================

  // 1. Chuẩn hóa họ tên người bệnh (chữ thường, bỏ dấu cách thừa)
  normalizePatientName(name) {
    if (!name) return '';
    return String(name)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }

  // 2. Trích xuất năm sinh 4 chữ số từ chuỗi nam_sinh_tuoi
  extractBirthYear(str) {
    if (!str) return null;
    const s = String(str).trim();
    if (!s) return null;

    const curYear = new Date().getFullYear();

    // Dạng 1: Tìm chuỗi 4 chữ số năm sinh 19xx hoặc 20xx
    const m = s.match(/\b(19\d{2}|20\d{2})\b/);
    if (m) {
      const y = parseInt(m[1], 10);
      if (y >= 1900 && y <= curYear + 1) return y;
    }

    // Dạng 2: Ngày tháng năm sinh dạng dd/mm/yyyy hoặc yyyy-mm-dd
    const dateMatch = s.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})|(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dateMatch) {
      const y = parseInt(dateMatch[1] || dateMatch[6], 10);
      if (y >= 1900 && y <= curYear + 1) return y;
    }

    // Dạng 3: Người dùng chỉ ghi số tuổi (VD: "41 tuổi", "41t", "(41)") -> ước tính năm sinh
    const ageMatch = s.match(/^\(?\s*(\d{1,3})\s*(?:tuổi|t)?\s*\)?$/i);
    if (ageMatch) {
      const age = parseInt(ageMatch[1], 10);
      if (age >= 0 && age <= 125) {
        return curYear - age;
      }
    }

    return null;
  }

  // 3. Kiểm tra 2 người bệnh có trùng 02 yếu tố: Họ & Tên VÀ Năm Sinh
  isDuplicatePatient(p1, p2) {
    if (!p1 || !p2) return false;
    const n1 = this.normalizePatientName(p1.ten);
    const n2 = this.normalizePatientName(p2.ten);
    if (!n1 || !n2 || n1 === 'bệnh nhân mới' || n2 === 'bệnh nhân mới') return false;
    if (n1 !== n2) return false;

    // Yếu tố 2: Năm sinh
    const y1 = this.extractBirthYear(p1.nam_sinh_tuoi);
    const y2 = this.extractBirthYear(p2.nam_sinh_tuoi);

    if (y1 && y2) {
      return y1 === y2;
    }

    // Nếu không trích được 4 số nhưng chuỗi nam_sinh_tuoi giống nhau và không rỗng
    const raw1 = String(p1.nam_sinh_tuoi || '').trim().toLowerCase();
    const raw2 = String(p2.nam_sinh_tuoi || '').trim().toLowerCase();
    if (raw1 && raw2 && raw1 === raw2) {
      return true;
    }

    return false;
  }

  // 4. Tìm các nhóm người bệnh trùng lặp trong danh sách
  findDuplicatePatientGroups(list = this.patientList) {
    const map = new Map();
    for (const p of list) {
      if (p.is_deleted) continue;
      const normName = this.normalizePatientName(p.ten);
      if (!normName || normName === 'bệnh nhân mới') continue;

      const bYear = this.extractBirthYear(p.nam_sinh_tuoi);
      const rawYear = String(p.nam_sinh_tuoi || '').trim().toLowerCase();
      const yearKey = bYear ? String(bYear) : (rawYear || null);

      // Phải có cả 2 yếu tố: Họ tên VÀ Năm sinh thì mới xác định trùng
      if (!yearKey) continue;

      const groupKey = `${normName}:::${yearKey}`;
      if (!map.has(groupKey)) {
        map.set(groupKey, {
          key: groupKey,
          name: (p.ten || '').trim().toUpperCase(),
          normName: normName,
          birthYear: bYear || p.nam_sinh_tuoi || 'Chưa rõ',
          patients: []
        });
      }
      map.get(groupKey).patients.push(p);
    }

    const dupGroups = [];
    for (const group of map.values()) {
      if (group.patients.length >= 2) {
        dupGroups.push(group);
      }
    }
    return dupGroups;
  }

  // 5. Lấy tập hợp ID của các người bệnh trùng lặp
  getDuplicatePatientIds(list = this.patientList) {
    const groups = this.findDuplicatePatientGroups(list);
    const idSet = new Set();
    groups.forEach(g => g.patients.forEach(p => idSet.add(p.id)));
    return idSet;
  }

  // 6. Tìm bệnh nhân đầu tiên trùng Họ tên & Năm sinh (dùng khi thêm/sửa)
  findFirstDuplicate(name, birthYearAge, excludeId = null) {
    if (!name) return null;
    const normName = this.normalizePatientName(name);
    if (!normName || normName === 'bệnh nhân mới') return null;

    const targetYear = this.extractBirthYear(birthYearAge);
    const targetRaw = String(birthYearAge || '').trim().toLowerCase();
    if (!targetYear && !targetRaw) return null; // Cần có năm sinh để so khớp 02 yếu tố

    for (const p of this.patientList) {
      if (p.is_deleted) continue;
      if (excludeId && p.id === excludeId) continue;

      const pNormName = this.normalizePatientName(p.ten);
      if (pNormName !== normName) continue;

      const pYear = this.extractBirthYear(p.nam_sinh_tuoi);
      const pRaw = String(p.nam_sinh_tuoi || '').trim().toLowerCase();

      if (targetYear && pYear && targetYear === pYear) {
        return p;
      }
      if (targetRaw && pRaw && targetRaw === pRaw) {
        return p;
      }
    }
    return null;
  }

  // 7. Cập nhật Badge báo trùng trên thanh công cụ
  updateDuplicateBadge() {
    const badgeEl = document.getElementById('duplicateBadgeCount');
    const dotEl = document.getElementById('dataMenuDupDot');
    const dupCount = this.getDuplicatePatientIds().size;

    if (badgeEl) {
      if (dupCount > 0) {
        badgeEl.innerText = dupCount;
        badgeEl.style.display = 'inline-flex';
        badgeEl.title = `Có ${dupCount} người bệnh trùng Họ tên & Năm sinh`;
      } else {
        badgeEl.innerText = '0';
        badgeEl.style.display = 'none';
      }
    }
    if (dotEl) {
      dotEl.style.display = dupCount > 0 ? 'inline-block' : 'none';
    }
  }

  // 8. Đánh giá độ đầy đủ thông tin của hồ sơ để ưu tiên giữ lại ca tốt nhất
  calculatePatientScore(p) {
    if (!p) return 0;
    let score = 0;
    if (p.ten && p.ten !== 'BỆNH NHÂN MỚI') score += 10;
    if (p.phong_giuong && p.phong_giuong !== 'D1.01-1') score += 15;
    if (p.doctor_name && !p.doctor_name.includes('Chưa')) score += 10;
    if (p.trieu_chung) score += p.trieu_chung.length * 2;
    if (p.kham_lam_sang) score += p.kham_lam_sang.length * 2;
    if (p.chan_doan) score += p.chan_doan.length * 2;
    if (p.cls) score += p.cls.length * 2;
    if (p.cls_hien_co) score += p.cls_hien_co.length * 2;
    if (p.cls_can_lam) score += p.cls_can_lam.length * 2;
    if (p.y_lenh) score += p.y_lenh.length * 2;
    if (p.them_thuoc) score += p.them_thuoc.length;
    if (p.handover_status && p.handover_status !== CONFIG.HANDOVER_STATUS.NONE) score += 20;
    if (p.handover_issues) score += p.handover_issues.length;
    if (p.handover_actions) score += p.handover_actions.length;
    return score;
  }

  // 9. Mở Modal Lọc Trùng Bệnh Nhân
  openDuplicateModal() {
    const modal = document.getElementById('duplicatePatientModal');
    if (!modal) return;

    this.renderDuplicateModalContent();
    modal.classList.add('active');
  }

  // 10. Đóng Modal Lọc Trùng Bệnh Nhân
  closeDuplicateModal() {
    const modal = document.getElementById('duplicatePatientModal');
    if (modal) modal.classList.remove('active');
  }

  // 11. Render nội dung Modal Lọc Trùng Bệnh Nhân
  renderDuplicateModalContent() {
    const bodyEl = document.getElementById('duplicateModalBody');
    const footerEl = document.getElementById('duplicateModalFooter');
    if (!bodyEl) return;

    const dupGroups = this.findDuplicatePatientGroups();
    const totalDupPatients = dupGroups.reduce((acc, g) => acc + g.patients.length, 0);

    // TRƯỜNG HỢP: KHÔNG CÓ BỆNH NHÂN NÀO BỊ TRÙNG
    if (dupGroups.length === 0) {
      bodyEl.innerHTML = `
        <div class="dup-banner-alert success">
          <div class="dup-banner-icon">✅</div>
          <div>
            <div class="dup-banner-title">Danh sách sạch sẽ - Không phát hiện trùng lặp!</div>
            <div>Tất cả người bệnh trong ngày <strong>${this.escape(this.currentDate)}</strong> đều có thông tin Họ &amp; tên và Năm sinh phân biệt rõ ràng.</div>
          </div>
        </div>
        <div style="text-align: center; padding: 30px 10px; color: var(--text-muted);">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="margin-bottom: 12px; color: #10b981;">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
            <polyline points="22 4 12 14.01 9 11.01"></polyline>
          </svg>
          <div style="font-weight: 600; font-size: 14px; color: var(--text-main);">Hệ thống đã rà soát toàn bộ ${this.patientList.length} người bệnh</div>
          <div style="font-size: 13px; margin-top: 4px;">Tính năng lọc trùng tự động giúp bạn an tâm không bị trùng lặp hồ sơ và y lệnh.</div>
        </div>
      `;

      if (footerEl) {
        footerEl.innerHTML = `
          <button type="button" class="btn btn-secondary" onclick="window.patientController.closeDuplicateModal()">Đóng</button>
        `;
      }
      return;
    }

    // TRƯỜNG HỢP: PHÁT HIỆN CÓ CÁC NHÓM TRÙNG LẶP
    let bodyHtml = `
      <div class="dup-banner-alert warning">
        <div class="dup-banner-icon">⚠️</div>
        <div>
          <div class="dup-banner-title">Phát hiện ${dupGroups.length} nhóm người bệnh (${totalDupPatients} ca) trùng Họ tên &amp; Năm sinh!</div>
          <div>Hệ thống đã nhận diện các hồ sơ có cùng <strong>Họ &amp; Tên</strong> và <strong>Năm sinh</strong>. Vui lòng kiểm tra và lựa chọn bản ghi bạn muốn <strong>GIỮ LẠI</strong> cho mỗi nhóm:</div>
        </div>
      </div>

      <div class="dup-options-bar">
        <label>
          <input type="checkbox" id="chkAutoMergeNotes" checked>
          <span>Tự động gộp Chẩn đoán, CLS &amp; Y lệnh từ ca bị xóa sang ca được giữ lại (bảo toàn dữ liệu)</span>
        </label>
        <span style="color: var(--text-muted); font-size: 12px;">Đã tự động chọn ca đầy đủ nhất ⚡</span>
      </div>

      <div class="dup-group-container">
    `;

    dupGroups.forEach((group, gIdx) => {
      // Tìm ca có điểm cao nhất để mặc định chọn giữ lại
      let bestPatient = group.patients[0];
      let maxScore = -1;
      group.patients.forEach(p => {
        const sc = this.calculatePatientScore(p);
        if (sc > maxScore) {
          maxScore = sc;
          bestPatient = p;
        }
      });

      bodyHtml += `
        <div class="dup-group-box" data-group-index="${gIdx}">
          <div class="dup-group-head">
            <div class="dup-group-title">
              <span>👤</span>
              <span class="dup-name-badge">${this.escape(group.name)}</span>
              <span class="dup-year-badge">🎂 Năm sinh: ${this.escape(String(group.birthYear))}</span>
            </div>
            <span class="dup-count-tag">${group.patients.length} bản ghi trùng</span>
          </div>

          <div class="dup-items-list">
      `;

      group.patients.forEach(p => {
        const isBest = (p.id === bestPatient.id);
        const radioName = `dup_group_keep_${gIdx}`;
        const cdShort = p.chan_doan || 'Chưa ghi chẩn đoán';
        const clsShort = p.cls || (p.cls_hien_co ? `[Hiện có]: ${p.cls_hien_co}` : '') || '';
        const ylShort = p.y_lenh || '';

        bodyHtml += `
          <div class="dup-item-card ${isBest ? 'is-selected' : ''}" id="dup_card_${p.id}" onclick="window.patientController.selectDuplicateItemRadio('${radioName}', '${p.id}')">
            <div class="dup-item-radio">
              <input type="radio" name="${radioName}" value="${p.id}" ${isBest ? 'checked' : ''} onchange="window.patientController.handleDuplicateRadioChange('${radioName}', '${p.id}')" onclick="event.stopPropagation()">
            </div>
            <div class="dup-item-content">
              <div class="dup-item-header">
                <div class="dup-item-badges">
                  <span class="dup-badge-room">🚪 ${this.escape(p.phong_giuong || 'Chưa xếp phòng')}</span>
                  <span class="dup-badge-doc">👨‍⚕️ ${this.escape(p.doctor_name || 'Chưa phân công')}</span>
                  ${p.handover_status && p.handover_status !== CONFIG.HANDOVER_STATUS.NONE ? `<span class="ho-status-badge ${p.handover_status}">🚨 Bàn giao: ${this.escape(p.handover_status)}</span>` : ''}
                </div>
                <span class="dup-action-badge ${isBest ? 'keep' : 'remove'}" id="dup_status_badge_${p.id}">
                  ${isBest ? '✓ Giữ lại' : '✕ Sẽ xóa'}
                </span>
              </div>

              <div class="dup-item-detail">
                <strong>Chẩn đoán:</strong> ${this.escape(cdShort)}
              </div>

              ${clsShort ? `<div class="dup-item-detail"><strong>CLS:</strong> ${this.escape(clsShort.length > 120 ? clsShort.substring(0, 120) + '...' : clsShort)}</div>` : ''}
              ${ylShort ? `<div class="dup-item-detail"><strong>Y lệnh:</strong> ${this.escape(ylShort.length > 120 ? ylShort.substring(0, 120) + '...' : ylShort)}</div>` : ''}

              <div class="dup-item-actions" onclick="event.stopPropagation()">
                <button type="button" class="btn-dup-action" onclick="window.patientController.openPatientDetailModal('${p.id}')" title="Xem &amp; sửa hồ sơ này" aria-label="Xem và sửa hồ sơ">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                </button>
                <button type="button" class="btn-dup-action danger" onclick="window.patientController.deleteSingleDuplicatePatient('${p.id}')" title="Xóa ngay bản ghi này" aria-label="Xóa bản ghi này">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                </button>
              </div>
            </div>
          </div>
        `;
      });

      bodyHtml += `
          </div>
        </div>
      `;
    });

    bodyHtml += `</div>`;
    bodyEl.innerHTML = bodyHtml;

    if (footerEl) {
      footerEl.innerHTML = `
        <button type="button" class="btn btn-secondary" onclick="window.patientController.filterDuplicatesOnMainTable()" title="Lọc hiển thị danh sách các ca trùng trên bảng chính">
          🔍 Xem Trên Bảng Chính
        </button>
        <div style="display: flex; gap: 8px;">
          <button type="button" class="btn btn-secondary" onclick="window.patientController.closeDuplicateModal()">Đóng</button>
          <button type="button" class="btn btn-primary" onclick="window.patientController.executeSelectedDeduplicate()" style="font-weight: 700;">
            ✓ Lọc Theo Lựa Chọn Đã Tích
          </button>
          <button type="button" class="btn btn-success" onclick="window.patientController.executeAutoDeduplicate()" style="font-weight: 700;" title="Tự động giữ ca đầy đủ nhất của mỗi nhóm và xóa các ca thừa">
            ⚡ Tự Động Lọc Nhanh
          </button>
        </div>
      `;
    }
  }

  // 12. Xử lý khi click vào radio chọn ca giữ lại trong nhóm
  selectDuplicateItemRadio(radioName, patientId) {
    const radio = document.querySelector(`input[name="${radioName}"][value="${patientId}"]`);
    if (radio) {
      radio.checked = true;
      this.handleDuplicateRadioChange(radioName, patientId);
    }
  }

  handleDuplicateRadioChange(radioName, selectedId) {
    const radios = document.querySelectorAll(`input[name="${radioName}"]`);
    radios.forEach(r => {
      const card = document.getElementById(`dup_card_${r.value}`);
      const badge = document.getElementById(`dup_status_badge_${r.value}`);
      if (r.value === selectedId) {
        if (card) card.classList.add('is-selected');
        if (badge) {
          badge.className = 'dup-action-badge keep';
          badge.innerText = '✓ Giữ lại';
        }
      } else {
        if (card) card.classList.remove('is-selected');
        if (badge) {
          badge.className = 'dup-action-badge remove';
          badge.innerText = '✕ Sẽ xóa';
        }
      }
    });
  }

  // 13. Xóa một bệnh nhân trùng trực tiếp trong modal
  async deleteSingleDuplicatePatient(patientId) {
    const p = this.patientList.find(x => x.id === patientId);
    const pName = p ? p.ten : 'người bệnh này';
    const pRoom = p ? p.phong_giuong : '';

    if (!confirm(`Bạn có chắc chắn muốn xóa bản ghi của "${pName}" (${pRoom}) không?`)) {
      return;
    }

    this.patientList = this.patientList.filter(x => x.id !== patientId);
    this.saveLocalCache();
    this.updateDoctorFilterDropdown();
    this.render();

    await window.supabaseService.deletePatient(patientId).catch(() => {});

    if (window.showToast) {
      window.showToast(`✓ Đã xóa bản ghi trùng lặp "${pName}" (${pRoom})`);
    }

    // Render lại modal lọc trùng
    this.renderDuplicateModalContent();
  }

  // 14. Gộp thông tin từ bệnh nhân bị xóa sang bệnh nhân được giữ lại
  mergeDuplicatePatientData(keepPatient, removePatient) {
    if (!keepPatient || !removePatient) return;

    const appendUnique = (field, tag) => {
      const oldVal = (removePatient[field] || '').trim();
      const keepVal = (keepPatient[field] || '').trim();
      if (oldVal && !keepVal.includes(oldVal)) {
        keepPatient[field] = keepVal ? `${keepVal}\n${tag}: ${oldVal}` : oldVal;
      }
    };

    // Gộp Triệu chứng (S) & Khám lâm sàng (O)
    appendUnique('trieu_chung', '[Triệu chứng ca trùng]');
    appendUnique('kham_lam_sang', '[Khám LS ca trùng]');

    // Gộp chẩn đoán nếu ca bị xóa có chẩn đoán bổ sung
    const cdOld = (removePatient.chan_doan || '').trim();
    const cdKeep = (keepPatient.chan_doan || '').trim();
    if (cdOld && !cdKeep.includes(cdOld)) {
      keepPatient.chan_doan = cdKeep ? `${cdKeep} / [Từ ca trùng]: ${cdOld}` : cdOld;
    }

    // Gộp Cận lâm sàng (cập nhật cả cls_hien_co & cls_can_lam để không bị normalizePatientClsAndOrders xóa mất!)
    appendUnique('cls_hien_co', '[CLS ca trùng]');
    appendUnique('cls_can_lam', '[CLS cần làm ca trùng]');
    const hc = (keepPatient.cls_hien_co || '').trim();
    const cl = (keepPatient.cls_can_lam || '').trim();
    if (hc && cl) keepPatient.cls = `[Hiện có]: ${hc}\n[Cần làm]: ${cl}`;
    else if (cl) keepPatient.cls = `[Cần làm]: ${cl}`;
    else keepPatient.cls = hc;

    // Gộp Y lệnh & Thêm thuốc
    appendUnique('y_lenh', '[Y lệnh ca trùng]');
    appendUnique('them_thuoc', '[Thuốc thêm ca trùng]');

    // Gộp sinh hiệu & diễn tiến Dengue nếu ca giữ lại còn thiếu
    if ((!keepPatient.vitals || Object.keys(keepPatient.vitals).length === 0) && removePatient.vitals && Object.keys(removePatient.vitals).length > 0) {
      keepPatient.vitals = { ...removePatient.vitals };
    }
    if (Array.isArray(removePatient.dengue_trends) && removePatient.dengue_trends.length > 0) {
      const existingTrends = Array.isArray(keepPatient.dengue_trends) ? [...keepPatient.dengue_trends] : [];
      removePatient.dengue_trends.forEach(rt => {
        if (!existingTrends.some(et => et.date === rt.date && et.time === rt.time && et.hct === rt.hct && et.tc === rt.tc)) {
          existingTrends.push(rt);
        }
      });
      keepPatient.dengue_trends = existingTrends;
    }

    // Kế thừa ngày nhập viện, cân nặng, ngày SXH Dengue & kháng sinh nếu ca giữ lại chưa có
    if (!keepPatient.ngay_nhap_vien && removePatient.ngay_nhap_vien) {
      keepPatient.ngay_nhap_vien = removePatient.ngay_nhap_vien;
    }
    if ((keepPatient.can_nang === null || keepPatient.can_nang === undefined) && removePatient.can_nang !== null && removePatient.can_nang !== undefined) {
      keepPatient.can_nang = removePatient.can_nang;
    }
    if (!keepPatient.dengue_onset_date && removePatient.dengue_onset_date) {
      keepPatient.dengue_onset_date = removePatient.dengue_onset_date;
      keepPatient.dengue_onset_session = removePatient.dengue_onset_session || '';
    }
    if (Array.isArray(removePatient.antibiotic_courses) && removePatient.antibiotic_courses.length > 0) {
      const existing = Array.isArray(keepPatient.antibiotic_courses) ? [...keepPatient.antibiotic_courses] : [];
      removePatient.antibiotic_courses.forEach(rc => {
        if (!rc?.start_date) return;
        const dup = existing.some(ec => (ec.name || '').toLowerCase() === (rc.name || '').toLowerCase() && ec.start_date === rc.start_date);
        if (!dup) existing.push(rc);
      });
      keepPatient.antibiotic_courses = existing;
    }
    this.normalizeClinicalDatesOnPatient(keepPatient);

    // Kế thừa báo động đỏ nếu ca bị xóa có báo động đỏ mà ca giữ lại chưa có
    if (removePatient.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL && keepPatient.handover_status !== CONFIG.HANDOVER_STATUS.CRITICAL) {
      keepPatient.handover_status = CONFIG.HANDOVER_STATUS.CRITICAL;
      keepPatient.handover_issues = [keepPatient.handover_issues, removePatient.handover_issues].filter(Boolean).join('\n');
      keepPatient.handover_actions = [keepPatient.handover_actions, removePatient.handover_actions].filter(Boolean).join('\n');
    }

    keepPatient.updated_at = new Date().toISOString();
  }

  // 15. Thực hiện Lọc Trùng Tự Động: Giữ ca đầy đủ nhất của mỗi nhóm, xóa các ca thừa
  async executeAutoDeduplicate() {
    const dupGroups = this.findDuplicatePatientGroups();
    if (dupGroups.length === 0) {
      if (window.showToast) window.showToast('Không có người bệnh nào bị trùng lặp!');
      return;
    }

    const shouldMerge = document.getElementById('chkAutoMergeNotes') ? document.getElementById('chkAutoMergeNotes').checked : true;
    const mergePlan = [];
    const idsToRemove = [];
    let keptCount = 0;

    dupGroups.forEach(group => {
      // Tìm ca có điểm cao nhất
      let bestPatient = group.patients[0];
      let maxScore = -1;
      group.patients.forEach(p => {
        const sc = this.calculatePatientScore(p);
        if (sc > maxScore) {
          maxScore = sc;
          bestPatient = p;
        }
      });

      // Lập kế hoạch trước, CHỈ gộp sau khi người dùng xác nhận confirm()
      group.patients.forEach(p => {
        if (p.id !== bestPatient.id) {
          mergePlan.push({ keep: bestPatient, remove: p });
          idsToRemove.push(p.id);
        }
      });
      keptCount++;
    });

    if (idsToRemove.length === 0) return;

    if (!confirm(`Hệ thống sẽ giữ lại ${keptCount} ca bệnh đầy đủ nhất và XÓA ${idsToRemove.length} bản ghi trùng lặp thừa.\n\n${shouldMerge ? '✓ Dữ liệu S/O/A/P, CLS và Y lệnh sẽ được tự động gộp an toàn.\n\n' : ''}Bạn có chắc chắn muốn thực hiện?`)) {
      return;
    }

    if (shouldMerge) {
      mergePlan.forEach(item => this.mergeDuplicatePatientData(item.keep, item.remove));
    }

    // Cập nhật danh sách cục bộ
    this.patientList = this.patientList.filter(p => !idsToRemove.includes(p.id));
    this.saveLocalCache();
    this.updateDoctorFilterDropdown();
    this.render();

    // Đồng bộ lên Supabase Cloud
    const { doctor: dedupDoc1, isAll: dedupIsAll1 } = this.getEffectiveDoctor();
    for (const pid of idsToRemove) {
      await window.supabaseService.deletePatient(pid).catch(() => {});
    }
    await window.supabaseService.syncBatchPatients(this.patientList, this.currentDate, {
      isFullReplace: false,
      doctor: dedupDoc1,
      isAll: dedupIsAll1
    }).catch(() => {});

    if (window.showToast) {
      window.showToast(`✓ Đã lọc trùng thành công! Đã xóa ${idsToRemove.length} bản ghi trùng thừa.`);
    }

    this.closeDuplicateModal();
  }

  // 16. Thực hiện Lọc Trùng Theo Lựa Chọn Đã Tích của Người Dùng
  async executeSelectedDeduplicate() {
    const dupGroups = this.findDuplicatePatientGroups();
    if (dupGroups.length === 0) {
      this.closeDuplicateModal();
      return;
    }

    const shouldMerge = document.getElementById('chkAutoMergeNotes') ? document.getElementById('chkAutoMergeNotes').checked : true;
    const mergePlan = [];
    const idsToRemove = [];
    let keptCount = 0;

    dupGroups.forEach((group, gIdx) => {
      const radioName = `dup_group_keep_${gIdx}`;
      const selectedRadio = document.querySelector(`input[name="${radioName}"]:checked`);
      const keepId = selectedRadio ? selectedRadio.value : group.patients[0].id;
      const keepPatient = group.patients.find(p => p.id === keepId) || group.patients[0];

      group.patients.forEach(p => {
        if (p.id !== keepPatient.id) {
          mergePlan.push({ keep: keepPatient, remove: p });
          idsToRemove.push(p.id);
        }
      });
      keptCount++;
    });

    if (idsToRemove.length === 0) {
      this.closeDuplicateModal();
      return;
    }

    if (!confirm(`Bạn có chắc chắn muốn giữ lại ${keptCount} người bệnh đã chọn và xóa ${idsToRemove.length} bản ghi trùng thừa không?`)) {
      return;
    }

    if (shouldMerge) {
      mergePlan.forEach(item => this.mergeDuplicatePatientData(item.keep, item.remove));
    }

    this.patientList = this.patientList.filter(p => !idsToRemove.includes(p.id));
    this.saveLocalCache();
    this.updateDoctorFilterDropdown();
    this.render();

    const { doctor: dedupDoc2, isAll: dedupIsAll2 } = this.getEffectiveDoctor();
    for (const pid of idsToRemove) {
      await window.supabaseService.deletePatient(pid).catch(() => {});
    }
    await window.supabaseService.syncBatchPatients(this.patientList, this.currentDate, {
      isFullReplace: false,
      doctor: dedupDoc2,
      isAll: dedupIsAll2
    }).catch(() => {});

    if (window.showToast) {
      window.showToast(`✓ Đã hoàn tất lọc trùng theo lựa chọn (${idsToRemove.length} bản ghi thừa đã xóa).`);
    }

    this.closeDuplicateModal();
  }

  // 17. Lọc chỉ xem các ca trùng lặp ngay trên bảng chính
  filterDuplicatesOnMainTable() {
    this.closeDuplicateModal();
    this.setMobileFilter('duplicate');
    this.scrollToTop();
    if (window.showToast) {
      window.showToast('🔍 Đang lọc danh sách chỉ hiển thị các ca trùng Họ tên & Năm sinh');
    }
  }

  // 18. Hiển thị Modal Cảnh Báo Trùng Lặp Khi Tiếp Nhận / Sửa Người Bệnh
  showDuplicateConfirmModal(newData, existingDup, onProceedAdd, onOpenExisting) {
    const modal = document.getElementById('duplicateAlertModal');
    const bodyEl = document.getElementById('duplicateAlertBody');
    const btnProceed = document.getElementById('btnDupProceedAdd');
    const btnOpenExist = document.getElementById('btnDupOpenExisting');

    if (!modal || !bodyEl) {
      // Fallback nếu không tìm thấy modal DOM
      const ans = confirm(`⚠️ CẢNH BÁO TRÙNG BỆNH NHÂN:\nNgười bệnh "${newData.ten}" (Năm sinh: ${newData.nam_sinh_tuoi || 'chưa rõ'}) đã tồn tại trong danh sách:\n• Buồng/Giường: ${existingDup.phong_giuong}\n• Bác sĩ: ${existingDup.doctor_name}\n• CĐ: ${existingDup.chan_doan}\n\nBạn có muốn tiếp tục thêm người bệnh này không?`);
      if (ans && typeof onProceedAdd === 'function') onProceedAdd();
      return;
    }

    const bYear = this.extractBirthYear(newData.nam_sinh_tuoi) || newData.nam_sinh_tuoi || 'Chưa rõ';

    bodyEl.innerHTML = `
      <div style="font-size: 13.5px; line-height: 1.5; margin-bottom: 12px; color: var(--text-main);">
        Hệ thống phát hiện người bệnh <strong>${this.escape(newData.ten)}</strong> (Năm sinh: <strong>${this.escape(String(bYear))}</strong>) đã tồn tại trong danh sách điều trị hôm nay:
      </div>

      <div class="dup-alert-summary">
        <div style="font-weight: 800; font-size: 13.5px; color: #0284c7; margin-bottom: 8px;">
          📋 Hồ sơ người bệnh đã có trong danh sách:
        </div>
        <div class="row-info">
          <span class="row-label">Họ &amp; Tên:</span>
          <span class="row-val">${this.escape(existingDup.ten)}</span>
        </div>
        <div class="row-info">
          <span class="row-label">Năm sinh:</span>
          <span class="row-val">${this.escape(existingDup.nam_sinh_tuoi || '—')}</span>
        </div>
        <div class="row-info">
          <span class="row-label">Phòng/Giường:</span>
          <span class="row-val" style="color: #4338ca;">${this.escape(existingDup.phong_giuong || '—')}</span>
        </div>
        <div class="row-info">
          <span class="row-label">Bác sĩ:</span>
          <span class="row-val">${this.escape(existingDup.doctor_name || 'Chưa phân công')}</span>
        </div>
        <div class="row-info">
          <span class="row-label">Chẩn đoán:</span>
          <span class="row-val" style="font-size: 12.5px;">${this.formatClinicalDisplay(existingDup.chan_doan || 'Chưa ghi')}</span>
        </div>
      </div>

      <div style="font-size: 12.5px; color: var(--text-muted); background: #fef3c7; border: 1px solid #fde68a; padding: 8px 12px; border-radius: 6px;">
        💡 <strong>Gợi ý:</strong> Nếu đây là cùng một người bệnh, bạn nên chọn <strong>"Mở Ca Đã Có Để Cập Nhật"</strong> để tránh trùng lặp số liệu khoa.
      </div>
    `;

    // Gán sự kiện
    if (btnProceed) {
      btnProceed.onclick = () => {
        this.closeDuplicateAlertModal();
        if (typeof onProceedAdd === 'function') onProceedAdd();
      };
    }

    if (btnOpenExist) {
      btnOpenExist.onclick = () => {
        this.closeDuplicateAlertModal();
        if (typeof onOpenExisting === 'function') onOpenExisting();
      };
    }

    modal.classList.add('active');
  }

  // 19. Đóng Modal Cảnh Báo Trùng Lặp
  closeDuplicateAlertModal() {
    const modal = document.getElementById('duplicateAlertModal');
    if (modal) modal.classList.remove('active');
  }

  // ==============================================================================
  // 20. NHẬN KẾT QUẢ CLS TỪ EDGE EXTENSION HIS BVĐK KHU VỰC THỦ ĐỨC (POPUP F4)
  // ==============================================================================
  _foldNameForHisMatch(str) {
    if (!str) return '';
    if (window.CLSParser?.foldVietnamese) {
      return window.CLSParser.foldVietnamese(str).replace(/\s+/g, ' ').trim();
    }
    return String(str).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  _findBestPatientForHisImport(maNb, patientName) {
    const activeList = (this.patientList || []).filter(p => p && !p.is_deleted);
    const cleanMa = String(maNb || '').trim().toUpperCase();
    const cleanName = this._foldNameForHisMatch(patientName);

    if (cleanMa) {
      const byCode = activeList.find(p => String(p.clinical_dates?.his_ma_nb || '').trim().toUpperCase() === cleanMa);
      if (byCode) return { patient: byCode, matchType: 'exact_code' };
    }

    if (cleanName) {
      const exactMatches = activeList.filter(p => this._foldNameForHisMatch(p.ten) === cleanName);
      if (exactMatches.length === 1) {
        return { patient: exactMatches[0], matchType: 'exact_name' };
      }
      if (exactMatches.length > 1) {
        return { patient: exactMatches[0], matchType: 'duplicate_name' };
      }
    }

    // Nếu Modal chi tiết người bệnh đang mở, gợi ý ngay người bệnh đang xem
    const openId = document.getElementById('editPatientId')?.value;
    if (openId) {
      const openP = activeList.find(p => p.id === openId);
      if (openP) return { patient: openP, matchType: 'open_modal' };
    }

    return { patient: null, matchType: 'none' };
  }

  receiveHisClsPayload(payload) {
    if (!payload || typeof payload !== 'object') return false;
    this._pendingHisImport = payload;
    this.openHisClsImportModal(payload);
    return true;
  }

  receiveHisPatientsPayload(payload) {
    if (!payload || !Array.isArray(payload.patients) || payload.patients.length === 0) {
      return false;
    }

    const { doctor, isAll } = this.getEffectiveDoctor();
    const nowIso = new Date().toISOString();
    const mapped = [];

    payload.patients.forEach((raw, idx) => {
      const name = String(raw?.ten || '').trim().toUpperCase();
      if (!name || name.length < 2) return;

      const maNb = String(raw?.ma_nb || '').trim();
      const clinicalDates = {};
      if (maNb) clinicalDates.his_ma_nb = maNb;
      if (raw?.ngay_nhap_vien) clinicalDates.ngay_nhap_vien = String(raw.ngay_nhap_vien).trim();

      let chanDoan = String(raw?.chan_doan || '').trim();
      if (chanDoan && (chanDoan === maNb || /^\[?mã\s*nb/i.test(chanDoan))) {
        chanDoan = '';
      }

      const rawDocName = String(raw?.doctor_name || (!isAll && doctor?.full_name ? doctor.full_name : '')).trim();
      let resolvedDocId = !isAll && doctor?.id ? doctor.id : '';
      if (!resolvedDocId && rawDocName && window.supabaseService?.matchesDoctorWorkspace) {
        const knownDocs = window.authController?.getKnownDoctors?.() || [];
        const matchedDoc = knownDocs.find(d => window.supabaseService.matchesDoctorWorkspace({ doctor_name: rawDocName }, d));
        if (matchedDoc?.id) resolvedDocId = matchedDoc.id;
      }
      if (!resolvedDocId) {
        resolvedDocId = doctor?.id || 'doc_dongnh';
      }

      const item = {
        id: CONFIG.generateUUID(),
        patient_uid: CONFIG.generateUUID(),
        phong_giuong: this.cleanRoomBedString ? this.cleanRoomBedString(raw?.phong_giuong || '') : (raw?.phong_giuong || ''),
        ten: name,
        nam_sinh_tuoi: this.formatBirthYearAge ? this.formatBirthYearAge(raw?.nam_sinh_tuoi || '') : (raw?.nam_sinh_tuoi || ''),
        ngay_nhap_vien: raw?.ngay_nhap_vien || '',
        trieu_chung: '',
        kham_lam_sang: '',
        chan_doan: chanDoan,
        cls: '',
        cls_hien_co: '',
        cls_can_lam: '',
        y_lenh: '',
        them_thuoc: '',
        dengue_trends: [],
        clinical_dates: clinicalDates,
        handover_status: CONFIG.HANDOVER_STATUS.NONE,
        handover_issues: '',
        handover_actions: '',
        handover_by: '',
        doctor_name: rawDocName,
        doctor_id: resolvedDocId,
        sort_order: idx,
        is_discharged: false,
        is_deleted: false,
        created_at: nowIso,
        updated_at: nowIso
      };
      mapped.push(item);
    });

    if (mapped.length === 0) return false;

    if (window.medWardApp?.processImportedPatients) {
      window.medWardApp.processImportedPatients(mapped, {
        sourceName: payload.sourceName || 'HIS Nội trú (1-Click)',
        isHis: true
      });
      return true;
    }
    return false;
  }

  receiveHisOrdersPayload(payload) {
    if (!payload || typeof payload !== 'object' || !String(payload.ordersText || '').trim()) {
      return false;
    }
    this._pendingHisOrdersImport = payload;
    this.openHisOrdersImportModal(payload);
    return true;
  }

  openHisOrdersImportModal(payload) {
    const modal = document.getElementById('hisOrdersImportModal');
    if (!modal || !payload) return;

    const metaEl = document.getElementById('hisOrdersSourceMeta');
    const selectEl = document.getElementById('hisOrdersPatientSelect');
    const badgeEl = document.getElementById('hisOrdersMatchBadge');
    const taEl = document.getElementById('hisOrdersText');

    if (metaEl) {
      const parts = [];
      if (payload.patientName) parts.push(`HIS: ${payload.patientName}`);
      if (payload.maNb) parts.push(`Mã NB: ${payload.maNb}`);
      if (payload.totalCount) parts.push(`${payload.totalCount} thuốc/y lệnh`);
      if (payload.orderDate) parts.push(`Ngày: ${payload.orderDate}`);
      metaEl.textContent = parts.join(' · ') || 'Y lệnh thuốc đọc trực tiếp từ HIS';
    }

    const activeList = (this.patientList || []).filter(p => p && !p.is_deleted);
    const { patient: matched, matchType } = this._findBestPatientForHisImport(payload.maNb, payload.patientName);

    if (selectEl) {
      const opts = ['<option value="">-- Chọn người bệnh nhận Y lệnh --</option>'];
      activeList.forEach(p => {
        const room = p.phong_giuong ? `[${this.escape(p.phong_giuong)}] ` : '';
        const selected = matched && matched.id === p.id ? ' selected' : '';
        opts.push(`<option value="${this.escape(p.id)}"${selected}>${room}${this.escape(p.ten || 'Chưa rõ tên')}</option>`);
      });
      selectEl.innerHTML = opts.join('');
    }

    if (badgeEl) {
      if (matchType === 'exact_code' || matchType === 'exact_name') {
        badgeEl.className = 'his-match-badge match-exact';
        badgeEl.textContent = '✓ Khớp chính xác';
      } else if (matchType === 'duplicate_name') {
        badgeEl.className = 'his-match-badge match-manual';
        badgeEl.textContent = '⚠️ Trùng họ tên — kiểm tra buồng/giường';
      } else if (matchType === 'open_modal') {
        badgeEl.className = 'his-match-badge match-manual';
        badgeEl.textContent = '💡 Đang mở hồ sơ này';
      } else {
        badgeEl.className = 'his-match-badge match-manual';
        badgeEl.textContent = 'Chưa khớp tên — vui lòng chọn thủ công';
      }
    }

    if (taEl) {
      taEl.value = payload.ordersText || '';
    }

    const targetMain = document.querySelector('input[name="hisOrdersTarget"][value="y_lenh"]');
    if (targetMain) targetMain.checked = true;
    const stratAppend = document.querySelector('input[name="hisOrdersStrategy"][value="append"]');
    if (stratAppend) stratAppend.checked = true;

    modal.classList.add('active');
  }

  closeHisOrdersImportModal() {
    const modal = document.getElementById('hisOrdersImportModal');
    if (modal) modal.classList.remove('active');
  }

  applyHisOrdersImport() {
    const patientId = document.getElementById('hisOrdersPatientSelect')?.value;
    const textVal = (document.getElementById('hisOrdersText')?.value || '').trim();
    const targetField = document.querySelector('input[name="hisOrdersTarget"]:checked')?.value === 'them_thuoc' ? 'them_thuoc' : 'y_lenh';
    const strategy = document.querySelector('input[name="hisOrdersStrategy"]:checked')?.value || 'append';

    if (!patientId) {
      alert('Vui lòng chọn người bệnh nhận Y lệnh!');
      return;
    }
    if (!textVal) {
      alert('Nội dung Y lệnh đang trống!');
      return;
    }

    const p = this.patientList.find(item => item.id === patientId);
    if (!p) {
      alert('Không tìm thấy hồ sơ người bệnh đã chọn!');
      return;
    }

    const prevValue = p[targetField] || '';
    const prevHandoverStatus = p.handover_status || CONFIG.HANDOVER_STATUS.NONE;

    const oldText = prevValue.trim();
    if (strategy === 'replace' || !oldText) {
      p[targetField] = textVal;
    } else {
      p[targetField] = `${oldText}\n${textVal}`;
    }

    const payload = this._pendingHisOrdersImport || {};
    if (payload.maNb) {
      if (!p.clinical_dates || typeof p.clinical_dates !== 'object' || Array.isArray(p.clinical_dates)) {
        p.clinical_dates = {};
      }
      p.clinical_dates.his_ma_nb = String(payload.maNb).trim();
    }

    if (targetField === 'them_thuoc' && p[targetField].trim()) {
      if (!p.handover_status || p.handover_status === CONFIG.HANDOVER_STATUS.NONE || p.handover_status === CONFIG.HANDOVER_STATUS.RESOLVED) {
        p.handover_status = CONFIG.HANDOVER_STATUS.WAITING_CLS;
      }
    }

    p.updated_at = new Date().toISOString();
    this.saveLocalCache();
    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate).catch(() => {});
    }

    if (document.getElementById('editPatientId')?.value === p.id) {
      const taId = targetField === 'them_thuoc' ? 'editThemThuoc' : 'editOrders';
      const ta = document.getElementById(taId);
      if (ta) ta.value = p[targetField];
    }

    this.render();
    this.closeHisOrdersImportModal();

    const fieldLabel = targetField === 'them_thuoc' ? 'Thuốc bổ sung' : 'Y lệnh chính';
    this.pushUndoSnapshot({
      type: 'inline_edit',
      label: `Cập nhật ${fieldLabel} từ HIS (${p.ten})`,
      patientId: p.id,
      field: targetField,
      prevValue,
      prevCls: p.cls || '',
      prevHandoverStatus,
      date: this.currentDate
    }, { showToast: true, duration: 10000 });
  }

  openHisClsImportModal(payload) {
    const modal = document.getElementById('hisClsImportModal');
    if (!modal || !payload) return;

    const metaEl = document.getElementById('hisImportSourceMeta');
    const selectEl = document.getElementById('hisImportPatientSelect');
    const badgeEl = document.getElementById('hisImportMatchBadge');
    const taEl = document.getElementById('hisImportClsText');
    const dengueWrap = document.getElementById('hisImportDengueWrap');
    const dengueCheck = document.getElementById('hisImportSyncDengue');
    const dengueLabel = document.getElementById('hisImportDengueLabel');

    if (metaEl) {
      const parts = [];
      if (payload.patientName) parts.push(`HIS: ${payload.patientName}`);
      if (payload.maNb) parts.push(`Mã NB: ${payload.maNb}`);
      if (typeof payload.totalLabs === 'number') {
        parts.push(`${payload.totalLabs} chỉ số (${payload.abnormalCount || 0} bất thường)`);
      }
      metaEl.textContent = parts.join(' · ') || 'Dữ liệu CLS từ HIS Popup [F4]';
    }

    const activeList = (this.patientList || []).filter(p => p && !p.is_deleted);
    const { patient: matched, matchType } = this._findBestPatientForHisImport(payload.maNb, payload.patientName);

    if (selectEl) {
      const opts = ['<option value="">-- Chọn người bệnh nhận CLS --</option>'];
      activeList.forEach(p => {
        const room = p.phong_giuong ? `[${this.escape(p.phong_giuong)}] ` : '';
        const selected = matched && matched.id === p.id ? ' selected' : '';
        opts.push(`<option value="${this.escape(p.id)}"${selected}>${room}${this.escape(p.ten || 'Chưa rõ tên')}</option>`);
      });
      selectEl.innerHTML = opts.join('');
    }

    if (badgeEl) {
      if (matchType === 'exact_code' || matchType === 'exact_name') {
        badgeEl.className = 'his-match-badge match-exact';
        badgeEl.textContent = '✓ Khớp chính xác';
      } else if (matchType === 'duplicate_name') {
        badgeEl.className = 'his-match-badge match-manual';
        badgeEl.textContent = '⚠️ Trùng họ tên — kiểm tra buồng/giường';
      } else if (matchType === 'open_modal') {
        badgeEl.className = 'his-match-badge match-manual';
        badgeEl.textContent = '💡 Đang mở hồ sơ này';
      } else {
        badgeEl.className = 'his-match-badge match-manual';
        badgeEl.textContent = 'Chưa khớp tên — vui lòng chọn thủ công';
      }
    }

    // Đặt chế độ tóm tắt & nội dung preview
    const mode = payload.mode || 'compact';
    document.querySelectorAll('#hisImportModeBar .his-mode-chip').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    if (taEl) {
      taEl.value = payload.summaryText || payload.summaries?.[mode] || '';
    }

    // Mặc định luôn chọn Nối thêm để bảo toàn CĐHA / ghi chú cũ
    const appendRadio = document.querySelector('input[name="hisImportStrategy"][value="append"]');
    if (appendRadio) appendRadio.checked = true;

    const trends = Array.isArray(payload.dengueTrends) ? payload.dengueTrends : [];
    if (dengueWrap && dengueCheck && dengueLabel) {
      if (trends.length > 0) {
        dengueWrap.style.display = 'flex';
        dengueCheck.checked = true;
        dengueLabel.textContent = `🩸 Đồng bộ ${trends.length} mốc Hct / PLT vào Biểu đồ SXH Dengue`;
      } else {
        dengueWrap.style.display = 'none';
        dengueCheck.checked = false;
      }
    }

    modal.classList.add('active');
  }

  switchHisImportMode(mode) {
    const payload = this._pendingHisImport;
    if (!payload) return;
    document.querySelectorAll('#hisImportModeBar .his-mode-chip').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    const taEl = document.getElementById('hisImportClsText');
    if (taEl && payload.summaries && typeof payload.summaries[mode] === 'string') {
      taEl.value = payload.summaries[mode];
    }
  }

  closeHisClsImportModal() {
    const modal = document.getElementById('hisClsImportModal');
    if (modal) modal.classList.remove('active');
  }

  _mergeDengueTrendsFromHis(patient, incomingTrends) {
    if (!patient || !Array.isArray(incomingTrends) || incomingTrends.length === 0) return 0;
    if (!Array.isArray(patient.dengue_trends)) {
      patient.dengue_trends = this.getPatientDengueTrends(patient) || [];
    }
    const existingKeys = new Set(
      patient.dengue_trends.map(t => `${String(t.date || '').trim()}|${String(t.time || '').trim()}`)
    );
    let added = 0;
    incomingTrends.forEach((pt, idx) => {
      const hct = parseFloat(pt.hct);
      const tc = parseFloat(pt.tc);
      if (isNaN(hct) || isNaN(tc)) return;
      const dateVal = String(pt.date || this.currentDate || this.getTodayDMY()).trim();
      const timeVal = String(pt.time || '08:00').trim();
      const key = `${dateVal}|${timeVal}`;
      if (existingKeys.has(key)) return;
      existingKeys.add(key);
      patient.dengue_trends.push({
        id: 'dt_his_' + Date.now() + '_' + idx,
        date: dateVal,
        time: timeVal,
        hct,
        tc,
        note: pt.note || 'HIS F4'
      });
      added++;
    });
    return added;
  }

  applyHisClsImport() {
    const patientId = document.getElementById('hisImportPatientSelect')?.value;
    const textVal = (document.getElementById('hisImportClsText')?.value || '').trim();
    const strategy = document.querySelector('input[name="hisImportStrategy"]:checked')?.value || 'append';
    const syncDengue = !!document.getElementById('hisImportSyncDengue')?.checked;

    if (!patientId) {
      alert('Vui lòng chọn người bệnh nhận kết quả CLS!');
      return;
    }
    if (!textVal) {
      alert('Nội dung CLS đang trống!');
      return;
    }

    const p = this.patientList.find(item => item.id === patientId);
    if (!p) {
      alert('Không tìm thấy hồ sơ người bệnh đã chọn!');
      return;
    }

    const oldCls = (p.cls_hien_co || '').trim();
    if (strategy === 'replace' || !oldCls) {
      p.cls_hien_co = textVal;
    } else {
      p.cls_hien_co = `${oldCls}\n------\n${textVal}`;
    }

    // Lưu kèm Mã NB HIS vào clinical_dates (JSONB có sẵn) để các lần sau tự khớp chính xác 100%
    const payload = this._pendingHisImport || {};
    if (payload.maNb) {
      if (!p.clinical_dates || typeof p.clinical_dates !== 'object' || Array.isArray(p.clinical_dates)) {
        p.clinical_dates = {};
      }
      p.clinical_dates.his_ma_nb = String(payload.maNb).trim();
    }

    let addedTrends = 0;
    if (syncDengue && Array.isArray(payload.dengueTrends) && payload.dengueTrends.length > 0) {
      addedTrends = this._mergeDengueTrendsFromHis(p, payload.dengueTrends);
    }

    this.normalizePatientClsAndOrders(p);
    p.updated_at = new Date().toISOString();

    this.saveLocalCache();
    if (window.supabaseService) {
      window.supabaseService.savePatient(p, this.currentDate).catch(() => {});
    }

    // Nếu Modal chi tiết của chính bệnh nhân này đang mở, cập nhật ngay ô nhập & chip
    if (document.getElementById('editPatientId')?.value === p.id) {
      const ta = document.getElementById('editClsHienCo');
      const rich = document.getElementById('editClsHienCoRich');
      if (ta) ta.value = p.cls_hien_co;
      if (rich) rich.innerHTML = this.formatClsDisplay(p.cls_hien_co);
      this.updateModalDiagnosisMetricsPreview?.();
    }

    this.render();
    this.closeHisClsImportModal();

    const extraMsg = addedTrends > 0 ? ` (+${addedTrends} mốc Hct/PLT)` : '';
    if (window.showToast) {
      window.showToast(`✓ Đã cập nhật CLS từ HIS cho ${p.ten}${extraMsg}`);
    } else if (window.updateSaveStatus) {
      window.updateSaveStatus(`✓ Đã cập nhật CLS từ HIS cho ${p.ten}${extraMsg}`);
    }
  }

  escape(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

window.patientController = new PatientController();
