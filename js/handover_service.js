// ==============================================================================
// CLINICAL SHIFT HANDOVER SERVICE & REPORT GENERATOR
// ==============================================================================

class HandoverController {
  constructor() {
    this.currentPatientId = null;
    this.init();
  }

  init() {
    this.bindEvents();
  }

  bindEvents() {
    // Nút copy Zalo/Viber

    // Nút copy Zalo/Viber
    const btnCopyZalo = document.getElementById('btnCopyHandoverZalo');
    if (btnCopyZalo) {
      btnCopyZalo.addEventListener('click', () => this.copyHandoverToClipboard());
    }

    // Nút in biên bản trực
    const btnPrintHandover = document.getElementById('btnPrintHandoverReport');
    if (btnPrintHandover) {
      btnPrintHandover.addEventListener('click', () => this.printHandoverReport());
    }
  }

  insertTag(textareaId, tagText) {
    const el = document.getElementById(textareaId);
    if (!el) return;
    if (el.value.trim().length > 0) {
      el.value = el.value.trim() + '; ' + tagText;
    } else {
      el.value = tagText;
    }
    el.focus();
  }

  openHandoverModal(patientId) {
    if (!window.authController?.isLoggedIn) {
      window.authController?.showGateOverlay?.();
      return;
    }
    this.currentPatientId = patientId;
    const p = window.patientController.patientList.find(item => item.id === patientId);
    if (!p) return;

    const modal = document.getElementById('handoverModal');
    if (!modal) return;

    // Hiển thị thông tin tóm tắt người bệnh
    const diagHtml = window.patientController?.formatClinicalDisplay
      ? window.patientController.formatClinicalDisplay(p.chan_doan || 'Chưa ghi chẩn đoán')
      : this.escape(p.chan_doan || 'Chưa ghi chẩn đoán');
    document.getElementById('hoPatientHeader').innerHTML = `
      <div class="ho-badge-room">🛏️ ${this.escape(p.phong_giuong || 'Chưa xếp giường')}</div>
      <div class="ho-patient-info">
        <strong>${this.escape(p.ten)}</strong> • ${this.escape(p.nam_sinh_tuoi || '')}
        <div class="ho-diagnosis">${diagHtml}</div>
      </div>
    `;

    // Radio status (xóa trạng thái checked cũ trước khi chọn trạng thái của NB hiện tại)
    const status = p.handover_status || CONFIG.HANDOVER_STATUS.NONE;
    document.querySelectorAll('input[name="hoStatusRadio"]').forEach(r => { r.checked = false; });
    const radio = document.querySelector(`input[name="hoStatusRadio"][value="${status}"]`);
    if (radio) radio.checked = true;
    this.onStatusRadioChange(status);

    const issuesEl = document.getElementById('hoIssues');
    const actionsEl = document.getElementById('hoActions');
    const docFromEl = document.getElementById('hoDoctorFrom');
    if (issuesEl) issuesEl.value = p.handover_issues || '';
    if (actionsEl) actionsEl.value = p.handover_actions || '';

    const currentDoc = window.authController?.getActiveDoctor?.()?.full_name || window.authController?.currentUser?.full_name || 'BS điều trị';
    if (docFromEl) docFromEl.value = p.handover_by || currentDoc;

    modal.classList.add('active');
  }

  // CẬP NHẬT NHÃN ĐỘNG TRONG MODAL BÀN GIAO THEO TRẠNG THÁI ĐƯỢC CHỌN
  onStatusRadioChange(status) {
    const lblIssues = document.getElementById('lblHoIssues');
    const txtIssues = document.getElementById('hoIssues');
    const lblActions = document.getElementById('lblHoActions');
    const txtActions = document.getElementById('hoActions');

    if (status === CONFIG.HANDOVER_STATUS.NOTE) {
      if (lblIssues) lblIssues.innerHTML = '📝 Nội dung ghi chú / Lưu ý:';
      if (txtIssues) txtIssues.placeholder = 'Nhập nội dung lưu ý cho người bệnh này (dị ứng, chế độ ăn, dặn dò đặc biệt...)...';
      if (lblActions) lblActions.innerHTML = '🎯 Dặn dò / Hành động kèm theo (nếu có):';
      if (txtActions) txtActions.placeholder = 'Dặn dò hoặc hành động kèm theo nếu cần...';
    } else if (status === CONFIG.HANDOVER_STATUS.WAITING_CLS) {
      if (lblIssues) lblIssues.innerHTML = '🧪 Cận lâm sàng đang chờ kết quả:';
      if (txtIssues) txtIssues.placeholder = 'Các chỉ định CLS đang chờ kết quả để xử trí...';
      if (lblActions) lblActions.innerHTML = '🎯 Hướng xử trí khi có kết quả:';
      if (txtActions) txtActions.placeholder = 'Kế hoạch điều trị khi có kết quả CLS...';
    } else if (status === CONFIG.HANDOVER_STATUS.PENDING || status === CONFIG.HANDOVER_STATUS.CRITICAL) {
      if (lblIssues) lblIssues.innerHTML = '⚠️ Vấn đề tồn đọng:';
      if (txtIssues) txtIssues.placeholder = 'Ghi nhận vấn đề tồn đọng...';
      if (lblActions) lblActions.innerHTML = '🎯 Y lệnh / Hành động bác sĩ trực cần làm:';
      if (txtActions) txtActions.placeholder = 'Y lệnh / hành động cần xử trí...';
    } else {
      if (lblIssues) lblIssues.innerHTML = '📝 Ghi chú / Vấn đề lưu ý (nếu có):';
      if (txtIssues) txtIssues.placeholder = 'Ghi nhận ghi chú hoặc lưu ý...';
      if (lblActions) lblActions.innerHTML = '🎯 Y lệnh / Hành động bác sĩ trực cần làm:';
      if (txtActions) txtActions.placeholder = 'Y lệnh / hành động cần xử trí...';
    }
  }

  closeHandoverModal() {
    const modal = document.getElementById('handoverModal');
    if (modal) modal.classList.remove('active');
    this.currentPatientId = null;
  }

  async saveHandoverFromModal() {
    return this.saveHandover();
  }

  async saveHandover() {
    if (!this.currentPatientId) return;

    const p = window.patientController.patientList.find(item => item.id === this.currentPatientId);
    const selectedRadio = document.querySelector('input[name="hoStatusRadio"]:checked');
    const status = selectedRadio ? selectedRadio.value : (p?.handover_status || CONFIG.HANDOVER_STATUS.NONE);
    const issues = (document.getElementById('hoIssues')?.value || '').trim();
    const actions = (document.getElementById('hoActions')?.value || '').trim();
    const docFrom = (document.getElementById('hoDoctorFrom')?.value || '').trim();
    const activeDocName = window.authController?.getActiveDoctor?.()?.full_name || window.authController?.currentUser?.full_name || 'Bác sĩ trực';

    const updateFields = {
      handover_status: status,
      handover_issues: issues,
      handover_actions: actions,
      handover_by: docFrom || activeDocName,
      is_discharged: status === CONFIG.HANDOVER_STATUS.DISCHARGED,
      handover_at: (status !== CONFIG.HANDOVER_STATUS.NONE && status !== CONFIG.HANDOVER_STATUS.RESOLVED) ? new Date().toISOString() : null
    };

    if (status === CONFIG.HANDOVER_STATUS.RESOLVED) {
      updateFields.handover_resolved_at = new Date().toISOString();
      updateFields.handover_resolved_by = activeDocName;
    } else {
      updateFields.handover_resolved_at = null;
      updateFields.handover_resolved_by = '';
    }

    await window.patientController.updatePatient(this.currentPatientId, updateFields);

    if (p && status !== CONFIG.HANDOVER_STATUS.NONE && window.supabaseService?.saveHandoverLog) {
      window.supabaseService.saveHandoverLog({
        patient_id: p.id,
        report_date: p.report_date || window.patientController.currentDate || window.patientController.getTodayIso(),
        patient_name: p.ten || '',
        phong_giuong: p.phong_giuong || '',
        status,
        issues,
        actions,
        doctor_from: docFrom || activeDocName,
        resolved_by: updateFields.handover_resolved_by || '',
        resolved_at: updateFields.handover_resolved_at || null
      }).catch(err => console.warn('Không thể ghi nhật ký bàn giao lên Cloud:', err));
    }

    this.closeHandoverModal();

    // Cập nhật lại Dashboard nếu đang mở phía dưới
    const dashModal = document.getElementById('handoverDashboardModal');
    if (dashModal && dashModal.classList.contains('active')) {
      this.renderHandoverDashboard();
    }

    if (window.showToast) {
      window.showToast('✓ Đã cập nhật trạng thái bàn giao ca trực!');
    }
  }

  // BÁC SĨ TRỰC TIẾP NHẬN & ĐÁNH DẤU ĐÃ XỬ TRÍ NHANH
  async markAsResolved(patientId) {
    const p = window.patientController.patientList.find(item => item.id === patientId);
    if (!p) return;

    const currentDoc = window.authController?.getActiveDoctor?.()?.full_name || window.authController?.currentUser?.full_name || 'Bác sĩ trực';
    if (confirm(`Xác nhận ca bệnh "${p.ten}" (${p.phong_giuong}) đã được giải quyết / xử trí xong trong tua trực?`)) {
      const resolvedAt = new Date().toISOString();
      await window.patientController.updatePatient(patientId, {
        handover_status: CONFIG.HANDOVER_STATUS.RESOLVED,
        is_discharged: false,
        handover_resolved_at: resolvedAt,
        handover_resolved_by: currentDoc
      });

      if (window.supabaseService?.saveHandoverLog) {
        window.supabaseService.saveHandoverLog({
          patient_id: p.id,
          report_date: p.report_date || window.patientController.currentDate || window.patientController.getTodayIso(),
          patient_name: p.ten || '',
          phong_giuong: p.phong_giuong || '',
          status: CONFIG.HANDOVER_STATUS.RESOLVED,
          issues: p.handover_issues || '',
          actions: p.handover_actions || '',
          doctor_from: p.handover_by || currentDoc,
          resolved_by: currentDoc,
          resolved_at: resolvedAt
        }).catch(err => console.warn('Không thể ghi nhật ký xử trí xong lên Cloud:', err));
      }

      this.renderHandoverDashboard();
      if (window.showToast) {
        window.showToast(`✓ Đã đánh dấu xử trí xong cho bệnh nhân ${p.ten}`);
      }
    }
  }

  // MỞ DASHBOARD BÀN GIAO TOÀN DIỆN
  openHandoverDashboard() {
    if (!window.authController?.isLoggedIn) {
      window.authController?.showGateOverlay?.();
      return;
    }
    const modal = document.getElementById('handoverDashboardModal');
    if (!modal) return;

    this.renderHandoverDashboard();
    modal.classList.add('active');
  }

  closeHandoverDashboard() {
    const modal = document.getElementById('handoverDashboardModal');
    if (modal) modal.classList.remove('active');
  }

  renderDashboard() {
    return this.renderHandoverDashboard();
  }

  renderHandoverDashboard() {
    const container = document.getElementById('handoverDashboardList');
    if (!container) return;

    const patients = window.patientController.patientList;
    const criticalList = patients.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL);
    const pendingList = patients.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.PENDING);
    const resolvedList = patients.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.RESOLVED);

    // Cập nhật thống kê
    const critStatEl = document.getElementById('statCriticalCount');
    const pendStatEl = document.getElementById('statPendingCount');
    const resStatEl = document.getElementById('statResolvedCount');
    if (critStatEl) critStatEl.innerText = criticalList.length;
    if (pendStatEl) pendStatEl.innerText = pendingList.length;
    if (resStatEl) resStatEl.innerText = resolvedList.length;

    const totalUnresolved = criticalList.length + pendingList.length;
    const emptyNotice = document.getElementById('handoverDashboardEmpty');

    if (totalUnresolved === 0) {
      if (emptyNotice) emptyNotice.style.display = 'block';
      container.innerHTML = '';
      return;
    } else {
      if (emptyNotice) emptyNotice.style.display = 'none';
    }

    const renderList = [...criticalList, ...pendingList];

    container.innerHTML = renderList.map(p => {
      const isCrit = p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL;
      return `
        <div class="ho-summary-card ${isCrit ? 'critical-border' : 'pending-border'}">
          <div class="ho-card-top">
            <div class="ho-card-left">
              <span class="badge-bed">🛏️ ${this.escape(p.phong_giuong || 'Chưa xếp giường')}</span>
              <strong class="ho-card-name">${this.escape(p.ten)}</strong>
              <span class="ho-card-age">${this.escape(p.nam_sinh_tuoi || '')}</span>
            </div>
            <span class="badge-status ${isCrit ? 'badge-critical' : 'badge-pending'}">
              ${isCrit ? '🚨 Báo động đỏ' : '⏳ Cần theo dõi'}
            </span>
          </div>

          <div class="ho-card-diag">
            <strong>Chẩn đoán:</strong> ${window.patientController?.formatClinicalDisplay ? window.patientController.formatClinicalDisplay(p.chan_doan || '—') : this.escape(p.chan_doan || '—')}
          </div>

          <div class="ho-card-issues-box">
            <div class="ho-issue-row">
              <span class="ho-label red">⚠️ Vấn đề tồn đọng:</span>
              <span class="ho-val">${this.escape(p.handover_issues || 'Chưa ghi chú')}</span>
            </div>
            <div class="ho-action-row">
              <span class="ho-label green">🎯 Y lệnh tua trực:</span>
              <span class="ho-val">${this.escape(p.handover_actions || 'Theo dõi sinh hiệu theo quy trình')}</span>
            </div>
          </div>

          <div class="ho-card-bottom">
            <span class="ho-doc-note">BS bàn giao: <strong>${this.escape(p.handover_by || 'BS điều trị')}</strong></span>
            <div class="ho-action-btns">
              <button type="button" class="btn-icon" data-tooltip="Copy qua Zalo ca này" data-pid="${this.escape(p.id)}" onclick="window.handoverController.copySinglePatientZalo(this.dataset.pid)">
                📋
              </button>
              <button type="button" class="btn-icon" data-tooltip="Xác nhận đã xử trí xong" data-pid="${this.escape(p.id)}" onclick="window.handoverController.markAsResolved(this.dataset.pid)">
                ✅
              </button>
              <button type="button" class="btn-icon" data-tooltip="Cập nhật bàn giao" data-pid="${this.escape(p.id)}" onclick="window.handoverController.openHandoverModal(this.dataset.pid)">
                ✏️
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // ==============================================================================
  // ĐỊNH DẠNG TIN NHẮN TÓM TẮT NGẮN GỌN CHO ZALO
  // TIÊU ĐỀ NGẮN GỌN NHẤT CÓ THỂ, TÊN BN, NĂM SINH, PHÒNG, CHẨN ĐOÁN, VẤN ĐỀ
  // ==============================================================================
  extractPatientProblem(p) {
    if (!p) return 'Theo dõi thường quy';
    const plain = (v) => window.patientController?.stripHtmlPreserveNumbers
      ? window.patientController.stripHtmlPreserveNumbers(v || '')
      : String(v || '').replace(/<[^>]+>/g, '').trim();
    let issues = [];
    if (p.handover_issues && p.handover_issues.trim()) {
      issues.push(p.handover_issues.trim());
    }
    if (p.handover_actions && p.handover_actions.trim()) {
      issues.push('Xử trí: ' + p.handover_actions.trim());
    }
    if (issues.length === 0) {
      const clsCl = plain(p.cls_can_lam);
      const themThuoc = plain(p.them_thuoc);
      const yLenh = plain(p.y_lenh);
      if (clsCl) issues.push('CLS: ' + clsCl);
      if (themThuoc) issues.push('Thuốc thêm: ' + themThuoc);
      if (yLenh) issues.push('Y lệnh: ' + yLenh);
    }
    let res = issues.length > 0 ? issues.join('; ') : 'Theo dõi thường quy';
    if (p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL) {
      if (!res.includes('Báo động đỏ') && !res.includes('NẶNG')) {
        res = `[🚨 NẶNG] ${res}`;
      }
    } else if (p.handover_status === CONFIG.HANDOVER_STATUS.NOTE) {
      if (!res.includes('LƯU Ý') && !res.includes('Lưu ý')) {
        res = `[📝 LƯU Ý] ${res}`;
      }
    }
    return res;
  }

  formatPatientZaloText(p, isSingle = true) {
    if (!p) return '';
    const ten = (p.ten || 'BỆNH NHÂN').toUpperCase();
    const ns = p.nam_sinh_tuoi || '—';
    const phong = p.phong_giuong || 'Chưa xếp phòng';
    const cdPlain = window.patientController?.stripHtmlPreserveNumbers
      ? window.patientController.stripHtmlPreserveNumbers(p.chan_doan || '')
      : String(p.chan_doan || '').replace(/<[^>]+>/g, '').trim();
    const cd = cdPlain || 'Chưa ghi';
    const vanDe = this.extractPatientProblem(p);

    if (isSingle) {
      return `📋 BÀN GIAO\n- BN: ${ten}\n- Năm sinh: ${ns}\n- Phòng: ${phong}\n- CĐ: ${cd}\n- Vấn đề: ${vanDe}`;
    } else {
      return `- BN: ${ten}\n- Năm sinh: ${ns}\n- Phòng: ${phong}\n- CĐ: ${cd}\n- Vấn đề: ${vanDe}`;
    }
  }

  // TẠO ĐỊNH DẠNG BÀN GIAO TỔNG HỢP GỬI ZALO (TIÊU ĐỀ SIÊU NGẮN GỌN)
  generateZaloSummaryText() {
    const patients = window.patientController.patientList;
    const criticalList = patients.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.CRITICAL);
    const pendingList = patients.filter(p => p.handover_status === CONFIG.HANDOVER_STATUS.PENDING);
    const allHandovers = [...criticalList, ...pendingList];

    let dateStr = '';
    if (window.patientController?.formatReportDateDisplay) {
      dateStr = window.patientController.formatReportDateDisplay('dm');
    } else {
      const now = new Date();
      dateStr = `${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}`;
    }

    if (allHandovers.length === 0) {
      return `📋 BÀN GIAO (${dateStr})\n- Không có ca bệnh tồn đọng hoặc nguy kịch.`;
    }

    let text = `📋 BÀN GIAO (${dateStr})\n\n`;

    allHandovers.forEach((p, idx) => {
      const patientBody = this.formatPatientZaloText(p, false);
      text += `${idx + 1}. ${patientBody}\n\n`;
    });

    return text.trim();
  }

  // HÀM SAO CHÉP CHUNG AN TOÀN CHO CẢ DESKTOP & MOBILE
  async copyText(text, successMsg = '📋 Đã sao chép nội dung qua Zalo!') {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        textarea.style.top = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      if (window.showToast) {
        window.showToast(successMsg);
      } else if (window.updateSaveStatus) {
        window.updateSaveStatus(successMsg, 'saved');
      } else {
        console.log(successMsg);
      }
    } catch (e) {
      let copied = false;
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch (err) {}
      if (window.showToast) {
        window.showToast(copied ? successMsg : '⚠️ Trình duyệt chặn quyền sao chép tự động, vui lòng copy thủ công.');
      }
    }
  }

  async copyHandoverToClipboard() {
    const text = this.generateZaloSummaryText();
    await this.copyText(text, '📋 Đã sao chép biên bản bàn giao qua Zalo!');
  }

  async copySinglePatientZalo(patientId) {
    const p = window.patientController.patientList.find(item => item.id === patientId);
    if (!p) return;
    const text = this.formatPatientZaloText(p, true);
    await this.copyText(text, `📋 Đã sao chép người bệnh ${p.ten || ''} qua Zalo!`);
  }

  async copyCurrentPatientHandoverZalo() {
    if (!this.currentPatientId) return;
    const p = window.patientController.patientList.find(item => item.id === this.currentPatientId);
    if (!p) return;

    const issues = document.getElementById('hoIssues')?.value.trim();
    const actions = document.getElementById('hoActions')?.value.trim();
    const selectedRadio = document.querySelector('input[name="hoStatusRadio"]:checked');
    const status = selectedRadio ? selectedRadio.value : p.handover_status;

    const tempP = {
      ...p,
      handover_status: status,
      handover_issues: issues !== undefined ? issues : p.handover_issues,
      handover_actions: actions !== undefined ? actions : p.handover_actions
    };

    const text = this.formatPatientZaloText(tempP, true);
    await this.copyText(text, `📋 Đã sao chép bàn giao người bệnh ${p.ten || ''} qua Zalo!`);
  }

  printHandoverReport() {
    // Kích hoạt in chỉ danh sách bàn giao tua trực
    if (window.patientController?.executePrint) {
      window.patientController.executePrint(null, 'printing-handover-only');
    } else {
      document.body.classList.add('printing-handover-only');
      window.print();
      const restore = () => {
        document.body.classList.remove('printing-handover-only');
        window.removeEventListener('afterprint', restore);
      };
      window.addEventListener('afterprint', restore);
      setTimeout(restore, 3500);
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

window.handoverController = new HandoverController();
