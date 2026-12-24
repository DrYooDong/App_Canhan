// ==============================================================================
// MAIN APPLICATION COORDINATOR - MEDWARD PRO
// ==============================================================================

class MedWardApp {
  constructor() {
    this.viewMode = 'auto'; // 'auto' | 'table' | 'cards'
    this.isImportingExcel = false;
    this.pendingImportData = null;
    this.init();
  }

  init() {
    this.setupTheme();
    this.setupResponsiveAndViews();
    this.setupDisplayAndPrintPrefs();
    this.setupDatePickers();
    this.setupMetaHandlers();
    this.bindGlobalEvents();
    this.setupKeyboardShortcuts();
    this.setupClipboardPaste();
    this.setupHisExtensionBridge();
    this.setupPWA();
    this.setupMultiDeviceLifecycle();
  }

  setupHisExtensionBridge() {
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.source !== 'MEDWARD_HIS_CLS_EXTENSION') {
        return;
      }
      if (
        data.type !== 'IMPORT_HIS_CLS' &&
        data.type !== 'IMPORT_HIS_PATIENTS' &&
        data.type !== 'IMPORT_HIS_ORDERS'
      ) {
        return;
      }

      const sendAck = (ok, message = '') => {
        window.postMessage(
          { source: 'MEDWARD_PRO_APP_ACK', reqId: data.reqId, ok, message },
          window.location.origin
        );
      };

      if (window.authController && !window.authController.isLoggedIn) {
        window.authController.showGateOverlay?.();
        sendAck(false, 'Vui lòng mở khóa / đăng nhập MedWard Pro trước rồi bấm Gửi lại.');
        return;
      }

      if (data.type === 'IMPORT_HIS_CLS') {
        if (window.patientController?.receiveHisClsPayload) {
          window.patientController.receiveHisClsPayload(data.payload);
          sendAck(true);
        } else {
          sendAck(false, 'MedWard Pro chưa khởi tạo xong danh sách người bệnh.');
        }
        return;
      }

      if (data.type === 'IMPORT_HIS_PATIENTS') {
        if (window.patientController?.receiveHisPatientsPayload) {
          const ok = window.patientController.receiveHisPatientsPayload(data.payload);
          sendAck(!!ok, ok ? '' : 'Không có dữ liệu người bệnh hợp lệ từ HIS.');
        } else {
          sendAck(false, 'MedWard Pro chưa khởi tạo xong danh sách người bệnh.');
        }
        return;
      }

      if (data.type === 'IMPORT_HIS_ORDERS') {
        if (window.patientController?.receiveHisOrdersPayload) {
          const ok = window.patientController.receiveHisOrdersPayload(data.payload);
          sendAck(!!ok, ok ? '' : 'Không có dữ liệu y lệnh hợp lệ từ HIS.');
        } else {
          sendAck(false, 'MedWard Pro chưa khởi tạo xong danh sách người bệnh.');
        }
      }
    });
  }

  setupMultiDeviceLifecycle() {
    // 1. Khi người dùng mở lại tab hoặc mở lại màn hình điện thoại (Wake-up / Resume)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (window.authController && !window.authController.isLoggedIn) return;
        setTimeout(async () => {
          if (window.authController && !window.authController.isLoggedIn) return;
          try {
            const rolled = await window.patientController?.checkMidnightRollover?.();
            if (rolled) return;
          } catch (e) {}
          window.patientController?.syncWithCloudOnResume?.(false);
        }, 150);
      }
    });

    window.addEventListener('pageshow', () => {
      if (window.authController && !window.authController.isLoggedIn) return;
      setTimeout(async () => {
        if (window.authController && !window.authController.isLoggedIn) return;
        try {
          const rolled = await window.patientController?.checkMidnightRollover?.();
          if (rolled) return;
        } catch (e) {}
        window.patientController?.syncWithCloudOnResume?.(false);
      }, 200);
    });

    window.addEventListener('focus', () => {
      if (window.authController && !window.authController.isLoggedIn) return;
      window.supabaseService?.checkRealtimeHealth?.();
    });

    // 2. Tự động phục hồi & đồng bộ ngay khi mạng Internet bật lại
    window.addEventListener('online', () => {
      if (window.showToast) {
        window.showToast({
          title: '🌐 KẾT NỐI MẠNG ĐÃ PHỤC HỒI',
          message: 'Đang tự động đồng bộ hai chiều với Cloud & các thiết bị...',
          type: 'normal',
          icon: '🟢'
        });
      }
      if (window.authController && !window.authController.isLoggedIn) return;
      setTimeout(async () => {
        if (window.authController && !window.authController.isLoggedIn) return;
        if (window.supabaseService && !window.supabaseService.client && window.supabase) {
          await window.supabaseService.init().catch(() => {});
        }
        try {
          const rolled = await window.patientController?.checkMidnightRollover?.();
          if (rolled) return;
        } catch (e) {}
        window.patientController?.syncWithCloudOnResume?.(true);
      }, 300);
    });

    window.addEventListener('offline', () => {
      if (window.showToast) {
        window.showToast({
          title: '⚠️ MẤT KẾT NỐI MẠNG',
          message: 'Ứng dụng đã chuyển sang chế độ Offline an toàn trên máy.',
          type: 'normal',
          icon: '📡'
        });
      }
    });

    // 3. Heartbeat kiểm tra sức khỏe kênh Realtime định kỳ mỗi 40s (khi tab đang mở & đã mở khóa)
    setInterval(() => {
      if (window.authController && !window.authController.isLoggedIn) return;
      if (document.visibilityState === 'visible' && window.supabaseService?.isCloudEnabled) {
        window.supabaseService.checkRealtimeHealth();
      }
    }, 40000);
  }

  setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      // Không kích hoạt phím tắt ứng dụng khi màn hình đang khóa
      if (window.authController && !window.authController.isLoggedIn) {
        return;
      }

      const isCtrlOrCmd = e.ctrlKey || e.metaKey;
      const key = e.key;
      const lowerKey = key.toLowerCase();
      const activeEl = document.activeElement;
      const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable);
      const isModalOpen = !!document.querySelector('.modal-overlay.active');

      // 1. Phím ESC: Đóng dropdown toolbar / Clinical Hub trước nếu đang mở, sau đó mới đóng tất cả
      if (key === 'Escape') {
        if (document.querySelector('.toolbar-dropdown.open')) {
          this.closeAllToolbarDropdowns();
          return;
        }
        const hubModal = document.getElementById('clinicalHubModal');
        if (hubModal && hubModal.classList.contains('active')) {
          window.clinicalHub?.closeModal?.();
          return;
        }
        this.closeAllModals();
        return;
      }

      // 2. Phím F1, Ctrl+/ hoặc ? (khi không gõ chữ): Mở bảng tra cứu phím tắt
      if (key === 'F1' || (isCtrlOrCmd && key === '/') || (!isInput && key === '?')) {
        e.preventDefault();
        this.openShortcutsModal();
        return;
      }

      // 3. Các phím tắt kết hợp với Ctrl / Cmd
      if (isCtrlOrCmd) {
        // Ctrl + Enter: Lưu tức thì và đóng Modal Chi tiết người bệnh hoặc Modal Bàn giao
        if (key === 'Enter') {
          const detailModal = document.getElementById('patientDetailModal');
          if (detailModal && detailModal.classList.contains('active')) {
            e.preventDefault();
            window.patientController?.savePatientFromDetailModal?.();
            return;
          }
          const handoverModal = document.getElementById('handoverModal');
          if (handoverModal && handoverModal.classList.contains('active')) {
            e.preventDefault();
            if (typeof window.handoverController?.saveHandover === 'function') {
              window.handoverController.saveHandover();
            } else {
              window.handoverController?.saveHandoverFromModal?.();
            }
            return;
          }
        }

        // Ctrl + N: Thêm bệnh nhân mới & mở ngay form nhập liệu (chỉ khi không đang mở modal khác)
        if (lowerKey === 'n' && !isModalOpen && !isInput) {
          e.preventDefault();
          window.patientController?.openAddPatientModal?.();
          return;
        }

        // Ctrl + P: In ấn lâm sàng & Ctrl + Shift + P: In cho điều dưỡng
        if (lowerKey === 'p') {
          e.preventDefault();
          if (e.shiftKey) {
            // Ctrl + Shift + P: Kích hoạt in phiếu điều dưỡng
            window.patientController?.printNurseWorklist?.();
          } else {
            // Ctrl + P: Nếu đang mở modal điều dưỡng thì in phiếu điều dưỡng, ngược lại in bảng A4
            const nurseModal = document.getElementById('nursePrintModal');
            if (nurseModal && nurseModal.classList.contains('active')) {
              window.patientController?.printNurseWorklist?.();
            } else {
              window.patientController?.printPatientTable?.();
            }
          }
          return;
        }

        // Ctrl + F: Tìm kiếm nhanh bệnh nhân (tự nhận diện ô tìm kiếm đang hiển thị giữa Desktop và Mobile)
        if (lowerKey === 'f' && !isModalOpen) {
          e.preventDefault();
          const deskSearch = document.getElementById('searchInput');
          const mobSearch = document.getElementById('mobileSearchInput');
          const searchInput = (deskSearch && deskSearch.offsetParent !== null) ? deskSearch : (mobSearch || deskSearch);
          if (searchInput) {
            searchInput.focus();
            searchInput.select?.();
          }
          return;
        }

        // Ctrl + Shift + H: Highlight đoạn văn bản bôi đen trong ô lâm sàng
        // Ctrl + H: Mở Bảng bàn giao ca trực
        if (lowerKey === 'h') {
          if (e.shiftKey && isInput) {
            e.preventDefault();
            window.patientController?.toggleHighlightFromShortcut?.();
            return;
          } else if (!e.shiftKey && !isInput && !isModalOpen) {
            e.preventDefault();
            window.handoverController?.openHandoverDashboard?.();
            return;
          }
        }

        // Ctrl + D: Chuyển sang ngày mới (Rollover) & Ctrl + Shift + D: Lọc trùng bệnh nhân
        if (lowerKey === 'd' && !isInput && !isModalOpen) {
          e.preventDefault();
          if (e.shiftKey) {
            window.patientController?.openDuplicateModal?.();
          } else {
            window.patientController?.openNextDayModal?.();
          }
          return;
        }

        // Ctrl + I: Nạp nhanh file Excel bệnh viện (chỉ khi không đang gõ chữ hoặc mở modal)
        if (lowerKey === 'i' && !isInput && !isModalOpen) {
          e.preventDefault();
          document.getElementById('excelFileInput')?.click();
          return;
        }

        // Ctrl + E: Mở hộp thoại Xuất file Excel (.xlsx) / CSV sao lưu chống mất dữ liệu
        if (lowerKey === 'e' && !isInput && !isModalOpen) {
          e.preventDefault();
          window.patientController?.openExportBackupModal?.();
          return;
        }

        // Ctrl + Z: Hoàn tác thao tác vừa thực hiện (xóa NB, ghi đè Excel, sửa ô inline)
        if (lowerKey === 'z' && !e.shiftKey && !isInput && !isModalOpen) {
          if (window.patientController?.canUndo?.()) {
            e.preventDefault();
            window.patientController.undoLastAction();
            return;
          }
        }

        // Ctrl + S: Lưu tức thì và đồng bộ Cloud
        if (lowerKey === 's') {
          e.preventDefault();
          const pCtrl = window.patientController;
          pCtrl?.saveLocalCache?.();
          if (pCtrl && window.supabaseService?.syncBatchPatients) {
            const { doctor, isAll } = pCtrl.getEffectiveDoctor();
            window.supabaseService.syncBatchPatients(pCtrl.patientList || [], pCtrl.currentDate, {
              isFullReplace: false,
              doctor,
              isAll
            });
          }
          if (window.showToast) {
            window.showToast('💾 Đã lưu dữ liệu vào máy & gửi đồng bộ Cloud!');
          }
          return;
        }

        // Ctrl + M: Đổi chế độ xem (Bảng lâm sàng ↔ Thẻ người bệnh)
        if (lowerKey === 'm' && !isInput && !isModalOpen) {
          e.preventDefault();
          this.toggleViewMode();
          return;
        }

        // Ctrl + Shift + L: Đổi giao diện Sáng ↔ Tối (Dark mode trực đêm)
        if (lowerKey === 'l' && e.shiftKey) {
          e.preventDefault();
          this.toggleTheme();
          return;
        }

        // Ctrl + Shift + K: Khóa nhanh màn hình ca trực (bảo vệ buồng trực)
        if (lowerKey === 'k' && e.shiftKey) {
          e.preventDefault();
          if (typeof window.authController?.lockScreen === 'function') {
            window.authController.lockScreen({ reason: 'manual' });
          } else {
            window.authController?.handleLogout?.();
          }
          return;
        }

        // Ctrl + Shift + A: Mở Từ điển viết tắt Y khoa
        if (lowerKey === 'a' && e.shiftKey) {
          e.preventDefault();
          this.openAbbreviationModal();
          return;
        }
      }

      // 4. Các phím tắt kết hợp với Alt (Lọc nhanh 1 chạm & thao tác soạn thảo)
      if (e.altKey && !isCtrlOrCmd) {
        if (!isInput && !isModalOpen) {
          // Alt + 1: Tất cả người bệnh
          if (key === '1') {
            e.preventDefault();
            window.patientController?.setMobileFilter?.('all');
            if (window.showToast) window.showToast('📋 Bộ lọc: Tất cả người bệnh');
            return;
          }
          // Alt + 2: Báo động đỏ (Cấp cứu / Ca nặng)
          if (key === '2') {
            e.preventDefault();
            window.patientController?.setMobileFilter?.('critical');
            if (window.showToast) window.showToast('🚨 Bộ lọc: Báo động đỏ (Ca nặng)');
            return;
          }
          // Alt + 3: Cần bàn giao
          if (key === '3') {
            e.preventDefault();
            window.patientController?.setMobileFilter?.('pending');
            if (window.showToast) window.showToast('⏳ Bộ lọc: Cần bàn giao');
            return;
          }
          // Alt + 4: Chờ kết quả CLS
          if (key === '4') {
            e.preventDefault();
            window.patientController?.setMobileFilter?.('waiting_cls');
            if (window.showToast) window.showToast('🔬 Bộ lọc: Chờ kết quả CLS');
            return;
          }
          // Alt + 5: Diễn tiến ổn định
          if (key === '5') {
            e.preventDefault();
            window.patientController?.setMobileFilter?.('none');
            if (window.showToast) window.showToast('🟢 Bộ lọc: Diễn tiến ổn định');
            return;
          }
          // Alt + G: Bật / Tắt gom buồng
          if (lowerKey === 'g') {
            e.preventDefault();
            const chk = document.getElementById('toggleRoomGroup');
            if (chk) {
              chk.checked = !chk.checked;
              chk.dispatchEvent(new Event('change'));
              if (window.showToast) {
                window.showToast(chk.checked ? '🚪 Đã bật Gom nhóm buồng bệnh' : '📋 Đã tắt Gom nhóm buồng bệnh');
              }
            }
            return;
          }
        }
        // Alt + T: Mở Từ điển viết tắt Y khoa
        if (lowerKey === 't') {
          e.preventDefault();
          this.openAbbreviationModal();
          return;
        }
        // Alt + M: Chèn nhanh tiền tố [Máu] CHỈ khi con trỏ đang trong ô nhập CLS (không ghi đè cột khác)
        if (lowerKey === 'm' && isInput) {
          const targetId = activeEl.id;
          const modalTaId = activeEl.dataset?.textareaId;
          const cellField = activeEl.dataset?.field;
          if (modalTaId === 'editClsHienCo' || modalTaId === 'editClsCanLam') {
            e.preventDefault();
            window.patientController?.insertClsTag?.(modalTaId, '[Máu]');
          } else if (targetId === 'editClsHienCo' || targetId === 'editClsCanLam') {
            e.preventDefault();
            window.patientController?.insertClsTag?.(targetId, '[Máu]');
          } else if (activeEl.classList.contains('col-editable') && (cellField === 'cls_hien_co' || cellField === 'cls_can_lam')) {
            e.preventDefault();
            const row = activeEl.closest('tr');
            const pId = row?.dataset?.id || activeEl.dataset?.patientId;
            if (pId) {
              window.patientController?.insertClsTagToCell?.(activeEl, pId, cellField, '[Máu] ');
            }
          }
          return;
        }
        // Alt + H: Highlight nhanh đoạn bôi đen trong ô nhập lâm sàng / Modal
        if (lowerKey === 'h' && isInput) {
          e.preventDefault();
          window.patientController?.toggleHighlightFromShortcut?.(activeEl);
          return;
        }
      }

      // 5. Điều hướng bằng phím mũi tên / J, K khi không gõ chữ & không mở modal
      if (!isInput && !isModalOpen && !isCtrlOrCmd && !e.altKey) {
        // Phím ↓ hoặc J: Chọn hàng người bệnh kế tiếp
        if (key === 'ArrowDown' || lowerKey === 'j') {
          e.preventDefault();
          window.patientController?.navigateTableRow?.(1);
          return;
        }
        // Phím ↑ hoặc K: Chọn hàng người bệnh phía trước
        if (key === 'ArrowUp' || lowerKey === 'k') {
          e.preventDefault();
          window.patientController?.navigateTableRow?.(-1);
          return;
        }
        // Phím Enter hoặc Space: Mở xem/sửa chi tiết người bệnh đang chọn
        if (key === 'Enter' || key === ' ') {
          const selId = window.patientController?.getSelectedRowPatientId?.();
          if (selId) {
            e.preventDefault();
            window.patientController?.openPatientDetailModal?.(selId);
            return;
          }
        }
        // Phím H: Mở Bàn giao ca trực cho người bệnh đang chọn
        if (lowerKey === 'h') {
          const selId = window.patientController?.getSelectedRowPatientId?.();
          if (selId) {
            e.preventDefault();
            window.handoverController?.openHandoverModal?.(selId);
            return;
          }
        }
        // Phím Z: Copy thông tin gửi Zalo người bệnh đang chọn
        if (lowerKey === 'z') {
          const selId = window.patientController?.getSelectedRowPatientId?.();
          if (selId) {
            e.preventDefault();
            window.patientController?.copySinglePatientZalo?.(selId);
            return;
          }
        }
      }
    });
  }

  setupTheme() {
    const savedTheme = localStorage.getItem('medward_theme') || 
      (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    this.applyTheme(savedTheme, false);
  }

  applyTheme(theme, showNotice = false) {
    const isDark = theme === 'dark';
    if (isDark) {
      document.documentElement.classList.add('dark-theme');
      document.body.classList.add('dark-theme');
    } else {
      document.documentElement.classList.remove('dark-theme');
      document.body.classList.remove('dark-theme');
    }
    localStorage.setItem('medward_theme', isDark ? 'dark' : 'light');

    const iconDesk = document.getElementById('themeToggleIcon');
    const themeSvg = isDark
      ? `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>`
      : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>`;
    if (iconDesk) iconDesk.innerHTML = themeSvg;
    const iconMob = document.getElementById('mobileThemeToggleIcon');
    if (iconMob) iconMob.innerHTML = themeSvg;

    const btnDesk = document.getElementById('btnThemeToggle');
    if (btnDesk) {
      btnDesk.setAttribute('data-tooltip', isDark ? 'Chuyển sang chế độ Sáng (Ban ngày - Ctrl+Shift+L)' : 'Chuyển sang chế độ Tối (Trực đêm - Ctrl+Shift+L)');
    }

    if (showNotice && window.showToast) {
      window.showToast(isDark ? '🌙 Đã kích hoạt Chế độ Tối (Trực đêm dịu mắt)' : '☀️ Đã chuyển sang Chế độ Sáng (Ban ngày)');
    }
  }

  toggleTheme() {
    const isCurrentlyDark = document.body.classList.contains('dark-theme');
    this.applyTheme(isCurrentlyDark ? 'light' : 'dark', true);
  }

  closeAllModals() {
    window.patientController?.closePatientDetailModal?.();
    window.patientController?.closeNextDayModal?.();
    window.patientController?.closeNursePrintModal?.();
    window.patientController?.closeExportBackupModal?.();
    window.patientController?.closeHisClsImportModal?.();
    window.patientController?.closeHisOrdersImportModal?.();
    window.patientController?.closeSmartSoapPasteModal?.();
    window.patientController?.closeDuplicateModal?.();
    window.patientController?.closeDuplicateAlertModal?.();
    window.patientController?.closeAdminWorkspaceSwitcherModal?.();
    window.handoverController?.closeHandoverModal?.();
    window.handoverController?.closeHandoverDashboard?.();
    window.authController?.closeAuthModal?.();
    window.authController?.closeCloudSettingsModal?.();
    window.authController?.closeDoctorEditModal?.();
    window.clinicalHub?.closeModal?.();
    this.closeImportModal?.();
    this.closeAbbreviationModal?.();
    this.closeShortcutsModal?.();
    window.patternLock?.closePatternChangeModal?.();
  }

  openShortcutsModal() {
    const modal = document.getElementById('shortcutsModal');
    if (modal) modal.classList.add('active');
  }

  closeShortcutsModal() {
    const modal = document.getElementById('shortcutsModal');
    if (modal) modal.classList.remove('active');
  }

  setupDatePickers() {
    const dateInput = document.getElementById('reportDate');
    const nativePicker = document.getElementById('nativeDatePicker');
    const todayDMY = this.formatToDMY(new Date());

    if (dateInput) {
      dateInput.value = todayDMY;
      dateInput.setAttribute('readonly', 'true');
      dateInput.style.cursor = 'pointer';
      dateInput.onclick = () => this.openCalendarPicker();
    }

    if (nativePicker) {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      nativePicker.value = `${y}-${m}-${d}`;

      nativePicker.addEventListener('change', (e) => {
        const val = e.target.value; // YYYY-MM-DD
        if (!val) return;
        const [year, month, day] = val.split('-');
        const targetDMY = `${day}/${month}/${year}`;
        if (window.patientController && typeof window.patientController.changeReportDate === 'function') {
          window.patientController.changeReportDate(targetDMY);
        }
      });
    }

    this.updatePrintDateNote();
  }

  openCalendarPicker(fromTodayBadge = false) {
    const todayBadge = document.querySelector('.badge-today-pill');
    // Chỉ tự động quay về Hôm nay khi bấm trực tiếp vào huy hiệu badge-today-pill; bấm vào ô ngày/mobile luôn mở lịch chọn ngày
    if (fromTodayBadge && todayBadge && todayBadge.classList.contains('badge-history-date')) {
      if (window.patientController && typeof window.patientController.goToToday === 'function') {
        window.patientController.goToToday();
        return;
      }
    }

    const picker = document.getElementById('nativeDatePicker');
    if (picker) {
      if (typeof picker.showPicker === 'function') {
        try {
          picker.showPicker();
          return;
        } catch (e) { }
      }
      picker.focus();
      picker.click();
    }
  }

  setupResponsiveAndViews() {
    // 1. Nhận diện thiết bị và gán class vào document.body
    const updateDeviceClass = () => {
      const w = window.innerWidth;
      document.body.classList.remove('device-desktop', 'device-tablet', 'device-mobile');
      if (w >= 1025) {
        document.body.classList.add('device-desktop');
      } else if (w >= 768) {
        document.body.classList.add('device-tablet');
      } else {
        document.body.classList.add('device-mobile');
      }
    };
    updateDeviceClass();
    window.addEventListener('resize', () => {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(updateDeviceClass, 100);
    });

    // 2. Tải cấu hình chế độ xem đã lưu
    const saved = localStorage.getItem('medward_view_mode');
    if (saved === 'table' || saved === 'cards') {
      this.setViewMode(saved, false);
    } else {
      // Mặc định: Desktop = Bảng, Tablet/Mobile = Thẻ
      const defaultMode = (window.innerWidth >= 1025) ? 'table' : 'cards';
      this.setViewMode(defaultMode, false);
    }
  }

  setViewMode(mode, showNotification = true) {
    this.viewMode = mode; // 'table' | 'cards'
    localStorage.setItem('medward_view_mode', mode);

    // Xoá bỏ hoàn toàn inline display style để nhường quyền cho CSS responsive
    const tableWrapper = document.getElementById('tableWrapper');
    const cardsContainer = document.getElementById('mobileCardContainer');
    if (tableWrapper) tableWrapper.style.display = '';
    if (cardsContainer) cardsContainer.style.display = '';

    if (mode === 'table') {
      document.body.classList.add('view-table');
      document.body.classList.remove('view-cards');
      document.body.classList.add('mobile-view-table');
    } else {
      document.body.classList.add('view-cards');
      document.body.classList.remove('view-table');
      document.body.classList.remove('mobile-view-table');
    }

    // Cập nhật biểu tượng và nhãn trên Mobile Header
    const mobileIcon = document.getElementById('mobileViewModeIcon');
    const mobileText = document.getElementById('mobileViewModeText');
    if (mobileIcon) {
      mobileIcon.innerHTML = (mode === 'table')
        ? `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="3" x2="9" y2="21"></line></svg>`
        : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect></svg>`;
    }
    if (mobileText) mobileText.innerText = (mode === 'table') ? 'Bảng' : 'Thẻ';

    // Cập nhật tooltip và biểu tượng trên Toolbar Desktop/Laptop
    const desktopBtn = document.getElementById('btnToggleView');
    if (desktopBtn) {
      if (mode === 'cards') {
        desktopBtn.classList.add('active');
        desktopBtn.setAttribute('title', 'Chuyển sang xem dạng Bảng lâm sàng (Table)');
        desktopBtn.setAttribute('data-tooltip', 'Chuyển sang xem dạng Bảng 💻 (Ctrl+M)');
        desktopBtn.innerHTML = `
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="2" stroke-linecap="round">
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        `;
      } else {
        desktopBtn.classList.remove('active');
        desktopBtn.setAttribute('title', 'Chuyển sang xem dạng Thẻ người bệnh (Cards)');
        desktopBtn.setAttribute('data-tooltip', 'Chuyển sang xem dạng Thẻ 📱 (Ctrl+M)');
        desktopBtn.innerHTML = `
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="2" stroke-linecap="round">
              <rect x="3" y="3" width="7" height="7"></rect>
              <rect x="14" y="3" width="7" height="7"></rect>
              <rect x="14" y="14" width="7" height="7"></rect>
              <rect x="3" y="14" width="7" height="7"></rect>
          </svg>
        `;
      }
    }

    if (showNotification && window.showToast) {
      const isMobile = window.innerWidth <= 767;
      const isTablet = window.innerWidth >= 768 && window.innerWidth <= 1024;
      if (mode === 'table') {
        window.showToast(isMobile ? '📋 Chế độ xem: Bảng di động' : '📋 Chế độ xem: Bảng lâm sàng');
      } else {
        window.showToast(isTablet ? '📱 Chế độ xem: Thẻ lưới máy tính bảng' : (isMobile ? '📱 Chế độ xem: Thẻ di động' : '📱 Chế độ xem: Lưới thẻ người bệnh'));
      }
    }
  }

  toggleViewMode() {
    const nextMode = (this.viewMode === 'table') ? 'cards' : 'table';
    this.setViewMode(nextMode, true);
    if (window.patientController && typeof window.patientController.render === 'function') {
      window.patientController.render();
    }
  }

  formatToDMY(dateObj) {
    const d = String(dateObj.getDate()).padStart(2, '0');
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const y = dateObj.getFullYear();
    return `${d}/${m}/${y}`;
  }

  updatePrintDateNote() {
    const dVal = (document.getElementById('reportDate')?.value || '').trim();
    const curDateStr = dVal || this.formatToDMY(new Date());
    const activeDoc = window.authController?.getActiveDoctor?.();
    const docVal = activeDoc ? (activeDoc.full_name || '') : '';
    const printEl = document.getElementById('printDateDisplay');
    if (printEl) {
      let str = `Ngày: ${curDateStr}`;
      if (docVal) str += ` • BS: ${docVal}`;
      printEl.innerText = str;
    }

    // Đồng bộ ngày lên khối tiêu đề biểu mẫu in A4
    const printHeaderDate = document.getElementById('printHeaderDate');
    if (printHeaderDate) {
      printHeaderDate.innerText = curDateStr;
    }

    // Cập nhật khối chữ ký in A4
    const printDocSign = document.getElementById('printSignatureDoctorName');
    if (printDocSign) {
      printDocSign.innerText = docVal || '';
    }
    const printSignDate = document.getElementById('printSignatureDate');
    if (printSignDate) {
      const parts = curDateStr.split('/');
      if (parts.length === 3) {
        printSignDate.innerText = `Ngày ${parts[0]} tháng ${parts[1]} năm ${parts[2]}`;
      } else {
        printSignDate.innerText = `Ngày: ${curDateStr}`;
      }
    }
  }

  syncTopNavSubtitle() {
    const subEl = document.getElementById('topNavDeptSub');
    if (!subEl) return;
    const rawDept = (document.querySelector('.dept-name')?.innerText || '').replace(/^khoa\s*:\s*/i, '').trim();
    const rawHosp = (document.querySelector('.hospital-title')?.innerText || '').trim();
    const shortDept = rawDept ? `Khoa ${rawDept.charAt(0).toUpperCase() + rawDept.slice(1).toLowerCase()}` : 'Khoa Nhiễm';
    const shortHosp = rawHosp
      ? rawHosp
          .replace(/BỆNH VIỆN ĐA KHOA KHU VỰC/i, 'BV ĐKKV')
          .replace(/BỆNH VIỆN/i, 'BV')
          .toLowerCase()
          .replace(/(^|\s)\S/g, l => l.toUpperCase())
          .replace(/\bBv\b/g, 'BV')
          .replace(/\bĐkkv\b/g, 'ĐKKV')
      : '';
    subEl.innerText = shortHosp ? `${shortDept} • ${shortHosp}` : shortDept;
  }

  toggleToolbarDropdown(dropdownId, evt) {
    if (evt) evt.stopPropagation();
    const target = document.getElementById(dropdownId);
    if (!target) return;
    const willOpen = !target.classList.contains('open');
    this.closeAllToolbarDropdowns();
    if (willOpen) {
      target.classList.add('open');
      const trigger = target.querySelector('[aria-haspopup="true"]');
      if (trigger) trigger.setAttribute('aria-expanded', 'true');
    }
  }

  closeAllToolbarDropdowns() {
    document.querySelectorAll('.toolbar-dropdown.open').forEach(dd => {
      dd.classList.remove('open');
      const trigger = dd.querySelector('[aria-haspopup="true"]');
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
    });
  }

  toggleHospitalHeaderEdit(forceState) {
    const header = document.getElementById('hospitalHeaderBlock');
    if (!header) return;
    const shouldShow = (typeof forceState === 'boolean') ? forceState : !header.classList.contains('is-editing');
    header.classList.toggle('is-editing', shouldShow);
    if (shouldShow) {
      header.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      this.syncTopNavSubtitle();
    }
  }

  clearDesktopSearch() {
    const input = document.getElementById('searchInput');
    if (input) {
      input.value = '';
      input.focus();
    }
    const clearBtn = document.getElementById('btnDesktopClearSearch');
    if (clearBtn) clearBtn.style.display = 'none';
    if (window.patientController) {
      window.patientController.currentFilterQuery = '';
      window.patientController.render();
    }
  }

  setupDisplayAndPrintPrefs() {
    // 1. Mật độ bảng lâm sàng (Comfortable / Compact)
    const savedDensity = localStorage.getItem('medward_table_density') || 'comfortable';
    this.applyTableDensity(savedDensity, false);

    // 2. Tùy chọn bản in A4 (Chữ ký, Ẩn cột S, Cỡ chữ)
    let printOpts = { signature: false, hideS: false, fontSize: 'md' };
    try {
      const raw = localStorage.getItem('medward_print_options');
      if (raw) printOpts = { ...printOpts, ...JSON.parse(raw) };
    } catch (e) {}
    this.printOptions = printOpts;
    this.applyPrintOptions();
  }

  applyTableDensity(mode, showNotice = false) {
    const isCompact = (mode === 'compact');
    document.body.classList.toggle('table-compact', isCompact);
    localStorage.setItem('medward_table_density', isCompact ? 'compact' : 'comfortable');
    const btn = document.getElementById('btnToggleDensity');
    if (btn) {
      btn.classList.toggle('active', isCompact);
      btn.setAttribute('data-tooltip', isCompact ? 'Mật độ bảng: Gọn (Nhấn để chuyển Thoải mái)' : 'Mật độ bảng: Thoải mái (Nhấn để chuyển Gọn)');
    }
    if (showNotice && window.showToast) {
      window.showToast(isCompact ? 'Đã chuyển bảng sang chế độ Gọn (Compact)' : 'Đã chuyển bảng sang chế độ Thoải mái');
    }
  }

  toggleTableDensity() {
    const isCompact = document.body.classList.contains('table-compact');
    this.applyTableDensity(isCompact ? 'comfortable' : 'compact', true);
  }

  setPrintOption(key, value) {
    if (!this.printOptions) this.printOptions = { signature: false, hideS: false, fontSize: 'md' };
    this.printOptions[key] = value;
    try {
      localStorage.setItem('medward_print_options', JSON.stringify(this.printOptions));
    } catch (e) {}
    this.applyPrintOptions();
  }

  applyPrintOptions() {
    const opts = this.printOptions || { signature: false, hideS: false, fontSize: 'md' };
    document.body.classList.toggle('print-with-signature', !!opts.signature);
    document.body.classList.toggle('print-hide-s', !!opts.hideS);
    document.body.classList.remove('print-font-sm', 'print-font-lg');
    if (opts.fontSize === 'sm') document.body.classList.add('print-font-sm');
    if (opts.fontSize === 'lg') document.body.classList.add('print-font-lg');

    const chkSig = document.getElementById('optPrintSignature');
    if (chkSig) chkSig.checked = !!opts.signature;
    const chkHideS = document.getElementById('optPrintHideS');
    if (chkHideS) chkHideS.checked = !!opts.hideS;
    document.querySelectorAll('.print-font-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.printFont === (opts.fontSize || 'md'));
    });
  }

  applyMetaToDom(meta) {
    if (!meta || typeof meta !== 'object') return;
    const reportDateEl = document.getElementById('reportDate');
    // Chỉ gán ngày hôm nay khi ô ngày đang trống, KHÔNG ghi đè khi bác sĩ đang xem ngày lịch sử
    if (reportDateEl && !reportDateEl.value) {
      reportDateEl.value = this.formatToDMY(new Date());
    }
    if (meta.unit && document.querySelector('.unit-name')) {
      document.querySelector('.unit-name').innerText = meta.unit;
    }
    if (meta.hospital && document.querySelector('.hospital-title')) {
      document.querySelector('.hospital-title').innerText = meta.hospital;
    }
    const deptVal = meta.dept || meta.department;
    if (deptVal && document.querySelector('.dept-name')) {
      document.querySelector('.dept-name').innerText = deptVal;
    }
    const titleVal = meta.title || meta.main_title;
    if (titleVal && document.querySelector('.main-title')) {
      document.querySelector('.main-title').innerText = titleVal;
    }
    const subTitleVal = meta.subTitle || meta.sub_title;
    if (subTitleVal && document.querySelector('.sub-title')) {
      document.querySelector('.sub-title').innerText = subTitleVal;
    }
    this.syncTopNavSubtitle();
  }

  _getDoctorMetaStorageKey() {
    const activeDoc = window.authController?.getActiveDoctor?.();
    const docKey = activeDoc?.id || activeDoc?.username || 'default';
    return `${CONFIG.STORAGE_KEYS.META_DATA}_${docKey}`;
  }

  setupMetaHandlers() {
    // Ưu tiên tải meta riêng của bác sĩ đang chọn (nếu có), sau đó mới fallback về meta chung
    const perDocMetaStr = localStorage.getItem(this._getDoctorMetaStorageKey());
    const savedMetaStr = perDocMetaStr || localStorage.getItem(CONFIG.STORAGE_KEYS.META_DATA);
    if (savedMetaStr) {
      try {
        const meta = JSON.parse(savedMetaStr);
        this.applyMetaToDom(meta);
      } catch (e) {}
    }

    // Đăng ký hàm đồng bộ tiêu đề bệnh viện / khoa từ Cloud (department_settings)
    // Tài khoản không phải Admin có tiêu đề/chuyên khoa riêng được bảo vệ không bị ghi đè chéo
    window.loadHospitalMetadata = async (cloudRow = null) => {
      try {
        const activeDoc = window.authController?.getActiveDoctor?.();
        const isAdmin = !!window.authController?.isDongAdmin?.(activeDoc);
        const perDocStr = localStorage.getItem(this._getDoctorMetaStorageKey());
        if (!isAdmin && perDocStr) {
          try {
            this.applyMetaToDom(JSON.parse(perDocStr));
            return;
          } catch (e) {}
        }

        const row = cloudRow || await window.supabaseService?.fetchDepartmentSettings?.();
        if (!row) {
          if (!isAdmin && activeDoc?.department) {
            this.applyMetaToDom({ dept: activeDoc.department.toUpperCase(), hospital: activeDoc.hospital || '' });
          }
          return;
        }
        const normalized = {
          unit: row.unit || '',
          hospital: row.hospital || '',
          dept: (!isAdmin && activeDoc?.department) ? activeDoc.department.toUpperCase() : (row.department || ''),
          title: row.main_title || '',
          subTitle: row.sub_title || ''
        };
        this.applyMetaToDom(normalized);
        if (isAdmin) {
          const curSaved = JSON.parse(localStorage.getItem(CONFIG.STORAGE_KEYS.META_DATA) || '{}');
          localStorage.setItem(CONFIG.STORAGE_KEYS.META_DATA, JSON.stringify({ ...curSaved, ...normalized }));
        }
      } catch (e) {}
    };

    // Bảo mật PHI: chỉ gọi Cloud sau khi đã mở khóa phiên (unlockSession sẽ gọi loadHospitalMetadata)
    if (window.supabaseService?.isCloudEnabled && (!window.authController || window.authController.isLoggedIn)) {
      setTimeout(() => window.loadHospitalMetadata(), 400);
    }

    // Lắng nghe thay đổi
    const save = () => this.saveMeta();
    document.getElementById('reportDate')?.addEventListener('input', save);
    document.querySelectorAll('.hospital-info [contenteditable], .main-title-box [contenteditable]').forEach(el => {
      el.addEventListener('input', save);
    });
  }

  saveMeta() {
    this.updatePrintDateNote();
    this.syncTopNavSubtitle();
    const activeDoc = window.authController?.getActiveDoctor?.();
    const isAdmin = !!window.authController?.isDongAdmin?.(activeDoc);
    const meta = {
      date: document.getElementById('reportDate')?.value || '',
      doctor: activeDoc ? (activeDoc.full_name || '') : '',
      unit: document.querySelector('.unit-name')?.innerText || '',
      hospital: document.querySelector('.hospital-title')?.innerText || '',
      dept: document.querySelector('.dept-name')?.innerText || '',
      title: document.querySelector('.main-title')?.innerText || '',
      subTitle: document.querySelector('.sub-title')?.innerText || ''
    };
    // Luôn lưu riêng theo tài khoản để các chuyên khoa/bệnh khác không ghi đè chéo nhau
    localStorage.setItem(this._getDoctorMetaStorageKey(), JSON.stringify(meta));

    if (isAdmin) {
      localStorage.setItem(CONFIG.STORAGE_KEYS.META_DATA, JSON.stringify(meta));
      if (window.supabaseService?.saveDepartmentSettings) {
        clearTimeout(this._metaSyncTimer);
        this._metaSyncTimer = setTimeout(() => {
          window.supabaseService.saveDepartmentSettings(meta).catch(() => {});
        }, 1000);
      }
    }
  }

  bindGlobalEvents() {
    // Tab switching (Icon tabs & bottom nav)
    document.querySelectorAll('.btn-tab, .nav-tab-btn, .bottom-nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        if (tab) this.switchTab(tab);
      });
    });

    // Tìm kiếm
    const searchInput = document.getElementById('searchInput');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const val = e.target.value;
        const clearBtn = document.getElementById('btnDesktopClearSearch');
        if (clearBtn) clearBtn.style.display = val ? 'inline-flex' : 'none';
        if (window.patientController) {
          window.patientController.currentFilterQuery = val;
          window.patientController.render();
        }
      });
    }

    // Đóng toolbar dropdown khi bấm ra ngoài
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.toolbar-dropdown')) {
        this.closeAllToolbarDropdowns();
      }
    });

    // Chuyển đổi gom nhóm buồng (đồng bộ trạng thái checkbox ban đầu theo cài đặt đã lưu)
    const toggleGroup = document.getElementById('toggleRoomGroup');
    if (toggleGroup) {
      if (window.patientController && typeof window.patientController.isGroupedByRoom === 'boolean') {
        toggleGroup.checked = window.patientController.isGroupedByRoom;
      }
      toggleGroup.addEventListener('change', (e) => {
        if (window.patientController) {
          window.patientController.isGroupedByRoom = e.target.checked;
          window.patientController.saveSettings();
          window.patientController.render();
        }
      });
    }

    // Nút sắp xếp
    document.getElementById('btnSortPatients')?.addEventListener('click', () => {
      window.patientController?.sortPatientsByRoomAndBed(true);
    });

    // Nút nạp Excel
    const excelInput = document.getElementById('excelFileInput');
    if (excelInput) {
      excelInput.addEventListener('change', (e) => this.handleExcelFileUpload(e));
    }

    // In ấn
    window.addEventListener('beforeprint', () => {
      this.updatePrintDateNote();
    });

    // Hỗ trợ đánh số / gạch đầu dòng giống Word & phím tắt Ctrl+B / Alt+N / Alt+B trên các ô Textarea
    ['editTrieuChung', 'editKhamLamSang', 'editClsHienCo', 'editClsCanLam', 'editDiagnosis', 'editOrders', 'editThemThuoc'].forEach(id => {
      const ta = document.getElementById(id);
      if (ta) {
        ta.addEventListener('keydown', (e) => {
          // Alt + N hoặc Ctrl + Shift + 7: Bật / tắt đánh số
          if ((e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'n' || e.key === 'N')) || ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === '7' || e.key === '&'))) {
            e.preventDefault();
            window.patientController?.toggleTextareaNumbering?.(id);
            return;
          }

          // Alt + B hoặc Ctrl + Shift + 8: Bật / tắt gạch đầu dòng
          if ((e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'b' || e.key === 'B')) || ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === '8' || e.key === '*'))) {
            e.preventDefault();
            window.patientController?.toggleTextareaBullets?.(id);
            return;
          }

          // Ctrl + B: In đậm bôi đen
          if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) {
            e.preventDefault();
            window.patientController?.boldSelectionInTextarea?.(id);
            return;
          }

          // Enter: Tự động nhảy số thứ tự hoặc gạch đầu dòng giống Word
          if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
            const pos = ta.selectionStart;
            const val = ta.value;
            const textBefore = val.slice(0, pos);
            const lines = textBefore.split(/\r?\n/);
            const curLine = lines[lines.length - 1] || '';

            const numMatch = curLine.match(/^(\s*)(\d+)([\.\/\)])(\s+|$)(.*)$/);
            const bulletMatch = !numMatch ? curLine.match(/^(\s*)([-–•])(\s+)(.*)$/) : null;
            if (numMatch || bulletMatch) {
              e.preventDefault();
              const rest = numMatch ? numMatch[5] : bulletMatch[4];

              if (!rest.trim()) {
                // Dòng trống có số / gạch đầu dòng -> Thoát danh sách
                const lineStart = pos - curLine.length;
                ta.value = val.slice(0, lineStart) + val.slice(pos);
                ta.selectionStart = ta.selectionEnd = lineStart;
              } else {
                const insertText = numMatch
                  ? `\n${parseInt(numMatch[2], 10) + 1}${numMatch[3]} `
                  : `\n${bulletMatch[1] || ''}${bulletMatch[2]} `;
                const textAfter = val.slice(pos);
                ta.value = textBefore + insertText + textAfter;
                ta.selectionStart = ta.selectionEnd = pos + insertText.length;
              }
              ta.dispatchEvent(new Event('input', { bubbles: true }));
            }
          }
        });
      }
    });
  }

  switchTab(tabName) {
    if (tabName === 'auth' || tabName === 'workspace') {
      window.authController?.openAuthModal('workspace');
      return;
    }

    if (tabName === 'profile') {
      window.authController?.openAuthModal('profile');
      return;
    }

    if (tabName === 'handover_dash') {
      window.handoverController?.openHandoverDashboard();
      return;
    }

    if (tabName === 'toggle_view') {
      this.toggleViewMode();
      return;
    }

    if (tabName === 'abbr') {
      this.openAbbreviationModal();
      return;
    }

    if (tabName === 'nurse_print') {
      window.patientController?.openNursePrintModal?.();
      return;
    }

    if (tabName === 'all' || tabName === 'patients') {
      window.patientController?.scrollToTop();
      document.querySelectorAll('.bottom-nav-item').forEach(item => {
        item.classList.toggle('active', item.dataset.tab === 'patients');
      });
      return;
    }

    // Cập nhật trạng thái active của buttons
    document.querySelectorAll('.btn-tab, .nav-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.bottom-nav-item').forEach(item => {
      item.classList.toggle('active', item.dataset.tab === tabName);
    });
  }

  setupClipboardPaste() {
    window.addEventListener('paste', async (e) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.isContentEditable || activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        return;
      }

      if (!window.authController?.isLoggedIn) {
        window.authController?.showGateOverlay?.();
        return;
      }

      const clipboardData = e.clipboardData || window.clipboardData;
      const pastedText = clipboardData?.getData('text');
      if (pastedText && (pastedText.includes('\t') || pastedText.includes('\n'))) {
        const lines = pastedText.trim().split(/\r?\n/);
        const matrix = lines.map(line => line.split('\t'));
        const imported = window.patientController?.parseExcelRawRows(matrix) || [];

        if (imported.length > 0) {
          e.preventDefault();
          this.processImportedPatients(imported, {
            sourceName: 'Dán bảng từ Excel (Ctrl+V)',
            isPaste: true
          });
        }
      }
    });
  }

  handleExcelFileUpload(e) {
    if (this.isImportingExcel) {
      if (e?.target) e.target.value = '';
      return;
    }

    if (window.authController && !window.authController.isLoggedIn) {
      window.authController?.showGateOverlay?.();
      if (e?.target) e.target.value = '';
      return;
    }

    const file = e.target.files?.[0];
    // Ngay lập tức xóa value của input để tránh lưu trạng thái cũ và sẵn sàng cho lần chọn file tiếp theo
    if (e?.target) e.target.value = '';
    if (!file) return;

    if (typeof XLSX === 'undefined') {
      window.showToast("⚠️ Thư viện đọc file Excel chưa sẵn sàng. Bạn có thể sao chép bảng từ Excel rồi bấm Ctrl+V để dán trực tiếp!");
      return;
    }

    this.isImportingExcel = true;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const data = new Uint8Array(event.target.result);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });

        if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
          window.showToast('⚠️ File Excel không có bảng tính (sheet) nào!');
          this.isImportingExcel = false;
          return;
        }

        // Quét tìm sheet có dữ liệu người bệnh tốt nhất trong toàn bộ file
        let imported = [];
        let chosenSheetName = workbook.SheetNames[0];

        for (const sheetName of workbook.SheetNames) {
          const sheet = workbook.Sheets[sheetName];
          if (!sheet || !sheet['!ref']) continue;
          const rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
          if (!rawRows || rawRows.length === 0) continue;
          const parsed = window.patientController?.parseExcelRawRows(rawRows) || [];
          if (parsed.length > imported.length) {
            imported = parsed;
            chosenSheetName = sheetName;
          }
        }

        // Nếu quét từng sheet chưa thấy, thử parse sheet đầu tiên
        if (imported.length === 0) {
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
          if (firstSheet) {
            const rawRows = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
            imported = window.patientController?.parseExcelRawRows(rawRows) || [];
          }
        }

        if (imported.length === 0) {
          window.showToast('⚠️ Không tìm thấy hàng dữ liệu người bệnh phù hợp trong file Excel. Vui lòng kiểm tra lại cột Họ tên!');
          this.isImportingExcel = false;
          return;
        }

        this.processImportedPatients(imported, {
          sourceName: `"${file.name}" (sheet "${chosenSheetName}")`,
          isPaste: false
        });
      } catch (err) {
        console.error('Lỗi nạp file Excel:', err);
        window.showToast('⚠️ Lỗi đọc file Excel: ' + (err.message || 'File không hợp lệ'));
        this.isImportingExcel = false;
      }
    };

    reader.onerror = () => {
      window.showToast('⚠️ Không thể đọc file. Vui lòng thử lại!');
      this.isImportingExcel = false;
    };

    reader.readAsArrayBuffer(file);
  }

  processImportedPatients(imported, options = {}) {
    const pCtrl = window.patientController;
    if (!pCtrl) {
      this.isImportingExcel = false;
      return;
    }

    const curList = pCtrl.patientList || [];
    const curCount = curList.length;

    // TRƯỜNG HỢP 1: Danh sách hiện tại đang rỗng -> Nạp thẳng ngay không cần hỏi
    if (curCount === 0) {
      this.executeImport(imported, { isReplace: true, sourceName: options.sourceName });
      return;
    }

    // TRƯỜNG HỢP 2: Đang có sẵn người bệnh trên danh sách -> Phân tích trùng lặp và mở Modal lựa chọn
    this.pendingImportData = {
      imported,
      options
    };

    // Phân tích: Có bao nhiêu ca trong imported đã tồn tại trong curList
    let existingMatchCount = 0;
    let newCount = 0;

    imported.forEach(item => {
      const isExisting = this.findMatchingPatient(item, curList);
      if (isExisting) {
        existingMatchCount++;
      } else {
        newCount++;
      }
    });

    const modal = document.getElementById('excelImportModal');
    const bodyEl = document.getElementById('excelImportModalBody');
    const titleEl = document.getElementById('excelImportModalTitle');
    const btnSmart = document.getElementById('btnImportSmartAppend');
    const btnReplace = document.getElementById('btnImportReplaceAll');

    if (!modal || !bodyEl) {
      // Fallback nếu không tìm thấy Modal DOM
      const msg = `Phát hiện ${imported.length} người bệnh từ ${options.sourceName}.\n` +
        `Danh sách hiện tại đang có ${curCount} người bệnh.\n\n` +
        `• Bấm OK: THAY THẾ toàn bộ danh sách hiện tại.\n` +
        `• Bấm Cancel: NỐI TIẾP THÔNG MINH (chỉ thêm ${newCount} ca mới, tự động loại trừ trùng lặp).`;
      const replace = confirm(msg);
      if (replace) {
        this.executeImport(imported, { isReplace: true, sourceName: options.sourceName });
      } else {
        this.executeSmartAppend(imported, options);
      }
      return;
    }

    if (titleEl) {
      titleEl.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="8" y1="13" x2="16" y2="13"></line>
          <line x1="8" y1="17" x2="16" y2="17"></line>
        </svg>
        <span>${options.isHis ? 'Đồng Bộ Danh Sách NB Từ HIS (1-Click)' : (options.isPaste ? 'Xác Nhận Dán Bảng Excel (Ctrl+V)' : 'Tùy Chọn Nạp File Excel')}</span>
      `;
    }

    const safeSourceName = this.escape(options.sourceName || 'File Excel');
    bodyEl.innerHTML = `
      <div class="import-summary-card" style="background: var(--bg-subtle, rgba(16, 185, 129, 0.1)); border: 1px solid var(--border, #bbf7d0); border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; display: flex; gap: 10px; align-items: flex-start;">
        <div style="font-size: 22px; line-height: 1;">📊</div>
        <div style="font-size: 13.5px; line-height: 1.5; color: var(--text-main);">
          <div>Nguồn dữ liệu: <strong>${safeSourceName}</strong></div>
          <div>Đã đọc được: <strong style="font-size: 15px; color: var(--accent, #047857);">${imported.length}</strong> người bệnh trong bảng tính.</div>
          <div style="margin-top: 4px; color: var(--text-muted);">Danh sách hiện tại trên máy đang có <strong>${curCount}</strong> người bệnh.</div>
        </div>
      </div>

      <div style="background: var(--bg-card, var(--bg-surface)); border: 1px solid var(--border, #e2e8f0); border-radius: 8px; padding: 12px 14px; font-size: 13px;">
        <div style="font-weight: 700; margin-bottom: 8px; color: var(--text-main); display: flex; align-items: center; gap: 6px;">
          <span>🔍 Phân tích trùng lặp thông minh:</span>
        </div>
        <div style="display: flex; gap: 10px; margin-bottom: 8px; flex-wrap: wrap;">
          <span style="background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(16, 185, 129, 0.35); color: var(--text-main); padding: 4px 10px; border-radius: 6px; font-weight: 700; font-size: 13px;">
            ➕ ${newCount} ca mới chưa có
          </span>
          <span style="background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.35); color: var(--text-main); padding: 4px 10px; border-radius: 6px; font-weight: 700; font-size: 13px;">
            🔄 ${existingMatchCount} ca đã có trong danh sách
          </span>
        </div>
        <div style="color: var(--text-muted); font-size: 12.5px; line-height: 1.45;">
          ${existingMatchCount > 0
            ? '• <strong>Nối tiếp thông minh:</strong> Giữ nguyên ' + curCount + ' ca hiện có, chỉ bổ sung <strong>' + newCount + ' ca mới</strong> và hợp nhất thông tin còn thiếu cho ' + existingMatchCount + ' ca đã có. <em>Không bao giờ bị nhân đôi danh sách!</em>'
            : '• Toàn bộ <strong>' + newCount + ' ca</strong> từ file Excel đều là bệnh nhân mới, sẵn sàng nạp nối tiếp.'}
        </div>
      </div>
    `;

    if (btnSmart) {
      btnSmart.onclick = () => {
        this.closeImportModal();
        this.executeSmartAppend(imported, options);
      };
    }

    if (btnReplace) {
      btnReplace.onclick = () => {
        this.closeImportModal();
        this.executeImport(imported, { isReplace: true, sourceName: options.sourceName });
      };
    }

    modal.classList.add('active');
  }

  findMatchingPatient(item, targetList) {
    if (!item || !targetList || targetList.length === 0) return null;
    const pCtrl = window.patientController;
    const normItemName = pCtrl?.normalizePatientName ? pCtrl.normalizePatientName(item.ten) : (item.ten || '').trim().toLowerCase();
    if (!normItemName || normItemName === 'bệnh nhân mới') return null;

    const itemYear = pCtrl?.extractBirthYear ? pCtrl.extractBirthYear(item.nam_sinh_tuoi) : null;
    const itemRoom = (item.phong_giuong || '').trim().toLowerCase();

    for (const p of targetList) {
      if (p.is_deleted) continue;
      const normPName = pCtrl?.normalizePatientName ? pCtrl.normalizePatientName(p.ten) : (p.ten || '').trim().toLowerCase();
      if (normPName !== normItemName) continue;

      const pYear = pCtrl?.extractBirthYear ? pCtrl.extractBirthYear(p.nam_sinh_tuoi) : null;
      const pRoom = (p.phong_giuong || '').trim().toLowerCase();

      // 1. Khớp theo Năm sinh (nếu cả 2 bên đều có năm sinh)
      if (itemYear && pYear && itemYear === pYear) return p;

      // 2. Khớp theo Buồng/Giường (nếu cùng tên và cùng buồng giường)
      if (itemRoom && pRoom && itemRoom === pRoom) return p;

      // 3. Khớp chuỗi năm sinh tuổi thô nếu giống hệt
      if (item.nam_sinh_tuoi && p.nam_sinh_tuoi && item.nam_sinh_tuoi.trim().toLowerCase() === p.nam_sinh_tuoi.trim().toLowerCase()) return p;

      // 4. Nếu cả 2 đều không có năm sinh nhưng tên trùng khớp trong cùng khoa
      if (!itemYear && !pYear) return p;
    }
    return null;
  }

  _assignImportedPatientDoctor(item, doctor, isAll) {
    if (!item) return;
    if (!isAll) {
      // Nạp vào không gian cá nhân: luôn gán doctor_id của chủ không gian để Postgres không rơi về default 'doc_dongnh'
      if (!item.doctor_id && doctor?.id) {
        item.doctor_id = doctor.id;
      }
      if (!item.doctor_name && doctor?.full_name) {
        item.doctor_name = doctor.full_name;
      }
      return;
    }
    // Chế độ Toàn Khoa: cố gắng khớp tên bác sĩ trong file với danh bạ khoa để gán đúng doctor_id
    if (!item.doctor_id) {
      const knownDocs = window.authController?.getKnownDoctors?.() || [];
      const matchedDoc = (item.doctor_name && window.supabaseService?.matchesDoctorWorkspace)
        ? knownDocs.find(d => window.supabaseService.matchesDoctorWorkspace({ doctor_name: item.doctor_name }, d))
        : null;
      item.doctor_id = matchedDoc?.id || doctor?.id || 'doc_dongnh';
    }
  }

  async executeSmartAppend(imported, options = {}) {
    const pCtrl = window.patientController;
    if (!pCtrl) {
      this.isImportingExcel = false;
      return;
    }

    const { doctor, isAll } = pCtrl.getEffectiveDoctor();
    const prevSnapshot = pCtrl._cloneForUndo ? pCtrl._cloneForUndo(pCtrl.patientList || []) : null;
    const curList = [...(pCtrl.patientList || [])];
    let newAddedCount = 0;
    let mergedCount = 0;

    for (const item of imported) {
      this._assignImportedPatientDoctor(item, doctor, isAll);
      const existing = this.findMatchingPatient(item, curList);
      if (existing) {
        // Hợp nhất thông tin nếu ca hiện tại bị thiếu
        let updated = false;
        if (!existing.chan_doan && item.chan_doan) { existing.chan_doan = item.chan_doan; updated = true; }
        if (!existing.nam_sinh_tuoi && item.nam_sinh_tuoi) { existing.nam_sinh_tuoi = item.nam_sinh_tuoi; updated = true; }
        if ((!existing.phong_giuong || existing.phong_giuong === 'D1.01-1') && item.phong_giuong && item.phong_giuong !== 'D1.01-1') {
          existing.phong_giuong = item.phong_giuong;
          updated = true;
        }
        if (!existing.trieu_chung && item.trieu_chung) { existing.trieu_chung = item.trieu_chung; updated = true; }
        if (!existing.kham_lam_sang && item.kham_lam_sang) { existing.kham_lam_sang = item.kham_lam_sang; updated = true; }
        if (!existing.cls_hien_co && item.cls_hien_co) { existing.cls_hien_co = item.cls_hien_co; updated = true; }
        if (!existing.cls_can_lam && item.cls_can_lam) { existing.cls_can_lam = item.cls_can_lam; updated = true; }
        if (!existing.cls && item.cls) {
          existing.cls = item.cls;
          existing.cls_hien_co = item.cls_hien_co || existing.cls_hien_co;
          existing.cls_can_lam = item.cls_can_lam || existing.cls_can_lam;
          updated = true;
        }
        if (!existing.y_lenh && item.y_lenh) { existing.y_lenh = item.y_lenh; updated = true; }
        if (!existing.them_thuoc && item.them_thuoc) { existing.them_thuoc = item.them_thuoc; updated = true; }
        if ((!existing.handover_status || existing.handover_status === (CONFIG?.HANDOVER_STATUS?.NONE || 'none')) && item.handover_status && item.handover_status !== (CONFIG?.HANDOVER_STATUS?.NONE || 'none')) {
          existing.handover_status = item.handover_status;
          updated = true;
        }
        if (!existing.handover_issues && item.handover_issues) { existing.handover_issues = item.handover_issues; updated = true; }
        if (!existing.handover_actions && item.handover_actions) { existing.handover_actions = item.handover_actions; updated = true; }
        if (!existing.doctor_name && item.doctor_name) { existing.doctor_name = item.doctor_name; updated = true; }

        if (updated) {
          pCtrl.normalizePatientClsAndOrders(existing);
          existing.updated_at = new Date().toISOString();
        }
        mergedCount++;
      } else {
        // Ca mới hoàn toàn
        curList.push(item);
        newAddedCount++;
      }
    }

    pCtrl.patientList = curList;
    pCtrl.sortPatientsByRoomAndBed(false, false);
    pCtrl.saveLocalCache();
    pCtrl.render();

    if (window.updateSaveStatus) {
      window.updateSaveStatus('⏳ Đang đồng bộ danh sách lên Cloud...');
    }

    try {
      const targetDate = pCtrl.currentDate || null;
      const syncRes = await window.supabaseService.syncBatchPatients(pCtrl.patientList, targetDate, { isFullReplace: false, doctor, isAll, preferLocal: true });
      const toastMsg = newAddedCount > 0
        ? `✓ Đã thêm ${newAddedCount} người bệnh mới` + (mergedCount > 0 ? ` (hợp nhất ${mergedCount} ca đã có, không trùng lặp)` : '') + '!'
        : `✓ Đã rà soát & cập nhật ${mergedCount} người bệnh đã có (không có ca mới phát sinh)!`;

      if (syncRes && syncRes.offlineSaved) {
        window.showToast(toastMsg + ' (Lưu an toàn offline)');
      } else if (syncRes && syncRes.error) {
        window.showToast(`⚠️ ${toastMsg} (Lỗi Cloud: ${syncRes.error.message || 'Lỗi mạng'})`);
      } else {
        window.showToast(toastMsg + ' Đã đồng bộ Cloud.');
      }
      if (prevSnapshot && (newAddedCount > 0 || mergedCount > 0) && pCtrl.pushUndoSnapshot) {
        pCtrl.pushUndoSnapshot({
          type: 'replace_list',
          label: `Nạp nối tiếp ${options.sourceName || 'Excel'} (+${newAddedCount} mới)`,
          prevList: prevSnapshot,
          date: pCtrl.currentDate
        }, { showToast: true, duration: 10000 });
      }
    } catch (syncErr) {
      window.showToast(`✓ Đã cập nhật danh sách vào bộ nhớ thiết bị!`);
    } finally {
      this.isImportingExcel = false;
      this.pendingImportData = null;
    }
  }

  async executeImport(imported, { isReplace = true, sourceName = 'file Excel' } = {}) {
    const pCtrl = window.patientController;
    if (!pCtrl) {
      this.isImportingExcel = false;
      return;
    }

    const { doctor, isAll } = pCtrl.getEffectiveDoctor();
    const prevSnapshot = pCtrl._cloneForUndo ? pCtrl._cloneForUndo(pCtrl.patientList || []) : null;
    const prevCount = Array.isArray(prevSnapshot) ? prevSnapshot.length : 0;
    const usedImportedUids = new Set();
    imported.forEach(item => {
      this._assignImportedPatientDoctor(item, doctor, isAll);
      // Bảo toàn patient_uid nếu ca nạp lại khớp với bệnh nhân đang có trong ngày -> giữ định danh xuyên ngày
      if (Array.isArray(prevSnapshot) && prevSnapshot.length > 0) {
        const matchedPrev = this.findMatchingPatient(item, prevSnapshot);
        const prevUid = matchedPrev ? (matchedPrev.patient_uid || matchedPrev.id) : null;
        if (prevUid && !usedImportedUids.has(String(prevUid).toLowerCase())) {
          item.patient_uid = prevUid;
          usedImportedUids.add(String(prevUid).toLowerCase());
        }
      }
    });

    pCtrl.patientList = imported;
    pCtrl.sortPatientsByRoomAndBed(false, false);
    pCtrl.saveLocalCache();
    pCtrl.render();

    if (window.updateSaveStatus) {
      window.updateSaveStatus('⏳ Đang đồng bộ danh sách lên Cloud...');
    }

    try {
      const targetDate = pCtrl.currentDate || null;
      const syncRes = await window.supabaseService.syncBatchPatients(pCtrl.patientList, targetDate, { isFullReplace: true, doctor, isAll });
      if (syncRes && syncRes.offlineSaved) {
        window.showToast(`✓ Đã nạp thành công ${imported.length} người bệnh từ ${sourceName}! (Lưu an toàn offline)`);
      } else if (syncRes && syncRes.error) {
        window.showToast(`⚠️ Đã nạp ${imported.length} người bệnh (Lỗi Cloud: ${syncRes.error.message || 'Lỗi mạng'})`);
      } else {
        window.showToast(`✓ Đã nạp thành công ${imported.length} người bệnh từ ${sourceName} và đồng bộ lên Cloud!`);
      }
      if (prevSnapshot && prevCount > 0 && pCtrl.pushUndoSnapshot) {
        pCtrl.pushUndoSnapshot({
          type: 'replace_list',
          label: `Ghi đè danh sách từ ${sourceName} (${prevCount} → ${imported.length} NB)`,
          prevList: prevSnapshot,
          date: pCtrl.currentDate
        }, { showToast: true, duration: 12000 });
      }
    } catch (syncErr) {
      window.showToast(`✓ Đã nạp thành công ${imported.length} người bệnh vào bộ nhớ thiết bị!`);
    } finally {
      this.isImportingExcel = false;
      this.pendingImportData = null;
    }

    // Kiểm tra thông báo nếu file gốc bản thân nó đã chứa các hàng trùng lặp nội bộ
    setTimeout(() => {
      const dupGroups = pCtrl?.findDuplicatePatientGroups?.() || [];
      if (dupGroups.length > 0) {
        const totalDup = dupGroups.reduce((acc, g) => acc + g.patients.length, 0);
        if (confirm(`⚠️ Phát hiện ${dupGroups.length} nhóm người bệnh (${totalDup} ca) trùng Họ tên & Năm sinh ngay trong file Excel gốc.\n\nBạn có muốn mở bảng "Lọc trùng bệnh nhân" để kiểm tra và xử lý ngay không?`)) {
          pCtrl?.openDuplicateModal?.();
        }
      }
    }, 600);
  }

  closeImportModal() {
    const modal = document.getElementById('excelImportModal');
    if (modal) modal.classList.remove('active');
    this.isImportingExcel = false;
    this.pendingImportData = null;
  }

  openAbbreviationModal() {
    const modal = document.getElementById('abbreviationModal');
    if (!modal) return;
    this.currentAbbrCategory = 'all';
    this.currentAbbrQuery = '';

    // Đóng form thêm nếu đang mở
    this.closeAbbrCustomForm();

    const searchInput = document.getElementById('abbrSearchInput');
    if (searchInput && !searchInput.dataset.bound) {
      searchInput.dataset.bound = 'true';
      searchInput.addEventListener('input', (e) => {
        this.currentAbbrQuery = e.target.value.toLowerCase().trim();
        this.renderAbbreviationList();
      });
    }

    const tabGroup = document.getElementById('abbrCategoryTabs');
    if (tabGroup && !tabGroup.dataset.bound) {
      tabGroup.dataset.bound = 'true';
      tabGroup.querySelectorAll('.btn-filter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          tabGroup.querySelectorAll('.btn-filter-pill').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          this.currentAbbrCategory = btn.dataset.cat;
          this.renderAbbreviationList();
        });
      });
    }

    if (searchInput) searchInput.value = '';
    tabGroup?.querySelectorAll('.btn-filter-pill').forEach(b => {
      if (b.dataset.cat === 'all') b.classList.add('active');
      else b.classList.remove('active');
    });

    this.updateCustomAbbrCount();
    this.renderAbbreviationList();
    modal.classList.add('active');
  }

  closeAbbreviationModal() {
    const modal = document.getElementById('abbreviationModal');
    if (modal) modal.classList.remove('active');
    this.closeAbbrCustomForm();
  }

  updateCustomAbbrCount() {
    const customList = CONFIG.CUSTOM_ABBREVIATIONS || [];
    const countEl = document.getElementById('abbrCustomCount');
    if (countEl) countEl.innerText = customList.length;

    const resetBtn = document.getElementById('btnResetCustomAbbr');
    if (resetBtn) {
      resetBtn.style.display = customList.length > 0 ? 'inline-block' : 'none';
    }
  }

  toggleAbbrCustomForm(editItem = null) {
    const card = document.getElementById('abbrCustomFormCard');
    if (!card) return;

    if (editItem) {
      // Chế độ chỉnh sửa
      document.getElementById('abbrFormTitle').innerText = '✏️ Chỉnh Sửa Từ Viết Tắt Cá Nhân';
      document.getElementById('customAbbrEditId').value = editItem.id;
      document.getElementById('customAbbrInput').value = editItem.abbr || '';
      document.getElementById('customAbbrFullInput').value = editItem.full || '';
      document.getElementById('customAbbrDescInput').value = editItem.desc || '';
      document.getElementById('customAbbrCategorySelect').value = editItem.category || 'Chẩn đoán thường gặp';
      card.style.display = 'block';
      document.getElementById('customAbbrInput').focus();
    } else {
      if (card.style.display === 'block' && !document.getElementById('customAbbrEditId').value) {
        card.style.display = 'none';
      } else {
        // Mở form thêm mới
        document.getElementById('abbrFormTitle').innerText = '➕ Thêm Từ Viết Tắt Cá Nhân Mới';
        document.getElementById('customAbbrEditId').value = '';
        document.getElementById('customAbbrInput').value = '';
        document.getElementById('customAbbrFullInput').value = '';
        document.getElementById('customAbbrDescInput').value = '';
        document.getElementById('customAbbrCategorySelect').value = 'Chẩn đoán thường gặp';
        card.style.display = 'block';
        document.getElementById('customAbbrInput').focus();
      }
    }
  }

  closeAbbrCustomForm() {
    const card = document.getElementById('abbrCustomFormCard');
    if (card) {
      card.style.display = 'none';
      document.getElementById('customAbbrEditId').value = '';
    }
  }

  saveCustomAbbr() {
    const editId = document.getElementById('customAbbrEditId').value.trim();
    const abbr = document.getElementById('customAbbrInput').value.trim().toLowerCase();
    const full = document.getElementById('customAbbrFullInput').value.trim();
    const desc = document.getElementById('customAbbrDescInput').value.trim();
    const category = document.getElementById('customAbbrCategorySelect').value;

    if (!abbr) {
      alert('Vui lòng nhập từ viết tắt (Ví dụ: ksc, bno...)');
      document.getElementById('customAbbrInput').focus();
      return;
    }

    if (!full) {
      alert('Vui lòng nhập thuật ngữ/cụm từ đầy đủ khi mở rộng!');
      document.getElementById('customAbbrFullInput').focus();
      return;
    }

    let list = [...(CONFIG.CUSTOM_ABBREVIATIONS || [])];

    if (editId) {
      const dupOther = list.find(x => x.id !== editId && x.abbr.toLowerCase() === abbr);
      if (dupOther) {
        alert(`Từ viết tắt "${abbr}" đã tồn tại trong danh sách cá nhân!`);
        return;
      }
      const idx = list.findIndex(x => x.id === editId);
      if (idx !== -1) {
        list[idx] = { ...list[idx], abbr, full, desc, category, updated_at: new Date().toISOString() };
      }
    } else {
      // Kiểm tra trùng lặp
      const existing = list.find(x => x.abbr.toLowerCase() === abbr);
      if (existing) {
        if (!confirm(`Từ viết tắt "${abbr}" đã tồn tại. Bạn có muốn ghi đè nội dung mới không?`)) {
          return;
        }
        existing.full = full;
        existing.desc = desc;
        existing.category = category;
        existing.updated_at = new Date().toISOString();
      } else {
        const newId = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : 'abbr_' + Date.now();
        list.unshift({
          id: newId,
          abbr,
          full,
          desc,
          category,
          created_at: new Date().toISOString()
        });
      }
    }

    CONFIG.saveCustomAbbreviations(list);
    this.closeAbbrCustomForm();
    this.updateCustomAbbrCount();
    this.renderAbbreviationList();

    if (window.showToast) {
      window.showToast(`✓ Đã lưu từ viết tắt cá nhân: "${abbr}" ➔ "${full}"`);
    }
  }

  editCustomAbbr(id) {
    const list = CONFIG.CUSTOM_ABBREVIATIONS || [];
    const item = list.find(x => x.id === id);
    if (!item) return;
    this.toggleAbbrCustomForm(item);
  }

  deleteCustomAbbr(id) {
    const list = CONFIG.CUSTOM_ABBREVIATIONS || [];
    const item = list.find(x => x.id === id);
    if (!item) return;

    if (confirm(`Xác nhận xóa từ viết tắt cá nhân "${item.abbr}" (${item.full})?`)) {
      const updatedList = list.filter(x => x.id !== id);
      CONFIG.saveCustomAbbreviations(updatedList);
      this.updateCustomAbbrCount();
      this.renderAbbreviationList();

      if (window.showToast) {
        window.showToast(`✓ Đã xóa từ viết tắt "${item.abbr}"`);
      }
    }
  }

  resetCustomAbbrToDefault() {
    if (confirm('Xác nhận xóa TOÀN BỘ từ viết tắt cá nhân đã lưu trên máy này?')) {
      CONFIG.saveCustomAbbreviations([]);
      this.updateCustomAbbrCount();
      this.renderAbbreviationList();
      if (window.showToast) {
        window.showToast('✓ Đã khôi phục từ điển viết tắt về mặc định!');
      }
    }
  }

  escape(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  renderAbbreviationList() {
    const tbody = document.getElementById('abbrTableBody');
    if (!tbody || !CONFIG.ABBREVIATIONS_CATEGORIES) return;

    const cat = this.currentAbbrCategory || 'all';
    const q = this.currentAbbrQuery || '';

    let items = [];

    // 1. Thêm các từ viết tắt cá nhân
    const customList = CONFIG.CUSTOM_ABBREVIATIONS || [];
    customList.forEach(item => {
      items.push({
        id: item.id,
        abbr: item.abbr,
        full: item.full,
        desc: item.desc,
        category: item.category || 'Cá nhân',
        isCustom: true
      });
    });

    // 2. Thêm các từ viết tắt chuẩn hệ thống
    for (const [categoryName, list] of Object.entries(CONFIG.ABBREVIATIONS_CATEGORIES)) {
      list.forEach(item => {
        // Nếu đã bị cá nhân ghi đè cùng abbr thì không hiển thị dòng hệ thống nữa
        const isOverridden = customList.some(c => c.abbr.toLowerCase() === item.abbr.toLowerCase());
        if (!isOverridden) {
          items.push({
            abbr: item.abbr,
            full: item.full,
            desc: item.desc,
            category: categoryName,
            isCustom: false
          });
        }
      });
    }

    // Lọc theo Chuyên mục
    if (cat === 'custom') {
      items = items.filter(x => x.isCustom);
    } else if (cat !== 'all') {
      items = items.filter(x => x.category === cat);
    }

    // Lọc theo Từ khóa tìm kiếm
    if (q) {
      items = items.filter(item => 
        item.abbr.toLowerCase().includes(q) ||
        item.full.toLowerCase().includes(q) ||
        (item.desc && item.desc.toLowerCase().includes(q))
      );
    }

    if (items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--text-muted); padding: 24px 10px;">Không tìm thấy từ viết tắt nào phù hợp với bộ lọc hiện tại.</td></tr>`;
      return;
    }

    tbody.innerHTML = items.map(item => `
      <tr>
        <td>
          <span class="abbr-code-badge">${this.escape(item.abbr)}</span>
        </td>
        <td>
          <span class="abbr-full-text">${this.escape(item.full)}</span>
        </td>
        <td>
          <span class="abbr-desc-text">${this.escape(item.desc || '')}</span>
        </td>
        <td style="text-align: center;">
          ${item.isCustom ? `
            <div class="abbr-action-btns">
              <span class="badge-source-tag badge-source-custom" title="Từ điển do bạn tự thêm">Cá nhân</span>
              <button type="button" class="btn-abbr-sm" onclick="window.medWardApp.editCustomAbbr('${item.id}')" title="Sửa từ này">✏️</button>
              <button type="button" class="btn-abbr-sm btn-abbr-del" onclick="window.medWardApp.deleteCustomAbbr('${item.id}')" title="Xóa từ này">🗑️</button>
            </div>
          ` : `
            <span class="badge-source-tag badge-source-system" title="Từ điển y khoa chuẩn">Hệ thống</span>
          `}
        </td>
      </tr>
    `).join('');
  }

  setupPWA() {
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./service-worker.js')
          .then(reg => {
            reg.update();
            console.log('✓ PWA Service Worker Registered', reg);
          })
          .catch(err => console.log('Service Worker failed:', err));
      });
    }
  }
}

// Web Audio API soft clinical chime for realtime notifications
function playRealtimeChime(type = 'normal') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (type === 'critical') {
      // Soft emergency alert: two gentle pulses
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.12);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.start(now);
      osc.stop(now + 0.38);
    } else {
      // Gentle clinical chime (warm ding)
      osc.frequency.setValueAtTime(659.25, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.start(now);
      osc.stop(now + 0.32);
    }
  } catch (e) {
    // Audio can fail if blocked before first user gesture; ignore silently
  }
}
window.playRealtimeChime = playRealtimeChime;

// Global Toast Notification System (Multi-card stacking & Realtime alert support)
window.showToast = function(input) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  // Parse options
  let opts = {};
  if (typeof input === 'string') {
    const isCritical = input.includes('🚨') || input.includes('NẶNG') || input.includes('Báo động');
    const isHandover = input.includes('BÀN GIAO') || input.includes('🔄');
    const isOrder = input.includes('Y lệnh') || input.includes('💊');
    const isLab = input.includes('CLS') || input.includes('⚡');
    opts = {
      message: input,
      title: isCritical ? 'BÁO ĐỘNG ĐỎ LÂM SÀNG' : (isHandover ? 'ĐỒNG BỘ BÀN GIAO' : 'MEDWARD PRO'),
      type: isCritical ? 'critical' : (isHandover ? 'handover' : (isOrder ? 'order' : (isLab ? 'lab' : 'normal'))),
      icon: isCritical ? '🚨' : (isHandover ? '🔄' : (isOrder ? '💊' : (isLab ? '⚡' : 'ℹ️'))),
      duration: isCritical ? 6500 : 4500
    };
  } else if (typeof input === 'object' && input !== null) {
    opts = {
      message: input.message || '',
      title: input.title || 'ĐỒNG BỘ REALTIME',
      type: input.type || 'normal',
      icon: input.icon || (input.type === 'critical' ? '🚨' : (input.type === 'handover' ? '🔄' : (input.type === 'order' ? '💊' : (input.type === 'lab' ? '⚡' : 'ℹ️')))),
      patientId: input.patientId || null,
      actionText: input.actionText || (input.patientId ? 'Xem ca này ➔' : null),
      onAction: typeof input.onAction === 'function' ? input.onAction : null,
      duration: input.duration || (input.type === 'critical' ? 7000 : (input.type === 'undo' ? 10000 : 5000))
    };
  }

  // Play audio chime for realtime events
  if (opts.type === 'critical' || opts.type === 'handover' || (opts.title && opts.title.includes('REALTIME'))) {
    playRealtimeChime(opts.type === 'critical' ? 'critical' : 'normal');
  }

  const toast = document.createElement('div');
  toast.className = `toast-item toast-${opts.type || 'normal'}`;

  // Header row
  const headerRow = document.createElement('div');
  headerRow.className = 'toast-header-row';

  const metaTag = document.createElement('span');
  metaTag.className = 'toast-meta-tag';
  metaTag.innerText = opts.title;

  const timeLabel = document.createElement('span');
  timeLabel.className = 'toast-time-label';
  timeLabel.innerText = 'Vừa xong';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'toast-close-btn';
  closeBtn.innerHTML = '✕';
  closeBtn.setAttribute('aria-label', 'Đóng thông báo');
  closeBtn.onclick = (e) => {
    e.stopPropagation();
    dismissToast();
  };

  headerRow.appendChild(metaTag);
  headerRow.appendChild(timeLabel);
  headerRow.appendChild(closeBtn);
  toast.appendChild(headerRow);

  // Content row
  const contentRow = document.createElement('div');
  contentRow.className = 'toast-content-row';

  const iconEl = document.createElement('span');
  iconEl.className = 'toast-icon';
  iconEl.innerText = opts.icon;

  const textEl = document.createElement('div');
  textEl.className = 'toast-text';
  textEl.innerText = opts.message;

  contentRow.appendChild(iconEl);
  contentRow.appendChild(textEl);
  toast.appendChild(contentRow);

  // Optional Action button (e.g. "Xem ca này" hoặc "↩ Hoàn tác (Ctrl+Z)")
  if (opts.actionText && (opts.onAction || opts.patientId)) {
    const actionBtn = document.createElement('button');
    actionBtn.className = opts.type === 'undo' ? 'toast-action-btn toast-undo-btn' : 'toast-action-btn';
    actionBtn.innerText = opts.actionText;
    actionBtn.onclick = () => {
      if (typeof opts.onAction === 'function') {
        opts.onAction();
      } else if (opts.patientId && window.patientController && typeof window.patientController.flashPatientRow === 'function') {
        window.patientController.flashPatientRow(opts.patientId);
      }
      dismissToast();
    };
    toast.appendChild(actionBtn);
  }

  // Progress countdown bar
  const progressBar = document.createElement('div');
  progressBar.className = 'toast-progress-bar';
  progressBar.style.transition = `transform ${opts.duration}ms linear`;
  progressBar.style.transform = 'scaleX(1)';
  toast.appendChild(progressBar);

  // Trigger shrinking transition after mount
  requestAnimationFrame(() => {
    progressBar.style.transform = 'scaleX(0)';
  });

  // Keep at most 4 toasts visible at a time
  while (container.children.length >= 4) {
    container.removeChild(container.firstChild);
  }

  container.appendChild(toast);

  let timer = null;
  function dismissToast() {
    if (timer) clearTimeout(timer);
    toast.classList.add('toast-leaving');
    setTimeout(() => {
      if (toast.parentNode === container) {
        container.removeChild(toast);
      }
    }, 220);
  }

  timer = setTimeout(dismissToast, opts.duration);
};

window.updateSaveStatus = function(msg, type = 'saved') {
  const statusEl = document.getElementById('saveStatus');
  if (!statusEl) return;
  if (window._saveStatusTimer) {
    clearTimeout(window._saveStatusTimer);
    window._saveStatusTimer = null;
  }
  statusEl.innerText = msg;
  statusEl.className = 'status-tag highlight';
  if (type === 'saving') {
    statusEl.style.color = '#b45309';
    return;
  }
  statusEl.style.color = '';
  window._saveStatusTimer = setTimeout(() => {
    window._saveStatusTimer = null;
    statusEl.className = 'status-tag';
    statusEl.style.color = '';
    if (window.authController?.updateCloudStatusUI && window.supabaseService?.getConnectionStatus) {
      window.authController.updateCloudStatusUI(window.supabaseService.getConnectionStatus());
    } else {
      const isCloud = window.supabaseService?.isCloudEnabled;
      statusEl.innerText = isCloud ? '🟢 Cloud Realtime kết nối tốt (Đã đồng bộ)' : '🟢 Lưu trữ bộ nhớ thiết bị (Tự động lưu)';
    }
  }, 3500);
};

window.handleExcelFileUpload = function(e) {
  if (window.medWardApp && typeof window.medWardApp.handleExcelFileUpload === 'function') {
    return window.medWardApp.handleExcelFileUpload(e);
  }
};

// Initialize App
window.addEventListener('DOMContentLoaded', () => {
  window.medWardApp = new MedWardApp();
});
