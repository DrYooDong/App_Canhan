// ==============================================================================
// CLINICAL TOOLS & SCORES HUB v2.0 - MEDWARD PRO
// Trung Tâm Thang Điểm & Công Cụ Lâm Sàng Bỏ Túi (17 công cụ)
// Tích hợp liên kết NB đi buồng, tự điền thông số & chèn trực tiếp vào hồ sơ
// ==============================================================================

class ClinicalHub {
  constructor() {
    this.modalId = 'clinicalHubModal';
    this.currentCategory = 'all'; // 'all' | 'favorites' | 'scores' | 'calculators' | 'infectious'
    this.searchQuery = '';
    this.activeToolId = 'tool_drip';
    this.linkedPatientId = '';
    this.favorites = this.loadStoredList('medward_hub_favorites', ['tool_drip', 'tool_crcl', 'tool_news2', 'tool_dengue_classify']);
    this.recentTools = this.loadStoredList('medward_hub_recent', []);
    this.lastResults = {};
    this.state = {
      dripMode: 'rate',       // 'rate' | 'time'
      dripFactor: 20,         // 15 | 20 | 60
      crclGender: 'male',
      egfrGender: 'male',
      elecTab: 'na',          // 'na' | 'ca'
      bmiGender: 'male',
      gcsE: 4,
      gcsV: 5,
      gcsIntubated: false,
      gcsM: 6,
      cp: { bili: 1, alb: 1, inr: 1, asc: 1, enc: 1 },
      news2: { rr: 'rr0', spo2Scale: 1, spo2: 's0', o2: 'o0', sbp: 'bp0', hr: 'hr0', avpu: 'a0', temp: 't0' },
      dengueFluidScenario: 'warning', // 'warning' | 'shock' | 'maint'
      hctTab: 'hct', // 'hct' | 'plt'
      clsDictGroup: 'all',
      mcisaacAge: 0, // 1 (3-14t) | 0 (15-44t) | -1 (>=45t)
      psiGender: 'male', // 'male' | 'female'
      akiUrineStage: 0, // 0 | 1 | 2 | 3
      urineKTab: 'k', // 'k' | 'uag'
      urineKContext: 'hypo' // 'hypo' | 'hyper'
    };
    this._prefilledStateKey = '';
  }

  openClsDictionaryModal() {
    this.openModal('tool_cls_dict');
  }

  init() {
    this.bindEvents();
  }

  loadStoredList(key, fallback = []) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [...fallback];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [...fallback];
    } catch {
      return [...fallback];
    }
  }

  saveStoredList(key, list) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {
      // Bỏ qua nếu bộ nhớ đầy hoặc ẩn danh
    }
  }

  // Chuẩn hóa tiếng Việt không dấu để tìm kiếm nhanh
  normalizeText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .trim();
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  stripLeadingEmoji(str) {
    return String(str || '').replace(/^(?:[^\p{L}\p{N}\s]+\s*)+/u, '').trim();
  }

  // ============================================================================
  // MỞ / ĐÓNG MODAL & PHÍM TẮT
  // ============================================================================
  openForCurrentDetailPatient(preselectToolId = null) {
    const detailId = document.getElementById('editPatientId')?.value || window.patientController?.currentEditingPatientId || '';
    this.openModal(preselectToolId, detailId);
  }

  openModal(preselectToolId = null, preselectPatientId = null) {
    const modal = document.getElementById(this.modalId);
    if (!modal) return;

    if (preselectToolId) {
      let resolvedId = preselectToolId;
      if (preselectToolId === 'tool_delta_plt') {
        this.state.hctTab = 'plt';
        resolvedId = 'tool_hct_concentrate';
      } else if (preselectToolId === 'tool_hct_concentrate') {
        this.state.hctTab = 'hct';
      } else if (preselectToolId === 'tool_bmi_bsa') {
        resolvedId = 'tool_bmi_ibw';
      } else if (preselectToolId === 'tool_na_corr') {
        this.state.elecTab = 'na';
        resolvedId = 'tool_electrolytes';
      } else if (preselectToolId === 'tool_ca_corr') {
        this.state.elecTab = 'ca';
        resolvedId = 'tool_electrolytes';
      } else if (preselectToolId === 'tool_uag') {
        this.state.urineKTab = 'uag';
        resolvedId = 'tool_urine_k_uag';
      } else if (preselectToolId === 'tool_urine_k_uag') {
        this.state.urineKTab = 'k';
      }
      this.activeToolId = resolvedId;
      this.recordRecentTool(resolvedId);

      // Đảm bảo công cụ được chỉ định không bị ẩn bởi bộ lọc / từ khóa tìm kiếm cũ
      if (!this.getFilteredTools().some(t => t.id === resolvedId)) {
        this.searchQuery = '';
        this.currentCategory = 'all';
        const searchEl = document.getElementById('hubSearchInput');
        if (searchEl) searchEl.value = '';
        document.querySelectorAll('#clinicalHubModal .hub-filter-chip').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.cat === 'all');
        });
      }
    }
    this._prefilledStateKey = '';

    // Nếu không truyền patientId cụ thể nhưng Modal Chi tiết NB đang mở, tự liên kết NB đó
    if (preselectPatientId !== null) {
      this.linkedPatientId = preselectPatientId;
    } else {
      const detailModal = document.getElementById('patientDetailModal');
      if (detailModal && detailModal.classList.contains('active')) {
        this.linkedPatientId = document.getElementById('editPatientId')?.value || '';
      }
    }

    modal.classList.add('active');
    modal.style.display = 'flex';
    document.body.classList.add('modal-open');

    this.populatePatientSelector();
    this.updateCategoryCounts();
    this.renderRecentTools();
    this.renderToolList();
    this.renderActiveTool();

    // Chỉ auto-focus search trên desktop để tránh bật bàn phím ảo trên điện thoại
    if (window.innerWidth > 768) {
      setTimeout(() => {
        document.getElementById('hubSearchInput')?.focus();
      }, 100);
    }
  }

  closeModal() {
    const modal = document.getElementById(this.modalId);
    if (!modal) return;
    modal.classList.remove('active');
    modal.style.display = 'none';

    // Giữ class modal-open nếu vẫn còn modal khác (VD: patientDetailModal) đang mở bên dưới
    const anyOtherModal = document.querySelector('.modal-overlay.active:not(#clinicalHubModal)');
    if (!anyOtherModal) {
      document.body.classList.remove('modal-open');
    }
  }

  bindEvents() {
    document.addEventListener('keydown', (e) => {
      // Alt + C: Bật / Tắt Clinical Hub
      if (e.altKey && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        const modal = document.getElementById(this.modalId);
        if (modal && modal.classList.contains('active')) {
          this.closeModal();
        } else {
          this.openModal();
        }
        return;
      }

      // Điều hướng nhanh ↑ / ↓ giữa các công cụ khi Hub đang mở
      const modal = document.getElementById(this.modalId);
      if (!modal || !modal.classList.contains('active')) return;

      const activeTag = document.activeElement?.tagName;
      const inNumericOrSelect = activeTag === 'SELECT' || activeTag === 'TEXTAREA' || (activeTag === 'INPUT' && document.activeElement?.id !== 'hubSearchInput');
      if (!inNumericOrSelect && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const filtered = this.getFilteredTools();
        if (filtered.length <= 1) return;
        e.preventDefault();
        const curIdx = filtered.findIndex(t => t.id === this.activeToolId);
        const nextIdx = e.key === 'ArrowDown'
          ? (curIdx + 1) % filtered.length
          : (curIdx - 1 + filtered.length) % filtered.length;
        this.selectTool(filtered[nextIdx].id);
      }
    });
  }

  // ============================================================================
  // LIÊN KẾT NGƯỜI BỆNH (PATIENT CONTEXT) & CHÈN TRỰC TIẾP VÀO HỒ SƠ
  // ============================================================================
  getPatientList() {
    return Array.isArray(window.patientController?.patientList)
      ? window.patientController.patientList
      : [];
  }

  getLinkedPatient() {
    if (!this.linkedPatientId) return null;
    return this.getPatientList().find(p => p.id === this.linkedPatientId) || null;
  }

  extractPatientAge(p) {
    if (!p) return null;
    const raw = String(p.nam_sinh_tuoi || '').trim();
    if (!raw) return null;
    const nowYear = new Date().getFullYear();

    // Dạng "1958 (68t)" hoặc "68 tuổi"
    const ageInParen = raw.match(/\((\d{1,3})\s*(?:t|tuổi|tuoi)?\)/i);
    if (ageInParen) {
      const a = parseInt(ageInParen[1], 10);
      if (a >= 0 && a <= 125) return a;
    }

    // Dạng năm sinh 4 chữ số (1900..nowYear)
    const yearMatch = raw.match(/\b(19\d{2}|20\d{2})\b/);
    if (yearMatch) {
      const y = parseInt(yearMatch[1], 10);
      const a = nowYear - y;
      if (a >= 0 && a <= 125) return a;
    }

    // Dạng số tuổi đơn thuần (VD: "65" hoặc "65t")
    const plainAge = raw.match(/^(\d{1,3})\s*(?:t|tuổi|tuoi)?$/i);
    if (plainAge) {
      const a = parseInt(plainAge[1], 10);
      if (a >= 0 && a <= 125) return a;
    }

    return null;
  }

  extractLatestHct(p) {
    if (!p) return null;
    // Ưu tiên mốc Hct mới nhất trong dengue_trends
    if (Array.isArray(p.dengue_trends) && p.dengue_trends.length > 0) {
      const last = p.dengue_trends[p.dengue_trends.length - 1];
      const v = parseFloat(last?.hct);
      if (!isNaN(v) && v >= 15 && v <= 75) return v;
    }
    // Fallback tìm trong CLS hiện có (VD: "Hct 45.2%" hoặc "HCT: 46")
    const clsText = `${p.cls_hien_co || ''} ${p.cls || ''}`;
    const matches = [...clsText.matchAll(/\bhct\s*[:=]?\s*(\d{2}(?:\.\d+)?)\s*%?/gi)];
    if (matches.length > 0) {
      const v = parseFloat(matches[matches.length - 1][1]);
      if (!isNaN(v) && v >= 15 && v <= 75) return v;
    }
    return null;
  }

  populatePatientSelector() {
    const select = document.getElementById('hubPatientSelect');
    if (!select) return;

    const patients = this.getPatientList().filter(p => !p.is_discharged);
    const prevVal = this.linkedPatientId;

    const optionsHtml = [
      `<option value="">-- Tính độc lập (chưa gắn người bệnh) --</option>`,
      ...patients.map(p => {
        const room = p.phong_giuong ? `[${p.phong_giuong}] ` : '';
        const age = this.extractPatientAge(p);
        const ageStr = age !== null ? ` (${age}t)` : '';
        const name = p.ten || 'Chưa rõ tên';
        const selected = p.id === prevVal ? 'selected' : '';
        return `<option value="${this.escapeHtml(p.id)}" ${selected}>${this.escapeHtml(room + name + ageStr)}</option>`;
      })
    ].join('');

    select.innerHTML = optionsHtml;

    // Nếu NB cũ không còn trong danh sách ngày hiện tại, reset
    if (prevVal && !patients.some(p => p.id === prevVal)) {
      this.linkedPatientId = '';
    }

    this.renderPatientMeta();
  }

  resetPatientScopedStates() {
    this.state.cp = { bili: 1, alb: 1, inr: 1, asc: 1, enc: 1 };
    this.state.news2 = { rr: 'rr0', spo2Scale: 1, spo2: 's0', o2: 'o0', sbp: 'bp0', hr: 'hr0', avpu: 'a0', temp: 't0' };
    this.state.gcsE = 4;
    this.state.gcsV = 5;
    this.state.gcsIntubated = false;
    this.state.gcsM = 6;
    this.state.mcisaacAge = 0;
    this.state.psiGender = 'male';
    this.state.akiUrineStage = 0;
    this.state.urineKContext = 'hypo';
  }

  selectPatient(patientId) {
    this.linkedPatientId = patientId || '';
    this._prefilledStateKey = '';
    this.resetPatientScopedStates();
    const select = document.getElementById('hubPatientSelect');
    if (select && select.value !== this.linkedPatientId) {
      select.value = this.linkedPatientId;
    }
    this.renderPatientMeta();
    this.renderActiveTool();
    this.applyPatientContextToActiveTool(true);
    this.updateInsertButtonState();
  }

  getLinkedPatientContext() {
    const detailModal = document.getElementById('patientDetailModal');
    const isDetailOpen = !!detailModal?.classList?.contains?.('active');
    const detailId = isDetailOpen ? (document.getElementById('editPatientId')?.value || '') : '';

    let p = this.getLinkedPatient();
    // Nếu đang mở Modal Chi tiết đúng NB đang gắn (hoặc NB mới chưa lưu), dùng dữ liệu nháp mới nhất vừa nhập
    if (isDetailOpen && window.patientController?.getModalDraftPatient && detailId === (this.linkedPatientId || '')) {
      window.patientController.syncAllTextareasFromModalRichEditors?.();
      const draft = window.patientController.getModalDraftPatient();
      if (draft && (p || draft.cls_hien_co || draft.kham_lam_sang || draft.nam_sinh_tuoi)) {
        const draftName = document.getElementById('editFullName')?.value?.trim();
        p = { ...(p || {}), ...draft, ten: draftName || p?.ten || 'NB đang nhập' };
      }
    }
    if (!p) return null;
    const age = this.extractPatientAge(p);
    const series = window.CLSParser?.extractClsSeries
      ? window.CLSParser.extractClsSeries(p.cls_hien_co || '', {
          dengueTrends: Array.isArray(p.dengue_trends) ? p.dengue_trends : []
        })
      : (window.patientController?.extractClsSeries?.(p.cls_hien_co || '') || { _recognized: [] });
    const vitals = window.CLSParser?.extractVitals
      ? window.CLSParser.extractVitals(p)
      : (window.patientController?.extractVitalsFromPatient?.(p) || {});
    return { p, age, series, vitals };
  }

  renderPatientMeta() {
    const metaEl = document.getElementById('hubPatientMeta');
    const clearBtn = document.getElementById('hubPatientClearBtn');
    const barEl = document.getElementById('hubPatientBar');
    if (!metaEl) return;

    const ctx = this.getLinkedPatientContext();
    if (!ctx) {
      if (clearBtn) clearBtn.style.display = 'none';
      barEl?.classList.remove('has-patient');
      metaEl.innerHTML = `<span class="hub-patient-hint">Chọn NB để tự động nhận diện CLS (PLT, WBC, Hct, Cre, Bili...) &amp; điền sẵn thang điểm</span>`;
      return;
    }

    const { p, age, series, vitals } = ctx;
    if (clearBtn) clearBtn.style.display = 'inline-flex';
    barEl?.classList.add('has-patient');

    const hct = series.hct?.length ? series.hct[series.hct.length - 1] : this.extractLatestHct(p);
    const plt = series.plt?.length ? series.plt[series.plt.length - 1] : null;
    const wbc = series.wbc?.length ? series.wbc[series.wbc.length - 1] : null;
    const cre = series.cre?.vals?.length ? series.cre.vals[series.cre.vals.length - 1] : null;
    const diag = (p.chan_doan || '').trim();
    const shortDiag = diag.length > 36 ? `${diag.slice(0, 36)}…` : diag;

    const chips = [];
    if (age !== null) chips.push(`<span class="hub-meta-chip">🎂 ${age}t</span>`);
    if (vitals.weight !== undefined) chips.push(`<span class="hub-meta-chip" title="Cân nặng (CN)">⚖️ ${vitals.weight}kg</span>`);
    if (hct !== null) chips.push(`<span class="hub-meta-chip chip-warn" title="Dung tích hồng cầu (HCT)">🩸 Hct ${hct}%</span>`);
    if (plt !== null) chips.push(`<span class="hub-meta-chip ${plt < 100 ? 'chip-warn' : ''}" title="Số lượng tiểu cầu (PLT)">🔬 PLT ${plt}</span>`);
    if (wbc !== null) chips.push(`<span class="hub-meta-chip" title="Số lượng bạch cầu (WBC)">🧬 WBC ${wbc}</span>`);
    if (cre !== null) chips.push(`<span class="hub-meta-chip" title="Creatinin máu">🫘 Cre ${cre}</span>`);
    if (vitals.sbp !== undefined && vitals.dbp !== undefined) {
      chips.push(`<span class="hub-meta-chip" title="Huyết áp (MAP ${vitals.map})">💓 HA ${vitals.sbp}/${vitals.dbp}</span>`);
    }
    if (shortDiag) chips.push(`<span class="hub-meta-chip chip-diag" title="${this.escapeHtml(diag)}">📋 ${this.escapeHtml(shortDiag)}</span>`);

    metaEl.innerHTML = chips.length > 0
      ? chips.join('')
      : `<span class="hub-patient-hint">Đã gắn NB — có thể chèn thẳng kết quả vào hồ sơ</span>`;
  }

  // Tự động điền toàn bộ CLS & sinh hiệu nhận diện được từ NB đang gắn vào công cụ hiện tại
  applyPatientContextToActiveTool(showNotice = false) {
    const ctx = this.getLinkedPatientContext();
    if (!ctx) return;
    const { p, age, series, vitals } = ctx;
    const filled = [];
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el && v !== undefined && v !== null) {
        el.value = v;
        return true;
      }
      return false;
    };

    if (this.activeToolId === 'tool_crcl') {
      if (age !== null && setVal('crclAge', age)) filled.push(`Tuổi ${age}`);
      if (vitals.weight !== undefined && setVal('crclWeight', vitals.weight)) filled.push(`CN ${vitals.weight}kg`);
      if (series.cre?.vals?.length) {
        const cre = series.cre.vals[series.cre.vals.length - 1];
        setVal('crclScrUnit', 'umol');
        if (setVal('crclScr', cre)) filled.push(`Cre ${cre} µmol/L`);
      }
      if (filled.length) this.calcCrCl();
    } else if (this.activeToolId === 'tool_egfr') {
      if (age !== null && setVal('egfrAge', age)) filled.push(`Tuổi ${age}`);
      if (series.cre?.vals?.length) {
        const cre = series.cre.vals[series.cre.vals.length - 1];
        setVal('egfrScrUnit', 'umol');
        if (setVal('egfrScr', cre)) filled.push(`Cre ${cre} µmol/L`);
      }
      if (filled.length) this.calcEgfr();
    } else if (this.activeToolId === 'tool_electrolytes') {
      if (this.state.elecTab === 'na') {
        if (series.na?.length && setVal('elecNa', series.na[series.na.length - 1])) filled.push(`Na ${series.na[series.na.length - 1]}`);
        if (series.glu?.length) {
          setVal('elecGluUnit', 'mmol');
          if (setVal('elecGlu', series.glu[series.glu.length - 1])) filled.push(`Glu ${series.glu[series.glu.length - 1]}`);
        }
      } else {
        if (series.ca?.length) {
          setVal('elecCaUnit', 'mmol');
          if (setVal('elecCa', series.ca[series.ca.length - 1])) filled.push(`Ca ${series.ca[series.ca.length - 1]}`);
        }
        if (series.alb?.length) {
          setVal('elecAlbUnit', 'gl');
          if (setVal('elecAlb', series.alb[series.alb.length - 1])) filled.push(`Alb ${series.alb[series.alb.length - 1]}`);
        }
      }
      if (filled.length) this.calcElectrolytes();
    } else if (this.activeToolId === 'tool_bmi_ibw') {
      if (vitals.weight !== undefined && setVal('bmiWeight', vitals.weight)) filled.push(`CN ${vitals.weight}kg`);
      if (vitals.height !== undefined && setVal('bmiHeight', vitals.height)) filled.push(`CC ${vitals.height}cm`);
      if (filled.length) this.calcBmi();
    } else if (this.activeToolId === 'tool_anion_gap') {
      if (series.na?.length && setVal('agNa', series.na[series.na.length - 1])) filled.push(`Na ${series.na[series.na.length - 1]}`);
      if (series.cl?.length && setVal('agCl', series.cl[series.cl.length - 1])) filled.push(`Cl ${series.cl[series.cl.length - 1]}`);
      if (series.hco3?.length && setVal('agHco3', series.hco3[series.hco3.length - 1])) filled.push(`HCO3 ${series.hco3[series.hco3.length - 1]}`);
      if (series.alb?.length && setVal('agAlb', series.alb[series.alb.length - 1])) filled.push(`Alb ${series.alb[series.alb.length - 1]}`);
      if (series.paco2?.length && setVal('agPaco2', series.paco2[series.paco2.length - 1])) filled.push(`PaCO2 ${series.paco2[series.paco2.length - 1]}`);
      if (filled.length) this.calcAnionGap();
    } else if (this.activeToolId === 'tool_map_pf') {
      if (vitals.sbp !== undefined && setVal('mpSbp', vitals.sbp)) filled.push(`SBP ${vitals.sbp}`);
      if (vitals.dbp !== undefined && setVal('mpDbp', vitals.dbp)) filled.push(`DBP ${vitals.dbp}`);
      if (series.pao2?.length && setVal('mpPao2', series.pao2[series.pao2.length - 1])) filled.push(`PaO2 ${series.pao2[series.pao2.length - 1]}`);
      if (series.fio2?.length && setVal('mpFio2', series.fio2[series.fio2.length - 1])) filled.push(`FiO2 ${series.fio2[series.fio2.length - 1]}%`);
      if (filled.length) this.calcMapPf();
    } else if (this.activeToolId === 'tool_ddis') {
      if (vitals.hr !== undefined && setVal('ddisHrVal', vitals.hr)) filled.push(`Mạch ${vitals.hr}`);
      if (series.wbc?.length && setVal('ddisWbcVal', series.wbc[series.wbc.length - 1])) filled.push(`WBC ${series.wbc[series.wbc.length - 1]}`);
      if (series.hct?.length && setVal('ddisHctVal', series.hct[series.hct.length - 1])) filled.push(`Hct ${series.hct[series.hct.length - 1]}%`);
      if (series.na?.length && setVal('ddisNaVal', series.na[series.na.length - 1])) filled.push(`Na ${series.na[series.na.length - 1]}`);
      if (series.ure?.length && setVal('ddisUreVal', series.ure[series.ure.length - 1])) filled.push(`Ure ${series.ure[series.ure.length - 1]}`);
      this.syncDdisFromInputs();
    } else if (this.activeToolId === 'tool_curb65') {
      const cEl = document.getElementById('curb_c');
      const uEl = document.getElementById('curb_u');
      const rEl = document.getElementById('curb_r');
      const bEl = document.getElementById('curb_b');
      const aEl = document.getElementById('curb_65');
      if (cEl && vitals.alteredMental !== undefined) { cEl.checked = vitals.alteredMental; if (vitals.alteredMental) filled.push('Lú lẫn'); }
      if (uEl && series.ure?.length) {
        const ure = series.ure[series.ure.length - 1];
        uEl.checked = ure > 7;
        if (ure > 7) filled.push(`Ure ${ure}`);
      }
      if (rEl && vitals.rr !== undefined) { rEl.checked = vitals.rr >= 30; if (vitals.rr >= 30) filled.push(`NT ${vitals.rr}`); }
      if (bEl && (vitals.sbp !== undefined || vitals.dbp !== undefined)) {
        const lowBp = (vitals.sbp !== undefined && vitals.sbp < 90) || (vitals.dbp !== undefined && vitals.dbp <= 60);
        bEl.checked = lowBp;
        if (lowBp) filled.push(`HA ${vitals.sbp}/${vitals.dbp}`);
      }
      if (aEl && age !== null) { aEl.checked = age >= 65; if (age >= 65) filled.push(`Tuổi ${age}`); }
      this.calcCurb65();
    } else if (this.activeToolId === 'tool_chadsvasc' && age !== null) {
      const el75 = document.getElementById('chads_a75');
      const el65 = document.getElementById('chads_a65');
      if (el75 && el65) {
        el75.checked = age >= 75;
        el65.checked = age >= 65 && age < 75;
        this.calcChadsVasc();
        if (age >= 65) filled.push(`Tuổi ${age}`);
      }
    } else if (this.activeToolId === 'tool_hct_concentrate') {
      if (series.hct?.length) {
        const latestHct = series.hct[series.hct.length - 1];
        const prevHct = series.hct.length >= 2 ? series.hct[series.hct.length - 2] : null;
        // Nếu Hct đang tụt (nghi xuất huyết), lấy mốc đỉnh để phản ánh đúng mức giảm âm thay vì Math.min (= +0%)
        const baseHct = series.hct.length >= 2
          ? (latestHct < prevHct ? Math.max(...series.hct) : Math.min(...series.hct))
          : null;
        if (setVal('hctCurrent', latestHct)) filled.push(`Hct ${latestHct}%`);
        if (baseHct !== null && setVal('hctBaseline', baseHct)) filled.push(`Hct nền ${baseHct}%`);
      }
      if (series.plt?.length) {
        const latestPlt = series.plt[series.plt.length - 1];
        const prevPlt = series.plt.length >= 2 ? series.plt[series.plt.length - 2] : null;
        const peakPlt = series.plt.length >= 2 ? Math.max(...series.plt) : null;
        if (setVal('pltCurrent', latestPlt)) filled.push(`PLT ${latestPlt}`);
        if (peakPlt !== null) {
          const refPlt = latestPlt <= prevPlt ? peakPlt : Math.min(...series.plt);
          if (setVal('pltBaseline', refPlt)) filled.push(`PLT mốc ${refPlt}`);
        } else {
          // Chỉ có 1 mốc PLT: không giữ số nền giả 140
          const pltBaseEl = document.getElementById('pltBaseline');
          if (pltBaseEl) pltBaseEl.value = '';
        }
      }
      this.calcHct();
    } else if (this.activeToolId === 'tool_dengue_fluid') {
      if (vitals.weight !== undefined && setVal('dfWeight', vitals.weight)) filled.push(`CN ${vitals.weight}kg`);
      this.calcDengueFluid();
    } else if (this.activeToolId === 'tool_sodium_correct') {
      if (vitals.weight !== undefined && setVal('naCorrWeight', vitals.weight)) filled.push(`CN ${vitals.weight}kg`);
      if (series.na?.length && setVal('naCorrCurrent', series.na[series.na.length - 1])) filled.push(`Na ${series.na[series.na.length - 1]}`);
      if (series.glu?.length && setVal('naCorrGlu', series.glu[series.glu.length - 1])) filled.push(`Glu ${series.glu[series.glu.length - 1]}`);
      if (series.ure?.length && setVal('naCorrUre', series.ure[series.ure.length - 1])) filled.push(`Ure ${series.ure[series.ure.length - 1]}`);
      this.calcSodiumCorrect();
    } else if (this.activeToolId === 'tool_liver_score') {
      if (age !== null && setVal('liverAge', age)) filled.push(`Tuổi ${age}`);
      if (series.bili?.vals?.length && setVal('liverBili', series.bili.vals[series.bili.vals.length - 1])) filled.push(`Bili ${series.bili.vals[series.bili.vals.length - 1]}`);
      if (series.inr?.length && setVal('liverInr', series.inr[series.inr.length - 1])) filled.push(`INR ${series.inr[series.inr.length - 1]}`);
      if (series.cre?.vals?.length && setVal('liverCre', series.cre.vals[series.cre.vals.length - 1])) filled.push(`Cre ${series.cre.vals[series.cre.vals.length - 1]}`);
      if (series.na?.length && setVal('liverNa', series.na[series.na.length - 1])) filled.push(`Na ${series.na[series.na.length - 1]}`);
      if (series.ast?.length && setVal('liverAst', series.ast[series.ast.length - 1])) filled.push(`AST ${series.ast[series.ast.length - 1]}`);
      if (series.alt?.length && setVal('liverAlt', series.alt[series.alt.length - 1])) filled.push(`ALT ${series.alt[series.alt.length - 1]}`);
      if (series.plt?.length && setVal('liverPlt', series.plt[series.plt.length - 1])) filled.push(`PLT ${series.plt[series.plt.length - 1]}`);
      this.calcLiverScore();
    } else if (this.activeToolId === 'tool_gbs') {
      if (series.ure?.length && setVal('gbsUre', series.ure[series.ure.length - 1])) filled.push(`Ure ${series.ure[series.ure.length - 1]}`);
      if (series.hb?.length && setVal('gbsHb', series.hb[series.hb.length - 1])) filled.push(`Hb ${series.hb[series.hb.length - 1]}`);
      if (vitals.sbp !== undefined && setVal('gbsSbp', vitals.sbp)) filled.push(`HATT ${vitals.sbp}`);
      if (vitals.hr !== undefined && setVal('gbsHr', vitals.hr)) filled.push(`Mạch ${vitals.hr}`);
      this.calcGbs();
    } else if (this.activeToolId === 'tool_qsofa') {
      const count = this.prefillQsofaFromPatient();
      this.calcQsofa();
      if (count > 0) filled.push(`qSOFA (${count} chỉ số)`);
    } else if (this.activeToolId === 'tool_sofa') {
      const count = this.prefillSofaFromPatient();
      this.calcSofa();
      if (count > 0) filled.push(`SOFA (${count} cơ quan)`);
    } else if (this.activeToolId === 'tool_sirs') {
      const count = this.prefillSirsFromPatient();
      this.calcSirs();
      if (count > 0) filled.push(`SIRS (${count} tiêu chí)`);
    } else if (this.activeToolId === 'tool_centor') {
      const feverEl = document.getElementById('centor_fever');
      if (feverEl && vitals.temp !== undefined) {
        feverEl.checked = vitals.temp >= 38;
        if (vitals.temp >= 38) filled.push(`Sốt ${vitals.temp}°C`);
      }
      this.calcCentor();
    } else if (this.activeToolId === 'tool_mcisaac') {
      const feverEl = document.getElementById('mcisaac_fever');
      if (feverEl && vitals.temp !== undefined) {
        feverEl.checked = vitals.temp >= 38;
        if (vitals.temp >= 38) filled.push(`Sốt ${vitals.temp}°C`);
      }
      if (age !== null) {
        const agePts = age <= 14 ? 1 : (age >= 45 ? -1 : 0);
        this.state.mcisaacAge = agePts;
        this.updateMcIsaacAgeButtons();
        filled.push(`Tuổi ${age}`);
      }
      this.calcMcIsaac();
    } else if (this.activeToolId === 'tool_psi_port') {
      if (age !== null && setVal('psiAge', age)) filled.push(`Tuổi ${age}`);
      const setChk = (id, cond, label) => {
        const el = document.getElementById(id);
        if (el) {
          el.checked = !!cond;
          if (cond) filled.push(label);
        }
      };
      if (vitals.alteredMental !== undefined) setChk('psi_ams', vitals.alteredMental, 'Rối loạn tri giác');
      if (vitals.rr !== undefined) setChk('psi_rr', vitals.rr >= 30, `NT ${vitals.rr}`);
      if (vitals.sbp !== undefined) setChk('psi_sbp', vitals.sbp < 90, `HATT ${vitals.sbp}`);
      if (vitals.temp !== undefined) setChk('psi_temp', vitals.temp < 35 || vitals.temp >= 40, `T° ${vitals.temp}°C`);
      if (vitals.hr !== undefined) setChk('psi_hr', vitals.hr >= 125, `Mạch ${vitals.hr}`);
      if (series.ure?.length) {
        const ure = series.ure[series.ure.length - 1];
        setChk('psi_bun', ure >= 11, `Ure ${ure}`);
      }
      if (series.na?.length) {
        const na = series.na[series.na.length - 1];
        setChk('psi_na', na < 130, `Na ${na}`);
      }
      if (series.glu?.length) {
        const glu = series.glu[series.glu.length - 1];
        setChk('psi_glu', glu >= 14, `Glu ${glu}`);
      }
      if (series.hct?.length) {
        const hct = series.hct[series.hct.length - 1];
        setChk('psi_hct', hct < 30, `Hct ${hct}%`);
      }
      const lowO2 = (series.pao2?.length && series.pao2[series.pao2.length - 1] < 60)
        || (vitals.spo2 !== undefined && vitals.spo2 < 90);
      if (series.pao2?.length || vitals.spo2 !== undefined) {
        setChk('psi_o2', lowO2, lowO2 ? 'Giảm oxy máu' : '');
      }
      this.calcPsiPort();
    } else if (this.activeToolId === 'tool_kdigo_aki') {
      if (series.cre?.vals?.length) {
        setVal('akiCreUnit', 'umol');
        const vals = series.cre.vals;
        const latest = vals[vals.length - 1];
        if (setVal('akiCreCurrent', latest)) filled.push(`Cre hiện tại ${latest} µmol/L`);
        if (vals.length >= 2) {
          const baseline = Math.min(...vals.slice(0, -1));
          if (setVal('akiCreBaseline', baseline)) filled.push(`Cre nền ${baseline} µmol/L`);
        }
      }
      this.calcKdigoAki();
    } else if (this.activeToolId === 'tool_nlr_car') {
      if (series.neu?.length && setVal('nlrNeu', series.neu[series.neu.length - 1])) filled.push(`NEU ${series.neu[series.neu.length - 1]}`);
      if (series.lym?.length && setVal('nlrLym', series.lym[series.lym.length - 1])) filled.push(`LYM ${series.lym[series.lym.length - 1]}`);
      if (series.crp?.length) {
        setVal('carCrpUnit', 'mgl');
        if (setVal('carCrp', series.crp[series.crp.length - 1])) filled.push(`CRP ${series.crp[series.crp.length - 1]} mg/L`);
      }
      if (series.alb?.length) {
        setVal('carAlbUnit', 'gl');
        if (setVal('carAlb', series.alb[series.alb.length - 1])) filled.push(`Alb ${series.alb[series.alb.length - 1]} g/L`);
      }
      this.calcNlrCar();
    } else if (this.activeToolId === 'tool_posm') {
      if (series.na?.length && setVal('posmNa', series.na[series.na.length - 1])) filled.push(`Na ${series.na[series.na.length - 1]}`);
      if (series.glu?.length) {
        setVal('posmGluUnit', 'mmol');
        if (setVal('posmGlu', series.glu[series.glu.length - 1])) filled.push(`Glu ${series.glu[series.glu.length - 1]} mmol/L`);
      }
      if (series.ure?.length) {
        setVal('posmUreUnit', 'ure_mmol');
        if (setVal('posmUre', series.ure[series.ure.length - 1])) filled.push(`Ure ${series.ure[series.ure.length - 1]} mmol/L`);
      }
      if (filled.length) this.calcPosm();
    } else if (this.activeToolId === 'tool_aki_urine') {
      if (series.cre?.vals?.length) {
        setVal('akiU_pCrUnit', 'umol');
        if (setVal('akiU_pCr', series.cre.vals[series.cre.vals.length - 1])) filled.push(`P_Cr ${series.cre.vals[series.cre.vals.length - 1]} µmol/L`);
      }
      if (series.na?.length && setVal('akiU_pNa', series.na[series.na.length - 1])) filled.push(`P_Na ${series.na[series.na.length - 1]}`);
      if (series.ure?.length) {
        setVal('akiU_pUreUnit', 'ure_mmol');
        if (setVal('akiU_pUre', series.ure[series.ure.length - 1])) filled.push(`P_Ure ${series.ure[series.ure.length - 1]} mmol/L`);
      }
      if (filled.length) this.calcAkiUrine();
    } else if (this.activeToolId === 'tool_urine_k_uag') {
      if (this.state.urineKTab === 'k') {
        if (series.k?.length) {
          const pK = series.k[series.k.length - 1];
          if (setVal('uk_pK', pK)) filled.push(`K+ máu ${pK}`);
          if (pK > 5.0) {
            this.state.urineKContext = 'hyper';
          } else if (pK < 3.5) {
            this.state.urineKContext = 'hypo';
          }
          const grp = document.getElementById('ukContextGroup');
          grp?.querySelectorAll('.calc-pill-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.ukCtx === this.state.urineKContext);
          });
        }
        if (series.na?.length && series.glu?.length && series.ure?.length) {
          const estPosm = Math.round((2 * series.na[series.na.length - 1] + series.glu[series.glu.length - 1] + series.ure[series.ure.length - 1]) * 10) / 10;
          if (setVal('uk_pOsm', estPosm)) filled.push(`Posm ước tính ${estPosm}`);
        }
      }
      if (filled.length) this.calcUrineKUag();
    }

    if (showNotice && filled.length > 0 && window.showToast) {
      window.showToast(`⚡ Tự động điền từ hồ sơ ${p.ten}: ${filled.join(', ')}`);
    }
  }

  getToolById(toolId) {
    return this.getToolRegistry().find(t => t.id === toolId) || null;
  }

  // Thanh thao tác thống nhất cho mọi công cụ (Chèn hồ sơ + Sao chép + Làm lại)
  renderToolActions(toolKey, resetMethodName, copyLabel = 'Sao chép') {
    const tool = this.getToolById(this.activeToolId);
    const defaultField = tool?.defaultTargetField || 'kham_lam_sang';
    const linked = this.getLinkedPatient();
    const disabledAttr = linked ? '' : 'disabled';
    const insertTitle = linked
      ? `Chèn kết quả trực tiếp vào hồ sơ ${linked.ten}`
      : 'Chọn Người bệnh ở thanh trên để chèn trực tiếp vào hồ sơ';

    return `
      <div class="calc-actions-bar">
        <div class="calc-insert-group ${linked ? 'ready' : 'unlinked'}">
          <select id="hubInsertFieldSelect" class="calc-insert-select" title="Chọn mục cần chèn trong hồ sơ người bệnh">
            <option value="chan_doan" ${defaultField === 'chan_doan' ? 'selected' : ''}>🩺 (A) Chẩn đoán (ghi chú phía dưới)</option>
            <option value="kham_lam_sang" ${defaultField === 'kham_lam_sang' ? 'selected' : ''}>🔍 (O) Khám lâm sàng</option>
            <option value="cls_hien_co" ${defaultField === 'cls_hien_co' ? 'selected' : ''}>🔬 (O) CLS Hiện có</option>
            <option value="y_lenh" ${defaultField === 'y_lenh' ? 'selected' : ''}>💊 (P) Y lệnh điều trị</option>
            <option value="handover_issues" ${defaultField === 'handover_issues' ? 'selected' : ''}>⚠️ Vấn đề bàn giao</option>
          </select>
          <button type="button" id="hubInsertBtn" class="btn btn-success calc-btn-insert" ${disabledAttr}
            title="${this.escapeHtml(insertTitle)}"
            onclick="window.clinicalHub.insertIntoPatient('${toolKey}')">
            📥 Chèn hồ sơ NB
          </button>
        </div>

        <div class="calc-actions-secondary">
          <button type="button" class="btn btn-primary" onclick="window.clinicalHub.copyResult('${toolKey}')">
            📋 ${copyLabel}
          </button>
          <button type="button" class="btn btn-subtle" onclick="window.clinicalHub.${resetMethodName}()">
            🔄 Làm lại
          </button>
        </div>
      </div>
    `;
  }

  updateInsertButtonState() {
    const btn = document.getElementById('hubInsertBtn');
    const group = btn?.closest('.calc-insert-group');
    const linked = this.getLinkedPatient();
    if (!btn) return;
    btn.disabled = !linked;
    btn.title = linked
      ? `Chèn kết quả trực tiếp vào hồ sơ ${linked.ten}`
      : 'Chọn Người bệnh ở thanh trên để chèn trực tiếp vào hồ sơ';
    group?.classList.toggle('ready', !!linked);
    group?.classList.toggle('unlinked', !linked);
  }

  insertIntoPatient(toolKey) {
    const p = this.getLinkedPatient();
    if (!p) {
      if (window.showToast) window.showToast('⚠️ Vui lòng chọn Người bệnh ở thanh trên trước khi chèn');
      document.getElementById('hubPatientSelect')?.focus();
      return;
    }

    const text = (this.lastResults[toolKey] || '').trim();
    if (!text) {
      if (window.showToast) window.showToast('⚠️ Chưa có kết quả hợp lệ để chèn');
      return;
    }

    const field = document.getElementById('hubInsertFieldSelect')?.value || 'chan_doan';
    const fieldMap = {
      chan_doan: { label: '(A) Chẩn đoán', textareaId: 'editDiagnosis' },
      kham_lam_sang: { label: '(O) Khám lâm sàng', textareaId: 'editKhamLamSang' },
      cls_hien_co: { label: '(O) CLS Hiện có', textareaId: 'editClsHienCo' },
      y_lenh: { label: '(P) Y lệnh điều trị', textareaId: 'editOrders' },
      handover_issues: { label: 'Vấn đề bàn giao', textareaId: 'editHandoverIssues' }
    };
    const meta = fieldMap[field] || fieldMap.chan_doan;

    // Nếu Modal Chi tiết NB đang mở đúng NB này, đồng bộ nội dung đang gở dở trước khi chèn
    const detailModal = document.getElementById('patientDetailModal');
    const isEditingThisPatient = detailModal?.classList.contains('active') &&
      document.getElementById('editPatientId')?.value === p.id;

    if (isEditingThisPatient && window.patientController?.syncAllTextareasFromModalRichEditors) {
      window.patientController.syncAllTextareasFromModalRichEditors();
      const taEl = document.getElementById(meta.textareaId);
      if (taEl) {
        p[field] = taEl.value;
      }
    }

    const existing = String(p[field] || '').trim();
    const updated = existing ? `${existing}\n- ${text}` : `- ${text}`;
    p[field] = updated;

    // Giữ đồng bộ trường p.cls tổng hợp khi cập nhật cls_hien_co
    if (field === 'cls_hien_co') {
      const hc = (p.cls_hien_co || '').trim();
      const cl = (p.cls_can_lam || '').trim();
      if (hc && cl) p.cls = `[Hiện có]: ${hc}\n[Cần làm]: ${cl}`;
      else if (cl) p.cls = `[Cần làm]: ${cl}`;
      else p.cls = hc;
    }

    p.updated_at = new Date().toISOString();

    if (window.patientController) {
      window.patientController.saveLocalCache?.();
      if (window.supabaseService) {
        window.supabaseService.savePatient(p, window.patientController.currentDate).catch((err) => {
          console.warn('Lỗi đồng bộ kết quả Clinical Hub lên Cloud:', err);
        });
      }
      if (isEditingThisPatient) {
        const taEl = document.getElementById(meta.textareaId);
        if (taEl) {
          taEl.value = updated;
          window.patientController.syncModalRichEditorsFromTextareas?.();
          window.patientController.updateModalDiagnosisMetricsPreview?.();
        }
      }
      window.patientController.render?.();
    }

    if (window.showToast) {
      window.showToast({
        title: `📥 ĐÃ CHÈN VÀO HỒ SƠ ${p.ten}`,
        message: `Đã thêm kết quả vào mục ${meta.label} và đồng bộ dữ liệu.`,
        type: 'success',
        icon: '✅'
      });
    }
  }

  // ============================================================================
  // DANH MỤC 16 CÔNG CỤ, GHIM YÊU THÍCH & TÌM KIẾM THÔNG MINH
  // ============================================================================
  getToolRegistry() {
    return [
      // --- NHÓM MÁY TÍNH LÂM SÀNG (7) ---
      {
        id: 'tool_drip',
        name: 'Tốc độ truyền dịch (IV Drip Rate)',
        short: 'Tốc độ truyền dịch',
        icon: '💧',
        category: 'calculators',
        badge: 'Hằng ngày',
        defaultTargetField: 'y_lenh',
        keywords: 'dich truyen giot phut ml gio infusion drip pump bom tiem dien',
        desc: 'Tính giọt/phút, ml/giờ, thời gian hết chai & giờ dự kiến xong'
      },
      {
        id: 'tool_crcl',
        name: 'Độ thanh thải Thận (Cockcroft-Gault CrCl)',
        short: 'CrCl Cockcroft-Gault',
        icon: '🧪',
        category: 'calculators',
        badge: 'Chỉnh liều KS',
        defaultTargetField: 'cls_hien_co',
        keywords: 'than creatinine crcl cockcroft gault khang sinh chinh lieu suy than',
        desc: 'Tính CrCl chỉnh liều kháng sinh & bảng tra cứu liều theo KDIGO'
      },
      {
        id: 'tool_egfr',
        name: 'Độ lọc cầu thận eGFR (CKD-EPI 2021)',
        short: 'eGFR (CKD-EPI 2021)',
        icon: '🫘',
        category: 'calculators',
        badge: 'Thận CKD',
        defaultTargetField: 'cls_hien_co',
        keywords: 'egfr ckd epi 2021 loc cau than creatinine kdigo suy than man',
        desc: 'Công thức chuẩn CKD-EPI 2021 phân độ bệnh thận mạn G1–G5'
      },
      {
        id: 'tool_electrolytes',
        name: 'Hiệu chỉnh Natri (Glucose) & Calci (Albumin)',
        short: 'Hiệu chỉnh Na⁺ & Ca²⁺',
        icon: '🧂',
        category: 'calculators',
        badge: 'Điện giải',
        defaultTargetField: 'cls_hien_co',
        keywords: 'natri na calci ca albumin glucose duong huyet dien giai katz payne ha natri',
        desc: 'Tính Na⁺ hiệu chỉnh khi tăng đường huyết & Ca²⁺ hiệu chỉnh theo Albumin'
      },
      {
        id: 'tool_bmi_ibw',
        name: 'BMI, Cân nặng lý tưởng (IBW), AdjBW & BSA',
        short: 'BMI, IBW & BSA',
        icon: '⚖️',
        category: 'calculators',
        badge: 'Thể trạng',
        defaultTargetField: 'kham_lam_sang',
        keywords: 'bmi ibw adjbw bsa can nang chieu cao beo phi dien tich da devine mosteller',
        desc: 'Phân loại BMI Châu Á, cân nặng lý tưởng/hiệu chỉnh & diện tích da'
      },
      {
        id: 'tool_anion_gap',
        name: 'Khoảng trống Anion (AG), Winter & Delta-Delta',
        short: 'Anion Gap, Winter & Δ/Δ',
        icon: '⚡',
        category: 'calculators',
        badge: 'Toan kiềm',
        defaultTargetField: 'cls_hien_co',
        keywords: 'anion gap ag winter delta delta-delta paco2 toan chuyen hoa khi mau albumin dka lactic goldmark hon hop',
        desc: 'Tính AG, AG hiệu chỉnh Albumin, Công thức Winter (PaCO₂ bù trừ) & Delta-Delta (toan kiềm hỗn hợp)'
      },
      {
        id: 'tool_map_pf',
        name: 'Huyết áp trung bình (MAP), Hiệu áp & P/F Ratio',
        short: 'MAP, Hiệu áp & P/F',
        icon: '❤️‍🩹',
        category: 'calculators',
        badge: 'Hồi sức',
        defaultTargetField: 'kham_lam_sang',
        keywords: 'map huyet ap trung binh hieu ap kep ards pf ratio pao2 fio2 khi mau oxy',
        desc: 'Tính MAP, hiệu áp (nhận diện HA kẹp) & chỉ số PaO₂/FiO₂ đánh giá ARDS'
      },

      // --- NHÓM KHOA NHIỄM & SXH DENGUE ---
      {
        id: 'tool_hct_concentrate',
        name: 'ΔHct (Cô đặc máu) & ΔPLT (Xu hướng Tiểu cầu)',
        short: 'ΔHct & ΔPLT Dengue',
        icon: '🩸',
        category: 'infectious',
        badge: 'Khoa Nhiễm',
        defaultTargetField: 'chan_doan',
        keywords: 'sxh dengue hct co dac mau thoat huyet tuong tieu cau plt delta giam tieu cau',
        desc: 'Tính % cô đặc máu ΔHct & % biến thiên tiểu cầu ΔPLT — tự điền từ CLS NB'
      },
      {
        id: 'tool_dengue_fluid',
        name: 'Bù dịch SXH Dengue theo cân nặng (BYT)',
        short: 'Dịch truyền Dengue',
        icon: '💦',
        category: 'infectious',
        badge: 'Phác đồ BYT',
        defaultTargetField: 'y_lenh',
        keywords: 'bu dich sxh dengue soc ringer holliday segar phac do byt can nang',
        desc: 'Tính nhanh lộ trình ml/giờ & giọt/phút cho SXH cảnh báo, Sốc & duy trì'
      },
      {
        id: 'tool_dengue_classify',
        name: 'Phân tầng SXH Dengue (Bộ Y tế)',
        short: 'Phân tầng Dengue',
        icon: '🦟',
        category: 'infectious',
        badge: 'Bộ Y tế',
        defaultTargetField: 'kham_lam_sang',
        keywords: 'phan tang sxh dengue dau hieu canh bao nang soc xuat huyet byt',
        desc: 'Checklist dấu hiệu cảnh báo & tiêu chuẩn SXH Dengue nặng'
      },
      {
        id: 'tool_ddis',
        name: 'DDIS — Đồng nhiễm vi khuẩn SXH Dengue (See et al.)',
        short: 'DDIS (SXH N≥5)',
        icon: '🧫',
        category: 'infectious',
        badge: 'SXH N≥5',
        defaultTargetField: 'chan_doan',
        keywords: 'ddis dengue dual infection score see et al dong nhiem vi khuan sxh n5 ngay 5 bach cau hct natri ure mach khang sinh',
        desc: 'Tầm soát đồng nhiễm vi khuẩn ở NB SXH Dengue từ N5 trở đi (5 biến: Mạch, WBC, Hct, Na, Ure)'
      },

      // --- NHÓM THANG ĐIỂM LÂM SÀNG (7) ---
      {
        id: 'tool_news2',
        name: 'Thang điểm Cảnh báo Sớm NEWS2',
        short: 'NEWS2 Cảnh báo sớm',
        icon: '🚨',
        category: 'scores',
        badge: 'Đi buồng',
        defaultTargetField: 'chan_doan',
        keywords: 'news2 canh bao som sinh hieu spo2 mach huyet ap nhiet do tri giac bao dong do',
        desc: 'Chấm nhanh 7 dấu hiệu sinh tồn, phân tầng nguy cơ & lịch theo dõi'
      },
      {
        id: 'tool_curb65',
        name: 'Thang điểm CURB-65 / CRB-65 (Viêm phổi)',
        short: 'CURB-65 / CRB-65',
        icon: '🫁',
        category: 'scores',
        badge: 'Viêm phổi',
        defaultTargetField: 'chan_doan',
        keywords: 'curb65 crb65 viem phoi cap ho hap nhap vien icu ure',
        desc: 'Đánh giá độ nặng Viêm phổi cộng đồng & chỉ định nhập viện / ICU'
      },
      {
        id: 'tool_qsofa',
        name: 'Thang điểm qSOFA (Quick SOFA)',
        short: 'qSOFA Sepsis',
        icon: '🦠',
        category: 'scores',
        badge: 'Sepsis',
        defaultTargetField: 'chan_doan',
        keywords: 'qsofa sofa nhiem khuan huyet nhiem trung huyet sepsis soc nhiem khuan',
        desc: 'Tầm soát nhanh nguy cơ Sepsis tại giường + gói xử trí giờ đầu'
      },
      {
        id: 'tool_sofa',
        name: 'Thang điểm SOFA (Suy Đa Tạng Sepsis-3)',
        short: 'SOFA (6 Cơ quan)',
        icon: '⚕️',
        category: 'scores',
        badge: 'Sepsis-3',
        defaultTargetField: 'chan_doan',
        keywords: 'sofa qsofa suy tang nhiem khuan huyet sepsis tieu cau plt bilirubin creatinin map gcs',
        desc: 'Chấm đủ 6 cơ quan (Hô hấp, Tiểu cầu, Gan, Tim mạch, GCS, Thận), tự điền từ CLS NB'
      },
      {
        id: 'tool_sirs',
        name: 'Tiêu chuẩn SIRS (Đáp ứng Viêm Hệ Thống)',
        short: 'SIRS (WBC & Sinh hiệu)',
        icon: '🔥',
        category: 'scores',
        badge: 'Viêm/Nhiễm',
        defaultTargetField: 'chan_doan',
        keywords: 'sirs wbc bach cau sot nhiet do mach nhip tho paco2 nhiem trung sepsis',
        desc: 'Chấm nhanh 4 tiêu chí SIRS (Nhiệt độ, Mạch, Nhịp thở/PaCO₂, Bạch cầu WBC)'
      },
      {
        id: 'tool_cls_dict',
        name: 'Từ điển Nhận diện CLS & Kiểm thử Tự động',
        short: 'Nhận diện CLS (34 mã)',
        icon: '🔬',
        category: 'calculators',
        badge: 'Tự nhận diện',
        defaultTargetField: 'cls_hien_co',
        keywords: 'cls can lam sang nhan dien tu dien plt wbc hct tieu cau bach cau creatinin his',
        desc: 'Tra cứu 34 mã CLS chuẩn (PLT, WBC, HCT...), thêm tên riêng HIS & thử bóc tách trực tiếp'
      },
      {
        id: 'tool_glasgow',
        name: 'Thang điểm Hôn mê Glasgow (GCS)',
        short: 'Glasgow (GCS)',
        icon: '🧠',
        category: 'scores',
        badge: 'Tri giác',
        defaultTargetField: 'chan_doan',
        keywords: 'glasgow gcs hon me tri giac y thuc mat loi noi van dong nkq',
        desc: 'Chấm 1 chạm Mắt (E), Lời nói (V / T-NKQ), Vận động (M)'
      },
      {
        id: 'tool_child_pugh',
        name: 'Thang điểm Child-Pugh Xơ Gan',
        short: 'Child-Pugh Xơ Gan',
        icon: '🟡',
        category: 'scores',
        badge: 'Gan mật',
        defaultTargetField: 'chan_doan',
        keywords: 'child pugh xo gan suy gan bilirubin albumin inr co truong nao gan',
        desc: 'Chọn nhanh 1 chạm 5 tiêu chí phân loại xơ gan Class A, B, C'
      },
      {
        id: 'tool_chadsvasc',
        name: 'Thang điểm CHA₂DS₂-VASc (Rung nhĩ)',
        short: 'CHA₂DS₂-VASc',
        icon: '🫀',
        category: 'scores',
        badge: 'Tim mạch',
        defaultTargetField: 'chan_doan',
        keywords: 'chadsvasc chads2 rung nhi dot quy khang dong noac warfarin tim mach',
        desc: 'Ước tính nguy cơ đột quỵ/năm & chỉ định kháng đông ở BN rung nhĩ'
      },
      {
        id: 'tool_sodium_correct',
        name: 'Điều chỉnh Natri (Adrogue-Madias) & ALTT Máu',
        short: 'Điều chỉnh Na+ & Osm',
        icon: '🧂',
        category: 'calculators',
        badge: 'Điện giải',
        defaultTargetField: 'y_lenh',
        keywords: 'natri na ha natri tang natri adrogue madias nacl 3% nuoc tu do free water osmolality hhs can nang',
        desc: 'Tính tốc độ truyền NaCl 3%, lượng nước tự do (FWD) theo Cân nặng & Áp lực thẩm thấu máu'
      },
      {
        id: 'tool_liver_score',
        name: 'Đánh giá Gan MELD-Na, FIB-4 & De Ritis',
        short: 'MELD-Na & FIB-4',
        icon: '🟡',
        category: 'scores',
        badge: 'Gan mật',
        defaultTargetField: 'chan_doan',
        keywords: 'meld meld-na fib4 fib-4 apri ast alt de ritis xo gan suy gan bilirubin inr',
        desc: 'Tính MELD / MELD-Na, FIB-4, APRI & tỷ số AST/ALT — tự điền từ CLS người bệnh'
      },
      {
        id: 'tool_gbs',
        name: 'Thang điểm Glasgow-Blatchford (XHTH Trên)',
        short: 'Glasgow-Blatchford',
        icon: '🩸',
        category: 'scores',
        badge: 'Tiêu hóa',
        defaultTargetField: 'chan_doan',
        keywords: 'gbs glasgow blatchford xhth xuat huyet tieu hoa non mau di cau phan den ure hb',
        desc: 'Phân tầng nguy cơ can thiệp nội soi khẩn ở BN xuất huyết tiêu hóa trên'
      },
      {
        id: 'tool_centor',
        name: 'Thang điểm Centor (1981) — Viêm họng Liên cầu nhóm A',
        short: 'Centor (1981)',
        icon: '🗣️',
        category: 'scores',
        badge: 'Viêm họng GAS',
        defaultTargetField: 'chan_doan',
        keywords: 'centor 1981 viem hong lien cau nhom a gas streptococcus amidan xuat tiet hach co sot khong ho khang sinh',
        desc: 'Dự đoán viêm họng do Liên cầu nhóm A (GAS) theo 4 tiêu chí lâm sàng (0–4 điểm)'
      },
      {
        id: 'tool_mcisaac',
        name: 'Thang điểm McIsaac (1998) — Centor hiệu chỉnh tuổi',
        short: 'McIsaac (1998)',
        icon: '🌡️',
        category: 'scores',
        badge: 'Viêm họng GAS',
        defaultTargetField: 'chan_doan',
        keywords: 'mcisaac modified centor 1998 viem hong lien cau nhom a gas streptococcus amidan xuat tiet hach co sot tuoi khang sinh',
        desc: 'Thang điểm Centor hiệu chỉnh theo tuổi (3–14t, 15–44t, ≥45t) dự đoán viêm họng Liên cầu nhóm A'
      },
      {
        id: 'tool_psi_port',
        name: 'Thang điểm PSI / PORT (Viêm phổi cộng đồng)',
        short: 'PSI / PORT Score',
        icon: '🫁',
        category: 'scores',
        badge: 'Viêm phổi',
        defaultTargetField: 'chan_doan',
        keywords: 'psi port pneumonia severity index fine viem phoi cong dong cap class i ii iii iv v nhap vien icu',
        desc: 'Phân tầng nguy cơ Class I–V (20 biến số) tiên lượng tử vong 30 ngày & nơi điều trị Viêm phổi cộng đồng'
      },
      {
        id: 'tool_kdigo_aki',
        name: 'KDIGO — Phân độ Tổn thương Thận Cấp (AKI)',
        short: 'KDIGO AKI (Độ 1–3)',
        icon: '🫘',
        category: 'scores',
        badge: 'Thận cấp',
        defaultTargetField: 'chan_doan',
        keywords: 'kdigo aki ton thuong than cap suy than cap creatinine nuoc tieu thieu nieu vo nieu loc mau rrt',
        desc: 'Chẩn đoán & phân độ AKI Stage 1–3 theo Creatinin máu (µmol/L hoặc mg/dL), nước tiểu & chỉ định RRT'
      },
      {
        id: 'tool_nlr_car',
        name: 'Tỷ số Neutrophil/Lymphocyte (NLR) & CRP/Albumin (CAR)',
        short: 'NLR & CRP/Albumin',
        icon: '🧬',
        category: 'calculators',
        badge: 'Viêm / Nhiễm',
        defaultTargetField: 'cls_hien_co',
        keywords: 'nlr neutrophil lymphocyte car crp albumin ty so viem nhiem khuan sepsis tien luong',
        desc: 'Tính nhanh tỷ số NLR (NEU/LYM) & CAR (CRP/Albumin) đánh giá mức độ viêm, nhiễm khuẩn & tiên lượng nặng'
      },
      {
        id: 'tool_posm',
        name: 'Áp lực thẩm thấu máu (Posm, Tonicity & Osmolar Gap)',
        short: 'ALTT máu (Posm & Gap)',
        icon: '🫧',
        category: 'calculators',
        badge: 'Thẩm thấu',
        defaultTargetField: 'cls_hien_co',
        keywords: 'posm altt ap luc tham thau osmolality osmolarity tonicity hieu dung osmolar gap khoang trong tham thau hhs ngo doc methanol ethanol ruou',
        desc: 'Tính Posm toàn phần, Posm hiệu dụng (Tonicity) & Khoảng trống thẩm thấu (Osmolar Gap) — đổi mmol/L ↔ mg/dL'
      },
      {
        id: 'tool_aki_urine',
        name: 'Phân biệt AKI: FENa (%), FEUre (%) & Tỷ số BUN/Cre',
        short: 'FENa, FEUre & BUN/Cre',
        icon: '🫘',
        category: 'calculators',
        badge: 'Thận cấp',
        defaultTargetField: 'cls_hien_co',
        keywords: 'fena feure feurea phan suat thai natri ure nuoc tieu aki truoc than atn hoai tu ong than cap bun creatinin loi tieu',
        desc: 'Phân biệt AKI trước thận vs Hoại tử ống thận cấp (ATN) qua FENa, FEUre (khi dùng lợi tiểu) & BUN/Cre máu'
      },
      {
        id: 'tool_urine_k_uag',
        name: 'Kali Nước Tiểu (Urine K⁺/Cr, TTKG) & Urine Anion Gap',
        short: 'K⁺/Cr niệu, TTKG & UAG',
        icon: '🧫',
        category: 'calculators',
        badge: 'Điện giải niệu',
        defaultTargetField: 'cls_hien_co',
        keywords: 'ttkg kali nuoc tieu urine potassium creatinine ratio ukcr k/cr ha kali tang kali aldosterone uag urine anion gap rta toan hoa ong than nagma',
        desc: 'Đánh giá nguyên nhân rối loạn Kali qua nước tiểu (UKCR, TTKG kèm kiểm tra điều kiện hợp lệ) & Urine Anion Gap (UAG)'
      }
    ];
  }

  matchesCategory(item, cat) {
    if (cat === 'all') return true;
    if (cat === 'favorites') return this.favorites.includes(item.id);
    if (cat === 'scores') return item.category === 'scores';
    if (cat === 'calculators') return item.category === 'calculators';
    if (cat === 'infectious') {
      return item.category === 'infectious'
        || item.id === 'tool_curb65'
        || item.id === 'tool_psi_port'
        || item.id === 'tool_qsofa'
        || item.id === 'tool_sofa'
        || item.id === 'tool_sirs'
        || item.id === 'tool_centor'
        || item.id === 'tool_mcisaac'
        || item.id === 'tool_kdigo_aki'
        || item.id === 'tool_nlr_car';
    }
    return true;
  }

  getFilteredTools() {
    const registry = this.getToolRegistry();
    const normQuery = this.normalizeText(this.searchQuery);

    const matched = registry.filter(item => {
      const matchCat = this.matchesCategory(item, this.currentCategory);
      if (!matchCat) return false;
      if (!normQuery) return true;
      const hay = this.normalizeText(`${item.name} ${item.short} ${item.desc} ${item.badge} ${item.keywords || ''}`);
      return hay.includes(normQuery);
    });

    // Đưa các công cụ đã ghim lên đầu khi ở tab 'all' và chưa tìm kiếm
    if (this.currentCategory === 'all' && !normQuery) {
      matched.sort((a, b) => {
        const favA = this.favorites.includes(a.id) ? 0 : 1;
        const favB = this.favorites.includes(b.id) ? 0 : 1;
        return favA - favB;
      });
    }

    return matched;
  }

  updateCategoryCounts() {
    const registry = this.getToolRegistry();
    const setCnt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    setCnt('hubCountAll', registry.length);
    setCnt('hubCountFav', registry.filter(i => this.favorites.includes(i.id)).length);
    setCnt('hubCountScores', registry.filter(i => this.matchesCategory(i, 'scores')).length);
    setCnt('hubCountCalc', registry.filter(i => this.matchesCategory(i, 'calculators')).length);
    setCnt('hubCountInf', registry.filter(i => this.matchesCategory(i, 'infectious')).length);
    const totalBadge = document.getElementById('hubTotalCountBadge');
    if (totalBadge) totalBadge.textContent = `${registry.length} công cụ`;
  }

  toggleFavorite(toolId, evt) {
    if (evt) evt.stopPropagation();
    const idx = this.favorites.indexOf(toolId);
    if (idx >= 0) {
      this.favorites.splice(idx, 1);
    } else {
      this.favorites.unshift(toolId);
    }
    this.saveStoredList('medward_hub_favorites', this.favorites);
    this.updateCategoryCounts();
    this.renderToolList();
  }

  setCategory(cat) {
    this.currentCategory = cat;
    document.querySelectorAll('.hub-filter-chip').forEach(chip => {
      chip.classList.toggle('active', chip.dataset.cat === cat);
    });
    this.renderToolList();
  }

  handleSearch(query) {
    this.searchQuery = (query || '').trim();
    const clearBtn = document.getElementById('hubSearchClear');
    if (clearBtn) clearBtn.style.display = this.searchQuery ? 'inline-flex' : 'none';
    this.renderToolList();
  }

  clearSearch() {
    const input = document.getElementById('hubSearchInput');
    if (input) {
      input.value = '';
      input.focus();
    }
    this.handleSearch('');
  }

  recordRecentTool(toolId) {
    if (!toolId || !this.getToolById(toolId)) return;
    this.recentTools = [toolId, ...this.recentTools.filter(id => id !== toolId)].slice(0, 5);
    this.saveStoredList('medward_hub_recent', this.recentTools);
  }

  clearRecentTools() {
    this.recentTools = [];
    this.saveStoredList('medward_hub_recent', this.recentTools);
    this.renderRecentTools();
  }

  selectRecentTool(toolId) {
    const tool = this.getToolById(toolId);
    if (!tool) return;
    // Nếu công cụ đang bị lọc ẩn bởi tìm kiếm hoặc danh mục khác, mở bộ lọc để đồng bộ danh sách
    const currentlyVisible = this.getFilteredTools().some(t => t.id === toolId);
    if (!currentlyVisible) {
      if (this.searchQuery) {
        this.searchQuery = '';
        const input = document.getElementById('hubSearchInput');
        if (input) input.value = '';
        const clearBtn = document.getElementById('hubSearchClear');
        if (clearBtn) clearBtn.style.display = 'none';
      }
      if (!this.matchesCategory(tool, this.currentCategory)) {
        this.currentCategory = 'all';
        document.querySelectorAll('.hub-filter-chip').forEach(chip => {
          chip.classList.toggle('active', chip.dataset.cat === 'all');
        });
      }
    }
    this.selectTool(toolId);
  }

  renderRecentTools() {
    const bar = document.getElementById('hubRecentBar');
    if (!bar) return;

    const validTools = this.recentTools
      .map(id => this.getToolById(id))
      .filter(Boolean)
      .slice(0, 5);

    // Dọn rác nếu localStorage chứa toolId không còn tồn tại
    if (validTools.length !== this.recentTools.length) {
      this.recentTools = validTools.map(t => t.id);
      this.saveStoredList('medward_hub_recent', this.recentTools);
    }

    if (validTools.length === 0) {
      bar.style.display = 'none';
      bar.innerHTML = '';
      return;
    }

    bar.style.display = 'flex';
    bar.innerHTML = `
      <span class="hub-recent-label">🕒 Gần đây:</span>
      <div class="hub-recent-list">
        ${validTools.map(tool => {
          const isActive = tool.id === this.activeToolId ? 'active' : '';
          return `
            <button type="button" class="hub-recent-chip ${isActive}"
              title="${this.escapeHtml(tool.name)}"
              onclick="window.clinicalHub.selectRecentTool('${tool.id}')">
              <span class="hub-recent-icon">${tool.icon}</span>
              <span>${this.escapeHtml(tool.short)}</span>
            </button>
          `;
        }).join('')}
      </div>
      <button type="button" class="hub-recent-clear"
        title="Xóa danh sách dùng gần đây" aria-label="Xóa danh sách dùng gần đây"
        onclick="window.clinicalHub.clearRecentTools()">✕</button>
    `;
  }

  selectTool(toolId) {
    this.activeToolId = toolId;
    this._prefilledStateKey = '';
    this.recordRecentTool(toolId);
    this.renderRecentTools();
    this.renderToolList();
    this.renderActiveTool();

    // Cuộn vùng nội dung lên đầu khi đổi công cụ
    const content = document.getElementById('hubToolDetail');
    if (content) content.scrollTop = 0;

    // Trên mobile, cuộn mượt pill đang chọn vào giữa thanh ngang
    if (window.innerWidth <= 768) {
      const activePill = document.querySelector('#hubToolList .hub-tool-item.active');
      activePill?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }

  renderToolList() {
    const listContainer = document.getElementById('hubToolList');
    if (!listContainer) return;

    const filtered = this.getFilteredTools();

    if (filtered.length === 0) {
      const emptyMsg = this.currentCategory === 'favorites' && !this.searchQuery
        ? `Chưa có công cụ nào được ghim.<br>Bấm biểu tượng <strong>☆</strong> ở bên phải công cụ để ghim lên đầu!`
        : `Không tìm thấy công cụ phù hợp với từ khóa "<strong>${this.escapeHtml(this.searchQuery)}</strong>"`;
      listContainer.innerHTML = `
        <div class="hub-empty-state">
          <div style="font-size: 24px; margin-bottom: 6px;">${this.currentCategory === 'favorites' ? '⭐' : '🔍'}</div>
          <div>${emptyMsg}</div>
        </div>
      `;
      return;
    }

    if (!filtered.some(f => f.id === this.activeToolId)) {
      this.activeToolId = filtered[0].id;
      this.renderActiveTool();
    }

    listContainer.innerHTML = filtered.map(tool => {
      const isActive = tool.id === this.activeToolId;
      const isFav = this.favorites.includes(tool.id);
      return `
        <div class="hub-tool-item ${isActive ? 'active' : ''}" data-tool-id="${tool.id}"
          onclick="window.clinicalHub.selectTool('${tool.id}')">
          <div class="hub-tool-icon">${tool.icon}</div>
          <div class="hub-tool-info">
            <div class="hub-tool-title">
              <span class="hub-tool-name">${tool.short}</span>
              <div class="hub-tool-right">
                <span class="hub-tool-badge">${tool.badge}</span>
                <button type="button" class="hub-fav-btn ${isFav ? 'pinned' : ''}"
                  title="${isFav ? 'Bỏ ghim' : 'Ghim công cụ hay dùng'}"
                  onclick="window.clinicalHub.toggleFavorite('${tool.id}', event)">${isFav ? '★' : '☆'}</button>
              </div>
            </div>
            <div class="hub-tool-desc">${tool.desc}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  // ============================================================================
  // RENDER CÔNG CỤ ĐANG CHỌN
  // ============================================================================
  renderActiveTool() {
    const detailContainer = document.getElementById('hubToolDetail');
    if (!detailContainer) return;

    switch (this.activeToolId) {
      case 'tool_drip':
        detailContainer.innerHTML = this.templateToolDrip();
        this.calcDripRate();
        break;
      case 'tool_crcl':
        detailContainer.innerHTML = this.templateToolCrCl();
        this.applyPatientContextToActiveTool(false);
        this.calcCrCl();
        break;
      case 'tool_egfr':
        detailContainer.innerHTML = this.templateToolEgfr();
        this.applyPatientContextToActiveTool(false);
        this.calcEgfr();
        break;
      case 'tool_electrolytes':
        detailContainer.innerHTML = this.templateToolElectrolytes();
        this.applyPatientContextToActiveTool(false);
        this.calcElectrolytes();
        break;
      case 'tool_bmi_ibw':
        detailContainer.innerHTML = this.templateToolBmi();
        this.applyPatientContextToActiveTool(false);
        this.calcBmi();
        break;
      case 'tool_anion_gap':
        detailContainer.innerHTML = this.templateToolAnionGap();
        this.applyPatientContextToActiveTool(false);
        this.calcAnionGap();
        break;
      case 'tool_map_pf':
        detailContainer.innerHTML = this.templateToolMapPf();
        this.applyPatientContextToActiveTool(false);
        this.calcMapPf();
        break;
      case 'tool_hct_concentrate':
        detailContainer.innerHTML = this.templateToolHct();
        this.applyPatientContextToActiveTool(false);
        this.calcHct();
        break;
      case 'tool_dengue_fluid':
        detailContainer.innerHTML = this.templateToolDengueFluid();
        this.applyPatientContextToActiveTool(false);
        this.calcDengueFluid();
        break;
      case 'tool_dengue_classify':
        detailContainer.innerHTML = this.templateToolDengueClassify();
        this.calcDengueClassify();
        break;
      case 'tool_ddis':
        detailContainer.innerHTML = this.templateToolDdis();
        this.applyPatientContextToActiveTool(false);
        this.calcDdis();
        break;
      case 'tool_news2': {
        const key = `tool_news2:${this.linkedPatientId || ''}`;
        if (this._prefilledStateKey !== key) {
          this._prefilledStateKey = key;
          this.state.news2 = { rr: 'rr0', spo2Scale: 1, spo2: 's0', o2: 'o0', sbp: 'bp0', hr: 'hr0', avpu: 'a0', temp: 't0' };
          if (this.linkedPatientId) {
            const ctx = this.getLinkedPatientContext();
            if (ctx && window.CLSParser?.computeNews2FromVitals) {
              const n2 = window.CLSParser.computeNews2FromVitals(ctx.vitals);
              if (n2.measured > 0) this.state.news2 = { ...n2.selections };
            }
          }
        }
        detailContainer.innerHTML = this.templateToolNews2();
        this.calcNews2();
        break;
      }
      case 'tool_curb65':
        detailContainer.innerHTML = this.templateToolCurb65();
        this.applyPatientContextToActiveTool(false);
        this.calcCurb65();
        break;
      case 'tool_qsofa':
        detailContainer.innerHTML = this.templateToolQsofa();
        this.prefillQsofaFromPatient();
        this.calcQsofa();
        break;
      case 'tool_sofa':
        detailContainer.innerHTML = this.templateToolSofa();
        this.prefillSofaFromPatient();
        this.calcSofa();
        break;
      case 'tool_sirs':
        detailContainer.innerHTML = this.templateToolSirs();
        this.prefillSirsFromPatient();
        this.calcSirs();
        break;
      case 'tool_cls_dict':
        detailContainer.innerHTML = this.templateToolClsDict();
        this.runClsDictTester();
        break;
      case 'tool_glasgow':
        detailContainer.innerHTML = this.templateToolGlasgow();
        this.calcGlasgow();
        break;
      case 'tool_child_pugh': {
        const key = `tool_child_pugh:${this.linkedPatientId || ''}`;
        if (this._prefilledStateKey !== key) {
          this._prefilledStateKey = key;
          this.state.cp = { bili: 1, alb: 1, inr: 1, asc: 1, enc: 1 };
          if (this.linkedPatientId) {
            this.prefillChildPughStateFromPatient();
          }
        }
        detailContainer.innerHTML = this.templateToolChildPugh();
        this.calcChildPugh();
        break;
      }
      case 'tool_chadsvasc':
        detailContainer.innerHTML = this.templateToolChadsVasc();
        this.applyPatientContextToActiveTool(false);
        this.calcChadsVasc();
        break;
      case 'tool_sodium_correct':
        detailContainer.innerHTML = this.templateToolSodiumCorrect();
        this.applyPatientContextToActiveTool(false);
        this.calcSodiumCorrect();
        break;
      case 'tool_liver_score':
        detailContainer.innerHTML = this.templateToolLiverScore();
        this.applyPatientContextToActiveTool(false);
        this.calcLiverScore();
        break;
      case 'tool_gbs':
        detailContainer.innerHTML = this.templateToolGbs();
        this.applyPatientContextToActiveTool(false);
        this.calcGbs();
        break;
      case 'tool_centor':
        detailContainer.innerHTML = this.templateToolCentor();
        this.applyPatientContextToActiveTool(false);
        this.calcCentor();
        break;
      case 'tool_mcisaac': {
        const key = `tool_mcisaac:${this.linkedPatientId || ''}`;
        if (this._prefilledStateKey !== key) {
          this._prefilledStateKey = key;
          this.state.mcisaacAge = 0;
        }
        detailContainer.innerHTML = this.templateToolMcIsaac();
        this.applyPatientContextToActiveTool(false);
        this.calcMcIsaac();
        break;
      }
      case 'tool_psi_port':
        detailContainer.innerHTML = this.templateToolPsiPort();
        this.applyPatientContextToActiveTool(false);
        this.calcPsiPort();
        break;
      case 'tool_kdigo_aki': {
        const key = `tool_kdigo_aki:${this.linkedPatientId || ''}`;
        if (this._prefilledStateKey !== key) {
          this._prefilledStateKey = key;
          this.state.akiUrineStage = 0;
        }
        detailContainer.innerHTML = this.templateToolKdigoAki();
        this.applyPatientContextToActiveTool(false);
        this.calcKdigoAki();
        break;
      }
      case 'tool_nlr_car':
        detailContainer.innerHTML = this.templateToolNlrCar();
        this.applyPatientContextToActiveTool(false);
        this.calcNlrCar();
        break;
      case 'tool_posm':
        detailContainer.innerHTML = this.templateToolPosm();
        this.applyPatientContextToActiveTool(false);
        this.calcPosm();
        break;
      case 'tool_aki_urine':
        detailContainer.innerHTML = this.templateToolAkiUrine();
        this.applyPatientContextToActiveTool(false);
        this.calcAkiUrine();
        break;
      case 'tool_urine_k_uag':
        detailContainer.innerHTML = this.templateToolUrineKUag();
        this.applyPatientContextToActiveTool(false);
        this.calcUrineKUag();
        break;
      default:
        detailContainer.innerHTML = `<div class="hub-empty-state">Vui lòng chọn một công cụ lâm sàng</div>`;
    }
  }

  // Đặt mức độ màu cho hộp kết quả (res-good | res-mild | res-moderate | res-severe | res-critical)
  setResultSeverity(boxEl, severityClass) {
    if (!boxEl) return;
    boxEl.classList.remove('sev-good', 'sev-mild', 'sev-moderate', 'sev-severe', 'sev-critical');
    if (severityClass) {
      const sev = severityClass.replace(/^res-/, 'sev-');
      boxEl.classList.add(sev);
    }
  }

  renderCopyPreview(text) {
    if (!text) return '';
    return `
      <div class="calc-copy-preview">
        <span class="calc-copy-preview-lbl">Mẫu chèn / chép:</span>
        <span class="calc-copy-preview-text">${this.escapeHtml(text)}</span>
      </div>
    `;
  }

  // ============================================================================
  // 1. TỐC ĐỘ TRUYỀN DỊCH (IV DRIP RATE - 2 CHIỀU)
  // ============================================================================
  templateToolDrip() {
    const mode = this.state.dripMode;
    const factor = this.state.dripFactor;
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">💧 Tính Tốc Độ &amp; Thời Gian Truyền Dịch (IV Drip Rate)</div>
          <div class="calc-subtitle">Quy đổi 2 chiều giữa thể tích, thời gian, giọt/phút &amp; ml/giờ — tự tính giờ kết thúc</div>
        </div>

        <div class="calc-segmented-tabs">
          <button type="button" class="calc-seg-tab ${mode === 'rate' ? 'active' : ''}"
            onclick="window.clinicalHub.setDripMode('rate')">⏱️ Tính tốc độ (Giọt/phút)</button>
          <button type="button" class="calc-seg-tab ${mode === 'time' ? 'active' : ''}"
            onclick="window.clinicalHub.setDripMode('time')">⏳ Tính thời gian truyền hết</button>
        </div>

        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label">Thể tích dịch truyền (ml):</label>
            <div class="calc-quick-chips" id="dripVolChips">
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripVol(100)">100 ml</button>
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripVol(250)">250 ml</button>
              <button type="button" class="calc-chip active" onclick="window.clinicalHub.setDripVol(500)">500 ml</button>
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripVol(1000)">1000 ml</button>
            </div>
            <input type="number" id="dripVol" class="calc-input" value="500" min="5" max="5000" oninput="window.clinicalHub.calcDripRate()">
          </div>

          ${mode === 'rate' ? `
            <div class="calc-form-group">
              <label class="calc-label">Thời gian truyền:</label>
              <div class="calc-quick-chips" id="dripTimeChips">
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripHours(1)">1h</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripHours(2)">2h</button>
                <button type="button" class="calc-chip active" onclick="window.clinicalHub.setDripHours(4)">4h</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripHours(6)">6h</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripHours(8)">8h</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripHours(12)">12h</button>
              </div>
              <div class="calc-input-row">
                <input type="number" id="dripTime" class="calc-input" value="4" min="0.1" step="0.5" style="flex: 1;" oninput="window.clinicalHub.calcDripRate()">
                <select id="dripTimeUnit" class="calc-select" style="width: 96px;" onchange="window.clinicalHub.calcDripRate()">
                  <option value="hours" selected>Giờ</option>
                  <option value="minutes">Phút</option>
                </select>
              </div>
            </div>
          ` : `
            <div class="calc-form-group">
              <label class="calc-label">Tốc độ đang chảy (giọt / phút):</label>
              <div class="calc-quick-chips" id="dripRateChips">
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripRateInput(20)">20 g/p</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripRateInput(30)">30 g/p</button>
                <button type="button" class="calc-chip active" onclick="window.clinicalHub.setDripRateInput(40)">40 g/p</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setDripRateInput(60)">60 g/p</button>
              </div>
              <input type="number" id="dripRateInput" class="calc-input" value="40" min="1" max="500" oninput="window.clinicalHub.calcDripRate()">
            </div>
          `}

          <div class="calc-form-group" style="grid-column: 1 / -1;">
            <label class="calc-label">Hệ số dây truyền dịch:</label>
            <div class="calc-radio-group cols-3">
              <label class="calc-radio-card ${factor === 20 ? 'active' : ''}" id="cardDrop20" onclick="window.clinicalHub.setDropFactor(20)">
                <span class="calc-radio-title">Dây thường (20 g/ml)</span>
                <span class="calc-radio-sub">Dịch truyền người lớn</span>
              </label>
              <label class="calc-radio-card ${factor === 15 ? 'active' : ''}" id="cardDrop15" onclick="window.clinicalHub.setDropFactor(15)">
                <span class="calc-radio-title">Dây truyền máu (15 g/ml)</span>
                <span class="calc-radio-sub">Máu / Chế phẩm máu</span>
              </label>
              <label class="calc-radio-card ${factor === 60 ? 'active' : ''}" id="cardDrop60" onclick="window.clinicalHub.setDropFactor(60)">
                <span class="calc-radio-title">Vi giọt (60 g/ml)</span>
                <span class="calc-radio-sub">Nhi khoa / truyền chậm</span>
              </label>
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="dripResultBox"></div>
        ${this.renderToolActions('drip', 'resetDrip', 'Sao chép Y lệnh')}
      </div>
    `;
  }

  setDripMode(mode) {
    this.state.dripMode = mode;
    this.renderActiveTool();
  }

  setDripVol(vol) {
    const input = document.getElementById('dripVol');
    if (input) {
      input.value = vol;
      document.querySelectorAll('#dripVolChips .calc-chip').forEach(c => {
        c.classList.toggle('active', c.textContent.trim() === `${vol} ml`);
      });
      this.calcDripRate();
    }
  }

  setDripHours(h) {
    const input = document.getElementById('dripTime');
    const unit = document.getElementById('dripTimeUnit');
    if (input) input.value = h;
    if (unit) unit.value = 'hours';
    document.querySelectorAll('#dripTimeChips .calc-chip').forEach(c => {
      c.classList.toggle('active', c.textContent.trim() === `${h}h`);
    });
    this.calcDripRate();
  }

  setDripRateInput(r) {
    const input = document.getElementById('dripRateInput');
    if (input) input.value = r;
    document.querySelectorAll('#dripRateChips .calc-chip').forEach(c => {
      c.classList.toggle('active', c.textContent.trim() === `${r} g/p`);
    });
    this.calcDripRate();
  }

  setDropFactor(factor) {
    this.state.dripFactor = factor;
    [15, 20, 60].forEach(f => {
      document.getElementById(`cardDrop${f}`)?.classList.toggle('active', factor === f);
    });
    this.calcDripRate();
  }

  formatEndTime(minutesFromNow) {
    const end = new Date(Date.now() + minutesFromNow * 60000);
    const hh = String(end.getHours()).padStart(2, '0');
    const mm = String(end.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  calcDripRate() {
    const vol = parseFloat(document.getElementById('dripVol')?.value) || 0;
    const factor = this.state.dripFactor || 20;
    const resBox = document.getElementById('dripResultBox');
    if (!resBox) return;

    this.setResultSeverity(resBox, 'res-mild');

    if (this.state.dripMode === 'rate') {
      const timeVal = parseFloat(document.getElementById('dripTime')?.value) || 0;
      const unit = document.getElementById('dripTimeUnit')?.value || 'hours';

      if (vol <= 0 || timeVal <= 0) {
        resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập thể tích và thời gian hợp lệ</div>`;
        this.lastResults.drip = '';
        return;
      }

      const totalMinutes = unit === 'hours' ? timeVal * 60 : timeVal;
      const totalHours = unit === 'hours' ? timeVal : timeVal / 60;
      const dropsPerMin = Math.round((vol * factor) / totalMinutes);
      const mlPerHour = Math.round((vol / totalHours) * 10) / 10;
      const secPerDrop = dropsPerMin > 0 ? (60 / dropsPerMin).toFixed(1) : '—';
      const endTimeStr = this.formatEndTime(totalMinutes);

      const copyText = `Truyền TM ${vol}ml / ${timeVal} ${unit === 'hours' ? 'giờ' : 'phút'} → ${dropsPerMin} giọt/phút (${mlPerHour} ml/h, dây ${factor} g/ml)`;
      this.lastResults.drip = copyText;

      resBox.innerHTML = `
        <div class="calc-result-main res-mild">
          <span class="calc-result-val">${dropsPerMin}</span>
          <span class="calc-result-unit">giọt / phút</span>
        </div>
        <div class="calc-result-details">
          <span class="calc-badge-res">💧 ${mlPerHour} ml / giờ</span>
          <span class="calc-badge-res">⏱️ ~${secPerDrop} giây / giọt</span>
          <span class="calc-badge-res">🕒 Dự kiến xong: ${endTimeStr}</span>
        </div>
        ${this.renderCopyPreview(copyText)}
      `;
    } else {
      const rate = parseFloat(document.getElementById('dripRateInput')?.value) || 0;
      if (vol <= 0 || rate <= 0) {
        resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập thể tích và tốc độ giọt/phút hợp lệ</div>`;
        this.lastResults.drip = '';
        return;
      }

      const totalMinutes = Math.round((vol * factor) / rate);
      const hours = Math.floor(totalMinutes / 60);
      const mins = totalMinutes % 60;
      const mlPerHour = Math.round(((rate * 60) / factor) * 10) / 10;
      const durationStr = hours > 0 ? `${hours} giờ ${mins > 0 ? `${mins} phút` : ''}`.trim() : `${mins} phút`;
      const endTimeStr = this.formatEndTime(totalMinutes);

      const copyText = `Truyền TM ${vol}ml tốc độ ${rate} giọt/phút (${mlPerHour} ml/h, dây ${factor} g/ml) → hết trong ${durationStr} (xong ~${endTimeStr})`;
      this.lastResults.drip = copyText;

      resBox.innerHTML = `
        <div class="calc-result-main res-mild">
          <span class="calc-result-val">${durationStr}</span>
        </div>
        <div class="calc-result-details">
          <span class="calc-badge-res">💧 ${mlPerHour} ml / giờ</span>
          <span class="calc-badge-res">🕒 Dự kiến xong: ${endTimeStr}</span>
          <span class="calc-badge-res">🧪 ${vol} ml ở ${rate} g/p</span>
        </div>
        ${this.renderCopyPreview(copyText)}
      `;
    }
  }

  resetDrip() {
    this.state.dripMode = 'rate';
    this.state.dripFactor = 20;
    this.renderActiveTool();
  }

  // ============================================================================
  // 2. ĐỘ THANH THẢI THẬN COCKCROFT-GAULT (CrCl)
  // ============================================================================
  templateToolCrCl() {
    const g = this.state.crclGender;
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🧪 Chức Năng Thận Cockcroft-Gault (CrCl)</div>
          <div class="calc-subtitle">Ước tính độ thanh thải Creatinine phục vụ hiệu chỉnh liều kháng sinh &amp; thuốc thải qua thận</div>
        </div>

        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label">Tuổi (năm):</label>
            <input type="number" id="crclAge" class="calc-input" value="65" min="15" max="120" oninput="window.clinicalHub.calcCrCl()">
          </div>

          <div class="calc-form-group">
            <label class="calc-label">Giới tính:</label>
            <div class="calc-input-row">
              <button type="button" class="calc-chip calc-chip-lg ${g === 'male' ? 'active' : ''}" id="btnCrclMale" onclick="window.clinicalHub.setCrclGender('male')">👨 Nam</button>
              <button type="button" class="calc-chip calc-chip-lg ${g === 'female' ? 'active' : ''}" id="btnCrclFemale" onclick="window.clinicalHub.setCrclGender('female')">👩 Nữ (×0.85)</button>
            </div>
          </div>

          <div class="calc-form-group">
            <label class="calc-label">Cân nặng (kg):</label>
            <input type="number" id="crclWeight" class="calc-input" value="55" min="20" max="250" oninput="window.clinicalHub.calcCrCl()">
          </div>

          <div class="calc-form-group">
            <label class="calc-label">Creatinine huyết thanh:</label>
            <div class="calc-input-row">
              <input type="number" id="crclScr" class="calc-input" value="120" min="5" max="2500" step="any" style="flex: 1;" oninput="window.clinicalHub.calcCrCl()">
              <select id="crclScrUnit" class="calc-select" style="width: 105px;" onchange="window.clinicalHub.handleScrUnitChange('crclScr', 'crclScrUnit', 'calcCrCl')">
                <option value="umol" selected>μmol/L</option>
                <option value="mgdl">mg/dL</option>
              </select>
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="crclResultBox"></div>
        ${this.renderToolActions('crcl', 'resetCrCl', 'Sao chép CrCl')}
      </div>
    `;
  }

  setCrclGender(gender) {
    this.state.crclGender = gender;
    document.getElementById('btnCrclMale')?.classList.toggle('active', gender === 'male');
    document.getElementById('btnCrclFemale')?.classList.toggle('active', gender === 'female');
    this.calcCrCl();
  }

  handleScrUnitChange(inputId, unitId, calcFnName) {
    const unit = document.getElementById(unitId)?.value;
    const input = document.getElementById(inputId);
    if (!input) return;
    const val = parseFloat(input.value) || 0;
    if (val > 0) {
      input.value = unit === 'mgdl' ? (val / 88.4).toFixed(2) : Math.round(val * 88.4);
    }
    this[calcFnName]?.();
  }

  calcCrCl() {
    const age = parseFloat(document.getElementById('crclAge')?.value) || 0;
    const gender = this.state.crclGender || 'male';
    const weight = parseFloat(document.getElementById('crclWeight')?.value) || 0;
    const scr = parseFloat(document.getElementById('crclScr')?.value) || 0;
    const unit = document.getElementById('crclScrUnit')?.value || 'umol';

    const resBox = document.getElementById('crclResultBox');
    if (!resBox) return;

    if (age <= 0 || weight <= 0 || scr <= 0) {
      resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập đầy đủ tuổi, cân nặng và Creatinine</div>`;
      this.lastResults.crcl = '';
      return;
    }

    const scrMgDl = Math.max(0.1, unit === 'umol' ? scr / 88.4 : scr);
    let crcl = ((140 - age) * weight) / (72 * scrMgDl);
    if (gender === 'female') crcl *= 0.85;
    crcl = Math.max(0, Math.round(crcl * 10) / 10);

    let stage = '', stageClass = '', doseAdvice = '', quickTable = '';

    if (crcl >= 90) {
      stage = 'Bình thường (G1)';
      stageClass = 'res-good';
      doseAdvice = 'Dùng liều chuẩn bình thường theo phác đồ.';
      quickTable = 'Meropenem 1g q8h • Levofloxacin 750mg q24h • Piperacillin/Tazo 4.5g q6-8h';
    } else if (crcl >= 60) {
      stage = 'Giảm nhẹ (G2)';
      stageClass = 'res-mild';
      doseAdvice = 'Đa số kháng sinh giữ liều chuẩn; lưu ý theo dõi độc thận với Aminoglycoside / Vancomycin / Colistin.';
      quickTable = 'Meropenem 1g q8h • Levofloxacin 750mg q24h • Ceftazidime 2g q8h';
    } else if (crcl >= 30) {
      stage = 'Suy thận trung bình (G3)';
      stageClass = 'res-moderate';
      doseAdvice = 'Cần giãn khoảng cách hoặc giảm 25–50% liều kháng sinh thải trừ qua thận.';
      quickTable = 'Meropenem 1g q12h • Levofloxacin 750mg q48h (CrCl<50) • Ceftazidime 1–2g q12h';
    } else if (crcl >= 15) {
      stage = 'Suy thận nặng (G4)';
      stageClass = 'res-severe';
      doseAdvice = 'Giảm liều mạnh (50–75%), giãn liều tối đa, tránh thuốc độc thận (NSAID, Aminoglycoside).';
      quickTable = 'Meropenem 500mg q12h • Levofloxacin 750mg nạp → 500mg q48h • Ceftazidime 1g q24h';
    } else {
      stage = 'Suy thận giai đoạn cuối (G5)';
      stageClass = 'res-critical';
      doseAdvice = 'Chỉnh liều theo phác đồ lọc máu / chạy thận nhân tạo định kỳ (bổ sung liều sau lọc nếu cần).';
      quickTable = 'Meropenem 500mg q24h (sau HD) • Ceftazidime 0.5–1g q24–48h • Hội chẩn Dược lâm sàng';
    }

    this.setResultSeverity(resBox, stageClass);
    const copyText = `CrCl (Cockcroft-Gault) = ${crcl} ml/phút (${stage}; ${gender === 'male' ? 'Nam' : 'Nữ'} ${age}t, ${weight}kg, Scr ${scr} ${unit === 'umol' ? 'μmol/L' : 'mg/dL'}).`;
    this.lastResults.crcl = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${stageClass}">
        <span class="calc-result-val">${crcl}</span>
        <span class="calc-result-unit">ml / phút</span>
      </div>
      <div class="calc-stage-title ${stageClass}">📌 ${stage}</div>
      <div class="calc-advice-box">
        <div>💡 <strong>Khuyến cáo:</strong> ${doseAdvice}</div>
        <div class="calc-ref-line">💊 <strong>Gợi ý tham khảo:</strong> ${quickTable}</div>
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetCrCl() {
    this.state.crclGender = 'male';
    this.renderActiveTool();
  }

  // ============================================================================
  // 3. ĐỘ LỌC CẦU THẬN eGFR (CKD-EPI 2021) - MỚI
  // ============================================================================
  templateToolEgfr() {
    const g = this.state.egfrGender;
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🫘 Độ Lọc Cầu Thận Ước Tính eGFR (CKD-EPI 2021)</div>
          <div class="calc-subtitle">Công thức chuẩn KDIGO hiện hành (không dùng hệ số chủng tộc) đánh giá giai đoạn bệnh thận mạn</div>
        </div>

        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label">Tuổi (năm):</label>
            <input type="number" id="egfrAge" class="calc-input" value="60" min="18" max="120" oninput="window.clinicalHub.calcEgfr()">
          </div>

          <div class="calc-form-group">
            <label class="calc-label">Giới tính:</label>
            <div class="calc-input-row">
              <button type="button" class="calc-chip calc-chip-lg ${g === 'male' ? 'active' : ''}" id="btnEgfrMale" onclick="window.clinicalHub.setEgfrGender('male')">👨 Nam</button>
              <button type="button" class="calc-chip calc-chip-lg ${g === 'female' ? 'active' : ''}" id="btnEgfrFemale" onclick="window.clinicalHub.setEgfrGender('female')">👩 Nữ</button>
            </div>
          </div>

          <div class="calc-form-group" style="grid-column: 1 / -1;">
            <label class="calc-label">Creatinine huyết thanh:</label>
            <div class="calc-input-row">
              <input type="number" id="egfrScr" class="calc-input" value="95" min="10" max="2500" step="any" style="flex: 1;" oninput="window.clinicalHub.calcEgfr()">
              <select id="egfrScrUnit" class="calc-select" style="width: 110px;" onchange="window.clinicalHub.handleScrUnitChange('egfrScr', 'egfrScrUnit', 'calcEgfr')">
                <option value="umol" selected>μmol/L</option>
                <option value="mgdl">mg/dL</option>
              </select>
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="egfrResultBox"></div>
        ${this.renderToolActions('egfr', 'resetEgfr', 'Sao chép eGFR')}
      </div>
    `;
  }

  setEgfrGender(gender) {
    this.state.egfrGender = gender;
    document.getElementById('btnEgfrMale')?.classList.toggle('active', gender === 'male');
    document.getElementById('btnEgfrFemale')?.classList.toggle('active', gender === 'female');
    this.calcEgfr();
  }

  calcEgfr() {
    const age = parseFloat(document.getElementById('egfrAge')?.value) || 0;
    const scr = parseFloat(document.getElementById('egfrScr')?.value) || 0;
    const unit = document.getElementById('egfrScrUnit')?.value || 'umol';
    const gender = this.state.egfrGender || 'male';
    const resBox = document.getElementById('egfrResultBox');
    if (!resBox) return;

    if (age < 18 || scr <= 0) {
      resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập tuổi (≥ 18) và Creatinine hợp lệ</div>`;
      this.lastResults.egfr = '';
      return;
    }

    const scrMgDl = Math.max(0.1, unit === 'umol' ? scr / 88.4 : scr);
    const kappa = gender === 'female' ? 0.7 : 0.9;
    const alpha = gender === 'female' ? -0.241 : -0.302;
    const sexMult = gender === 'female' ? 1.012 : 1.0;

    const ratio = scrMgDl / kappa;
    const egfr = Math.round(
      142 * Math.pow(Math.min(ratio, 1), alpha) * Math.pow(Math.max(ratio, 1), -1.200) * Math.pow(0.9938, age) * sexMult * 10
    ) / 10;

    let stage = '', stageClass = '', advice = '';
    if (egfr >= 90) {
      stage = 'G1 — Bình thường hoặc tăng (≥ 90)';
      stageClass = 'res-good';
      advice = 'Chức năng lọc cầu thận bình thường (chỉ chẩn đoán CKD nếu kèm đạm niệu/tổn thương cấu trúc thận > 3 tháng).';
    } else if (egfr >= 60) {
      stage = 'G2 — Giảm nhẹ (60 – 89)';
      stageClass = 'res-mild';
      advice = 'Theo dõi định kỳ, kiểm soát tốt huyết áp và đường huyết. Kiểm tra tỉ số ACR niệu nếu có bệnh nền.';
    } else if (egfr >= 45) {
      stage = 'G3a — Giảm nhẹ đến trung bình (45 – 59)';
      stageClass = 'res-moderate';
      advice = 'Hạn chế NSAID, thận trọng thuốc cản quang iod, đánh giá chỉnh liều thuốc (Metformin, SGLT2i, kháng sinh).';
    } else if (egfr >= 30) {
      stage = 'G3b — Giảm trung bình đến nặng (30 – 44)';
      stageClass = 'res-moderate';
      advice = 'Giảm liều Metformin (tối đa 1000mg/ngày), chỉnh liều kháng sinh, theo dõi Kali, thiếu máu và toan chuyển hóa.';
    } else if (egfr >= 15) {
      stage = 'G4 — Giảm nặng (15 – 29)';
      stageClass = 'res-severe';
      advice = 'Ngưng Metformin, tránh hoàn toàn NSAID và thuốc độc thận, hội chẩn chuyên khoa Nội Thận.';
    } else {
      stage = 'G5 — Suy thận giai đoạn cuối (< 15)';
      stageClass = 'res-critical';
      advice = 'Suy thận nặng, đánh giá chỉ định điều trị thay thế thận (lọc máu / lọc màng bụng).';
    }

    this.setResultSeverity(resBox, stageClass);
    const copyText = `eGFR (CKD-EPI 2021) = ${egfr} ml/phút/1.73m² (${stage}; Scr ${scr} ${unit === 'umol' ? 'μmol/L' : 'mg/dL'}).`;
    this.lastResults.egfr = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${stageClass}">
        <span class="calc-result-val">${egfr}</span>
        <span class="calc-result-unit">ml/phút/1.73m²</span>
      </div>
      <div class="calc-stage-title ${stageClass}">📌 KDIGO ${stage}</div>
      <div class="calc-advice-box">
        <div>💡 <strong>Đánh giá lâm sàng:</strong> ${advice}</div>
        <div class="calc-ref-line">ℹ️ Lưu ý: eGFR áp dụng khi Creatinine ổn định (không dùng chính xác trong tổn thương thận cấp AKI đang diễn tiến).</div>
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetEgfr() {
    this.state.egfrGender = 'male';
    this.renderActiveTool();
  }

  // ============================================================================
  // 4. HIỆU CHỈNH NATRI (ĐƯỜNG HUYẾT) & CALCI (ALBUMIN) - MỚI
  // ============================================================================
  templateToolElectrolytes() {
    const tab = this.state.elecTab;
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🧂 Hiệu Chỉnh Điện Giải: Na⁺ (Tăng Đường Huyết) &amp; Ca²⁺ (Albumin)</div>
          <div class="calc-subtitle">Phân biệt hạ Natri giả do tăng đường huyết (DKA/HHS) và hạ Calci giả do hạ Albumin máu</div>
        </div>

        <div class="calc-segmented-tabs">
          <button type="button" class="calc-seg-tab ${tab === 'na' ? 'active' : ''}"
            onclick="window.clinicalHub.setElecTab('na')">🍬 Na⁺ hiệu chỉnh (Glucose)</button>
          <button type="button" class="calc-seg-tab ${tab === 'ca' ? 'active' : ''}"
            onclick="window.clinicalHub.setElecTab('ca')">🦴 Ca²⁺ hiệu chỉnh (Albumin)</button>
        </div>

        ${tab === 'na' ? `
          <div class="calc-grid">
            <div class="calc-form-group">
              <label class="calc-label">Na⁺ máu đo được (mmol/L):</label>
              <input type="number" id="elecNa" class="calc-input" value="128" min="90" max="190" step="0.5" oninput="window.clinicalHub.calcElectrolytes()">
            </div>
            <div class="calc-form-group">
              <label class="calc-label">Đường huyết (Glucose):</label>
              <div class="calc-input-row">
                <input type="number" id="elecGlu" class="calc-input" value="22" min="1" max="1500" step="0.1" style="flex: 1;" oninput="window.clinicalHub.calcElectrolytes()">
                <select id="elecGluUnit" class="calc-select" style="width: 105px;" onchange="window.clinicalHub.handleGluUnitChange()">
                  <option value="mmol" selected>mmol/L</option>
                  <option value="mgdl">mg/dL</option>
                </select>
              </div>
            </div>
          </div>
        ` : `
          <div class="calc-grid">
            <div class="calc-form-group">
              <label class="calc-label">Calci toàn phần đo được:</label>
              <div class="calc-input-row">
                <input type="number" id="elecCa" class="calc-input" value="1.95" min="0.5" max="20" step="0.05" style="flex: 1;" oninput="window.clinicalHub.calcElectrolytes()">
                <select id="elecCaUnit" class="calc-select" style="width: 105px;" onchange="window.clinicalHub.handleCaUnitChange()">
                  <option value="mmol" selected>mmol/L</option>
                  <option value="mgdl">mg/dL</option>
                </select>
              </div>
            </div>
            <div class="calc-form-group">
              <label class="calc-label">Albumin huyết thanh:</label>
              <div class="calc-input-row">
                <input type="number" id="elecAlb" class="calc-input" value="28" min="5" max="65" step="0.5" style="flex: 1;" oninput="window.clinicalHub.calcElectrolytes()">
                <select id="elecAlbUnit" class="calc-select" style="width: 90px;" onchange="window.clinicalHub.handleAlbUnitChange()">
                  <option value="gl" selected>g/L</option>
                  <option value="gdl">g/dL</option>
                </select>
              </div>
            </div>
          </div>
        `}

        <div class="calc-result-box" id="elecResultBox"></div>
        ${this.renderToolActions('electrolytes', 'resetElectrolytes', 'Sao chép Kết quả')}
      </div>
    `;
  }

  setElecTab(tab) {
    this.state.elecTab = tab;
    this.renderActiveTool();
  }

  handleGluUnitChange() {
    const unit = document.getElementById('elecGluUnit')?.value;
    const input = document.getElementById('elecGlu');
    if (!input) return;
    const v = parseFloat(input.value) || 0;
    if (v > 0) input.value = unit === 'mgdl' ? Math.round(v * 18) : (v / 18).toFixed(1);
    this.calcElectrolytes();
  }

  handleCaUnitChange() {
    const unit = document.getElementById('elecCaUnit')?.value;
    const input = document.getElementById('elecCa');
    if (!input) return;
    const v = parseFloat(input.value) || 0;
    if (v > 0) input.value = unit === 'mgdl' ? (v * 4).toFixed(2) : (v / 4).toFixed(2);
    this.calcElectrolytes();
  }

  handleAlbUnitChange() {
    const unit = document.getElementById('elecAlbUnit')?.value;
    const input = document.getElementById('elecAlb');
    if (!input) return;
    const v = parseFloat(input.value) || 0;
    if (v > 0) input.value = unit === 'gdl' ? (v / 10).toFixed(1) : Math.round(v * 10);
    this.calcElectrolytes();
  }

  calcElectrolytes() {
    const resBox = document.getElementById('elecResultBox');
    if (!resBox) return;

    if (this.state.elecTab === 'na') {
      const na = parseFloat(document.getElementById('elecNa')?.value) || 0;
      const glu = parseFloat(document.getElementById('elecGlu')?.value) || 0;
      const unit = document.getElementById('elecGluUnit')?.value || 'mmol';

      if (na <= 0 || glu <= 0) {
        resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập Na⁺ và Glucose hợp lệ</div>`;
        this.lastResults.electrolytes = '';
        return;
      }

      const gluMgDl = unit === 'mmol' ? glu * 18.018 : glu;
      const gluMmol = unit === 'mmol' ? glu : glu / 18.018;
      const excess100 = Math.max(0, (gluMgDl - 100) / 100);
      const naKatz = Math.round((na + 1.6 * excess100) * 10) / 10;
      const naHillier = Math.round((na + 2.4 * excess100) * 10) / 10;
      const primary = gluMgDl > 400 ? naHillier : naKatz;
      const methodLabel = gluMgDl > 400 ? 'Hillier (+2.4 — Glucose > 22.2 mmol/L)' : 'Katz (+1.6)';
      const tonicity = Math.round((2 * na + gluMmol) * 10) / 10;
      const tonicTag = tonicity >= 320 ? '⚠️ Rất cao (HHS)' : (tonicity > 295 ? 'Ưu trương' : (tonicity < 275 ? 'Nhược trương' : 'Đẳng trương'));

      let evalText = '', cls = '', advice = '';
      if (primary < 135) {
        evalText = primary < 125 ? '🚨 HẠ NATRI THẬT MỨC ĐỘ NẶNG (< 125)' : '⚠️ HẠ NATRI THẬT (125 – 134)';
        cls = primary < 125 ? 'res-critical' : 'res-moderate';
        advice = 'Ngay cả sau hiệu chỉnh đường huyết, bệnh nhân vẫn hạ Na⁺ thật. Đánh giá thể tích dịch ngoại bào & tránh tăng Na⁺ quá 8–10 mmol/L trong 24h.';
      } else if (primary <= 145) {
        evalText = '🟢 NATRI HIỆU CHỈNH BÌNH THƯỜNG (135 – 145)';
        cls = 'res-good';
        advice = 'Hạ Na⁺ đo được là do pha loãng tăng áp lực thẩm thấu (tăng Glucose). Khi điều trị Insulin hạ đường huyết, Na⁺ sẽ tự tăng trở lại.';
      } else {
        evalText = '🚨 TĂNG NATRI THẬT (> 145 mmol/L)';
        cls = 'res-critical';
        advice = 'Bệnh nhân mất nước tự do nặng (thường gặp trong HHS/DKA). Cân nhắc dịch nhược trương NaCl 0.45% sau giai đoạn hồi sức dịch ban đầu.';
      }

      this.setResultSeverity(resBox, cls);
      const copyText = `Na⁺ hiệu chỉnh = ${primary} mmol/L (${methodLabel}; Na⁺ đo ${na}, Glucose ${glu} ${unit === 'mmol' ? 'mmol/L' : 'mg/dL'}; Tonicity ${tonicity} mOsm/kg) — ${this.stripLeadingEmoji(evalText)}.`;
      this.lastResults.electrolytes = copyText;

      resBox.innerHTML = `
        <div class="calc-result-main ${cls}">
          <span class="calc-result-val">${primary}</span>
          <span class="calc-result-unit">mmol/L (${gluMgDl > 400 ? 'Hillier' : 'Katz'})</span>
        </div>
        <div class="calc-result-details">
          <span class="calc-badge-res">Katz (+1.6): ${naKatz} mmol/L</span>
          <span class="calc-badge-res">Hillier (+2.4): ${naHillier} mmol/L</span>
          <span class="calc-badge-res">Tonicity (2Na+Glu): ${tonicity} mOsm/kg (${tonicTag})</span>
        </div>
        <div class="calc-stage-title ${cls}">${evalText}</div>
        <div class="calc-advice-box">💡 <strong>Biện luận:</strong> ${advice}</div>
        ${this.renderCopyPreview(copyText)}
      `;
    } else {
      const ca = parseFloat(document.getElementById('elecCa')?.value) || 0;
      const caUnit = document.getElementById('elecCaUnit')?.value || 'mmol';
      const alb = parseFloat(document.getElementById('elecAlb')?.value) || 0;
      const albUnit = document.getElementById('elecAlbUnit')?.value || 'gl';

      if (ca <= 0 || alb <= 0) {
        resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập Calci và Albumin hợp lệ</div>`;
        this.lastResults.electrolytes = '';
        return;
      }

      const caMmol = caUnit === 'mgdl' ? ca / 4 : ca;
      const albGL = albUnit === 'gdl' ? alb * 10 : alb;
      const caCorrMmol = Math.round((caMmol + 0.02 * (40 - albGL)) * 100) / 100;
      const caCorrMgDl = Math.round((caCorrMmol * 4) * 100) / 100;

      let evalText = '', cls = '', advice = '';
      if (caCorrMmol < 2.1) {
        evalText = caCorrMmol < 1.9 ? '🚨 HẠ CALCI MÁU THẬT NẶNG (< 1.9 mmol/L)' : '⚠️ HẠ CALCI MÁU THẬT (1.9 – 2.09 mmol/L)';
        cls = caCorrMmol < 1.9 ? 'res-critical' : 'res-moderate';
        advice = 'Khám dấu Chvostek/Trousseau, kiểm tra ECG (QT kéo dài) và Magie máu. Cân nhắc bù Calci Gluconate TM nếu có triệu chứng.';
      } else if (caCorrMmol <= 2.6) {
        evalText = '🟢 CALCI HIỆU CHỈNH BÌNH THƯỜNG (2.10 – 2.60 mmol/L)';
        cls = 'res-good';
        advice = 'Calci toàn phần thấp chỉ là hạ Calci giả do giảm Albumin máu. Không cần bù Calci nếu không có triệu chứng lâm sàng.';
      } else {
        evalText = '🚨 TĂNG CALCI MÁU THẬT (> 2.60 mmol/L)';
        cls = 'res-critical';
        advice = 'Tìm nguyên nhân tăng Calci máu (cường cận giáp, ác tính, ngộ độc vitamin D). Nếu > 3.0 mmol/L cần truyền NaCl 0.9% tích cực.';
      }

      this.setResultSeverity(resBox, cls);
      const copyText = `Ca²⁺ hiệu chỉnh (Payne) = ${caCorrMmol} mmol/L (${caCorrMgDl} mg/dL; Ca đo ${ca} ${caUnit === 'mmol' ? 'mmol/L' : 'mg/dL'}, Albumin ${alb} ${albUnit === 'gl' ? 'g/L' : 'g/dL'}).`;
      this.lastResults.electrolytes = copyText;

      resBox.innerHTML = `
        <div class="calc-result-main ${cls}">
          <span class="calc-result-val">${caCorrMmol}</span>
          <span class="calc-result-unit">mmol/L (${caCorrMgDl} mg/dL)</span>
        </div>
        <div class="calc-stage-title ${cls}">${evalText}</div>
        <div class="calc-advice-box">💡 <strong>Biện luận:</strong> ${advice}</div>
        ${this.renderCopyPreview(copyText)}
      `;
    }
  }

  resetElectrolytes() {
    this.renderActiveTool();
  }

  // ============================================================================
  // 5. BMI, IBW, AdjBW & BSA
  // ============================================================================
  templateToolBmi() {
    const g = this.state.bmiGender;
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">⚖️ BMI, Cân Nặng Lý Tưởng (IBW), Hiệu Chỉnh (AdjBW) &amp; BSA</div>
          <div class="calc-subtitle">Phân loại WHO Châu Á + Devine IBW + Adjusted BW (tính dịch/thuốc người béo phì) + BSA Mosteller</div>
        </div>

        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label">Chiều cao (cm):</label>
            <input type="number" id="bmiHeight" class="calc-input" value="165" min="100" max="220" oninput="window.clinicalHub.calcBmi()">
          </div>

          <div class="calc-form-group">
            <label class="calc-label">Cân nặng thực tế (kg):</label>
            <input type="number" id="bmiWeight" class="calc-input" value="62" min="20" max="250" oninput="window.clinicalHub.calcBmi()">
          </div>

          <div class="calc-form-group" style="grid-column: 1 / -1;">
            <label class="calc-label">Giới tính (tính IBW &amp; AdjBW):</label>
            <div class="calc-input-row">
              <button type="button" class="calc-chip calc-chip-lg ${g === 'male' ? 'active' : ''}" id="btnBmiMale" onclick="window.clinicalHub.setBmiGender('male')">👨 Nam</button>
              <button type="button" class="calc-chip calc-chip-lg ${g === 'female' ? 'active' : ''}" id="btnBmiFemale" onclick="window.clinicalHub.setBmiGender('female')">👩 Nữ</button>
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="bmiResultBox"></div>
        ${this.renderToolActions('bmi', 'resetBmi', 'Sao chép BMI/IBW')}
      </div>
    `;
  }

  setBmiGender(gender) {
    this.state.bmiGender = gender;
    document.getElementById('btnBmiMale')?.classList.toggle('active', gender === 'male');
    document.getElementById('btnBmiFemale')?.classList.toggle('active', gender === 'female');
    this.calcBmi();
  }

  calcBmi() {
    const h = parseFloat(document.getElementById('bmiHeight')?.value) || 0;
    const w = parseFloat(document.getElementById('bmiWeight')?.value) || 0;
    const gender = this.state.bmiGender || 'male';
    const resBox = document.getElementById('bmiResultBox');
    if (!resBox) return;

    if (h <= 0 || w <= 0) {
      resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập chiều cao và cân nặng hợp lệ</div>`;
      this.lastResults.bmi = '';
      return;
    }

    const hM = h / 100;
    const bmi = Math.round((w / (hM * hM)) * 10) / 10;
    const baseIbw = gender === 'male' ? 50 : 45.5;
    const ibw = Math.round(Math.max(30, baseIbw + 0.9 * (h - 152.4)) * 10) / 10;
    const adjBw = Math.round((ibw + 0.4 * (w - ibw)) * 10) / 10;
    const bsa = Math.round(Math.sqrt((h * w) / 3600) * 100) / 100;

    let category = '', catClass = '';
    if (bmi < 18.5) { category = 'Gầy / Thiếu cân'; catClass = 'res-mild'; }
    else if (bmi <= 22.9) { category = 'Bình thường (Châu Á)'; catClass = 'res-good'; }
    else if (bmi <= 24.9) { category = 'Thừa cân'; catClass = 'res-moderate'; }
    else if (bmi <= 29.9) { category = 'Béo phì Độ I'; catClass = 'res-severe'; }
    else { category = 'Béo phì Độ II (Nặng)'; catClass = 'res-critical'; }

    this.setResultSeverity(resBox, catClass);
    const adjNote = w > ibw * 1.2 ? `, AdjBW: ${adjBw} kg` : '';
    const copyText = `BMI = ${bmi} kg/m² (${category}; ${h}cm, ${w}kg) | IBW: ${ibw} kg${adjNote} | BSA: ${bsa} m².`;
    this.lastResults.bmi = copyText;

    resBox.innerHTML = `
      <div class="calc-metrics-grid">
        <div class="calc-metric-card">
          <div class="calc-metric-lbl">BMI</div>
          <div class="calc-metric-val ${catClass}">${bmi}</div>
          <div class="calc-metric-sub">${category}</div>
        </div>
        <div class="calc-metric-card">
          <div class="calc-metric-lbl">IBW (Lý tưởng)</div>
          <div class="calc-metric-val res-good">${ibw} <small>kg</small></div>
          <div class="calc-metric-sub">Công thức Devine</div>
        </div>
        <div class="calc-metric-card">
          <div class="calc-metric-lbl">AdjBW (Hiệu chỉnh)</div>
          <div class="calc-metric-val res-mild">${adjBw} <small>kg</small></div>
          <div class="calc-metric-sub">${w > ibw * 1.2 ? 'Nên dùng tính dịch/KS' : 'Khi thừa cân >20%'}</div>
        </div>
        <div class="calc-metric-card">
          <div class="calc-metric-lbl">BSA (Mosteller)</div>
          <div class="calc-metric-val">${bsa} <small>m²</small></div>
          <div class="calc-metric-sub">Diện tích da</div>
        </div>
      </div>
      <div class="calc-advice-box">💡 <strong>Ứng dụng:</strong> Ở BN thừa cân/béo phì (SXH Dengue, thở máy, Aminoglycoside), dùng <strong>IBW (${ibw} kg)</strong> hoặc <strong>AdjBW (${adjBw} kg)</strong> thay cân nặng thực tế để tránh quá tải dịch &amp; quá liều thuốc.</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetBmi() {
    this.state.bmiGender = 'male';
    this.renderActiveTool();
  }

  // ============================================================================
  // 6. KHOẢNG TRỐNG ANION (AG + AG HIỆU CHỈNH ALBUMIN + WINTER + DELTA-DELTA)
  // ============================================================================
  templateToolAnionGap() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">⚡ Khoảng Trống Anion (AG), Công Thức Winter &amp; Delta–Delta</div>
          <div class="calc-subtitle">Phân biệt toan chuyển hóa tăng AG (GOLDMARK) hay AG bình thường, đánh giá bù trừ hô hấp (Winter) &amp; rối loạn hỗn hợp (Δ/Δ)</div>
        </div>

        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label">Na⁺ (mmol/L):</label>
            <input type="number" id="agNa" class="calc-input" value="138" min="80" max="200" step="0.5" oninput="window.clinicalHub.calcAnionGap()">
          </div>
          <div class="calc-form-group">
            <label class="calc-label">Cl⁻ (mmol/L):</label>
            <input type="number" id="agCl" class="calc-input" value="102" min="50" max="150" step="0.5" oninput="window.clinicalHub.calcAnionGap()">
          </div>
          <div class="calc-form-group">
            <label class="calc-label">HCO₃⁻ (mmol/L):</label>
            <input type="number" id="agHco3" class="calc-input" value="22" min="2" max="60" step="0.5" oninput="window.clinicalHub.calcAnionGap()">
          </div>
          <div class="calc-form-group">
            <label class="calc-label">Albumin huyết thanh (g/L — tùy chọn):</label>
            <input type="number" id="agAlb" class="calc-input" value="" placeholder="Mặc định 40 g/L" min="5" max="65" step="0.5" oninput="window.clinicalHub.calcAnionGap()">
          </div>
          <div class="calc-form-group">
            <label class="calc-label">PaCO₂ khí máu (mmHg — tùy chọn tính Winter):</label>
            <input type="number" id="agPaco2" class="calc-input" value="" placeholder="VD: 30 (nhập khi HCO₃⁻ < 22)" min="5" max="150" step="0.5" oninput="window.clinicalHub.calcAnionGap()">
          </div>
        </div>

        <div class="calc-result-box" id="agResultBox"></div>
        ${this.renderToolActions('anion_gap', 'resetAnionGap', 'Sao chép AG / Winter')}
      </div>
    `;
  }

  calcAnionGap() {
    const na = parseFloat(document.getElementById('agNa')?.value) || 0;
    const cl = parseFloat(document.getElementById('agCl')?.value) || 0;
    const hco3 = parseFloat(document.getElementById('agHco3')?.value) || 0;
    const albRaw = document.getElementById('agAlb')?.value?.trim();
    const alb = albRaw ? parseFloat(albRaw) : null;
    const paco2Raw = document.getElementById('agPaco2')?.value?.trim();
    const paco2 = paco2Raw ? parseFloat(paco2Raw) : null;
    const resBox = document.getElementById('agResultBox');
    if (!resBox) return;

    if (na <= 0 || cl <= 0 || hco3 <= 0) {
      resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập đủ Na⁺, Cl⁻ và HCO₃⁻</div>`;
      this.lastResults.anion_gap = '';
      return;
    }

    const ag = Math.round((na - (cl + hco3)) * 10) / 10;
    const agCorr = alb !== null && !isNaN(alb) && alb > 0
      ? Math.round((ag + 0.25 * (40 - alb)) * 10) / 10
      : null;
    const evalVal = agCorr !== null ? agCorr : ag;

    let evalText = '', evalClass = '', cause = '';
    if (evalVal > 12) {
      evalText = '🚨 TĂNG KHOẢNG TRỐNG ANION (> 12 mmol/L)';
      evalClass = 'res-critical';
      cause = 'Gợi ý Toan chuyển hóa tăng AG (GOLDMARK): Toan Lactic (sốc/sepsis), Nhiễm toan Ceton (DKA), Suy thận ure huyết cao, Ngộ độc (methanol, salicylate, ethylene glycol).';
    } else if (evalVal >= 8) {
      evalText = '🟢 KHOẢNG TRỐNG ANION BÌNH THƯỜNG (8 – 12 mmol/L)';
      evalClass = 'res-good';
      cause = 'Nếu có toan chuyển hóa (HCO₃⁻ < 22): Toan chuyển hóa AG bình thường (NAGMA — tiêu chảy mất HCO₃⁻, truyền nhiều NaCl 0.9%, hoặc RTA). Gợi ý tính thêm Urine Anion Gap (UAG).';
    } else {
      evalText = '📉 KHOẢNG TRỐNG ANION THẤP (< 8 mmol/L)';
      evalClass = 'res-mild';
      cause = 'Thường gặp do hạ Albumin máu (nhập Albumin để hiệu chỉnh!), đa u tủy xương hoặc tăng Lithium/Calci.';
    }

    const extraBadges = [];
    const extraNotes = [];
    const extraCopy = [];

    if (agCorr !== null) {
      extraBadges.push(`<span class="calc-badge-res">AG thô: ${ag} mmol/L</span>`);
      extraBadges.push(`<span class="calc-badge-res">Albumin ${alb} g/L → ${(0.25 * (40 - alb)) >= 0 ? '+' : ''}${Math.round(0.25 * (40 - alb) * 10) / 10} mmol/L</span>`);
    }

    // 1. Công thức Winter: Expected PaCO2 = 1.5 * HCO3 + 8 (± 2) khi toan chuyển hóa (HCO3 < 22)
    if (hco3 < 22) {
      const winMid = Math.round((1.5 * hco3 + 8) * 10) / 10;
      const winLow = Math.round((winMid - 2) * 10) / 10;
      const winHigh = Math.round((winMid + 2) * 10) / 10;
      if (paco2 !== null && !isNaN(paco2) && paco2 > 0) {
        let winStatus = '';
        if (paco2 > winHigh) {
          winStatus = 'Toan hô hấp phối hợp (PaCO₂ cao hơn dự đoán — chú ý suy hô hấp / mệt cơ)';
          if (evalClass === 'res-good' || evalClass === 'res-mild') evalClass = 'res-moderate';
        } else if (paco2 < winLow) {
          winStatus = 'Kiềm hô hấp phối hợp (PaCO₂ thấp hơn dự đoán — VD: sepsis, đau, ngộ độc salicylate)';
          if (evalClass === 'res-good') evalClass = 'res-mild';
        } else {
          winStatus = 'Bù trừ hô hấp thích hợp';
        }
        extraBadges.push(`<span class="calc-badge-res">Winter PaCO₂: ${winLow}–${winHigh} mmHg (Đo: ${paco2})</span>`);
        extraNotes.push(`<strong>Công thức Winter:</strong> PaCO₂ dự đoán = 1,5 × ${hco3} + 8 = <strong>${winMid} ± 2 mmHg</strong> (${winLow}–${winHigh}); thực đo ${paco2} mmHg → <strong>${winStatus}</strong>.`);
        extraCopy.push(`Winter PaCO2 dự đoán ${winMid}±2 vs đo ${paco2} (${winStatus})`);
      } else {
        extraBadges.push(`<span class="calc-badge-res">Winter PaCO₂ dự đoán: ${winLow}–${winHigh} mmHg</span>`);
        extraNotes.push(`<strong>Công thức Winter:</strong> PaCO₂ bù trừ dự đoán = <strong>${winMid} ± 2 mmHg</strong> (${winLow}–${winHigh} mmHg). Nhập PaCO₂ thực đo để kiểm tra rối loạn hô hấp phối hợp.`);
      }
    } else if (paco2 !== null && !isNaN(paco2) && paco2 > 0) {
      extraNotes.push(`<strong>Công thức Winter:</strong> Chỉ áp dụng khi có toan chuyển hóa (HCO₃⁻ &lt; 22 mmol/L).`);
    }

    // 2. Delta-Delta (Delta Ratio = (AG - 12) / (24 - HCO3)) khi tăng AG (> 12)
    if (evalVal > 12) {
      const deltaAg = Math.round((evalVal - 12) * 10) / 10;
      const corrHco3 = Math.round((hco3 + deltaAg) * 10) / 10;
      if (hco3 < 24) {
        const deltaRatio = Math.round((deltaAg / (24 - hco3)) * 100) / 100;
        let ddStatus = '';
        if (deltaRatio < 0.4) {
          ddStatus = 'Toan chuyển hóa AG bình thường (NAGMA) ưu thế kèm tăng AG nhẹ';
        } else if (deltaRatio < 0.8) {
          ddStatus = 'Toan chuyển hóa hỗn hợp (HAGMA + NAGMA, VD: tiêu chảy kèm sốc/lactic hoặc suy thận)';
        } else if (deltaRatio <= 2.0) {
          ddStatus = 'Toan chuyển hóa tăng AG đơn thuần (HAGMA thuần; DKA ~1.0, toan lactic ~1.0–1.6)';
        } else {
          ddStatus = 'HAGMA kèm Kiềm chuyển hóa phối hợp (VD: nôn ói, lợi tiểu) hoặc toan hô hấp mạn bù trừ';
        }
        extraBadges.push(`<span class="calc-badge-res">Delta–Delta (Δ/Δ): ${deltaRatio.toFixed(2)}</span>`);
        extraBadges.push(`<span class="calc-badge-res">HCO₃⁻ ước tính nền: ${corrHco3} mmol/L</span>`);
        extraNotes.push(`<strong>Delta–Delta (ΔAG/ΔHCO₃⁻):</strong> ${deltaAg} / ${(24 - hco3).toFixed(1)} = <strong>${deltaRatio.toFixed(2)}</strong> (HCO₃⁻ cộng bù = ${corrHco3} mmol/L) → <strong>${ddStatus}</strong>.`);
        extraCopy.push(`Delta-Delta = ${deltaRatio.toFixed(2)} (${ddStatus})`);
      } else {
        const ddStatus = 'Toan chuyển hóa tăng AG ẩn kèm Kiềm chuyển hóa phối hợp (hoặc toan hô hấp mạn bù trừ)';
        extraBadges.push(`<span class="calc-badge-res">ΔAG = +${deltaAg} · HCO₃⁻ nền ~${corrHco3}</span>`);
        extraNotes.push(`<strong>Delta–Delta:</strong> AG tăng (+${deltaAg}) nhưng HCO₃⁻ không giảm (${hco3} ≥ 24) → <strong>${ddStatus}</strong>.`);
        extraCopy.push(`ΔAG +${deltaAg} với HCO3 ${hco3} (${ddStatus})`);
      }
    }

    this.setResultSeverity(resBox, evalClass);
    const corrStr = agCorr !== null ? ` | AG hiệu chỉnh (Alb ${alb} g/L) = ${agCorr} mmol/L` : '';
    const extraCopyStr = extraCopy.length ? ` | ${extraCopy.join(' | ')}` : '';
    const copyText = `Anion Gap = ${ag} mmol/L${corrStr} (Na ${na}, Cl ${cl}, HCO3 ${hco3}) — ${this.stripLeadingEmoji(evalText)}${extraCopyStr}.`;
    this.lastResults.anion_gap = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${evalClass}">
        <span class="calc-result-val">${evalVal}</span>
        <span class="calc-result-unit">mmol/L ${agCorr !== null ? '(AG hiệu chỉnh)' : '(AG đo)'}</span>
      </div>
      ${extraBadges.length ? `<div class="calc-result-details">${extraBadges.join('')}</div>` : ''}
      <div class="calc-stage-title ${evalClass}">${evalText}</div>
      <div class="calc-advice-box">
        <div>💡 <strong>Biện luận AG:</strong> ${cause}</div>
        ${extraNotes.map(n => `<div style="margin-top:4px;">• ${n}</div>`).join('')}
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetAnionGap() {
    this.renderActiveTool();
  }

  // ============================================================================
  // 7. HUYẾT ÁP TRUNG BÌNH (MAP), HIỆU ÁP & P/F RATIO (ARDS) - MỚI
  // ============================================================================
  templateToolMapPf() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">❤️‍🩹 Huyết Áp Trung Bình (MAP), Hiệu Áp &amp; Chỉ Số Oxy Hóa (P/F Ratio)</div>
          <div class="calc-subtitle">Đánh giá tưới máu tạng (Sepsis ≥ 65 mmHg), HA kẹp (SXH Dengue ≤ 20 mmHg) &amp; mức độ ARDS (Berlin)</div>
        </div>

        <div class="calc-section-label">1. Huyết động tại giường (MAP &amp; Hiệu áp)</div>
        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label">HA Tâm thu — SBP (mmHg):</label>
            <input type="number" id="mpSbp" class="calc-input" value="105" min="40" max="280" oninput="window.clinicalHub.calcMapPf()">
          </div>
          <div class="calc-form-group">
            <label class="calc-label">HA Tâm trương — DBP (mmHg):</label>
            <input type="number" id="mpDbp" class="calc-input" value="65" min="20" max="180" oninput="window.clinicalHub.calcMapPf()">
          </div>
        </div>

        <div class="calc-section-label" style="margin-top: 4px;">2. Khí máu động mạch — P/F Ratio (Tùy chọn)</div>
        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label">PaO₂ (mmHg):</label>
            <input type="number" id="mpPao2" class="calc-input" value="" placeholder="VD: 85 (để trống nếu chưa có KMĐM)" min="20" max="600" oninput="window.clinicalHub.calcMapPf()">
          </div>
          <div class="calc-form-group">
            <label class="calc-label">FiO₂ (%):</label>
            <div class="calc-quick-chips" id="mpFio2Chips">
              <button type="button" class="calc-chip active" onclick="window.clinicalHub.setFio2(21)">21%</button>
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setFio2(28)">28%</button>
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setFio2(40)">40%</button>
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setFio2(60)">60%</button>
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setFio2(100)">100%</button>
            </div>
            <input type="number" id="mpFio2" class="calc-input" value="21" min="21" max="100" oninput="window.clinicalHub.calcMapPf()">
          </div>
        </div>

        <div class="calc-result-box" id="mpResultBox"></div>
        ${this.renderToolActions('map_pf', 'resetMapPf', 'Sao chép MAP / P/F')}
      </div>
    `;
  }

  setFio2(val) {
    const el = document.getElementById('mpFio2');
    if (el) el.value = val;
    document.querySelectorAll('#mpFio2Chips .calc-chip').forEach(c => {
      c.classList.toggle('active', c.textContent.trim() === `${val}%`);
    });
    this.calcMapPf();
  }

  calcMapPf() {
    const sbp = parseFloat(document.getElementById('mpSbp')?.value) || 0;
    const dbp = parseFloat(document.getElementById('mpDbp')?.value) || 0;
    const pao2Raw = document.getElementById('mpPao2')?.value?.trim();
    const pao2 = pao2Raw ? parseFloat(pao2Raw) : null;
    const fio2 = parseFloat(document.getElementById('mpFio2')?.value) || 21;
    const resBox = document.getElementById('mpResultBox');
    if (!resBox) return;

    if (sbp <= 0 || dbp <= 0 || dbp >= sbp) {
      resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập HA tâm thu > HA tâm trương hợp lệ</div>`;
      this.lastResults.map_pf = '';
      return;
    }

    const map = Math.round(((sbp + 2 * dbp) / 3) * 10) / 10;
    const pp = Math.round((sbp - dbp) * 10) / 10;

    let mapCls = 'res-good', mapStatus = 'Tưới máu ổn định (≥ 65 mmHg)';
    if (map < 65) {
      mapCls = 'res-critical';
      mapStatus = '🚨 Tụt MAP (< 65 mmHg) — Nguy cơ giảm tưới máu tạng!';
    } else if (map > 110) {
      mapCls = 'res-moderate';
      mapStatus = '⚠️ Tăng huyết áp rõ (MAP > 110 mmHg)';
    }

    const isNarrowPP = pp <= 20;
    const ppCls = isNarrowPP ? 'res-critical' : (pp <= 25 ? 'res-moderate' : 'res-good');
    const ppLabel = isNarrowPP ? '🚨 HA KẸP (≤ 20 mmHg — Cảnh báo sốc SXH!)' : (pp <= 25 ? '⚠️ Hiệu áp hẹp (≤ 25 mmHg)' : 'Hiệu áp bình thường');

    let pfHtml = '';
    let pfCopy = '';
    let worstCls = isNarrowPP || map < 65 ? 'res-critical' : mapCls;
    if (worstCls === 'res-good' && ppCls === 'res-moderate') {
      worstCls = 'res-moderate';
    }

    const fio2Pct = (fio2 > 0 && fio2 <= 1) ? Math.round(fio2 * 100) : fio2;
    if (pao2 !== null && !isNaN(pao2) && pao2 > 0 && fio2Pct >= 21 && fio2Pct <= 100) {
      const pf = Math.round(pao2 / (fio2Pct / 100));
      let pfCls = 'res-good', pfStatus = 'Bình thường (> 300)';
      if (pf <= 100) { pfCls = 'res-critical'; pfStatus = 'ARDS Nặng (≤ 100)'; worstCls = 'res-critical'; }
      else if (pf <= 200) { pfCls = 'res-severe'; pfStatus = 'ARDS Trung bình (101–200)'; if (worstCls !== 'res-critical') worstCls = 'res-severe'; }
      else if (pf <= 300) { pfCls = 'res-moderate'; pfStatus = 'ARDS Nhẹ / Giảm oxy hóa (201–300)'; if (worstCls === 'res-good') worstCls = 'res-moderate'; }

      pfCopy = ` | P/F = ${pf} mmHg (PaO2 ${pao2}, FiO2 ${fio2Pct}% — ${pfStatus})`;
      pfHtml = `
        <div class="calc-metric-card">
          <div class="calc-metric-lbl">P/F Ratio</div>
          <div class="calc-metric-val ${pfCls}">${pf}</div>
          <div class="calc-metric-sub">${pfStatus}</div>
        </div>
      `;
    }

    this.setResultSeverity(resBox, worstCls);
    const copyText = `HA ${sbp}/${dbp} mmHg → MAP = ${map} mmHg, Hiệu áp = ${pp} mmHg${isNarrowPP ? ' (HA KẸP)' : ''}${pfCopy}.`;
    this.lastResults.map_pf = copyText;

    resBox.innerHTML = `
      <div class="calc-metrics-grid">
        <div class="calc-metric-card">
          <div class="calc-metric-lbl">MAP (HA Trung bình)</div>
          <div class="calc-metric-val ${mapCls}">${map} <small>mmHg</small></div>
          <div class="calc-metric-sub">${mapStatus}</div>
        </div>
        <div class="calc-metric-card">
          <div class="calc-metric-lbl">Hiệu áp (SBP − DBP)</div>
          <div class="calc-metric-val ${ppCls}">${pp} <small>mmHg</small></div>
          <div class="calc-metric-sub">${ppLabel}</div>
        </div>
        ${pfHtml}
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetMapPf() {
    this.renderActiveTool();
  }

  // ============================================================================
  // 8. % CÔ ĐẶC MÁU (ΔHct) & DIỄN TIẾN TIỂU CẦU (ΔPLT) — SXH DENGUE
  // ============================================================================
  templateToolHct() {
    const tab = this.state.hctTab || 'hct';
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🩸 ΔHct (% Cô Đặc Máu) &amp; ΔPLT (Xu Hướng Tiểu Cầu)</div>
          <div class="calc-subtitle">Tự động nhận diện Hct &amp; Tiểu cầu (PLT/TC/Số lượng tiểu cầu) từ hồ sơ NB để tính ΔHct &amp; ΔPLT</div>
        </div>

        <div class="calc-segmented-tabs">
          <button type="button" class="calc-seg-tab ${tab === 'hct' ? 'active' : ''}"
            onclick="window.clinicalHub.setHctTab('hct')">🩸 ΔHct (% Cô đặc máu)</button>
          <button type="button" class="calc-seg-tab ${tab === 'plt' ? 'active' : ''}"
            onclick="window.clinicalHub.setHctTab('plt')">🔬 ΔPLT (Xu hướng Tiểu cầu)</button>
        </div>

        <div id="hctTabBody" style="${tab === 'hct' ? '' : 'display:none;'}">
          <div class="calc-grid">
            <div class="calc-form-group">
              <label class="calc-label">Hct hiện tại (%):</label>
              <input type="number" id="hctCurrent" class="calc-input" value="44" min="15" max="75" step="0.5" oninput="window.clinicalHub.calcHct()">
            </div>

            <div class="calc-form-group">
              <label class="calc-label">Hct nền / đáy (%):</label>
              <div class="calc-quick-chips" id="hctBaseChips">
                <button type="button" class="calc-chip active" onclick="window.clinicalHub.setHctBaseline(42, 'Nam')">Nam (42%)</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setHctBaseline(38, 'Nữ')">Nữ (38%)</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setHctBaseline(35, 'Trẻ')">Trẻ (35%)</button>
              </div>
              <input type="number" id="hctBaseline" class="calc-input" value="42" min="15" max="60" step="0.5" oninput="window.clinicalHub.calcHct()">
            </div>
          </div>
        </div>

        <div id="pltTabBody" style="${tab === 'plt' ? '' : 'display:none;'}">
          <div class="calc-grid">
            <div class="calc-form-group">
              <label class="calc-label">Tiểu cầu PLT hiện tại (K/uL):</label>
              <input type="number" id="pltCurrent" class="calc-input" value="65" min="1" max="1500" step="1" oninput="window.clinicalHub.calcHct()">
            </div>

            <div class="calc-form-group">
              <label class="calc-label">Tiểu cầu mốc trước / đỉnh (K/uL):</label>
              <div class="calc-quick-chips" id="pltBaseChips">
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setPltBaseline(150)">150 K/uL</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setPltBaseline(120)">120 K/uL</button>
                <button type="button" class="calc-chip" onclick="window.clinicalHub.setPltBaseline(100)">100 K/uL</button>
              </div>
              <input type="number" id="pltBaseline" class="calc-input" value="140" min="1" max="1500" step="1" oninput="window.clinicalHub.calcHct()">
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="hctResultBox"></div>
        ${this.renderToolActions('hct', 'resetHct', tab === 'plt' ? 'Sao chép ΔPLT' : 'Sao chép ΔHct')}
      </div>
    `;
  }

  setHctTab(tab) {
    this.state.hctTab = tab === 'plt' ? 'plt' : 'hct';
    const hctBody = document.getElementById('hctTabBody');
    const pltBody = document.getElementById('pltTabBody');
    if (hctBody && pltBody) {
      hctBody.style.display = this.state.hctTab === 'hct' ? '' : 'none';
      pltBody.style.display = this.state.hctTab === 'plt' ? '' : 'none';
      document.querySelectorAll('#hubToolDetail .calc-seg-tab').forEach((btn, idx) => {
        btn.classList.toggle('active', (idx === 0 && this.state.hctTab === 'hct') || (idx === 1 && this.state.hctTab === 'plt'));
      });
      const copyBtn = document.querySelector('#hubToolDetail .calc-actions .btn-primary');
      if (copyBtn) {
        copyBtn.textContent = this.state.hctTab === 'plt' ? '📋 Sao chép ΔPLT' : '📋 Sao chép ΔHct';
      }
      this.calcHct();
    } else {
      this.renderActiveTool();
    }
  }

  setHctBaseline(val, label) {
    const input = document.getElementById('hctBaseline');
    if (input) {
      input.value = val;
      document.querySelectorAll('#hctBaseChips .calc-chip').forEach(c => {
        c.classList.toggle('active', c.textContent.includes(label));
      });
      this.calcHct();
    }
  }

  setPltBaseline(val) {
    const input = document.getElementById('pltBaseline');
    if (input) {
      input.value = val;
      document.querySelectorAll('#pltBaseChips .calc-chip').forEach(c => {
        c.classList.toggle('active', c.textContent.includes(String(val)));
      });
      this.calcHct();
    }
  }

  calcHct() {
    const resBox = document.getElementById('hctResultBox');
    if (!resBox) return;

    if (this.state.hctTab === 'plt') {
      const cur = parseFloat(document.getElementById('pltCurrent')?.value) || 0;
      const base = parseFloat(document.getElementById('pltBaseline')?.value) || 0;
      if (cur <= 0 || base <= 0) {
        resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập số lượng tiểu cầu hiện tại và mốc trước (K/uL)</div>`;
        this.lastResults.hct = '';
        return;
      }

      const deltaAbs = Math.round((cur - base) * 10) / 10;
      const deltaPct = Math.round(((cur - base) / base) * 100 * 10) / 10;
      const sign = deltaPct > 0 ? '+' : '';
      const absSign = deltaAbs > 0 ? '+' : '';

      let statusText = '', statusClass = '', advice = '';
      if (cur < 20) {
        statusText = '🚨 GIẢM TIỂU CẦU NGUY KỊCH (< 20 K/uL)';
        statusClass = 'res-critical';
        advice = 'Nguy cơ xuất huyết tự phát rất cao (xuất huyết tiêu hóa, xuất huyết não)! Nghỉ ngơi tuyệt đối tại giường, theo dõi dấu hiệu xuất huyết niêm mạc, đánh giá chỉ định truyền khối tiểu cầu theo phác đồ BYT.';
      } else if (cur < 50 || deltaPct <= -50) {
        statusText = `🚨 TIỂU CẦU GIẢM NẶNG (${cur < 50 ? '< 50 K/uL' : 'giảm ≥ 50%'})`;
        statusClass = 'res-critical';
        advice = 'Cảnh báo giảm tiểu cầu nhanh/nặng! Kiểm tra lại CTM + Hct mỗi 6–12 giờ, tránh tiêm bắp/NSAID, theo dõi sát dấu hiệu xuất huyết niêm mạc & Hct.';
      } else if (cur < 100 || deltaPct <= -25) {
        statusText = '⚠️ TIỂU CẦU GIẢM — CẦN THEO DÕI SÁT';
        statusClass = 'res-moderate';
        advice = 'Tiểu cầu đang xu hướng giảm (thường gặp ngày 3–6 SXH Dengue hoặc nhiễm khuẩn huyết). Theo dõi CTM định kỳ mỗi 12–24 giờ.';
      } else if (deltaPct > 10) {
        statusText = '📈 TIỂU CẦU ĐANG HỒI PHỤC TĂNG';
        statusClass = 'res-good';
        advice = 'Dấu hiệu tích cực của giai đoạn hồi phục (sau đáy tiểu cầu). Tiếp tục theo dõi lâm sàng và đánh giá tiêu chuẩn xuất viện.';
      } else {
        statusText = '🟢 TIỂU CẦU ỔN ĐỊNH';
        statusClass = 'res-good';
        advice = 'Chưa ghi nhận giảm tiểu cầu đáng kể. Tiếp tục theo dõi diễn tiến lâm sàng.';
      }

      this.setResultSeverity(resBox, statusClass);
      const copyText = `ΔPLT = ${sign}${deltaPct}% (${absSign}${deltaAbs} K/uL; PLT ${base} → ${cur} K/uL) — ${this.stripLeadingEmoji(statusText)}.`;
      this.lastResults.hct = copyText;

      resBox.innerHTML = `
        <div class="calc-result-main ${statusClass}">
          <span class="calc-result-val">${sign}${deltaPct}</span>
          <span class="calc-result-unit">% (${absSign}${deltaAbs} K/uL)</span>
        </div>
        <div class="calc-result-details">
          <span class="calc-badge-res">Mốc trước: ${base} K/uL</span>
          <span class="calc-badge-res">Hiện tại: ${cur} K/uL</span>
          <span class="calc-badge-res">Ngưỡng cảnh báo: &lt; 50 / &lt; 20 K/uL</span>
        </div>
        <div class="calc-stage-title ${statusClass}">${statusText}</div>
        <div class="calc-advice-box">💡 <strong>Xử trí lâm sàng:</strong> ${advice}</div>
        ${this.renderCopyPreview(copyText)}
      `;
      return;
    }

    const cur = parseFloat(document.getElementById('hctCurrent')?.value) || 0;
    const base = parseFloat(document.getElementById('hctBaseline')?.value) || 0;

    if (cur <= 0 || base <= 0) {
      resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập giá trị Hct hiện tại và Hct nền</div>`;
      this.lastResults.hct = '';
      return;
    }

    const deltaPercent = Math.round(((cur - base) / base) * 100 * 10) / 10;
    const thresh10 = Math.round(base * 1.1 * 10) / 10;
    const thresh20 = Math.round(base * 1.2 * 10) / 10;

    let statusText = '', statusClass = '', advice = '';
    if (deltaPercent >= 20) {
      statusText = '🚨 CÔ ĐẶC MÁU NẶNG — DẤU HIỆU CẢNH BÁO (TĂNG ≥ 20%)';
      statusClass = 'res-critical';
      advice = 'Thoát huyết tương rõ rệt! Theo dõi sinh hiệu mỗi 1–2 giờ, đánh giá chỉ định bù dịch điện giải tĩnh mạch theo phác đồ Bộ Y tế.';
    } else if (deltaPercent >= 10) {
      statusText = '⚠️ CÓ CÔ ĐẶC MÁU NHẸ (10% – 19.9%)';
      statusClass = 'res-moderate';
      advice = 'Bắt đầu có thoát dịch. Khuyến khích uống nhiều Oresol, kiểm tra lại CTM + Hct sau 4–6 giờ.';
    } else if (deltaPercent > 0) {
      statusText = '🟢 CHƯA CÔ ĐẶC MÁU ĐÁNG KỂ (< 10%)';
      statusClass = 'res-good';
      advice = 'Hct trong giới hạn an toàn so với mốc nền. Tiếp tục theo dõi diễn tiến lâm sàng.';
    } else {
      statusText = '📉 Hct THẤP HƠN HOẶC BẰNG NỀN';
      statusClass = 'res-mild';
      advice = 'Không cô đặc máu. Nếu Hct tụt nhanh kèm mạch nhanh/tiểu cầu thấp, cảnh giác xuất huyết ẩn (xuất huyết tiêu hóa, xuất huyết nội)!';
    }

    this.setResultSeverity(resBox, statusClass);
    const sign = deltaPercent > 0 ? '+' : '';
    const copyText = `ΔHct SXH Dengue = ${sign}${deltaPercent}% (Hct hiện tại ${cur}% / nền ${base}%) — ${this.stripLeadingEmoji(statusText)}.`;
    this.lastResults.hct = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${statusClass}">
        <span class="calc-result-val">${sign}${deltaPercent}</span>
        <span class="calc-result-unit">%</span>
      </div>
      <div class="calc-result-details">
        <span class="calc-badge-res">Mốc +10%: ${thresh10}%</span>
        <span class="calc-badge-res">Mốc cảnh báo +20%: ${thresh20}%</span>
      </div>
      <div class="calc-stage-title ${statusClass}">${statusText}</div>
      <div class="calc-advice-box">💡 <strong>Xử trí lâm sàng:</strong> ${advice}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetHct() {
    this.renderActiveTool();
  }

  // ============================================================================
  // 9. BÙ DỊCH SXH DENGUE THEO CÂN NẶNG (BỘ Y TẾ) - MỚI
  // ============================================================================
  templateToolDengueFluid() {
    const scen = this.state.dengueFluidScenario;
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">💦 Tính Dịch Truyền SXH Dengue Theo Cân Nặng (Phác Đồ BYT)</div>
          <div class="calc-subtitle">Tính nhanh ml/giờ &amp; giọt/phút (dây 20) cho từng bậc truyền dịch — dùng cân nặng hiệu chỉnh nếu thừa cân</div>
        </div>

        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label">Cân nặng tính dịch (kg):</label>
            <div class="calc-quick-chips" id="dfWeightChips">
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setDfWeight(45)">45 kg</button>
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setDfWeight(50)">50 kg</button>
              <button type="button" class="calc-chip active" onclick="window.clinicalHub.setDfWeight(60)">60 kg</button>
              <button type="button" class="calc-chip" onclick="window.clinicalHub.setDfWeight(70)">70 kg</button>
            </div>
            <input type="number" id="dfWeight" class="calc-input" value="60" min="5" max="150" oninput="window.clinicalHub.calcDengueFluid()">
          </div>

          <div class="calc-form-group">
            <label class="calc-label">Tình huống lâm sàng:</label>
            <select id="dfScenario" class="calc-select" onchange="window.clinicalHub.setDfScenario(this.value)">
              <option value="warning" ${scen === 'warning' ? 'selected' : ''}>🚨 SXH có dấu hiệu cảnh báo (6→5→3→1.5 ml/kg/h)</option>
              <option value="shock" ${scen === 'shock' ? 'selected' : ''}>☠️ Sốc SXH còn bù (15–20→10→7.5→5→3→1.5 ml/kg/h)</option>
              <option value="maint" ${scen === 'maint' ? 'selected' : ''}>💧 Dịch duy trì Holliday-Segar (M &amp; M+5%)</option>
            </select>
          </div>
        </div>

        <div class="calc-result-box" id="dfResultBox"></div>
        ${this.renderToolActions('dengue_fluid', 'resetDengueFluid', 'Sao chép Lộ trình dịch')}
      </div>
    `;
  }

  setDfWeight(w) {
    const el = document.getElementById('dfWeight');
    if (el) el.value = w;
    document.querySelectorAll('#dfWeightChips .calc-chip').forEach(c => {
      c.classList.toggle('active', c.textContent.trim() === `${w} kg`);
    });
    this.calcDengueFluid();
  }

  setDfScenario(scen) {
    this.state.dengueFluidScenario = scen;
    const sel = document.getElementById('dfScenario');
    if (sel) sel.value = scen;
    this.calcDengueFluid();
  }

  calcDengueFluid() {
    const w = parseFloat(document.getElementById('dfWeight')?.value) || 0;
    const scen = this.state.dengueFluidScenario || document.getElementById('dfScenario')?.value || 'warning';
    const resBox = document.getElementById('dfResultBox');
    if (!resBox) return;

    if (w <= 0) {
      resBox.innerHTML = `<div class="calc-result-text">Vui lòng nhập cân nặng hợp lệ (kg)</div>`;
      this.lastResults.dengue_fluid = '';
      return;
    }

    const toRow = (label, ratePerKg, duration) => {
      const mlH = Math.round(w * ratePerKg);
      const drops = Math.round((mlH * 20) / 60);
      return { label, ratePerKg, duration, mlH, drops };
    };

    if (scen === 'warning') {
      const steps = [
        toRow('Khởi đầu (1–2h)', 6, '1 – 2 giờ'),
        toRow('Giảm liều 1', 5, '2 – 4 giờ'),
        toRow('Giảm liều 2', 3, '2 – 4 giờ'),
        toRow('Duy trì / Ngưng', 1.5, 'Đến 24–48h')
      ];
      this.setResultSeverity(resBox, 'res-moderate');
      const copyText = `Bù dịch SXH Dengue có dấu hiệu cảnh báo (${w}kg, Ringer Lactate / NaCl 0.9%): Khởi đầu 6 ml/kg/h = ${steps[0].mlH} ml/h (${steps[0].drops} g/p) × 1–2h → giảm dần 5 ml/kg/h (${steps[1].mlH} ml/h) → 3 ml/kg/h (${steps[2].mlH} ml/h) → 1.5 ml/kg/h (${steps[3].mlH} ml/h).`;
      this.lastResults.dengue_fluid = copyText;

      resBox.innerHTML = `
        <div class="calc-stage-title res-moderate">🚨 Lộ trình SXH Dengue có dấu hiệu cảnh báo (${w} kg)</div>
        <table class="calc-mini-table">
          <thead><tr><th>Giai đoạn</th><th>Liều</th><th>Tốc độ (ml/h)</th><th>Giọt/phút (dây 20)</th></tr></thead>
          <tbody>
            ${steps.map(s => `
              <tr>
                <td><strong>${s.label}</strong><div class="calc-mini-sub">${s.duration}</div></td>
                <td>${s.ratePerKg} ml/kg/h</td>
                <td><strong>${s.mlH}</strong> ml/h</td>
                <td><strong>${s.drops}</strong> g/p</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="calc-advice-box">💡 Kiểm tra lại Hct và lâm sàng sau mỗi 2–4h để giảm tốc độ kịp thời. Tổng thời gian truyền thường không quá 24–48 giờ.</div>
        ${this.renderCopyPreview(copyText)}
      `;
    } else if (scen === 'shock') {
      const steps = [
        toRow('Chống sốc giờ đầu (15)', 15, '1 giờ (hoặc 20 ml/kg/h)'),
        toRow('Nếu cải thiện — Bậc 1', 10, '1 – 2 giờ'),
        toRow('Bậc 2', 7.5, '1 – 2 giờ'),
        toRow('Bậc 3', 5, '4 – 5 giờ'),
        toRow('Bậc 4', 3, '4 – 6 giờ'),
        toRow('Duy trì', 1.5, 'Đến 24–48h')
      ];
      const ml20 = Math.round(w * 20);
      const drops20 = Math.round((ml20 * 20) / 60);
      this.setResultSeverity(resBox, 'res-critical');
      const copyText = `Chống sốc SXH Dengue (${w}kg, Ringer Lactate): Giờ đầu 15–20 ml/kg/h = ${steps[0].mlH}–${ml20} ml/h (${steps[0].drops}–${drops20} g/p) → đánh giá lại sau 1h; nếu cải thiện giảm 10 (${steps[1].mlH} ml/h) → 7.5 (${steps[2].mlH} ml/h) → 5 (${steps[3].mlH} ml/h) → 3 (${steps[4].mlH} ml/h) → 1.5 ml/kg/h.`;
      this.lastResults.dengue_fluid = copyText;

      resBox.innerHTML = `
        <div class="calc-stage-title res-critical">☠️ Phác đồ chống sốc SXH Dengue còn bù (${w} kg)</div>
        <table class="calc-mini-table">
          <thead><tr><th>Giai đoạn</th><th>Liều</th><th>Tốc độ (ml/h)</th><th>Giọt/phút (dây 20)</th></tr></thead>
          <tbody>
            ${steps.map((s, idx) => `
              <tr>
                <td><strong>${s.label}</strong><div class="calc-mini-sub">${s.duration}</div></td>
                <td>${idx === 0 ? '15–20' : s.ratePerKg} ml/kg/h</td>
                <td><strong>${idx === 0 ? `${s.mlH}–${ml20}` : s.mlH}</strong> ml/h</td>
                <td><strong>${idx === 0 ? `${s.drops}–${drops20}` : s.drops}</strong> g/p</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="calc-advice-box">🚨 Nếu sau 1 giờ sốc không cải thiện và Hct còn cao/tăng: chuyển dung dịch <strong>Cao phân tử (HES 6% 200/0.5 hoặc Dextran 40)</strong> 10–20 ml/kg/h. Nếu Hct tụt nhanh: nghĩ xuất huyết nặng → truyền máu!</div>
        ${this.renderCopyPreview(copyText)}
      `;
    } else {
      // Holliday-Segar (M) theo WHO / Bộ Y tế: trần 48h = 1 × M + 5% thiếu dịch (giới hạn cân nặng 50kg cho người lớn)
      const calcHS = (kg) => {
        if (kg <= 10) return kg * 100;
        if (kg <= 20) return 1000 + (kg - 10) * 50;
        return 1500 + (kg - 20) * 20;
      };
      const wCap = Math.min(w, 50);
      const maint24 = Math.round(calcHS(w));
      const maint24Cap = Math.round(calcHS(wCap));
      const maintPerH = Math.round(maint24 / 24);
      const maintDrops = Math.round((maintPerH * 20) / 60);
      const deficit5 = Math.round(wCap * 50); // 5% thiếu dịch (50 ml/kg, giới hạn 50kg)
      const total48 = Math.round(maint24Cap + deficit5); // M + 5% (VD: 50kg -> 2100 + 2500 = 4600 ml/48h)
      const m5PerH = Math.round(total48 / 48);

      this.setResultSeverity(resBox, 'res-mild');
      const copyText = `Dịch duy trì Holliday-Segar (${w}kg): M = ${maint24} ml/24h (${maintPerH} ml/h ≈ ${maintDrops} g/p). Tổng trần M + 5% thiếu dịch / 48h ≈ ${total48} ml (~${m5PerH} ml/h).`;
      this.lastResults.dengue_fluid = copyText;

      resBox.innerHTML = `
        <div class="calc-metrics-grid">
          <div class="calc-metric-card">
            <div class="calc-metric-lbl">Duy trì M / 24 giờ</div>
            <div class="calc-metric-val res-mild">${maint24} <small>ml</small></div>
            <div class="calc-metric-sub">${maintPerH} ml/h (~${maintDrops} g/p)</div>
          </div>
          <div class="calc-metric-card">
            <div class="calc-metric-lbl">Trần M + 5% (48 giờ)</div>
            <div class="calc-metric-val res-good">${total48} <small>ml</small></div>
            <div class="calc-metric-sub">Trung bình ~${m5PerH} ml/h</div>
          </div>
        </div>
        <div class="calc-advice-box">💡 Tổng dịch truyền + uống trong 48h giai đoạn nguy hiểm thường không vượt quá ngưỡng M + 5% để phòng ngừa quá tải dịch / phù phổi cấp khi tái hấp thu.</div>
        ${this.renderCopyPreview(copyText)}
      `;
    }
  }

  resetDengueFluid() {
    this.state.dengueFluidScenario = 'warning';
    this.renderActiveTool();
  }

  // ============================================================================
  // 10. PHÂN TẦNG SXH DENGUE (BỘ Y TẾ)
  // ============================================================================
  templateToolDengueClassify() {
    const warnings = [
      { id: 'dw_belly', text: 'Đau bụng nhiều và liên tục hoặc tăng cảm giác đau vùng gan' },
      { id: 'dw_vomit', text: 'Nôn ói liên tục (≥ 3 lần/1h hoặc ≥ 4 lần/6h)' },
      { id: 'dw_bleed', text: 'Xuất huyết niêm mạc (chảy máu chân răng, mũi, nôn máu, tiểu máu, rong kinh)' },
      { id: 'dw_fluid', text: 'Ứ dịch lâm sàng (tràn dịch màng phổi, màng bụng qua khám / siêu âm)' },
      { id: 'dw_liver', text: 'Gan to > 2 cm dưới bờ sườn' },
      { id: 'dw_hct_tc', text: 'Hct tăng cao kèm số lượng tiểu cầu giảm nhanh chóng' },
      { id: 'dw_lethargy', text: 'Li bì, bứt rứt, vật vã hoặc tiểu ít' }
    ];
    const severes = [
      { id: 'ds_shock', title: 'Sốc SXH Dengue', desc: 'Mạch nhanh nhỏ, HA tụt hoặc HA kẹp ≤ 20 mmHg, chi lạnh ẩm' },
      { id: 'ds_bleed', title: 'Xuất huyết nặng', desc: 'Xuất huyết tiêu hóa ồ ạt, xuất huyết não, cần truyền máu' },
      { id: 'ds_organ', title: 'Tổn thương tạng nặng', desc: 'AST/ALT ≥ 1000 U/L, Suy thận cấp, Rối loạn ý thức, Viêm cơ tim' }
    ];

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🦟 Phân Tầng SXH Dengue Theo Hướng Dẫn Bộ Y Tế</div>
          <div class="calc-subtitle">Tích nhanh dấu hiệu cảnh báo &amp; tiêu chuẩn Dengue nặng để phân loại và định hướng xử trí</div>
        </div>

        <div class="calc-section-label text-warn">⚠️ DẤU HIỆU CẢNH BÁO (Tích chọn nếu có):</div>
        <div class="calc-checklist">
          ${warnings.map(w => `
            <label class="calc-check-item">
              <input type="checkbox" id="${w.id}" onchange="window.clinicalHub.calcDengueClassify()">
              <div class="calc-check-content">
                <span class="calc-check-title">${w.text}</span>
              </div>
            </label>
          `).join('')}
        </div>

        <div class="calc-section-label text-danger" style="margin-top: 6px;">☠️ TIÊU CHUẨN SXH DENGUE NẶNG (Tích chọn nếu có):</div>
        <div class="calc-checklist">
          ${severes.map(s => `
            <label class="calc-check-item check-danger">
              <input type="checkbox" id="${s.id}" onchange="window.clinicalHub.calcDengueClassify()">
              <div class="calc-check-content">
                <span class="calc-check-title"><strong>${s.title}</strong></span>
                <span class="calc-check-desc">${s.desc}</span>
              </div>
            </label>
          `).join('')}
        </div>

        <div class="calc-result-box" id="dengueResultBox"></div>
        ${this.renderToolActions('dengue_classify', 'resetDengueClassify', 'Sao chép Phân tầng')}
      </div>
    `;
  }

  calcDengueClassify() {
    const warningMap = [
      ['dw_belly', 'đau bụng/vùng gan'],
      ['dw_vomit', 'nôn nhiều'],
      ['dw_bleed', 'xuất huyết niêm mạc'],
      ['dw_fluid', 'ứ dịch lâm sàng'],
      ['dw_liver', 'gan to >2cm'],
      ['dw_hct_tc', 'Hct tăng/TC giảm nhanh'],
      ['dw_lethargy', 'li bì/vật vã/tiểu ít']
    ];
    const severeMap = [
      ['ds_shock', 'Sốc SXH Dengue'],
      ['ds_bleed', 'Xuất huyết nặng'],
      ['ds_organ', 'Tổn thương tạng nặng']
    ];

    const warnings = [];
    warningMap.forEach(([id, label]) => {
      const el = document.getElementById(id);
      if (el?.checked) warnings.push(label);
      el?.closest('.calc-check-item')?.classList.toggle('active', !!el?.checked);
    });

    const severes = [];
    severeMap.forEach(([id, label]) => {
      const el = document.getElementById(id);
      if (el?.checked) severes.push(label);
      el?.closest('.calc-check-item')?.classList.toggle('active', !!el?.checked);
    });

    const resBox = document.getElementById('dengueResultBox');
    if (!resBox) return;

    let stage = '', stageClass = '', advice = '', detail = '';
    if (severes.length > 0) {
      stage = '☠️ SXH DENGUE NẶNG (SEVERE DENGUE)';
      stageClass = 'res-critical';
      detail = `Tiêu chuẩn nặng: ${severes.join(', ')}${warnings.length ? `; kèm cảnh báo: ${warnings.join(', ')}` : ''}`;
      advice = 'Báo động đỏ! Chuyển phòng Cấp cứu / ICU, thiết lập 2 đường truyền TM lớn, chống sốc theo phác đồ BYT, theo dõi sinh hiệu mỗi 15–30 phút.';
    } else if (warnings.length > 0) {
      stage = `🚨 SXH DENGUE CÓ DẤU HIỆU CẢNH BÁO (${warnings.length} dấu hiệu)`;
      stageClass = 'res-moderate';
      detail = `Dấu hiệu cảnh báo: ${warnings.join(', ')}`;
      advice = 'Chỉ định nhập viện nội trú. Xét nghiệm Hct, Tiểu cầu mỗi 4–6 giờ. Truyền dịch TM nếu không uống được hoặc Hct tăng nhanh.';
    } else {
      stage = '🟢 SXH DENGUE KHÔNG CÓ DẤU HIỆU CẢNH BÁO';
      stageClass = 'res-good';
      detail = 'Chưa ghi nhận dấu hiệu cảnh báo';
      advice = 'Theo dõi ngoại trú / tái khám mỗi ngày nếu đảm bảo điều kiện. Uống nhiều Oresol, hạ sốt Paracetamol đơn thuần, dặn dò dấu hiệu cảnh báo.';
    }

    this.setResultSeverity(resBox, stageClass);
    const copyText = `Phân tầng SXH Dengue (BYT): ${this.stripLeadingEmoji(stage)} (${detail}).`;
    this.lastResults.dengue_classify = copyText;

    resBox.innerHTML = `
      <div class="calc-stage-title ${stageClass}" style="font-size: 15.5px;">${stage}</div>
      <div class="calc-advice-box">💡 <strong>Hướng xử trí (BYT):</strong> ${advice}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetDengueClassify() {
    this.renderActiveTool();
  }

  // ============================================================================
  // 11. THANG ĐIỂM CẢNH BÁO SỚM NEWS2 - MỚI
  // ============================================================================
  templateToolNews2() {
    if (typeof this.state.news2?.rr !== 'string') {
      this.state.news2 = { rr: 'rr0', spo2Scale: 1, spo2: 's0', o2: 'o0', sbp: 'bp0', hr: 'hr0', avpu: 'a0', temp: 't0' };
    }
    const st = this.state.news2;
    const renderRow = (key, label, options) => `
      <div class="calc-seg-row">
        <div class="calc-seg-label">${label}</div>
        <div class="calc-seg-pills">
          ${options.map(opt => {
            const isActive = st[key] === opt.id;
            const ptCls = opt.pts >= 3 ? 'pt-3' : opt.pts === 2 ? 'pt-2' : opt.pts === 1 ? 'pt-1' : 'pt-0';
            return `
              <button type="button" class="calc-pill-btn ${isActive ? 'active' : ''} ${ptCls}"
                onclick="window.clinicalHub.setNews2('${key}', '${opt.id}')">
                <span>${opt.label}</span>
                <small>+${opt.pts}</small>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    const spo2Opts = st.spo2Scale === 1
      ? [
          { id: 's3', label: '≤ 91%', pts: 3 },
          { id: 's2', label: '92–93%', pts: 2 },
          { id: 's1', label: '94–95%', pts: 1 },
          { id: 's0', label: '≥ 96%', pts: 0 }
        ]
      : [
          { id: 's3l', label: '≤ 83%', pts: 3 },
          { id: 's2l', label: '84–85%', pts: 2 },
          { id: 's1l', label: '86–87%', pts: 1 },
          { id: 's0', label: '88–92% / ≥93% KT', pts: 0 },
          { id: 's1h', label: '93–94% (O₂)', pts: 1 },
          { id: 's2h', label: '95–96% (O₂)', pts: 2 },
          { id: 's3h', label: '≥ 97% (O₂)', pts: 3 }
        ];

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🚨 Thang Điểm Cảnh Báo Sớm NEWS2 (Đi Buồng Nội Trú)</div>
          <div class="calc-subtitle">Phát hiện sớm bệnh nhân diễn tiến nặng dựa trên 7 dấu hiệu sinh tồn chuẩn Royal College of Physicians</div>
        </div>

        <div class="calc-seg-stack">
          ${renderRow('rr', 'Nhịp thở (l/phút)', [
            { id: 'rr3l', label: '≤ 8', pts: 3 },
            { id: 'rr1', label: '9–11', pts: 1 },
            { id: 'rr0', label: '12–20', pts: 0 },
            { id: 'rr2', label: '21–24', pts: 2 },
            { id: 'rr3h', label: '≥ 25', pts: 3 }
          ])}

          <div class="calc-seg-row">
            <div class="calc-seg-label" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
              <span>SpO₂ (%)</span>
              <span class="calc-inline-toggle">
                <button type="button" class="calc-mini-btn ${st.spo2Scale === 1 ? 'active' : ''}" onclick="window.clinicalHub.setNews2Scale(1)">Thang 1 (Thường)</button>
                <button type="button" class="calc-mini-btn ${st.spo2Scale === 2 ? 'active' : ''}" onclick="window.clinicalHub.setNews2Scale(2)">Thang 2 (COPD/Tăng CO₂)</button>
              </span>
            </div>
            <div class="calc-seg-pills">
              ${spo2Opts.map(opt => {
                const isActive = st.spo2 === opt.id;
                const ptCls = opt.pts >= 3 ? 'pt-3' : opt.pts === 2 ? 'pt-2' : opt.pts === 1 ? 'pt-1' : 'pt-0';
                return `
                  <button type="button" class="calc-pill-btn ${isActive ? 'active' : ''} ${ptCls}"
                    onclick="window.clinicalHub.setNews2('spo2', '${opt.id}')">
                    <span>${opt.label}</span><small>+${opt.pts}</small>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          ${renderRow('o2', 'Hỗ trợ Oxy', [
            { id: 'o0', label: 'Khí trời (Air)', pts: 0 },
            { id: 'o2', label: 'Có thở Oxy', pts: 2 }
          ])}

          ${renderRow('sbp', 'HA Tâm thu (mmHg)', [
            { id: 'bp3l', label: '≤ 90', pts: 3 },
            { id: 'bp2', label: '91–100', pts: 2 },
            { id: 'bp1', label: '101–110', pts: 1 },
            { id: 'bp0', label: '111–219', pts: 0 },
            { id: 'bp3h', label: '≥ 220', pts: 3 }
          ])}

          ${renderRow('hr', 'Mạch (l/phút)', [
            { id: 'hr3l', label: '≤ 40', pts: 3 },
            { id: 'hr1l', label: '41–50', pts: 1 },
            { id: 'hr0', label: '51–90', pts: 0 },
            { id: 'hr1h', label: '91–110', pts: 1 },
            { id: 'hr2', label: '111–130', pts: 2 },
            { id: 'hr3h', label: '≥ 131', pts: 3 }
          ])}

          ${renderRow('avpu', 'Tri giác (ACVPU)', [
            { id: 'a0', label: 'A — Tỉnh táo', pts: 0 },
            { id: 'a3', label: 'C/V/P/U — Lú lẫn mới / Li bì / Hôn mê', pts: 3 }
          ])}

          ${renderRow('temp', 'Nhiệt độ (°C)', [
            { id: 't3', label: '≤ 35.0', pts: 3 },
            { id: 't1l', label: '35.1–36.0', pts: 1 },
            { id: 't0', label: '36.1–38.0', pts: 0 },
            { id: 't1h', label: '38.1–39.0', pts: 1 },
            { id: 't2', label: '≥ 39.1', pts: 2 }
          ])}
        </div>

        <div class="calc-result-box" id="news2ResultBox"></div>
        ${this.renderToolActions('news2', 'resetNews2', 'Sao chép NEWS2')}
      </div>
    `;
  }

  setNews2(key, id) {
    this.state.news2[key] = id;
    this.renderActiveTool();
  }

  setNews2Scale(scale) {
    this.state.news2.spo2Scale = scale;
    this.state.news2.spo2 = 's0';
    this.renderActiveTool();
  }

  calcNews2() {
    const ptMap = {
      rr3l: 3, rr1: 1, rr0: 0, rr2: 2, rr3h: 3,
      s3: 3, s2: 2, s1: 1, s0: 0, s3l: 3, s2l: 2, s1l: 1, s1h: 1, s2h: 2, s3h: 3,
      o0: 0, o2: 2,
      bp3l: 3, bp2: 2, bp1: 1, bp0: 0, bp3h: 3,
      hr3l: 3, hr1l: 1, hr0: 0, hr1h: 1, hr2: 2, hr3h: 3,
      a0: 0, a3: 3,
      t3: 3, t1l: 1, t0: 0, t1h: 1, t2: 2
    };
    const st = this.state.news2;
    const pts = [st.rr, st.spo2, st.o2, st.sbp, st.hr, st.avpu, st.temp].map(k => ptMap[k] ?? 0);
    const total = pts.reduce((a, b) => a + b, 0);
    const hasSingle3 = pts.some(p => p >= 3);

    const resBox = document.getElementById('news2ResultBox');
    if (!resBox) return;

    let risk = '', cls = '', monitor = '', advice = '';
    if (total >= 7) {
      risk = '🚨 NGUY CƠ CAO — BÁO ĐỘNG ĐỎ (≥ 7 ĐIỂM)';
      cls = 'res-critical';
      monitor = 'Theo dõi sinh hiệu liên tục (Monitor)';
      advice = 'Đánh giá cấp cứu ngay bởi bác sĩ trực chính / ekip Hồi sức tích cực (ICU). Cân nhắc chuyển ICU!';
    } else if (total >= 5) {
      risk = '🟠 NGUY CƠ TRUNG BÌNH (5 – 6 ĐIỂM)';
      cls = 'res-severe';
      monitor = 'Theo dõi sinh hiệu tối thiểu mỗi 1 giờ';
      advice = 'Bác sĩ trực thăm khám khẩn trong vòng 30 phút, đánh giá nguy cơ Sepsis/suy hô hấp và xem xét chuyển phòng nặng.';
    } else if (hasSingle3) {
      risk = '⚠️ NGUY CƠ THẤP–TRUNG BÌNH (CÓ 1 THÔNG SỐ = 3 ĐIỂM)';
      cls = 'res-moderate';
      monitor = 'Theo dõi tối thiểu mỗi 1 giờ';
      advice = 'Dù tổng điểm thấp nhưng có 1 chỉ số cực đoan (+3đ). Bác sĩ trực cần khám đánh giá nguyên nhân và quyết định tăng tần suất theo dõi.';
    } else if (total >= 1) {
      risk = '🟢 NGUY CƠ THẤP (1 – 4 ĐIỂM)';
      cls = 'res-mild';
      monitor = 'Theo dõi mỗi 4 – 6 giờ';
      advice = 'Điều dưỡng đánh giá lại và thông báo bác sĩ nếu diễn tiến tăng điểm.';
    } else {
      risk = '🟢 NGUY CƠ THẤP — ỔN ĐỊNH (0 ĐIỂM)';
      cls = 'res-good';
      monitor = 'Theo dõi thường quy mỗi 12 giờ';
      advice = 'Các dấu hiệu sinh tồn trong giới hạn bình thường.';
    }

    this.setResultSeverity(resBox, cls);
    const copyText = `NEWS2 = ${total} điểm${hasSingle3 && total < 5 ? ' (có 1 thông số 3đ)' : ''} — ${this.stripLeadingEmoji(risk)}. Tần suất TD: ${monitor}.`;
    this.lastResults.news2 = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${cls}">
        <span class="calc-result-val">${total}</span>
        <span class="calc-result-unit">/ 20 điểm</span>
      </div>
      <div class="calc-result-details">
        <span class="calc-badge-res">⏱️ ${monitor}</span>
        ${hasSingle3 ? `<span class="calc-badge-res" style="color:#dc2626;border-color:#fca5a5;">⚠️ Có thông số đạt 3đ</span>` : ''}
      </div>
      <div class="calc-stage-title ${cls}">${risk}</div>
      <div class="calc-advice-box">💡 <strong>Đáp ứng lâm sàng:</strong> ${advice}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetNews2() {
    this.state.news2 = { rr: 'rr0', spo2Scale: 1, spo2: 's0', o2: 'o0', sbp: 'bp0', hr: 'hr0', avpu: 'a0', temp: 't0' };
    this.renderActiveTool();
  }

  // ============================================================================
  // 12. THANG ĐIỂM CURB-65 / CRB-65 (VIÊM PHỔI)
  // ============================================================================
  templateToolCurb65() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🫁 Thang Điểm CURB-65 / CRB-65 (Viêm Phổi Cộng Đồng)</div>
          <div class="calc-subtitle">Đánh giá độ nặng &amp; chỉ định nhập viện — tự tích Tuổi ≥ 65 nếu đã liên kết NB</div>
        </div>

        <div class="calc-checklist">
          <label class="calc-check-item">
            <input type="checkbox" id="curb_c" onchange="window.clinicalHub.calcCurb65()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>C</strong> — Confusion (Lú lẫn mới xuất hiện, suy giảm tri giác)</span>
              <span class="calc-check-desc">Mất định hướng không gian, thời gian hoặc bản thân</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="curb_u" onchange="window.clinicalHub.calcCurb65()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>U</strong> — Urea máu &gt; 7 mmol/L (hoặc BUN &gt; 19 mg/dL)</span>
              <span class="calc-check-desc">Nếu chưa có xét nghiệm Ure máu, tham khảo điểm CRB-65 bên dưới</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="curb_r" onchange="window.clinicalHub.calcCurb65()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>R</strong> — Nhịp thở (Respiratory rate) ≥ 30 lần/phút</span>
              <span class="calc-check-desc">Thở nhanh, khó thở rõ</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="curb_b" onchange="window.clinicalHub.calcCurb65()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>B</strong> — Huyết áp tụt (Blood pressure)</span>
              <span class="calc-check-desc">Huyết áp tâm thu &lt; 90 mmHg HOẶC tâm trương ≤ 60 mmHg</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="curb_65" onchange="window.clinicalHub.calcCurb65()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>65</strong> — Tuổi ≥ 65</span>
              <span class="calc-check-desc">Người cao tuổi nguy cơ diễn tiến nặng cao</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>
        </div>

        <div class="calc-result-box" id="curbResultBox"></div>
        ${this.renderToolActions('curb65', 'resetCurb65', 'Sao chép CURB-65')}
      </div>
    `;
  }

  calcCurb65() {
    let score = 0;
    let crbScore = 0;
    const criteria = [];

    if (document.getElementById('curb_c')?.checked) { score++; crbScore++; criteria.push('Lú lẫn'); }
    if (document.getElementById('curb_u')?.checked) { score++; criteria.push('Ure >7'); }
    if (document.getElementById('curb_r')?.checked) { score++; crbScore++; criteria.push('Thở ≥30'); }
    if (document.getElementById('curb_b')?.checked) { score++; crbScore++; criteria.push('HA <90/60'); }
    if (document.getElementById('curb_65')?.checked) { score++; crbScore++; criteria.push('Tuổi ≥65'); }

    ['curb_c', 'curb_u', 'curb_r', 'curb_b', 'curb_65'].forEach(id => {
      const el = document.getElementById(id);
      el?.closest('.calc-check-item')?.classList.toggle('active', !!el?.checked);
    });

    const resBox = document.getElementById('curbResultBox');
    if (!resBox) return;

    let group = '', groupClass = '', recommendation = '', mortality = '';
    if (score <= 1) {
      group = 'Nhóm 1: Viêm phổi mức độ nhẹ';
      groupClass = 'res-good';
      mortality = '1.5% – 3%';
      recommendation = 'Xem xét điều trị ngoại trú nếu không có bệnh nền nặng hoặc giảm SpO₂.';
    } else if (score === 2) {
      group = 'Nhóm 2: Viêm phổi mức độ trung bình';
      groupClass = 'res-moderate';
      mortality = '~ 9%';
      recommendation = 'Chỉ định nhập viện điều trị nội trú tại Khoa Nhiễm / Hô hấp.';
    } else {
      group = 'Nhóm 3: Viêm phổi mức độ nặng';
      groupClass = 'res-critical';
      mortality = '15% – 40%';
      recommendation = '🚨 Nguy cơ tử vong cao! Nhập viện khẩn cấp, cân nhắc hội chẩn Hồi sức tích cực (ICU) đặc biệt khi ≥ 4 điểm.';
    }

    this.setResultSeverity(resBox, groupClass);
    const critText = criteria.length > 0 ? ` (${criteria.join(', ')})` : '';
    const copyText = `CURB-65 = ${score}/5 điểm [CRB-65 = ${crbScore}/4]${critText} — ${group}, tử vong ~${mortality}.`;
    this.lastResults.curb65 = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${groupClass}">
        <span class="calc-result-val">${score}</span>
        <span class="calc-result-unit">/ 5 điểm</span>
      </div>
      <div class="calc-result-details">
        <span class="calc-badge-res">CRB-65 (không Ure): ${crbScore}/4</span>
        <span class="calc-badge-res">Tử vong 30 ngày: ${mortality}</span>
      </div>
      <div class="calc-stage-title ${groupClass}">${group}</div>
      <div class="calc-advice-box">💡 <strong>Chỉ định xử trí:</strong> ${recommendation}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetCurb65() {
    ['curb_c', 'curb_u', 'curb_r', 'curb_b', 'curb_65'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.calcCurb65();
  }

  // ============================================================================
  // 13. THANG ĐIỂM qSOFA (SEPSIS)
  // ============================================================================
  // CÔNG CỤ: DDIS — DENGUE DUAL INFECTION SCORE (SEE ET AL., 2013)
  // Đánh giá nguy cơ đồng nhiễm vi khuẩn ở người bệnh SXH Dengue từ N5 trở đi
  // ============================================================================
  templateToolDdis() {
    const ctx = this.getLinkedPatientContext?.();
    const dengueDay = (ctx?.p && window.CLSParser?.getDengueDayNumber)
      ? window.CLSParser.getDengueDayNumber(ctx.p)
      : null;
    const dayBanner = dengueDay !== null
      ? `<div class="hub-auto-detected-strip" style="margin-bottom: 10px;">🦟 Người bệnh đang ở <strong>Ngày ${dengueDay}</strong> SXH Dengue ${dengueDay >= 5 ? '(≥ N5 — chỉ định tầm soát đồng nhiễm vi khuẩn bằng DDIS)' : '(chưa tới N5 — có thể tham khảo nếu nghi ngờ bội nhiễm)'}</div>`
      : '';

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🧫 Thang Điểm DDIS — Đồng Nhiễm Vi Khuẩn SXH Dengue (See et al.)</div>
          <div class="calc-subtitle">Dengue Dual Infection Score (0–5 điểm) · Gợi ý đánh giá từ N5 trở đi để quyết định cấy vi sinh &amp; kháng sinh theo kinh nghiệm</div>
        </div>

        ${dayBanner}

        <div class="calc-checklist">
          <div class="calc-check-item" id="ddisRow_hr">
            <input type="checkbox" id="ddis_hr" onchange="window.clinicalHub.calcDdis()">
            <div class="calc-check-content">
              <span class="calc-check-title">Mạch ≥ 90 lần/phút</span>
              <span class="calc-check-desc">Nhịp tim nhanh (&lt; 90: 0 đ | ≥ 90: +1 đ)</span>
            </div>
            <input type="number" id="ddisHrVal" class="form-control" style="width: 82px; text-align: right; margin-right: 8px;"
              placeholder="l/p" step="1" oninput="window.clinicalHub.syncDdisFromInputs()">
            <span class="calc-check-points">+1 đ</span>
          </div>

          <div class="calc-check-item" id="ddisRow_wbc">
            <input type="checkbox" id="ddis_wbc" onchange="window.clinicalHub.calcDdis()">
            <div class="calc-check-content">
              <span class="calc-check-title">Bạch cầu (WBC) ≥ 6.0 K/µL</span>
              <span class="calc-check-desc">≥ 6,000 /µL (≥ 6 × 10⁹/L) — SXH đơn thuần thường giảm BC</span>
            </div>
            <input type="number" id="ddisWbcVal" class="form-control" style="width: 82px; text-align: right; margin-right: 8px;"
              placeholder="K/µL" step="0.1" oninput="window.clinicalHub.syncDdisFromInputs()">
            <span class="calc-check-points">+1 đ</span>
          </div>

          <div class="calc-check-item" id="ddisRow_hct">
            <input type="checkbox" id="ddis_hct" onchange="window.clinicalHub.calcDdis()">
            <div class="calc-check-content">
              <span class="calc-check-title">Hematocrit (Hct) &lt; 40%</span>
              <span class="calc-check-desc">Không cô đặc máu (≥ 40%: 0 đ | &lt; 40%: +1 đ)</span>
            </div>
            <input type="number" id="ddisHctVal" class="form-control" style="width: 82px; text-align: right; margin-right: 8px;"
              placeholder="%" step="0.1" oninput="window.clinicalHub.syncDdisFromInputs()">
            <span class="calc-check-points">+1 đ</span>
          </div>

          <div class="calc-check-item" id="ddisRow_na">
            <input type="checkbox" id="ddis_na" onchange="window.clinicalHub.calcDdis()">
            <div class="calc-check-content">
              <span class="calc-check-title">Natri máu (Na⁺) &lt; 135 mmol/L</span>
              <span class="calc-check-desc">Hạ Natri máu (≥ 135: 0 đ | &lt; 135: +1 đ)</span>
            </div>
            <input type="number" id="ddisNaVal" class="form-control" style="width: 82px; text-align: right; margin-right: 8px;"
              placeholder="mmol/L" step="0.5" oninput="window.clinicalHub.syncDdisFromInputs()">
            <span class="calc-check-points">+1 đ</span>
          </div>

          <div class="calc-check-item" id="ddisRow_ure">
            <input type="checkbox" id="ddis_ure" onchange="window.clinicalHub.calcDdis()">
            <div class="calc-check-content">
              <span class="calc-check-title">Ure máu ≥ 5.0 mmol/L</span>
              <span class="calc-check-desc">Tăng Ure máu (&lt; 5: 0 đ | ≥ 5: +1 đ)</span>
            </div>
            <input type="number" id="ddisUreVal" class="form-control" style="width: 82px; text-align: right; margin-right: 8px;"
              placeholder="mmol/L" step="0.1" oninput="window.clinicalHub.syncDdisFromInputs()">
            <span class="calc-check-points">+1 đ</span>
          </div>
        </div>

        <div class="calc-result-box" id="ddisResultBox"></div>
        ${this.renderToolActions('ddis', 'resetDdis', 'Sao chép DDIS')}
      </div>
    `;
  }

  syncDdisFromInputs() {
    const readNum = (id) => {
      const raw = document.getElementById(id)?.value;
      if (raw === undefined || raw === null || String(raw).trim() === '') return null;
      const n = parseFloat(raw);
      return Number.isFinite(n) ? n : null;
    };

    const hr = readNum('ddisHrVal');
    const wbc = readNum('ddisWbcVal');
    const hct = readNum('ddisHctVal');
    const na = readNum('ddisNaVal');
    const ure = readNum('ddisUreVal');

    if (hr !== null) { const el = document.getElementById('ddis_hr'); if (el) el.checked = hr >= 90; }
    if (wbc !== null) { const el = document.getElementById('ddis_wbc'); if (el) el.checked = wbc >= 6.0; }
    if (hct !== null) { const el = document.getElementById('ddis_hct'); if (el) el.checked = hct < 40; }
    if (na !== null) { const el = document.getElementById('ddis_na'); if (el) el.checked = na < 135; }
    if (ure !== null) { const el = document.getElementById('ddis_ure'); if (el) el.checked = ure >= 5.0; }

    this.calcDdis();
  }

  calcDdis() {
    let score = 0;
    const criteria = [];

    const readVal = (id) => {
      const raw = document.getElementById(id)?.value;
      return raw !== undefined && String(raw).trim() !== '' ? String(raw).trim() : '';
    };

    if (document.getElementById('ddis_hr')?.checked) {
      score++;
      const v = readVal('ddisHrVal');
      criteria.push(v ? `Mạch ${v}` : 'Mạch ≥90');
    }
    if (document.getElementById('ddis_wbc')?.checked) {
      score++;
      const v = readVal('ddisWbcVal');
      criteria.push(v ? `WBC ${v}` : 'WBC ≥6.0');
    }
    if (document.getElementById('ddis_hct')?.checked) {
      score++;
      const v = readVal('ddisHctVal');
      criteria.push(v ? `Hct ${v}%` : 'Hct <40%');
    }
    if (document.getElementById('ddis_na')?.checked) {
      score++;
      const v = readVal('ddisNaVal');
      criteria.push(v ? `Na ${v}` : 'Na <135');
    }
    if (document.getElementById('ddis_ure')?.checked) {
      score++;
      const v = readVal('ddisUreVal');
      criteria.push(v ? `Ure ${v}` : 'Ure ≥5.0');
    }

    ['ddis_hr', 'ddis_wbc', 'ddis_hct', 'ddis_na', 'ddis_ure'].forEach(id => {
      const el = document.getElementById(id);
      el?.closest('.calc-check-item')?.classList.toggle('active', !!el?.checked);
    });

    const resBox = document.getElementById('ddisResultBox');
    if (!resBox) return;

    let title = '', cls = '', advice = '';
    if (score >= 4) {
      title = '🚨 NGUY CƠ CAO ĐỒNG NHIỄM VI KHUẨN (≥ 4 ĐIỂM)';
      cls = 'res-critical';
      advice = 'Độ đặc hiệu rất cao (~94–95%). Nên cấy máu / cấy bệnh phẩm sớm (đàm, nước tiểu), kiểm tra CRP/PCT, X-quang phổi và cân nhắc khởi trị kháng sinh theo kinh nghiệm phù hợp ổ nhiễm nghi ngờ.';
    } else if (score === 3) {
      title = '⚠️ NGUY CƠ ĐỒNG NHIỄM ĐÁNG LƯU Ý (3 ĐIỂM)';
      cls = 'res-moderate';
      advice = 'Ngưỡng DDIS ≥ 3 có độ nhạy 61% & độ đặc hiệu 83% (See et al.). Đánh giá kỹ lâm sàng tìm ổ nhiễm khu trú (phổi, tiết niệu, tiêu hóa...), làm thêm CRP/PCT và cấy vi sinh nếu còn sốt kéo dài từ N5 trở đi.';
    } else if (score >= 1) {
      title = '🟡 NGUY CƠ THẤP–TRUNG BÌNH (1–2 ĐIỂM)';
      cls = 'res-info';
      advice = 'Ít gợi ý đồng nhiễm vi khuẩn. Tiếp tục theo dõi diễn tiến sốt, sinh hiệu và huyết học; tránh dùng kháng sinh phổ rộng nếu chưa có bằng chứng ổ nhiễm rõ.';
    } else {
      title = '🟢 NGUY CƠ RẤT THẤP (0 ĐIỂM)';
      cls = 'res-good';
      advice = 'Ngưỡng DDIS ≥ 1 có độ nhạy 94.4% — 0 điểm giúp loại trừ tốt đồng nhiễm vi khuẩn tại thời điểm đánh giá.';
    }

    this.setResultSeverity(resBox, cls);
    const critText = criteria.length > 0 ? ` (${criteria.join(', ')})` : '';
    const copyText = `DDIS = ${score}/5 điểm${critText} — ${this.stripLeadingEmoji(title)}.`;
    this.lastResults.ddis = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${cls}">
        <span class="calc-result-val">${score}</span>
        <span class="calc-result-unit">/ 5 điểm</span>
      </div>
      <div class="calc-stage-title ${cls}">${title}</div>
      <div class="calc-advice-box">💡 <strong>Hành động lâm sàng:</strong> ${advice}</div>
      <div class="calc-advice-box" style="margin-top: 6px; font-size: 11.5px; opacity: 0.9;">
        📊 <strong>Hiệu năng (See et al., 2013):</strong> DDIS ≥ 1 (Sn 94.4%) · DDIS ≥ 3 (Sn 61%, Sp 83%) · DDIS ≥ 4 (Sp 94.4–95%)
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetDdis() {
    ['ddisHrVal', 'ddisWbcVal', 'ddisHctVal', 'ddisNaVal', 'ddisUreVal'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    ['ddis_hr', 'ddis_wbc', 'ddis_hct', 'ddis_na', 'ddis_ure'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.calcDdis();
  }

  // ============================================================================
  // CÔNG CỤ: qSOFA
  // ============================================================================
  templateToolQsofa() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🦠 Thang Điểm qSOFA (Quick SOFA — Tầm Soát Sepsis)</div>
          <div class="calc-subtitle">Sàng lọc nhanh nguy cơ nhiễm khuẩn huyết diễn tiến xấu tại buồng bệnh (Sepsis-3)</div>
        </div>

        <div id="qsofaDetectedStrip" class="hub-auto-detected-strip"></div>

        <div class="calc-checklist">
          <label class="calc-check-item">
            <input type="checkbox" id="qsofa_rr" onchange="window.clinicalHub.calcQsofa()">
            <div class="calc-check-content">
              <span class="calc-check-title">Nhịp thở ≥ 22 lần/phút</span>
              <span class="calc-check-desc">Thở nhanh bù trừ toan chuyển hóa hoặc tổn thương phổi</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="qsofa_gcs" onchange="window.clinicalHub.calcQsofa()">
            <div class="calc-check-content">
              <span class="calc-check-title">Rối loạn tri giác (Glasgow &lt; 15)</span>
              <span class="calc-check-desc">Lú lẫn, li bì, bứt rứt hoặc chậm chạp mới xuất hiện</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="qsofa_sbp" onchange="window.clinicalHub.calcQsofa()">
            <div class="calc-check-content">
              <span class="calc-check-title">Huyết áp tâm thu ≤ 100 mmHg</span>
              <span class="calc-check-desc">Hạ huyết áp do giãn mạch nhiễm độc hoặc giảm thể tích</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>
        </div>

        <div class="calc-result-box" id="qsofaResultBox"></div>
        ${this.renderToolActions('qsofa', 'resetQsofa', 'Sao chép qSOFA')}
      </div>
    `;
  }

  calcQsofa() {
    let score = 0;
    const criteria = [];

    if (document.getElementById('qsofa_rr')?.checked) { score++; criteria.push('Thở ≥22'); }
    if (document.getElementById('qsofa_gcs')?.checked) { score++; criteria.push('GCS <15'); }
    if (document.getElementById('qsofa_sbp')?.checked) { score++; criteria.push('SBP ≤100'); }

    ['qsofa_rr', 'qsofa_gcs', 'qsofa_sbp'].forEach(id => {
      const el = document.getElementById(id);
      el?.closest('.calc-check-item')?.classList.toggle('active', !!el?.checked);
    });

    const resBox = document.getElementById('qsofaResultBox');
    if (!resBox) return;

    let title = '', cls = '', advice = '';
    if (score >= 2) {
      title = '🚨 NGUY CƠ CAO SEPSIS / TỬ VONG (≥ 2 ĐIỂM)';
      cls = 'res-critical';
      advice = 'Kích hoạt Gói Sepsis Giờ Đầu (Hour-1 Bundle): (1) Đo Lactate máu, (2) Cấy máu 2 vị trí trước KS, (3) Dùng kháng sinh phổ rộng TM ngay, (4) Bù dịch tinh thể 30 ml/kg nếu tụt HA / Lactate ≥ 4, (5) Vận mạch (Noradrenaline) nếu MAP < 65 mmHg.';
    } else if (score === 1) {
      title = '⚠️ CẢNH BÁO TRUNG BÌNH (1 ĐIỂM)';
      cls = 'res-moderate';
      advice = 'Chưa đủ ngưỡng qSOFA dương tính nhưng cần theo dõi sát sinh hiệu mỗi 2–4h, tìm ổ nhiễm trùng và làm bilan viêm/chức năng tạng.';
    } else {
      title = '🟢 NGUY CƠ THẤP (0 ĐIỂM)';
      cls = 'res-good';
      advice = 'Ít nguy cơ diễn tiến Sepsis nặng tại thời điểm đánh giá. Tiếp tục theo dõi thường quy.';
    }

    this.setResultSeverity(resBox, cls);
    const critText = criteria.length > 0 ? ` (${criteria.join(', ')})` : '';
    const copyText = `qSOFA = ${score}/3 điểm${critText} — ${this.stripLeadingEmoji(title)}.`;
    this.lastResults.qsofa = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${cls}">
        <span class="calc-result-val">${score}</span>
        <span class="calc-result-unit">/ 3 điểm</span>
      </div>
      <div class="calc-stage-title ${cls}">${title}</div>
      <div class="calc-advice-box">💡 <strong>Hành động lâm sàng:</strong> ${advice}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetQsofa() {
    ['qsofa_rr', 'qsofa_gcs', 'qsofa_sbp'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.calcQsofa();
  }

  prefillQsofaFromPatient() {
    const rrEl = document.getElementById('qsofa_rr');
    const gcsEl = document.getElementById('qsofa_gcs');
    const sbpEl = document.getElementById('qsofa_sbp');
    const strip = document.getElementById('qsofaDetectedStrip');
    if (rrEl) rrEl.checked = false;
    if (gcsEl) gcsEl.checked = false;
    if (sbpEl) sbpEl.checked = false;
    if (strip) strip.innerHTML = '';

    const ctx = this.getLinkedPatientContext();
    if (!ctx) return 0;
    const { vitals } = ctx;
    let filledCount = 0;
    const badges = [];
    if (rrEl && vitals.rr !== undefined) {
      rrEl.checked = vitals.rr >= 22;
      filledCount++;
      badges.push(`Nhịp thở: ${vitals.rr} l/p${vitals.rr >= 22 ? ' (+1đ)' : ''}`);
    }
    if (gcsEl && vitals.alteredMental !== undefined) {
      gcsEl.checked = vitals.alteredMental === true;
      filledCount++;
      badges.push(vitals.gcs !== undefined ? `GCS: ${vitals.gcs}${vitals.gcs < 15 ? ' (+1đ)' : ''}` : `Tri giác: ${vitals.alteredMental ? 'RL (+1đ)' : 'Tỉnh'}`);
    }
    if (sbpEl && vitals.sbp !== undefined) {
      sbpEl.checked = vitals.sbp <= 100;
      filledCount++;
      badges.push(`HATT: ${vitals.sbp} mmHg${vitals.sbp <= 100 ? ' (+1đ)' : ''}`);
    }
    if (strip && badges.length > 0) {
      strip.innerHTML = `<span class="hub-auto-lbl">⚡ Tự nhận diện từ hồ sơ:</span> ${badges.map(b => `<span class="hub-auto-chip">${this.escapeHtml(b)}</span>`).join('')}`;
    }
    return filledCount;
  }

  // ============================================================================
  // 13B. THANG ĐIỂM SOFA ĐẦY ĐỦ 6 CƠ QUAN (SEPSIS-3 — TỰ ĐIỀN TỪ CLS & SINH HIỆU)
  // ============================================================================
  templateToolSofa() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">⚕️ Thang Điểm SOFA (Sequential Organ Failure Assessment)</div>
          <div class="calc-subtitle">Đánh giá suy đa tạng theo Sepsis-3 (tăng ≥ 2 điểm = Nhiễm khuẩn huyết). Tự nạp số liệu từ CLS &amp; LS của NB.</div>
        </div>

        <div id="sofaDetectedStrip" class="hub-auto-detected-strip"></div>

        <div class="calc-grid">
          <div class="calc-form-group">
            <label class="calc-label" for="sofa_resp">1. Hô hấp — PaO₂/FiO₂ (mmHg)</label>
            <select id="sofa_resp" class="calc-select" onchange="window.clinicalHub.calcSofa()">
              <option value="0">0đ — ≥ 400 (Bình thường)</option>
              <option value="1">1đ — 300 – 399</option>
              <option value="2">2đ — 200 – 299</option>
              <option value="3">3đ — 100 – 199 (có hỗ trợ hô hấp)</option>
              <option value="4">4đ — &lt; 100 (có hỗ trợ hô hấp)</option>
            </select>
          </div>

          <div class="calc-form-group">
            <label class="calc-label" for="sofa_coag">2. Đông máu — Tiểu cầu PLT (K/uL)</label>
            <select id="sofa_coag" class="calc-select" onchange="window.clinicalHub.calcSofa()">
              <option value="0">0đ — ≥ 150</option>
              <option value="1">1đ — 100 – 149</option>
              <option value="2">2đ — 50 – 99</option>
              <option value="3">3đ — 20 – 49</option>
              <option value="4">4đ — &lt; 20</option>
            </select>
          </div>

          <div class="calc-form-group">
            <label class="calc-label" for="sofa_liver">3. Gan — Bilirubin toàn phần (µmol/L)</label>
            <select id="sofa_liver" class="calc-select" onchange="window.clinicalHub.calcSofa()">
              <option value="0">0đ — &lt; 20 (&lt; 1.2 mg/dL)</option>
              <option value="1">1đ — 20 – 32 (1.2 – 1.9 mg/dL)</option>
              <option value="2">2đ — 33 – 101 (2.0 – 5.9 mg/dL)</option>
              <option value="3">3đ — 102 – 204 (6.0 – 11.9 mg/dL)</option>
              <option value="4">4đ — &gt; 204 (≥ 12 mg/dL)</option>
            </select>
          </div>

          <div class="calc-form-group">
            <label class="calc-label" for="sofa_cv">4. Tim mạch — MAP / Vận mạch</label>
            <select id="sofa_cv" class="calc-select" onchange="window.clinicalHub.calcSofa()">
              <option value="0">0đ — MAP ≥ 70 mmHg</option>
              <option value="1">1đ — MAP &lt; 70 mmHg</option>
              <option value="2">2đ — Dopamin ≤ 5 hoặc Dobutamin</option>
              <option value="3">3đ — Noradrenalin ≤ 0.1 µg/kg/ph</option>
              <option value="4">4đ — Noradrenalin &gt; 0.1 µg/kg/ph</option>
            </select>
          </div>

          <div class="calc-form-group">
            <label class="calc-label" for="sofa_cns">5. Thần kinh — Glasgow (GCS)</label>
            <select id="sofa_cns" class="calc-select" onchange="window.clinicalHub.calcSofa()">
              <option value="0">0đ — GCS 15</option>
              <option value="1">1đ — GCS 13 – 14</option>
              <option value="2">2đ — GCS 10 – 12</option>
              <option value="3">3đ — GCS 6 – 9</option>
              <option value="4">4đ — GCS &lt; 6</option>
            </select>
          </div>

          <div class="calc-form-group">
            <label class="calc-label" for="sofa_renal">6. Thận — Creatinin (µmol/L) / Nước tiểu</label>
            <select id="sofa_renal" class="calc-select" onchange="window.clinicalHub.calcSofa()">
              <option value="0">0đ — &lt; 110 (&lt; 1.2 mg/dL)</option>
              <option value="1">1đ — 110 – 170 (1.2 – 1.9 mg/dL)</option>
              <option value="2">2đ — 171 – 299 (2.0 – 3.4 mg/dL)</option>
              <option value="3">3đ — 300 – 440 hoặc NT &lt; 500 mL/24h</option>
              <option value="4">4đ — &gt; 440 hoặc NT &lt; 200 mL/24h</option>
            </select>
          </div>
        </div>

        <div id="sofaResultBox" class="calc-result-box"></div>
        ${this.renderToolActions('sofa', 'resetSofa', 'Sao chép SOFA')}
      </div>
    `;
  }

  prefillSofaFromPatient() {
    const setSel = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = String(val);
    };
    ['sofa_resp', 'sofa_coag', 'sofa_liver', 'sofa_cv', 'sofa_cns', 'sofa_renal'].forEach(id => setSel(id, 0));
    const strip = document.getElementById('sofaDetectedStrip');
    if (strip) strip.innerHTML = '';

    const ctx = this.getLinkedPatientContext();
    if (!ctx) return 0;
    const { series, vitals } = ctx;

    if (window.CLSParser?.computeSofaBreakdown) {
      const bd = window.CLSParser.computeSofaBreakdown(series, vitals);
      const map = [
        ['sofa_resp', bd.organs.resp],
        ['sofa_coag', bd.organs.coag],
        ['sofa_liver', bd.organs.liver],
        ['sofa_cv', bd.organs.cv],
        ['sofa_cns', bd.organs.cns],
        ['sofa_renal', bd.organs.renal]
      ];
      const badges = [];
      map.forEach(([id, info]) => {
        if (info.measured) {
          setSel(id, info.score);
          badges.push(`${info.source} → ${info.score}đ`);
        }
      });
      if (strip && badges.length > 0) {
        strip.innerHTML = `<span class="hub-auto-lbl">⚡ Tự nhận diện (${bd.measured}/6 cơ quan):</span> ${badges.map(b => `<span class="hub-auto-chip">${this.escapeHtml(b)}</span>`).join('')}`;
      }
      return bd.measured;
    }

    return 0;
  }

  calcSofa() {
    const items = [
      { id: 'sofa_resp', lbl: 'HH' },
      { id: 'sofa_coag', lbl: 'TC' },
      { id: 'sofa_liver', lbl: 'Gan' },
      { id: 'sofa_cv', lbl: 'TM' },
      { id: 'sofa_cns', lbl: 'TK' },
      { id: 'sofa_renal', lbl: 'Thận' }
    ];

    let total = 0;
    const parts = [];
    items.forEach(it => {
      const v = parseInt(document.getElementById(it.id)?.value || '0', 10) || 0;
      total += v;
      if (v > 0) parts.push(`${it.lbl}:${v}`);
    });

    const resBox = document.getElementById('sofaResultBox');
    if (!resBox) return;

    let title = '', cls = '', advice = '';
    if (total >= 10) {
      title = '🚨 SUY ĐA TẠNG RẤT NẶNG (Tử vong ước tính > 40–50%)';
      cls = 'res-critical';
      advice = 'Cần hội chẩn Hồi sức tích cực (ICU) ngay, theo dõi huyết động liên tục, kháng sinh phổ rộng tối ưu liều theo chức năng thận và hỗ trợ cơ quan.';
    } else if (total >= 2) {
      title = '⚠️ ĐỦ TIÊU CHUẨN SEPSIS-3 (SOFA ≥ 2 ĐIỂM)';
      cls = 'res-severe';
      advice = 'Xác định có rối loạn chức năng cơ quan do nhiễm trùng (Sepsis). Thực hiện gói giờ đầu, đánh giá lại SOFA mỗi 12–24 giờ để theo dõi đáp ứng điều trị.';
    } else if (total === 1) {
      title = '🟡 RỐI LOẠN CƠ QUAN NHẸ (1 ĐIỂM)';
      cls = 'res-mild';
      advice = 'Theo dõi sát sinh hiệu và diễn tiến CLS (tiểu cầu, creatinin, bilirubin) để phát hiện sớm tiến triển sang ≥ 2 điểm.';
    } else {
      title = '🟢 CHƯA GHI NHẬN SUY TẠNG (0 ĐIỂM)';
      cls = 'res-good';
      advice = 'Chưa có dấu hiệu suy tạng trên 6 hệ cơ quan tại thời điểm đánh giá.';
    }

    this.setResultSeverity(resBox, cls);
    const det = parts.length ? ` (${parts.join(', ')})` : '';
    const copyText = `SOFA = ${total}/24 điểm${det}`;
    this.lastResults.sofa = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${cls}">
        <span class="calc-result-val">${total}</span>
        <span class="calc-result-unit">/ 24 điểm</span>
      </div>
      <div class="calc-stage-title ${cls}">${title}</div>
      <div class="calc-advice-box">💡 <strong>Gợi ý lâm sàng:</strong> ${advice}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetSofa() {
    ['sofa_resp', 'sofa_coag', 'sofa_liver', 'sofa_cv', 'sofa_cns', 'sofa_renal'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '0';
    });
    this.calcSofa();
  }

  // ============================================================================
  // 13C. TIÊU CHUẨN SIRS (ĐÁP ỨNG VIÊM HỆ THỐNG — TỰ NHẬN DIỆN WBC & SINH HIỆU)
  // ============================================================================
  templateToolSirs() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🔥 Tiêu Chuẩn SIRS (Đáp Ứng Viêm Hệ Thống)</div>
          <div class="calc-subtitle">Sàng lọc phản ứng viêm hệ thống dựa trên Số lượng bạch cầu (WBC) &amp; dấu hiệu sinh tồn (≥ 2 tiêu chí = SIRS dương tính)</div>
        </div>

        <div id="sirsDetectedStrip" class="hub-auto-detected-strip"></div>

        <div class="calc-checklist">
          <label class="calc-check-item">
            <input type="checkbox" id="sirs_temp" onchange="window.clinicalHub.calcSirs()">
            <div class="calc-check-content">
              <span class="calc-check-title">Nhiệt độ &gt; 38.0°C hoặc &lt; 36.0°C</span>
              <span class="calc-check-desc">Sốt cao hoặc hạ thân nhiệt do nhiễm trùng nặng</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="sirs_hr" onchange="window.clinicalHub.calcSirs()">
            <div class="calc-check-content">
              <span class="calc-check-title">Nhịp tim (Mạch) &gt; 90 lần/phút</span>
              <span class="calc-check-desc">Nhịp nhanh xoang đáp ứng viêm / giảm thể tích</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="sirs_rr" onchange="window.clinicalHub.calcSirs()">
            <div class="calc-check-content">
              <span class="calc-check-title">Nhịp thở &gt; 20 lần/phút hoặc PaCO₂ &lt; 32 mmHg</span>
              <span class="calc-check-desc">Tăng thông khí bù trừ toan chuyển hóa / tổn thương phổi</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="sirs_wbc" onchange="window.clinicalHub.calcSirs()">
            <div class="calc-check-content">
              <span class="calc-check-title">Số lượng bạch cầu (WBC) &gt; 12 G/L hoặc &lt; 4 G/L (hoặc &gt; 10% bạch cầu non)</span>
              <span class="calc-check-desc">Tự nhận diện từ WBC / BC / Bạch cầu / Số lượng bạch cầu trong CLS</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>
        </div>

        <div class="calc-result-box" id="sirsResultBox"></div>
        ${this.renderToolActions('sirs', 'resetSirs', 'Sao chép SIRS')}
      </div>
    `;
  }

  prefillSirsFromPatient() {
    const tempEl = document.getElementById('sirs_temp');
    const hrEl = document.getElementById('sirs_hr');
    const rrEl = document.getElementById('sirs_rr');
    const wbcEl = document.getElementById('sirs_wbc');
    const strip = document.getElementById('sirsDetectedStrip');
    [tempEl, hrEl, rrEl, wbcEl].forEach(el => { if (el) el.checked = false; });
    if (strip) strip.innerHTML = '';

    const ctx = this.getLinkedPatientContext();
    if (!ctx) return 0;
    const { series, vitals } = ctx;
    let filledCount = 0;
    const badges = [];

    if (tempEl && vitals.temp !== undefined) {
      const hit = vitals.temp > 38 || vitals.temp < 36;
      tempEl.checked = hit;
      filledCount++;
      badges.push(`T°: ${vitals.temp}°C${hit ? ' (+1đ)' : ''}`);
    }
    if (hrEl && vitals.hr !== undefined) {
      const hit = vitals.hr > 90;
      hrEl.checked = hit;
      filledCount++;
      badges.push(`Mạch: ${vitals.hr}${hit ? ' (+1đ)' : ''}`);
    }
    const paco2 = series.paco2?.length ? series.paco2[series.paco2.length - 1] : undefined;
    if (rrEl && (vitals.rr !== undefined || paco2 !== undefined)) {
      const rrHit = vitals.rr !== undefined && vitals.rr > 20;
      const paco2Hit = paco2 !== undefined && paco2 < 32;
      const hit = rrHit || paco2Hit;
      rrEl.checked = hit;
      filledCount++;
      if (paco2Hit && !rrHit) {
        badges.push(`PaCO2: ${paco2} (+1đ)`);
      } else if (vitals.rr !== undefined) {
        badges.push(`NT: ${vitals.rr}${rrHit ? ' (+1đ)' : ''}`);
      } else {
        badges.push(`PaCO2: ${paco2}${paco2Hit ? ' (+1đ)' : ''}`);
      }
    }
    if (wbcEl && series.wbc?.length) {
      const wbc = series.wbc[series.wbc.length - 1];
      const hit = wbc > 12 || wbc < 4;
      wbcEl.checked = hit;
      filledCount++;
      badges.push(`WBC: ${wbc} G/L${hit ? ' (+1đ)' : ''}`);
    }
    if (strip && badges.length > 0) {
      strip.innerHTML = `<span class="hub-auto-lbl">⚡ Tự nhận diện từ hồ sơ:</span> ${badges.map(b => `<span class="hub-auto-chip">${this.escapeHtml(b)}</span>`).join('')}`;
    }
    return filledCount;
  }

  calcSirs() {
    let score = 0;
    const criteria = [];
    if (document.getElementById('sirs_temp')?.checked) { score++; criteria.push('T° bất thường'); }
    if (document.getElementById('sirs_hr')?.checked) { score++; criteria.push('Mạch >90'); }
    if (document.getElementById('sirs_rr')?.checked) { score++; criteria.push('NT >20/PaCO2 <32'); }
    if (document.getElementById('sirs_wbc')?.checked) { score++; criteria.push('WBC >12/<4'); }

    ['sirs_temp', 'sirs_hr', 'sirs_rr', 'sirs_wbc'].forEach(id => {
      const el = document.getElementById(id);
      el?.closest('.calc-check-item')?.classList.toggle('active', !!el?.checked);
    });

    const resBox = document.getElementById('sirsResultBox');
    if (!resBox) return;

    let title = '', cls = '', advice = '';
    if (score >= 3) {
      title = `🚨 SIRS DƯƠNG TÍNH MẠNH (${score}/4 TIÊU CHÍ)`;
      cls = 'res-critical';
      advice = 'Đáp ứng viêm hệ thống rõ rệt! Đánh giá ngay ổ nhiễm trùng, chấm thêm qSOFA & SOFA để tầm soát nhiễm khuẩn huyết (Sepsis-3), cân nhắc cấy máu, đo Lactate & CRP/PCT.';
    } else if (score === 2) {
      title = '⚠️ ĐỦ TIÊU CHUẨN SIRS (2/4 TIÊU CHÍ)';
      cls = 'res-moderate';
      advice = 'Có hội chứng đáp ứng viêm hệ thống. Theo dõi sát sinh hiệu, kiểm tra dấu hiệu suy tạng (SOFA) và bilan nhiễm trùng.';
    } else {
      title = `🟢 CHƯA ĐỦ TIÊU CHUẨN SIRS (${score}/4)`;
      cls = 'res-good';
      advice = 'Ít gợi ý phản ứng viêm hệ thống nặng tại thời điểm đánh giá. Tiếp tục theo dõi lâm sàng.';
    }

    this.setResultSeverity(resBox, cls);
    const critText = criteria.length ? ` (${criteria.join(', ')})` : '';
    const copyText = `SIRS = ${score}/4 tiêu chí${critText} — ${this.stripLeadingEmoji(title)}.`;
    this.lastResults.sirs = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${cls}">
        <span class="calc-result-val">${score}</span>
        <span class="calc-result-unit">/ 4 tiêu chí</span>
      </div>
      <div class="calc-stage-title ${cls}">${title}</div>
      <div class="calc-advice-box">💡 <strong>Gợi ý lâm sàng:</strong> ${advice}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetSirs() {
    ['sirs_temp', 'sirs_hr', 'sirs_rr', 'sirs_wbc'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.calcSirs();
  }

  // ============================================================================
  // 13D. TỪ ĐIỂN NHẬN DIỆN CLS (34 MÃ) + TÙY CHỈNH TÊN RIÊNG HIS + KIỂM THỬ LIVE
  // ============================================================================
  templateToolClsDict() {
    const parser = window.CLSParser;
    const dict = parser?.CLS_DICTIONARY || {};
    const customList = parser?.getCustomAliases?.() || [];
    const activeGroup = this.state.clsDictGroup || 'all';
    const groups = ['all', 'Huyết học', 'Sinh hóa', 'Điện giải & KMĐM', 'Viêm & Đông máu'];

    const entries = Object.values(dict).filter(d => activeGroup === 'all' || d.group === activeGroup);
    const p = this.getLinkedPatient();
    const defaultSample = p?.cls_hien_co?.trim()
      ? p.cls_hien_co.trim()
      : 'Số lượng tiểu cầu: 140.000 -> 65.000 /mm3\nDung tích hồng cầu: 38 -> 46%\nSố lượng bạch cầu: 16.500 /mm3\nĐịnh lượng Creatinin: 1.9 mg/dL, Ure: 9.2 mmol/L\nBilirubin toàn phần: 2.5 mg/dL, AST/ALT: 120/145 U/L';

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🔬 Từ Điển Nhận Diện CLS &amp; Kiểm Thử Tự Động</div>
          <div class="calc-subtitle">Hệ thống tự động hiểu tên tiếng Việt, tiếng Anh, ký hiệu viết tắt &amp; kết quả dán từ HIS để tính ΔHct, ΔPLT, qSOFA, SOFA, SIRS, CURB-65, eGFR...</div>
        </div>

        <div class="cls-dict-tester-box">
          <div class="cls-dict-tester-head">
            <label class="calc-label" for="clsDictTestInput" style="margin:0;">⚡ Thử dán kết quả CLS (hoặc từ hồ sơ NB đang chọn):</label>
            <button type="button" class="calc-mini-btn" onclick="window.clinicalHub.loadClsDictSample()">🧪 Nạp mẫu HIS</button>
          </div>
          <textarea id="clsDictTestInput" class="calc-input cls-dict-textarea" rows="4"
            placeholder="VD: Số lượng tiểu cầu: 120 -> 55 K/uL, Số lượng bạch cầu: 15.200 /mm3, Hct: 39 -> 47%..."
            oninput="window.clinicalHub.runClsDictTester()">${this.escapeHtml(defaultSample)}</textarea>
          <div id="clsDictTestOutput" class="cls-dict-test-output"></div>
        </div>

        <div class="cls-dict-custom-box">
          <div class="calc-label" style="margin-bottom:6px;">➕ Thêm tên gọi riêng của bệnh viện / HIS (tùy chỉnh cá nhân):</div>
          <div class="cls-dict-custom-row">
            <input type="text" id="clsCustomAliasInput" class="calc-input" placeholder="VD: TC-M, SLBC máu, Crea HT...">
            <select id="clsCustomKeySelect" class="calc-select">
              ${Object.values(dict).map(d => `<option value="${d.key}">${d.code} — ${this.escapeHtml(d.viName)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-primary" onclick="window.clinicalHub.addCustomClsAliasFromHub()">+ Thêm</button>
          </div>
          ${customList.length > 0 ? `
            <div class="cls-dict-custom-tags">
              ${customList.map(c => {
                const info = dict[c.key];
                return `<span class="cls-custom-tag"><b>${this.escapeHtml(c.alias)}</b> → ${this.escapeHtml(info?.code || c.key)} <button type="button" data-alias="${this.escapeHtml(c.alias)}" onclick="window.clinicalHub.removeCustomClsAliasFromHub(this.dataset.alias)" title="Xóa">✕</button></span>`;
              }).join('')}
            </div>
          ` : ''}
        </div>

        <div class="calc-quick-chips" style="margin-top:8px;">
          ${groups.map(g => `
            <button type="button" class="calc-chip ${activeGroup === g ? 'active' : ''}"
              onclick="window.clinicalHub.setClsDictGroup('${g}')">${g === 'all' ? `Tất cả (${Object.keys(dict).length})` : g}</button>
          `).join('')}
        </div>

        <div class="cls-dict-table-wrap">
          <table class="calc-mini-table cls-dict-table">
            <thead>
              <tr>
                <th>Mã chuẩn</th>
                <th>Tên tiếng Việt</th>
                <th>Đơn vị chuẩn</th>
                <th>Các cách viết tự nhận diện</th>
              </tr>
            </thead>
            <tbody>
              ${entries.map(d => `
                <tr>
                  <td><strong>${this.escapeHtml(d.code)}</strong></td>
                  <td>${this.escapeHtml(d.viName)}</td>
                  <td><code>${this.escapeHtml(d.unit || '—')}</code></td>
                  <td class="cls-dict-aliases-cell">${this.escapeHtml(d.aliases.slice(0, 7).join(', '))}${d.aliases.length > 7 ? '…' : ''}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  setClsDictGroup(group) {
    this.state.clsDictGroup = group || 'all';
    this.renderActiveTool();
  }

  loadClsDictSample() {
    const el = document.getElementById('clsDictTestInput');
    if (!el) return;
    el.value = 'Số lượng tiểu cầu: 140.000 -> 85.000 -> 45.000 /mm3\nDung tích hồng cầu (HCT): 38% (06h) -> 46% (16h)\nSố lượng bạch cầu: 18.500 /mm3\nĐịnh lượng Creatinin: 2.1 mg/dL, Ure: 9.5 mmol/L\nBilirubin toàn phần: 2.4 mg/dL, Albumin: 2.8 g/dL\nĐGĐ: Na/K/Cl 128/3.2/96, Glucose: 22 mmol/L, HCO3: 15\nPaO2: 75, FiO2: 40%';
    this.runClsDictTester();
  }

  runClsDictTester() {
    const el = document.getElementById('clsDictTestInput');
    const out = document.getElementById('clsDictTestOutput');
    if (!el || !out || !window.CLSParser) return;
    const text = el.value || '';
    const series = window.CLSParser.extractClsSeries(text);
    const items = series._recognized || [];
    const mockPatient = {
      ...(this.getLinkedPatient() || { nam_sinh_tuoi: '1965 (61)' }),
      cls_hien_co: text
    };
    const metrics = window.CLSParser.computeMetrics(mockPatient);

    if (!items.length) {
      out.innerHTML = `<div class="cls-dict-empty">Chưa nhận diện được chỉ số CLS nào. Thử nhập VD: <code>PLT: 85</code>, <code>Số lượng bạch cầu: 14.500</code>, <code>Hct: 38 -> 46%</code></div>`;
      return;
    }

    out.innerHTML = `
      <div class="cls-dict-out-section">
        <div class="cls-dict-out-lbl">✅ Nhận diện ${items.length} chỉ số CLS:</div>
        <div class="cls-rec-chips">
          ${items.map(it => {
            const valStr = it.values.length >= 2 ? it.values.join(' → ') : String(it.latest);
            return `<span class="cls-rec-chip cls-rec-ok" title="${this.escapeHtml(it.viName)}"><b>${this.escapeHtml(it.code)}</b> (${this.escapeHtml(it.viName)}): ${this.escapeHtml(valStr)}${it.unit ? ` <small>${this.escapeHtml(it.unit)}</small>` : ''}</span>`;
          }).join('')}
        </div>
      </div>
      ${metrics.length > 0 ? `
        <div class="cls-dict-out-section" style="margin-top:8px;">
          <div class="cls-dict-out-lbl">📊 Chỉ số &amp; thang điểm tự động tính được (${metrics.length}):</div>
          <div class="med-a-metrics-pills">
            ${metrics.map(m => `<span class="a-metric-pill a-metric-${m.level}" title="${this.escapeHtml(m.tooltip)}">${this.escapeHtml(m.short)}</span>`).join('')}
          </div>
        </div>
      ` : ''}
    `;
  }

  addCustomClsAliasFromHub() {
    const aliasInput = document.getElementById('clsCustomAliasInput');
    const keySelect = document.getElementById('clsCustomKeySelect');
    const alias = (aliasInput?.value || '').trim();
    const key = keySelect?.value || '';
    if (!alias) {
      if (window.showToast) window.showToast('⚠️ Vui lòng nhập tên gọi / ký hiệu CLS cần thêm');
      aliasInput?.focus();
      return;
    }
    if (window.CLSParser?.addCustomAlias?.(alias, key)) {
      window.patientController?.render?.();
      window.patientController?.updateModalDiagnosisMetricsPreview?.();
      this.renderActiveTool();
      if (window.showToast) window.showToast(`✅ Đã thêm nhận diện "${alias}" → ${window.CLSParser.CLS_DICTIONARY[key]?.code}`);
    }
  }

  removeCustomClsAliasFromHub(alias) {
    if (window.CLSParser?.removeCustomAlias?.(alias)) {
      window.patientController?.render?.();
      window.patientController?.updateModalDiagnosisMetricsPreview?.();
      this.renderActiveTool();
      if (window.showToast) window.showToast(`🗑️ Đã xóa ký hiệu tùy chỉnh "${alias}"`);
    }
  }

  // ============================================================================
  // 14. THANG ĐIỂM HÔN MÊ GLASGOW (GCS - CHỌN 1 CHẠM + HỖ TRỢ NKQ)
  // ============================================================================
  templateToolGlasgow() {
    const eOpts = [
      { v: 4, t: '4 — Tự nhiên' },
      { v: 3, t: '3 — Khi gọi' },
      { v: 2, t: '2 — Khi kích thích đau' },
      { v: 1, t: '1 — Không mở mắt' }
    ];
    const vOpts = [
      { v: 5, t: '5 — Định hướng tốt' },
      { v: 4, t: '4 — Lẫn lộn' },
      { v: 3, t: '3 — Từ ngữ không phù hợp' },
      { v: 2, t: '2 — Ú ớ vô nghĩa' },
      { v: 1, t: '1 — Không phát âm' }
    ];
    const mOpts = [
      { v: 6, t: '6 — Đúng y lệnh' },
      { v: 5, t: '5 — Gạt đúng chỗ đau' },
      { v: 4, t: '4 — Rụt chi khi đau' },
      { v: 3, t: '3 — Gấp cứng mất vỏ' },
      { v: 2, t: '2 — Duỗi cứng mất não' },
      { v: 1, t: '1 — Không đáp ứng' }
    ];

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🧠 Thang Điểm Hôn Mê Glasgow (GCS)</div>
          <div class="calc-subtitle">Chấm nhanh 1 chạm Mắt (E), Lời nói (V / T-NKQ), Vận động (M)</div>
        </div>

        <div class="calc-seg-stack">
          <div class="calc-seg-row">
            <div class="calc-seg-label">👁️ Mở Mắt (Eye — E)</div>
            <div class="calc-seg-pills">
              ${eOpts.map(o => `
                <button type="button" class="calc-pill-btn ${this.state.gcsE === o.v ? 'active' : ''}"
                  onclick="window.clinicalHub.setGcs('E', ${o.v})">${o.t}</button>
              `).join('')}
            </div>
          </div>

          <div class="calc-seg-row">
            <div class="calc-seg-label" style="display:flex; justify-content:space-between; align-items:center;">
              <span>🗣️ Đáp Ứng Lời Nói (Verbal — V)</span>
              <label class="calc-inline-check">
                <input type="checkbox" id="gcsIntubated" ${this.state.gcsIntubated ? 'checked' : ''}
                  onchange="window.clinicalHub.toggleGcsIntubated(this.checked)">
                <span>Đang đặt NKQ (V-T)</span>
              </label>
            </div>
            <div class="calc-seg-pills ${this.state.gcsIntubated ? 'disabled-group' : ''}">
              ${vOpts.map(o => `
                <button type="button" class="calc-pill-btn ${!this.state.gcsIntubated && this.state.gcsV === o.v ? 'active' : ''}"
                  ${this.state.gcsIntubated ? 'disabled' : ''}
                  onclick="window.clinicalHub.setGcs('V', ${o.v})">${o.t}</button>
              `).join('')}
            </div>
          </div>

          <div class="calc-seg-row">
            <div class="calc-seg-label">💪 Đáp Ứng Vận Động (Motor — M)</div>
            <div class="calc-seg-pills">
              ${mOpts.map(o => `
                <button type="button" class="calc-pill-btn ${this.state.gcsM === o.v ? 'active' : ''}"
                  onclick="window.clinicalHub.setGcs('M', ${o.v})">${o.t}</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="gcsResultBox"></div>
        ${this.renderToolActions('glasgow', 'resetGlasgow', 'Sao chép GCS')}
      </div>
    `;
  }

  setGcs(part, val) {
    if (part === 'E') this.state.gcsE = val;
    else if (part === 'V') { this.state.gcsV = val; this.state.gcsIntubated = false; }
    else if (part === 'M') this.state.gcsM = val;
    this.renderActiveTool();
  }

  toggleGcsIntubated(checked) {
    this.state.gcsIntubated = !!checked;
    this.renderActiveTool();
  }

  calcGlasgow() {
    const e = this.state.gcsE;
    const m = this.state.gcsM;
    const isT = this.state.gcsIntubated;
    const v = isT ? 1 : this.state.gcsV;
    const total = isT ? (e + m) : (e + v + m);
    const totalLabel = isT ? `${total}T` : `${total}`;
    const compLabel = isT ? `E${e}VTM${m}` : `E${e}V${v}M${m}`;

    const resBox = document.getElementById('gcsResultBox');
    if (!resBox) return;

    let level = '', levelClass = '', note = '';
    if (isT) {
      if (total >= 9) {
        level = 'Đang đặt NKQ — Tỉnh / đáp ứng tốt (E+M = ' + total + 'T)';
        levelClass = 'res-good';
        note = 'Người bệnh đang đặt nội khí quản nhưng mở mắt và vận động tốt (tối đa 10T). Đánh giá mức độ an thần (RASS) và tiêu chuẩn cai máy thở.';
      } else if (total >= 7) {
        level = 'Đang đặt NKQ — Rối loạn tri giác trung bình (' + totalLabel + ')';
        levelClass = 'res-moderate';
        note = 'Người bệnh đang đặt NKQ có giảm đáp ứng mở mắt/vận động. Kiểm tra mức độ an thần, khí máu, đường huyết & nguyên nhân thần kinh.';
      } else {
        level = '🚨 ĐANG ĐẶT NKQ — HÔN MÊ / TRI GIÁC NẶNG (' + totalLabel + ')';
        levelClass = 'res-critical';
        note = 'Đáp ứng mở mắt & vận động rất kém dù đang đặt NKQ. Kiểm tra an thần, đồng tử, phản xạ thân não, khí máu và chỉ định chẩn đoán hình ảnh sọ não nếu nghi ngờ tổn thương nội sọ.';
      }
    } else if (total >= 13) {
      level = 'Tri giác nhẹ / Tỉnh táo (GCS 13–15)';
      levelClass = 'res-good';
      note = 'Tri giác ổn định. Tiếp tục theo dõi sinh hiệu và đánh giá thần kinh định kỳ.';
    } else if (total >= 9) {
      level = 'Rối loạn tri giác trung bình — Li bì / lơ mơ (GCS 9–12)';
      levelClass = 'res-moderate';
      note = 'Theo dõi sát nguy cơ hít sặc, đường thở, kiểm tra đường huyết mao mạch, khí máu & nguyên nhân tổn thương não/nhiễm độc.';
    } else {
      level = '🚨 HÔN MÊ / RỐI LOẠN TRI GIÁC NẶNG (GCS ≤ 8)';
      levelClass = 'res-critical';
      note = 'Nguy cơ cao mất phản xạ bảo vệ đường thở! Chỉ định đặt nội khí quản bảo vệ đường thở & chuyển Hồi sức tích cực.';
    }

    this.setResultSeverity(resBox, levelClass);
    const copyText = `Glasgow (GCS) = ${totalLabel}${isT ? '' : '/15'} (${compLabel}) — ${this.stripLeadingEmoji(level)}.`;
    this.lastResults.glasgow = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${levelClass}">
        <span class="calc-result-val">${totalLabel}</span>
        <span class="calc-result-unit">${isT ? '(Đặt NKQ)' : '/ 15 điểm'} • ${compLabel}</span>
      </div>
      <div class="calc-stage-title ${levelClass}">${level}</div>
      <div class="calc-advice-box">💡 <strong>Lưu ý lâm sàng:</strong> ${note}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetGlasgow() {
    this.state.gcsE = 4;
    this.state.gcsV = 5;
    this.state.gcsIntubated = false;
    this.state.gcsM = 6;
    this.renderActiveTool();
  }

  // ============================================================================
  // 15. THANG ĐIỂM CHILD-PUGH XƠ GAN (CHỌN 1 CHẠM)
  // ============================================================================
  prefillChildPughStateFromPatient() {
    this.state.cp = { bili: 1, alb: 1, inr: 1, asc: 1, enc: 1 };
    const ctx = this.getLinkedPatientContext();
    if (!ctx) return;
    const { series } = ctx;
    if (series.bili?.vals?.length) {
      const b = series.bili.vals[series.bili.vals.length - 1];
      this.state.cp.bili = b > 51 ? 3 : (b >= 34 ? 2 : 1);
    }
    if (series.alb?.length) {
      const a = series.alb[series.alb.length - 1];
      this.state.cp.alb = a < 28 ? 3 : (a <= 35 ? 2 : 1);
    }
    if (series.inr?.length) {
      const inr = series.inr[series.inr.length - 1];
      this.state.cp.inr = inr > 2.3 ? 3 : (inr >= 1.7 ? 2 : 1);
    } else if (series.pt?.length) {
      const pt = series.pt[series.pt.length - 1];
      this.state.cp.inr = pt < 30 ? 3 : (pt <= 50 ? 2 : 1);
    }
  }

  templateToolChildPugh() {
    const cp = this.state.cp;
    const rows = [
      {
        key: 'bili', label: 'Bilirubin toàn phần',
        opts: [
          { v: 1, t: '< 34 μmol/L (< 2 mg/dL)' },
          { v: 2, t: '34–51 μmol/L (2–3)' },
          { v: 3, t: '> 51 μmol/L (> 3)' }
        ]
      },
      {
        key: 'alb', label: 'Albumin huyết thanh',
        opts: [
          { v: 1, t: '> 35 g/L' },
          { v: 2, t: '28 – 35 g/L' },
          { v: 3, t: '< 28 g/L' }
        ]
      },
      {
        key: 'inr', label: 'INR / Prothrombin (PT%)',
        opts: [
          { v: 1, t: 'INR < 1.7 (PT > 50%)' },
          { v: 2, t: '1.7 – 2.3 (30–50%)' },
          { v: 3, t: 'INR > 2.3 (PT < 30%)' }
        ]
      },
      {
        key: 'asc', label: 'Cổ trướng (Báng bụng)',
        opts: [
          { v: 1, t: 'Không có' },
          { v: 2, t: 'Nhẹ / Vừa (đáp ứng LT)' },
          { v: 3, t: 'Nhiều / Kháng trị' }
        ]
      },
      {
        key: 'enc', label: 'Bệnh não gan',
        opts: [
          { v: 1, t: 'Không có' },
          { v: 2, t: 'Độ 1 – 2 (lẫn nhẹ)' },
          { v: 3, t: 'Độ 3 – 4 (lơ mơ/hôn mê)' }
        ]
      }
    ];

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🟡 Thang Điểm Child-Pugh Đánh Giá Xơ Gan</div>
          <div class="calc-subtitle">Bấm chọn nhanh 1 chạm 5 tiêu chí phân loại suy tế bào gan (Class A, B, C)</div>
        </div>

        <div class="calc-seg-stack">
          ${rows.map(r => `
            <div class="calc-seg-row">
              <div class="calc-seg-label">${r.label}</div>
              <div class="calc-seg-pills cols-3-equal">
                ${r.opts.map(o => `
                  <button type="button" class="calc-pill-btn ${cp[r.key] === o.v ? 'active' : ''} pt-${o.v}"
                    onclick="window.clinicalHub.setChildPugh('${r.key}', ${o.v})">
                    <span>${o.t}</span><small>${o.v}đ</small>
                  </button>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>

        <div class="calc-result-box" id="cpResultBox"></div>
        ${this.renderToolActions('child_pugh', 'resetChildPugh', 'Sao chép Child-Pugh')}
      </div>
    `;
  }

  setChildPugh(key, val) {
    this.state.cp[key] = val;
    this.renderActiveTool();
  }

  calcChildPugh() {
    const { bili, alb, inr, asc, enc } = this.state.cp;
    const total = bili + alb + inr + asc + enc;
    const resBox = document.getElementById('cpResultBox');
    if (!resBox) return;

    let clsName = '', stage = '', stageClass = '', prognosis = '';
    if (total <= 6) {
      clsName = 'Child-Pugh A';
      stage = 'Child-Pugh Class A (Xơ gan còn bù)';
      stageClass = 'res-good';
      prognosis = 'Sống còn 1 năm: ~100%, 2 năm: ~85%. Nguy cơ tử vong phẫu thuật bụng ~10%.';
    } else if (total <= 9) {
      clsName = 'Child-Pugh B';
      stage = 'Child-Pugh Class B (Xơ gan mất bù vừa)';
      stageClass = 'res-moderate';
      prognosis = 'Sống còn 1 năm: ~80%, 2 năm: ~60%. Chú ý chỉnh liều thuốc chuyển hóa qua gan, phòng ngừa biến chứng.';
    } else {
      clsName = 'Child-Pugh C';
      stage = '🚨 Child-Pugh Class C (Xơ gan mất bù nặng)';
      stageClass = 'res-critical';
      prognosis = 'Suy tế bào gan nặng. Sống còn 1 năm: ~45%, 2 năm: ~35%. Tránh tối đa thuốc độc gan và can thiệp phẫu thuật không cấp cứu.';
    }

    this.setResultSeverity(resBox, stageClass);
    const copyText = `Child-Pugh = ${total} điểm (${clsName} — ${this.stripLeadingEmoji(stage)}).`;
    this.lastResults.child_pugh = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${stageClass}">
        <span class="calc-result-val">${total}</span>
        <span class="calc-result-unit">/ 15 điểm (${clsName})</span>
      </div>
      <div class="calc-stage-title ${stageClass}">${stage}</div>
      <div class="calc-advice-box">💡 <strong>Tiên lượng:</strong> ${prognosis}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetChildPugh() {
    this.state.cp = { bili: 1, alb: 1, inr: 1, asc: 1, enc: 1 };
    this.renderActiveTool();
  }

  // ============================================================================
  // 16. THANG ĐIỂM CHA₂DS₂-VASc (RUNG NHĨ) - MỚI
  // ============================================================================
  templateToolChadsVasc() {
    const items = [
      { id: 'chads_c', pts: 1, code: 'C', title: 'Suy tim sung huyết / Giảm chức năng thất trái', desc: 'LVEF ≤ 40% hoặc tiền sử suy tim lâm sàng' },
      { id: 'chads_h', pts: 1, code: 'H', title: 'Tăng huyết áp', desc: 'Đang điều trị hạ áp hoặc HA ≥ 140/90 mmHg' },
      { id: 'chads_a75', pts: 2, code: 'A₂', title: 'Tuổi ≥ 75', desc: 'Tự loại trừ với nhóm 65–74 tuổi' },
      { id: 'chads_d', pts: 1, code: 'D', title: 'Đái tháo đường', desc: 'Đang điều trị hoặc đường huyết đói ≥ 7.0 mmol/L' },
      { id: 'chads_s2', pts: 2, code: 'S₂', title: 'Tiền sử Đột quỵ / TIA / Thuyên tắc mạch hệ thống', desc: 'Yếu tố nguy cơ cao (+2 điểm)' },
      { id: 'chads_v', pts: 1, code: 'V', title: 'Bệnh mạch máu (Vascular disease)', desc: 'NMCT cũ, bệnh động mạch ngoại biên (PAD), mảng xơ vữa ĐMC' },
      { id: 'chads_a65', pts: 1, code: 'A', title: 'Tuổi 65 – 74', desc: 'Không chọn đồng thời với Tuổi ≥ 75' },
      { id: 'chads_sc', pts: 1, code: 'Sc', title: 'Giới tính Nữ', desc: 'Chỉ làm tăng nguy cơ khi có kèm yếu tố nguy cơ khác' }
    ];

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🫀 Thang Điểm CHA₂DS₂-VASc (Đánh Giá Nguy Cơ Đột Quỵ Rung Nhĩ)</div>
          <div class="calc-subtitle">Hướng dẫn chỉ định thuốc chống đông đường uống (NOAC / Warfarin) ở người bệnh rung nhĩ không do van tim</div>
        </div>

        <div class="calc-checklist">
          ${items.map(it => `
            <label class="calc-check-item">
              <input type="checkbox" id="${it.id}" onchange="window.clinicalHub.handleChadsToggle('${it.id}')">
              <div class="calc-check-content">
                <span class="calc-check-title"><strong>${it.code}</strong> — ${it.title}</span>
                <span class="calc-check-desc">${it.desc}</span>
              </div>
              <span class="calc-check-points">+${it.pts} đ</span>
            </label>
          `).join('')}
        </div>

        <div class="calc-result-box" id="chadsResultBox"></div>
        ${this.renderToolActions('chadsvasc', 'resetChadsVasc', 'Sao chép CHA₂DS₂-VASc')}
      </div>
    `;
  }

  handleChadsToggle(changedId) {
    // Hai tiêu chí tuổi 65-74 và ≥75 loại trừ lẫn nhau
    if (changedId === 'chads_a75' && document.getElementById('chads_a75')?.checked) {
      const a65 = document.getElementById('chads_a65');
      if (a65) a65.checked = false;
    } else if (changedId === 'chads_a65' && document.getElementById('chads_a65')?.checked) {
      const a75 = document.getElementById('chads_a75');
      if (a75) a75.checked = false;
    }
    this.calcChadsVasc();
  }

  calcChadsVasc() {
    const defs = [
      ['chads_c', 1, 'C'],
      ['chads_h', 1, 'H'],
      ['chads_a75', 2, 'A₂≥75'],
      ['chads_d', 1, 'D'],
      ['chads_s2', 2, 'S₂'],
      ['chads_v', 1, 'V'],
      ['chads_a65', 1, 'A65-74'],
      ['chads_sc', 1, 'Nữ']
    ];
    let score = 0;
    const picked = [];
    let isFemale = false;

    defs.forEach(([id, pts, label]) => {
      const el = document.getElementById(id);
      const checked = !!el?.checked;
      el?.closest('.calc-check-item')?.classList.toggle('active', checked);
      if (checked) {
        score += pts;
        picked.push(label);
        if (id === 'chads_sc') isFemale = true;
      }
    });

    const resBox = document.getElementById('chadsResultBox');
    if (!resBox) return;

    const riskTable = ['0%', '1.3%', '2.2%', '3.2%', '4.0%', '6.7%', '9.8%', '9.6%', '12.5%', '15.2%'];
    const annualRisk = riskTable[Math.min(score, 9)];
    const nonSexScore = isFemale ? score - 1 : score;

    let stage = '', cls = '', advice = '';
    if (nonSexScore === 0) {
      stage = '🟢 NGUY CƠ THẤP — KHÔNG CHỈ ĐỊNH KHÁNG ĐÔNG';
      cls = 'res-good';
      advice = 'Nam 0 điểm hoặc Nữ 1 điểm (chỉ riêng yếu tố giới tính): Không khuyến cáo dùng thuốc chống đông đường uống.';
    } else if (nonSexScore === 1) {
      stage = '⚠️ NGUY CƠ TRUNG BÌNH — CÂN NHẮC KHÁNG ĐÔNG (Class IIa)';
      cls = 'res-moderate';
      advice = 'Nam 1 điểm hoặc Nữ 2 điểm: Cân nhắc khởi trị thuốc chống đông (ưu tiên NOAC) sau khi đánh giá nguy cơ xuất huyết (HAS-BLED) và ý kiến NB.';
    } else {
      stage = '🚨 NGUY CƠ CAO — CHỈ ĐỊNH KHÁNG ĐÔNG ĐƯỜNG UỐNG (Class I)';
      cls = 'res-critical';
      advice = 'Nam ≥ 2 điểm hoặc Nữ ≥ 3 điểm: Khuyến cáo mạnh khởi trị thuốc chống đông (ưu tiên NOAC như Apixaban, Rivaroxaban, Dabigatran hoặc Warfarin INR 2–3). Đánh giá chức năng thận CrCl trước khi chọn liều!';
    }

    this.setResultSeverity(resBox, cls);
    const critStr = picked.length > 0 ? ` (${picked.join(', ')})` : '';
    const copyText = `CHA₂DS₂-VASc = ${score}/9 điểm${critStr} (Nguy cơ đột quỵ ~${annualRisk}/năm) — ${this.stripLeadingEmoji(stage)}.`;
    this.lastResults.chadsvasc = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${cls}">
        <span class="calc-result-val">${score}</span>
        <span class="calc-result-unit">/ 9 điểm</span>
      </div>
      <div class="calc-result-details">
        <span class="calc-badge-res">📈 Nguy cơ đột quỵ/năm: ~${annualRisk}</span>
        <span class="calc-badge-res">Điểm không tính giới tính: ${nonSexScore}</span>
      </div>
      <div class="calc-stage-title ${cls}">${stage}</div>
      <div class="calc-advice-box">💡 <strong>Khuyến cáo ESC/AHA:</strong> ${advice}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetChadsVasc() {
    ['chads_c', 'chads_h', 'chads_a75', 'chads_d', 'chads_s2', 'chads_v', 'chads_a65', 'chads_sc'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.calcChadsVasc();
  }

  // ============================================================================
  // 17. ĐIỀU CHỈNH NATRI AN TOÀN (ADROGUE-MADIAS) & ÁP LỰC THẨM THẤU MÁU
  // ============================================================================
  templateToolSodiumCorrect() {
    return `
      <div class="calc-card">
        <div class="calc-header">
          <div class="calc-title">🧂 Điều Chỉnh Natri (Adrogue-Madias) &amp; ALTT Máu</div>
          <div class="calc-sub">Tính tốc độ truyền dịch điều chỉnh Hạ/Tăng Na+ an toàn (≤ 8 mmol/L/24h) &amp; Áp lực thẩm thấu máu</div>
        </div>
        <div class="calc-grid-2">
          <div class="calc-field">
            <label>Cân nặng (kg)</label>
            <input type="number" id="naCorrWeight" class="calc-input" value="55" min="5" max="250" step="0.5" oninput="window.clinicalHub.calcSodiumCorrect()">
          </div>
          <div class="calc-field">
            <label>Nhóm bệnh nhân (Hệ số TBW)</label>
            <select id="naCorrTbw" class="calc-select" onchange="window.clinicalHub.calcSodiumCorrect()">
              <option value="0.6">Nam trưởng thành (0.6)</option>
              <option value="0.5">Nữ trưởng thành / Nam cao tuổi (0.5)</option>
              <option value="0.45">Nữ cao tuổi (0.45)</option>
            </select>
          </div>
          <div class="calc-field">
            <label>Na+ hiện tại (mmol/L)</label>
            <input type="number" id="naCorrCurrent" class="calc-input" value="122" min="90" max="190" step="0.5" oninput="window.clinicalHub.calcSodiumCorrect()">
          </div>
          <div class="calc-field">
            <label>Dịch truyền sử dụng (Na+ dịch)</label>
            <select id="naCorrFluid" class="calc-select" onchange="window.clinicalHub.calcSodiumCorrect()">
              <option value="513">NaCl 3% (513 mmol/L — Hạ Na+ nặng)</option>
              <option value="154">NaCl 0.9% (154 mmol/L)</option>
              <option value="130">Ringer Lactate (130 mmol/L)</option>
              <option value="77">NaCl 0.45% (77 mmol/L — Tăng Na+)</option>
              <option value="0">Glucose 5% / Nước tự do (0 mmol/L — Tăng Na+)</option>
            </select>
          </div>
          <div class="calc-field">
            <label>Glucose máu (mmol/L — tùy chọn tính Osm)</label>
            <input type="number" id="naCorrGlu" class="calc-input" value="" placeholder="VD: 6.5" step="0.1" oninput="window.clinicalHub.calcSodiumCorrect()">
          </div>
          <div class="calc-field">
            <label>Ure máu (mmol/L — tùy chọn tính Osm)</label>
            <input type="number" id="naCorrUre" class="calc-input" value="" placeholder="VD: 5.5" step="0.1" oninput="window.clinicalHub.calcSodiumCorrect()">
          </div>
        </div>
        <div class="calc-result-box" id="naCorrResultBox"></div>
        ${this.renderToolActions('sodium_correct', 'resetSodiumCorrect', 'Sao chép công thức Na+')}
      </div>
    `;
  }

  calcSodiumCorrect() {
    const w = parseFloat(document.getElementById('naCorrWeight')?.value) || 0;
    const tbwFactor = parseFloat(document.getElementById('naCorrTbw')?.value) || 0.6;
    const naCur = parseFloat(document.getElementById('naCorrCurrent')?.value) || 0;
    const naFluid = parseFloat(document.getElementById('naCorrFluid')?.value);
    const glu = parseFloat(document.getElementById('naCorrGlu')?.value);
    const ure = parseFloat(document.getElementById('naCorrUre')?.value);
    const box = document.getElementById('naCorrResultBox');
    if (!box) return;

    if (w <= 0 || naCur <= 0) {
      box.innerHTML = `<div class="calc-empty">Nhập Cân nặng &amp; Na+ hiện tại để tính toán.</div>`;
      this.lastResults.sodium_correct = '';
      return;
    }

    const tbw = w * tbwFactor;
    const deltaPerLiter = (naFluid - naCur) / (tbw + 1);
    const isHyper = naCur > 145;
    const isHypo = naCur < 135;
    const targetChange24h = 8;
    const maxVol24hMl = Math.abs(deltaPerLiter) > 0.05 ? Math.round((targetChange24h / Math.abs(deltaPerLiter)) * 1000) : 0;
    const maxRateMlH = maxVol24hMl > 0 ? Math.round(maxVol24hMl / 24) : 0;

    let fwdText = '';
    if (isHyper) {
      const fwdLiters = tbw * ((naCur / 140) - 1);
      fwdText = `Thiếu nước tự do (FWD về Na 140): <strong>${fwdLiters.toFixed(2)} lít</strong> (${Math.round(fwdLiters * 1000)} mL)`;
    }

    let osmHtml = '';
    let osmPlain = '';
    if (Number.isFinite(glu) && Number.isFinite(ure)) {
      const osm = Math.round(2 * naCur + glu + ure);
      const osmTag = osm >= 320 ? '⚠️ Rất cao (cảnh báo HHS)' : (osm > 295 ? 'Cao' : (osm < 275 ? 'Thấp' : 'Bình thường'));
      osmHtml = `<div class="calc-sub-row"><span>Áp lực thẩm thấu máu ước tính:</span><strong>${osm} mOsm/kg (${osmTag})</strong></div>`;
      osmPlain = `; ALTT máu ước tính ${osm} mOsm/kg`;
    }

    const dirMatch = (isHypo && deltaPerLiter > 0) || (isHyper && deltaPerLiter < 0);
    const badgeClass = (naCur < 120 || naCur > 155) ? 'danger' : ((isHypo || isHyper) ? 'warn' : 'ok');
    const sign = deltaPerLiter >= 0 ? '+' : '';

    this.lastResults.sodium_correct = `Điều chỉnh Na+ (CN ${w}kg, TBW ${tbw.toFixed(1)}L, Na ${naCur} mmol/L): 1L dịch (Na ${naFluid}) làm thay đổi ${sign}${deltaPerLiter.toFixed(1)} mmol/L${dirMatch && maxRateMlH > 0 ? ` · Tối đa ${maxVol24hMl} mL/24h (~${maxRateMlH} mL/giờ, giới hạn ≤8 mmol/L/24h)` : ''}${isHyper ? ` · FWD ${(tbw * ((naCur / 140) - 1)).toFixed(2)}L` : ''}${osmPlain}.`;

    box.innerHTML = `
      <div class="calc-res-main ${badgeClass}">
        <div class="calc-res-value">${sign}${deltaPerLiter.toFixed(1)} <small>mmol/L / 1 lít dịch</small></div>
        <div class="calc-res-label">TBW = ${tbw.toFixed(1)} L · ${isHypo ? 'Hạ Natri máu' : (isHyper ? 'Tăng Natri máu' : 'Natri trong giới hạn bình thường')}</div>
      </div>
      ${dirMatch && maxVol24hMl > 0 ? `
        <div class="calc-sub-row"><span>Thể tích tối đa / 24h (giới hạn ≤ 8 mmol/L/24h):</span><strong>${maxVol24hMl} mL (~${maxRateMlH} mL/giờ)</strong></div>
      ` : (isHypo || isHyper ? `<div class="calc-sub-row"><span>Lưu ý:</span><strong style="color:#dc2626;">Dịch đang chọn làm Na+ đi ngược hướng điều chỉnh mong muốn!</strong></div>` : '')}
      ${fwdText ? `<div class="calc-sub-row"><span>Bù nước tự do:</span><span>${fwdText}</span></div>` : ''}
      ${osmHtml}
      <div class="calc-note">⚠️ Kiểm tra lại Na+ máu mỗi 4–6 giờ. Tránh tăng/giảm quá 8 mmol/L trong 24h (nguy cơ hủy myelin cầu não ODS hoặc phù não).</div>
    `;
  }

  resetSodiumCorrect() {
    if (document.getElementById('naCorrWeight')) document.getElementById('naCorrWeight').value = '55';
    if (document.getElementById('naCorrCurrent')) document.getElementById('naCorrCurrent').value = '122';
    if (document.getElementById('naCorrGlu')) document.getElementById('naCorrGlu').value = '';
    if (document.getElementById('naCorrUre')) document.getElementById('naCorrUre').value = '';
    this.calcSodiumCorrect();
  }

  // ============================================================================
  // 18. ĐÁNH GIÁ GAN: MELD-Na, FIB-4, APRI & TỶ SỐ DE RITIS (AST/ALT)
  // ============================================================================
  templateToolLiverScore() {
    return `
      <div class="calc-card">
        <div class="calc-header">
          <div class="calc-title">🟡 Đánh Giá Suy Gan &amp; Xơ Hóa Gan (MELD-Na, FIB-4, De Ritis)</div>
          <div class="calc-sub">Tự động nhận diện từ CLS bệnh nhân: Bili TP, INR, Creatinin, Na+, AST, ALT, PLT</div>
        </div>
        <div class="calc-grid-2">
          <div class="calc-field">
            <label>Bilirubin TP (µmol/L)</label>
            <input type="number" id="liverBili" class="calc-input" value="35" min="1" step="0.1" oninput="window.clinicalHub.calcLiverScore()">
          </div>
          <div class="calc-field">
            <label>INR</label>
            <input type="number" id="liverInr" class="calc-input" value="1.4" min="0.5" step="0.05" oninput="window.clinicalHub.calcLiverScore()">
          </div>
          <div class="calc-field">
            <label>Creatinin (µmol/L)</label>
            <input type="number" id="liverCre" class="calc-input" value="110" min="10" step="1" oninput="window.clinicalHub.calcLiverScore()">
          </div>
          <div class="calc-field">
            <label>Natri máu (mmol/L)</label>
            <input type="number" id="liverNa" class="calc-input" value="133" min="100" max="170" step="0.5" oninput="window.clinicalHub.calcLiverScore()">
          </div>
          <div class="calc-field">
            <label>Tuổi (tính FIB-4)</label>
            <input type="number" id="liverAge" class="calc-input" value="55" min="1" max="120" oninput="window.clinicalHub.calcLiverScore()">
          </div>
          <div class="calc-field">
            <label>Tiểu cầu PLT (K/uL)</label>
            <input type="number" id="liverPlt" class="calc-input" value="110" min="1" oninput="window.clinicalHub.calcLiverScore()">
          </div>
          <div class="calc-field">
            <label>AST / GOT (U/L)</label>
            <input type="number" id="liverAst" class="calc-input" value="120" min="1" oninput="window.clinicalHub.calcLiverScore()">
          </div>
          <div class="calc-field">
            <label>ALT / GPT (U/L)</label>
            <input type="number" id="liverAlt" class="calc-input" value="75" min="1" oninput="window.clinicalHub.calcLiverScore()">
          </div>
        </div>
        <div class="calc-result-box" id="liverResultBox"></div>
        ${this.renderToolActions('liver_score', 'resetLiverScore', 'Sao chép MELD-Na / FIB-4')}
      </div>
    `;
  }

  calcLiverScore() {
    const biliUmol = parseFloat(document.getElementById('liverBili')?.value) || 0;
    const inrRaw = parseFloat(document.getElementById('liverInr')?.value) || 0;
    const creUmol = parseFloat(document.getElementById('liverCre')?.value) || 0;
    const naRaw = parseFloat(document.getElementById('liverNa')?.value);
    const age = parseFloat(document.getElementById('liverAge')?.value) || 0;
    const plt = parseFloat(document.getElementById('liverPlt')?.value) || 0;
    const ast = parseFloat(document.getElementById('liverAst')?.value) || 0;
    const alt = parseFloat(document.getElementById('liverAlt')?.value) || 0;
    const box = document.getElementById('liverResultBox');
    if (!box) return;

    const partsHtml = [];
    const summaryParts = [];
    let mainScore = '—';
    let mainLabel = 'Nhập Bili, INR, Cre để tính MELD-Na';
    let level = 'ok';

    if (biliUmol > 0 && inrRaw > 0 && creUmol > 0) {
      const biliMg = Math.max(1, biliUmol / 17.1);
      const inr = Math.max(1, inrRaw);
      const creMg = Math.min(4, Math.max(1, creUmol / 88.4));
      const meld = Math.max(6, Math.min(40, Math.round(3.78 * Math.log(biliMg) + 11.2 * Math.log(inr) + 9.57 * Math.log(creMg) + 6.43)));
      let meldNa = meld;
      if (Number.isFinite(naRaw) && meld > 11) {
        const naClamped = Math.max(125, Math.min(137, naRaw));
        meldNa = Math.max(6, Math.min(40, Math.round(meld + 1.32 * (137 - naClamped) - (0.033 * meld * (137 - naClamped)))));
      }
      mainScore = `MELD-Na: ${meldNa}`;
      const mort = meldNa >= 40 ? '>70%' : (meldNa >= 30 ? '~52%' : (meldNa >= 20 ? '~19.6%' : (meldNa >= 10 ? '~6%' : '<2%')));
      mainLabel = `MELD gốc = ${meld} · Ước tính tử vong 3 tháng: ${mort}`;
      level = meldNa >= 20 ? 'danger' : (meldNa >= 12 ? 'warn' : 'ok');
      summaryParts.push(`MELD-Na ${meldNa} (MELD ${meld})`);
    }

    if (age > 0 && ast > 0 && alt > 0 && plt > 0) {
      const fib4 = (age * ast) / (plt * Math.sqrt(alt));
      const fibNote = fib4 > 3.25 ? 'Xơ hóa tiến triển (F3–F4)' : (fib4 < 1.45 ? 'Ít nguy cơ xơ hóa nặng' : 'Vùng trung gian');
      partsHtml.push(`<div class="calc-sub-row"><span>FIB-4 Index:</span><strong>${fib4.toFixed(2)} (${fibNote})</strong></div>`);
      summaryParts.push(`FIB-4 ${fib4.toFixed(2)}`);

      const apri = ((ast / 40) / plt) * 100;
      const apriNote = apri >= 1.5 ? 'Gợi ý xơ hóa nặng/xơ gan' : (apri < 0.5 ? 'Ít nguy cơ xơ hóa' : 'Trung gian');
      partsHtml.push(`<div class="calc-sub-row"><span>APRI Score (ULN AST=40):</span><strong>${apri.toFixed(2)} (${apriNote})</strong></div>`);
    }

    if (ast > 0 && alt > 0) {
      const ratio = ast / alt;
      const rNote = ratio > 2 ? '>2 (Gợi ý do rượu / xơ gan)' : (ratio > 1 ? '>1 (AST ưu thế)' : '≤1 (ALT ưu thế)');
      partsHtml.push(`<div class="calc-sub-row"><span>Tỷ số De Ritis (AST/ALT):</span><strong>${ratio.toFixed(2)} — ${rNote}</strong></div>`);
      summaryParts.push(`AST/ALT ${ratio.toFixed(2)}`);
    }

    this.lastResults.liver_score = summaryParts.join(' · ');
    box.innerHTML = `
      <div class="calc-res-main ${level}">
        <div class="calc-res-value">${mainScore}</div>
        <div class="calc-res-label">${mainLabel}</div>
      </div>
      ${partsHtml.join('')}
    `;
  }

  resetLiverScore() {
    const defaults = { liverBili: '35', liverInr: '1.4', liverCre: '110', liverNa: '133', liverAge: '55', liverPlt: '110', liverAst: '120', liverAlt: '75' };
    Object.entries(defaults).forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
    this.calcLiverScore();
  }

  // ============================================================================
  // 19. THANG ĐIỂM GLASGOW-BLATCHFORD (GBS — XUẤT HUYẾT TIÊU HÓA TRÊN)
  // ============================================================================
  templateToolGbs() {
    return `
      <div class="calc-card">
        <div class="calc-header">
          <div class="calc-title">🩸 Thang Điểm Glasgow-Blatchford (GBS)</div>
          <div class="calc-sub">Đánh giá nguy cơ can thiệp nội soi / truyền máu ở BN xuất huyết tiêu hóa trên (0–23 điểm)</div>
        </div>
        <div class="calc-grid-2">
          <div class="calc-field">
            <label>Ure máu (mmol/L)</label>
            <input type="number" id="gbsUre" class="calc-input" value="8.5" min="0" step="0.1" oninput="window.clinicalHub.calcGbs()">
          </div>
          <div class="calc-field">
            <label>Hemoglobin — Hb (g/dL)</label>
            <input type="number" id="gbsHb" class="calc-input" value="10.5" min="1" max="25" step="0.1" oninput="window.clinicalHub.calcGbs()">
          </div>
          <div class="calc-field">
            <label>Giới tính (để tính ngưỡng Hb)</label>
            <select id="gbsGender" class="calc-select" onchange="window.clinicalHub.calcGbs()">
              <option value="male">Nam</option>
              <option value="female">Nữ</option>
            </select>
          </div>
          <div class="calc-field">
            <label>Huyết áp tâm thu — HATT (mmHg)</label>
            <input type="number" id="gbsSbp" class="calc-input" value="105" min="40" max="260" oninput="window.clinicalHub.calcGbs()">
          </div>
          <div class="calc-field">
            <label>Mạch (lần/phút)</label>
            <input type="number" id="gbsHr" class="calc-input" value="104" min="30" max="240" oninput="window.clinicalHub.calcGbs()">
          </div>
        </div>
        <div class="calc-checks" style="margin-top: 10px;">
          <label class="calc-check-item"><input type="checkbox" id="gbsMelena" onchange="window.clinicalHub.calcGbs()"><span>Đi cầu phân đen (Melena) <strong>(+1)</strong></span></label>
          <label class="calc-check-item"><input type="checkbox" id="gbsSyncope" onchange="window.clinicalHub.calcGbs()"><span>Ngất / Choáng váng (Syncope) <strong>(+2)</strong></span></label>
          <label class="calc-check-item"><input type="checkbox" id="gbsLiver" onchange="window.clinicalHub.calcGbs()"><span>Bệnh gan mạn / Xơ gan <strong>(+2)</strong></span></label>
          <label class="calc-check-item"><input type="checkbox" id="gbsHeart" onchange="window.clinicalHub.calcGbs()"><span>Suy tim <strong>(+2)</strong></span></label>
        </div>
        <div class="calc-result-box" id="gbsResultBox"></div>
        ${this.renderToolActions('gbs', 'resetGbs', 'Sao chép GBS')}
      </div>
    `;
  }

  calcGbs() {
    const ure = parseFloat(document.getElementById('gbsUre')?.value) || 0;
    const hb = parseFloat(document.getElementById('gbsHb')?.value) || 0;
    const gender = document.getElementById('gbsGender')?.value || 'male';
    const sbp = parseFloat(document.getElementById('gbsSbp')?.value) || 0;
    const hr = parseFloat(document.getElementById('gbsHr')?.value) || 0;
    const melena = !!document.getElementById('gbsMelena')?.checked;
    const syncope = !!document.getElementById('gbsSyncope')?.checked;
    const liver = !!document.getElementById('gbsLiver')?.checked;
    const heart = !!document.getElementById('gbsHeart')?.checked;
    const box = document.getElementById('gbsResultBox');
    if (!box) return;

    let score = 0;
    const reasons = [];

    if (ure >= 25) { score += 6; reasons.push(`Ure ${ure} (+6)`); }
    else if (ure >= 10) { score += 4; reasons.push(`Ure ${ure} (+4)`); }
    else if (ure >= 8) { score += 3; reasons.push(`Ure ${ure} (+3)`); }
    else if (ure >= 6.5) { score += 2; reasons.push(`Ure ${ure} (+2)`); }

    if (hb > 0) {
      if (hb < 10) { score += 6; reasons.push(`Hb ${hb} (+6)`); }
      else if (gender === 'male' && hb < 12) { score += 3; reasons.push(`Hb ${hb} (+3)`); }
      else if (gender === 'male' && hb < 13) { score += 1; reasons.push(`Hb ${hb} (+1)`); }
      else if (gender === 'female' && hb < 12) { score += 1; reasons.push(`Hb ${hb} (+1)`); }
    }

    if (sbp > 0) {
      if (sbp < 90) { score += 3; reasons.push(`HATT ${sbp} (+3)`); }
      else if (sbp < 100) { score += 2; reasons.push(`HATT ${sbp} (+2)`); }
      else if (sbp < 110) { score += 1; reasons.push(`HATT ${sbp} (+1)`); }
    }

    if (hr >= 100) { score += 1; reasons.push(`Mạch ${hr} (+1)`); }
    if (melena) { score += 1; reasons.push('Phân đen (+1)'); }
    if (syncope) { score += 2; reasons.push('Ngất (+2)'); }
    if (liver) { score += 2; reasons.push('Bệnh gan (+2)'); }
    if (heart) { score += 2; reasons.push('Suy tim (+2)'); }

    const level = score >= 6 ? 'danger' : (score >= 1 ? 'warn' : 'ok');
    const advice = score === 0
      ? 'Nguy cơ rất thấp — có thể xem xét theo dõi ngoại trú (ESGE)'
      : (score >= 6
        ? 'Nguy cơ cao (>50% cần can thiệp nội soi / truyền máu) — Hồi sức & Nội soi sớm'
        : 'Cần nhập viện theo dõi sát, chuẩn bị nội soi tiêu hóa trên trong 24h');

    this.lastResults.gbs = `Glasgow-Blatchford (GBS): ${score}/23 điểm (${reasons.join(', ') || 'Không có yếu tố nguy cơ'}) — ${advice}.`;
    box.innerHTML = `
      <div class="calc-res-main ${level}">
        <div class="calc-res-value">GBS: ${score} <small>/ 23 điểm</small></div>
        <div class="calc-res-label">${advice}</div>
      </div>
      ${reasons.length ? `<div class="calc-note">Chi tiết: ${reasons.join(' · ')}</div>` : ''}
    `;
  }

  resetGbs() {
    if (document.getElementById('gbsUre')) document.getElementById('gbsUre').value = '5.5';
    if (document.getElementById('gbsHb')) document.getElementById('gbsHb').value = '13.5';
    if (document.getElementById('gbsSbp')) document.getElementById('gbsSbp').value = '120';
    if (document.getElementById('gbsHr')) document.getElementById('gbsHr').value = '80';
    ['gbsMelena', 'gbsSyncope', 'gbsLiver', 'gbsHeart'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.calcGbs();
  }

  // ============================================================================
  // 20. THANG ĐIỂM CENTOR (1981) — DỰ ĐOÁN VIÊM HỌNG DO LIÊN CẦU NHÓM A (GAS)
  // ============================================================================
  templateToolCentor() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🗣️ Thang Điểm Centor (1981) — Viêm Họng Do Liên Cầu Nhóm A</div>
          <div class="calc-subtitle">Dự đoán xác suất viêm họng do Liên cầu tán huyết beta nhóm A (GAS) theo 4 tiêu chí lâm sàng (0–4 điểm)</div>
        </div>

        <div class="calc-checklist">
          <label class="calc-check-item">
            <input type="checkbox" id="centor_nocough" onchange="window.clinicalHub.calcCentor()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>Triệu chứng virus</strong> — Không ho</span>
              <span class="calc-check-desc">Không có triệu chứng ho kèm theo</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="centor_nodes" onchange="window.clinicalHub.calcCentor()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>Hạch cổ</strong> — Hạch cổ trước sưng, đau</span>
              <span class="calc-check-desc">Sờ thấy hạch cổ trước sưng và ấn đau</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="centor_fever" onchange="window.clinicalHub.calcCentor()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>Sốt</strong> — ≥ 38°C / ≥ 100,4°F</span>
              <span class="calc-check-desc">Tự động tích nếu người bệnh liên kết có nhiệt độ ≥ 38°C</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="centor_tonsils" onchange="window.clinicalHub.calcCentor()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>Amidan</strong> — Xuất tiết hoặc sưng amidan</span>
              <span class="calc-check-desc">Có xuất tiết/giả mạc mủ hoặc sưng to amidan</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>
        </div>

        <div class="calc-result-box" id="centorResultBox"></div>
        ${this.renderToolActions('centor', 'resetCentor', 'Sao chép Centor')}
      </div>
    `;
  }

  calcCentor() {
    const items = [
      ['centor_nocough', 'Không ho'],
      ['centor_nodes', 'Hạch cổ trước sưng đau'],
      ['centor_fever', 'Sốt ≥38°C'],
      ['centor_tonsils', 'Xuất tiết/sưng amidan']
    ];
    let score = 0;
    const criteria = [];

    items.forEach(([id, label]) => {
      const el = document.getElementById(id);
      const checked = !!el?.checked;
      el?.closest('.calc-check-item')?.classList.toggle('active', checked);
      if (checked) {
        score += 1;
        criteria.push(label);
      }
    });

    const resBox = document.getElementById('centorResultBox');
    if (!resBox) return;

    let group = '', groupClass = '', prob = '', recommendation = '';
    if (score <= 1) {
      group = 'Nguy cơ Thấp';
      groupClass = 'res-good';
      prob = '7% – 12%';
      recommendation = 'Không cần làm test nhanh kháng nguyên (RADT) hay cấy dịch họng, không chỉ định kháng sinh thường quy; điều trị triệu chứng.';
    } else if (score <= 3) {
      group = 'Nguy cơ Trung bình';
      groupClass = 'res-moderate';
      prob = '21% – 38%';
      recommendation = 'Nên làm test nhanh tìm kháng nguyên liên cầu (RADT) hoặc cấy dịch họng; chỉ dùng kháng sinh khi kết quả dương tính.';
    } else {
      group = 'Nguy cơ Cao';
      groupClass = 'res-critical';
      prob = '57%';
      recommendation = 'Xác suất viêm họng do Liên cầu nhóm A cao — làm test nhanh (RADT) xác định hoặc cân nhắc điều trị kháng sinh theo kinh nghiệm tùy bối cảnh lâm sàng.';
    }

    this.setResultSeverity(resBox, groupClass);
    const critText = criteria.length > 0 ? ` (${criteria.join(', ')})` : '';
    const copyText = `Centor (1981) = ${score}/4 điểm${critText} — ${group} (xác suất GAS: ${prob}).`;
    this.lastResults.centor = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${groupClass}">
        <span class="calc-result-val">${score}</span>
        <span class="calc-result-unit">/ 4 điểm</span>
      </div>
      <div class="calc-result-details">
        <span class="calc-badge-res">Xác suất GAS: ${prob}</span>
        <span class="calc-badge-res">0–1: Thấp (7–12%)</span>
        <span class="calc-badge-res">2–3: TB (21–38%)</span>
        <span class="calc-badge-res">4đ: Cao (57%)</span>
      </div>
      <div class="calc-stage-title ${groupClass}">${group}</div>
      <div class="calc-advice-box">💡 <strong>Hướng dẫn xử trí:</strong> ${recommendation}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetCentor() {
    ['centor_nocough', 'centor_nodes', 'centor_fever', 'centor_tonsils'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.calcCentor();
  }

  // ============================================================================
  // 21. THANG ĐIỂM MCISAAC (1998) — CENTOR HIỆU CHỈNH THEO TUỔI
  // ============================================================================
  templateToolMcIsaac() {
    const ageVal = this.state.mcisaacAge ?? 0;
    const ageOpts = [
      { v: 1, label: '3–14 tuổi', pts: '+1 đ' },
      { v: 0, label: '15–44 tuổi', pts: '0 đ' },
      { v: -1, label: '≥ 45 tuổi', pts: '-1 đ' }
    ];

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🌡️ Thang Điểm McIsaac (1998) — Centor Hiệu Chỉnh Theo Tuổi</div>
          <div class="calc-subtitle">Dự đoán viêm họng do Liên cầu nhóm A (GAS) có hiệu chỉnh theo nhóm tuổi — tự điền Tuổi &amp; Sốt nếu liên kết NB</div>
        </div>

        <div class="calc-checklist">
          <label class="calc-check-item">
            <input type="checkbox" id="mcisaac_nocough" onchange="window.clinicalHub.calcMcIsaac()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>Triệu chứng virus</strong> — Không ho</span>
              <span class="calc-check-desc">Không có triệu chứng ho kèm theo</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="mcisaac_nodes" onchange="window.clinicalHub.calcMcIsaac()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>Hạch cổ</strong> — Hạch cổ trước sưng, đau</span>
              <span class="calc-check-desc">Sờ thấy hạch cổ trước sưng và ấn đau</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="mcisaac_fever" onchange="window.clinicalHub.calcMcIsaac()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>Sốt</strong> — ≥ 38°C / ≥ 100,4°F</span>
              <span class="calc-check-desc">Tự động tích nếu người bệnh liên kết có nhiệt độ ≥ 38°C</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>

          <label class="calc-check-item">
            <input type="checkbox" id="mcisaac_tonsils" onchange="window.clinicalHub.calcMcIsaac()">
            <div class="calc-check-content">
              <span class="calc-check-title"><strong>Amidan</strong> — Xuất tiết hoặc sưng amidan</span>
              <span class="calc-check-desc">Có xuất tiết/giả mạc mủ hoặc sưng to amidan</span>
            </div>
            <span class="calc-check-points">+1 đ</span>
          </label>
        </div>

        <div class="calc-seg-stack" style="margin-top: 10px;">
          <div class="calc-seg-row">
            <div class="calc-seg-label">Nhóm tuổi (hiệu chỉnh McIsaac)</div>
            <div class="calc-seg-pills cols-3-equal" id="mcisaacAgeGroup">
              ${ageOpts.map(o => `
                <button type="button" class="calc-pill-btn ${ageVal === o.v ? 'active' : ''}" data-age-pts="${o.v}"
                  onclick="window.clinicalHub.setMcIsaacAge(${o.v})">
                  <span>${o.label}</span><small>${o.pts}</small>
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="mcisaacResultBox"></div>
        ${this.renderToolActions('mcisaac', 'resetMcIsaac', 'Sao chép McIsaac')}
      </div>
    `;
  }

  updateMcIsaacAgeButtons() {
    const group = document.getElementById('mcisaacAgeGroup');
    if (!group) return;
    const current = this.state.mcisaacAge ?? 0;
    group.querySelectorAll('.calc-pill-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.agePts) === current);
    });
  }

  setMcIsaacAge(pts) {
    this.state.mcisaacAge = Number(pts);
    this.updateMcIsaacAgeButtons();
    this.calcMcIsaac();
  }

  calcMcIsaac() {
    const items = [
      ['mcisaac_nocough', 'Không ho'],
      ['mcisaac_nodes', 'Hạch cổ trước sưng đau'],
      ['mcisaac_fever', 'Sốt ≥38°C'],
      ['mcisaac_tonsils', 'Xuất tiết/sưng amidan']
    ];
    let score = 0;
    const criteria = [];

    items.forEach(([id, label]) => {
      const el = document.getElementById(id);
      const checked = !!el?.checked;
      el?.closest('.calc-check-item')?.classList.toggle('active', checked);
      if (checked) {
        score += 1;
        criteria.push(label);
      }
    });

    const agePts = Number(this.state.mcisaacAge ?? 0);
    score += agePts;
    const ageLabel = agePts === 1 ? 'Tuổi 3–14 (+1)' : (agePts === -1 ? 'Tuổi ≥45 (-1)' : 'Tuổi 15–44 (0)');
    criteria.push(ageLabel);

    const resBox = document.getElementById('mcisaacResultBox');
    if (!resBox) return;

    let group = '', groupClass = '', prob = '', recommendation = '';
    if (score <= 1) {
      group = 'Nguy cơ Thấp';
      groupClass = 'res-good';
      prob = '7,6% – 13,1%';
      recommendation = 'Không cần làm test nhanh kháng nguyên (RADT) hay cấy dịch họng, không chỉ định kháng sinh thường quy; điều trị triệu chứng.';
    } else if (score <= 3) {
      group = 'Nguy cơ Trung bình';
      groupClass = 'res-moderate';
      prob = '20,8% – 33,6%';
      recommendation = 'Thực hiện test nhanh kháng nguyên liên cầu (RADT) và/hoặc cấy dịch họng; chỉ điều trị kháng sinh khi dương tính.';
    } else {
      group = 'Nguy cơ Cao';
      groupClass = 'res-critical';
      prob = '50,7% – 69,3%';
      recommendation = 'Xác suất nhiễm Liên cầu nhóm A cao — làm test nhanh (RADT) xác định hoặc cân nhắc điều trị kháng sinh theo kinh nghiệm.';
    }

    this.setResultSeverity(resBox, groupClass);
    const critText = ` (${criteria.join(', ')})`;
    const copyText = `McIsaac (1998) = ${score} điểm${critText} — ${group} (xác suất GAS: ${prob}).`;
    this.lastResults.mcisaac = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${groupClass}">
        <span class="calc-result-val">${score}</span>
        <span class="calc-result-unit">điểm (thang -1 đến 5)</span>
      </div>
      <div class="calc-result-details">
        <span class="calc-badge-res">Xác suất GAS: ${prob}</span>
        <span class="calc-badge-res">0–1: Thấp (7,6–13,1%)</span>
        <span class="calc-badge-res">2–3: TB (20,8–33,6%)</span>
        <span class="calc-badge-res">4–5: Cao (50,7–69,3%)</span>
      </div>
      <div class="calc-stage-title ${groupClass}">${group}</div>
      <div class="calc-advice-box">💡 <strong>Hướng dẫn xử trí:</strong> ${recommendation}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetMcIsaac() {
    ['mcisaac_nocough', 'mcisaac_nodes', 'mcisaac_fever', 'mcisaac_tonsils'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.state.mcisaacAge = 0;
    this.updateMcIsaacAgeButtons();
    this.calcMcIsaac();
  }

  // ============================================================================
  // 22. THANG ĐIỂM PSI / PORT SCORE (VIÊM PHỔI CỘNG ĐỒNG — FINE ET AL., 1997)
  // ============================================================================
  templateToolPsiPort() {
    const gender = this.state.psiGender || 'male';
    const comorbid = [
      { id: 'psi_cancer', pts: 30, title: 'Bệnh ác tính / Ung thư', desc: 'Đang tiến triển hoặc điều trị trong vòng 1 năm' },
      { id: 'psi_liver', pts: 20, title: 'Bệnh gan mạn / Xơ gan', desc: 'Chẩn đoán lâm sàng hoặc mô học' },
      { id: 'psi_chf', pts: 10, title: 'Suy tim sung huyết (CHF)', desc: 'Rối loạn chức năng tâm thu hoặc tâm trương' },
      { id: 'psi_cvd', pts: 10, title: 'Bệnh mạch máu não', desc: 'Tiền sử đột quỵ hoặc cơn thiếu máu não thoáng qua (TIA)' },
      { id: 'psi_renal', pts: 10, title: 'Bệnh thận mạn', desc: 'Tiền sử suy thận mạn hoặc Creatinin tăng kéo dài' }
    ];
    const physical = [
      { id: 'psi_ams', pts: 20, title: 'Rối loạn tri giác', desc: 'Lú lẫn, ngủ gà, kích thích mới xuất hiện' },
      { id: 'psi_rr', pts: 20, title: 'Nhịp thở ≥ 30 lần/phút', desc: 'Thở nhanh rõ trên lâm sàng' },
      { id: 'psi_sbp', pts: 20, title: 'Huyết áp tâm thu < 90 mmHg', desc: 'Tụt huyết áp cần đánh giá hồi sức' },
      { id: 'psi_temp', pts: 15, title: 'Thân nhiệt < 35°C hoặc ≥ 40°C', desc: 'Hạ thân nhiệt hoặc sốt rất cao' },
      { id: 'psi_hr', pts: 10, title: 'Mạch ≥ 125 lần/phút', desc: 'Nhịp tim nhanh' }
    ];
    const labs = [
      { id: 'psi_ph', pts: 30, title: 'pH máu động mạch < 7,35', desc: 'Toan máu trên khí máu động mạch' },
      { id: 'psi_bun', pts: 20, title: 'BUN ≥ 30 mg/dL (Ure ≥ 11 mmol/L)', desc: 'Tự động tích nếu Ure máu ≥ 11 mmol/L' },
      { id: 'psi_na', pts: 20, title: 'Natri máu < 130 mmol/L', desc: 'Hạ natri máu' },
      { id: 'psi_glu', pts: 10, title: 'Glucose ≥ 250 mg/dL (≥ 14 mmol/L)', desc: 'Tăng đường huyết rõ' },
      { id: 'psi_hct', pts: 10, title: 'Hematocrit (Hct) < 30%', desc: 'Thiếu máu' },
      { id: 'psi_o2', pts: 10, title: 'PaO₂ < 60 mmHg hoặc SpO₂ < 90%', desc: 'Suy hô hấp giảm oxy máu' },
      { id: 'psi_effusion', pts: 10, title: 'Tràn dịch màng phổi', desc: 'Ghi nhận trên X-quang ngực hoặc CT ngực' }
    ];

    const renderGroup = (label, list) => `
      <div class="calc-seg-label" style="margin: 12px 0 6px; font-weight: 600;">${label}</div>
      <div class="calc-checklist">
        ${list.map(it => `
          <label class="calc-check-item">
            <input type="checkbox" id="${it.id}" onchange="window.clinicalHub.calcPsiPort()">
            <div class="calc-check-content">
              <span class="calc-check-title">${it.title}</span>
              <span class="calc-check-desc">${it.desc}</span>
            </div>
            <span class="calc-check-points">+${it.pts} đ</span>
          </label>
        `).join('')}
      </div>
    `;

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🫁 Thang Điểm PSI / PORT Score (Viêm Phổi Cộng Đồng)</div>
          <div class="calc-subtitle">Phân tầng Class I–V tiên lượng tử vong 30 ngày &amp; nơi điều trị — tự điền Tuổi, Sinh hiệu &amp; CLS khi gắn NB</div>
        </div>

        <div class="calc-form-grid">
          <div class="calc-field">
            <label for="psiAge">Tuổi (năm)</label>
            <input type="number" id="psiAge" class="calc-input" value="55" min="18" max="120" step="1" oninput="window.clinicalHub.calcPsiPort()">
          </div>
          <div class="calc-field">
            <label>Giới tính (Nữ được trừ 10 điểm)</label>
            <div class="calc-seg-pills cols-2-equal" id="psiGenderGroup">
              <button type="button" class="calc-pill-btn ${gender === 'male' ? 'active' : ''}" data-gender="male"
                onclick="window.clinicalHub.setPsiGender('male')">
                <span>Nam</span><small>+Tuổi</small>
              </button>
              <button type="button" class="calc-pill-btn ${gender === 'female' ? 'active' : ''}" data-gender="female"
                onclick="window.clinicalHub.setPsiGender('female')">
                <span>Nữ</span><small>Tuổi - 10</small>
              </button>
            </div>
          </div>
        </div>

        <div class="calc-checklist" style="margin-top: 8px;">
          <label class="calc-check-item">
            <input type="checkbox" id="psi_nursing" onchange="window.clinicalHub.calcPsiPort()">
            <div class="calc-check-content">
              <span class="calc-check-title">Sống tại viện dưỡng lão / cơ sở chăm sóc dài hạn</span>
              <span class="calc-check-desc">Yếu tố nhân khẩu học nguy cơ</span>
            </div>
            <span class="calc-check-points">+10 đ</span>
          </label>
        </div>

        ${renderGroup('1. Bệnh đồng mắc', comorbid)}
        ${renderGroup('2. Khám lâm sàng & Sinh hiệu', physical)}
        ${renderGroup('3. Cận lâm sàng & Hình ảnh học', labs)}

        <div class="calc-result-box" id="psiResultBox"></div>
        ${this.renderToolActions('psi_port', 'resetPsiPort', 'Sao chép PSI / PORT')}
      </div>
    `;
  }

  setPsiGender(gender) {
    this.state.psiGender = gender === 'female' ? 'female' : 'male';
    const grp = document.getElementById('psiGenderGroup');
    grp?.querySelectorAll('.calc-pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.gender === this.state.psiGender);
    });
    this.calcPsiPort();
  }

  calcPsiPort() {
    const age = parseFloat(document.getElementById('psiAge')?.value);
    const resBox = document.getElementById('psiResultBox');
    if (!resBox) return;

    if (isNaN(age) || age < 1) {
      resBox.innerHTML = `<div class="calc-advice-box">⚠️ Vui lòng nhập tuổi hợp lệ để tính PSI / PORT.</div>`;
      this.lastResults.psi_port = '';
      return;
    }

    const gender = this.state.psiGender || 'male';
    const comorbidIds = [
      ['psi_cancer', 30, 'Ung thư'],
      ['psi_liver', 20, 'Bệnh gan'],
      ['psi_chf', 10, 'Suy tim'],
      ['psi_cvd', 10, 'Bệnh mạch não'],
      ['psi_renal', 10, 'Bệnh thận']
    ];
    const physicalIds = [
      ['psi_ams', 20, 'RL tri giác'],
      ['psi_rr', 20, 'NT ≥30'],
      ['psi_sbp', 20, 'HATT <90'],
      ['psi_temp', 15, 'T° <35/≥40'],
      ['psi_hr', 10, 'Mạch ≥125']
    ];
    const labIds = [
      ['psi_ph', 30, 'pH <7.35'],
      ['psi_bun', 20, 'Ure ≥11'],
      ['psi_na', 20, 'Na <130'],
      ['psi_glu', 10, 'Glu ≥14'],
      ['psi_hct', 10, 'Hct <30%'],
      ['psi_o2', 10, 'PaO₂ <60/SpO₂ <90%'],
      ['psi_effusion', 10, 'TDMP']
    ];

    let hasComorbid = false;
    let hasPhysical = false;
    const picked = [];
    let score = gender === 'female' ? Math.max(0, age - 10) : age;

    const nursingEl = document.getElementById('psi_nursing');
    const nursingChecked = !!nursingEl?.checked;
    nursingEl?.closest('.calc-check-item')?.classList.toggle('active', nursingChecked);
    if (nursingChecked) {
      score += 10;
      picked.push('Dưỡng lão (+10)');
    }

    comorbidIds.forEach(([id, pts, label]) => {
      const el = document.getElementById(id);
      const c = !!el?.checked;
      el?.closest('.calc-check-item')?.classList.toggle('active', c);
      if (c) { hasComorbid = true; score += pts; picked.push(`${label} (+${pts})`); }
    });
    physicalIds.forEach(([id, pts, label]) => {
      const el = document.getElementById(id);
      const c = !!el?.checked;
      el?.closest('.calc-check-item')?.classList.toggle('active', c);
      if (c) { hasPhysical = true; score += pts; picked.push(`${label} (+${pts})`); }
    });
    labIds.forEach(([id, pts, label]) => {
      const el = document.getElementById(id);
      const c = !!el?.checked;
      el?.closest('.calc-check-item')?.classList.toggle('active', c);
      if (c) { score += pts; picked.push(`${label} (+${pts})`); }
    });

    const isClassI = age <= 50 && !hasComorbid && !hasPhysical;
    let riskClass = '', groupClass = '', mortality = '', recommendation = '';
    if (isClassI) {
      riskClass = 'Class I (Nguy cơ rất thấp)';
      groupClass = 'res-good';
      mortality = '0,1%';
      recommendation = 'Tuổi ≤ 50, không bệnh đồng mắc & không bất thường khám lâm sàng: Điều trị ngoại trú.';
    } else if (score <= 70) {
      riskClass = 'Class II (Nguy cơ thấp)';
      groupClass = 'res-good';
      mortality = '0,6%';
      recommendation = 'Nguy cơ tử vong rất thấp: Xem xét điều trị ngoại trú nếu không có yếu tố xã hội hay giảm oxy máu.';
    } else if (score <= 90) {
      riskClass = 'Class III (Nguy cơ thấp – trung bình)';
      groupClass = 'res-moderate';
      mortality = '0,9% – 2,8%';
      recommendation = 'Điều trị ngoại trú theo dõi sát HOẶC nhập viện ngắn ngày quan sát.';
    } else if (score <= 130) {
      riskClass = 'Class IV (Nguy cơ trung bình – cao)';
      groupClass = 'res-severe';
      mortality = '8,2% – 9,3%';
      recommendation = 'Chỉ định nhập viện điều trị nội trú tại khoa Hô hấp / Khoa Nhiễm.';
    } else {
      riskClass = 'Class V (Nguy cơ rất cao)';
      groupClass = 'res-critical';
      mortality = '27,0% – 31,1%';
      recommendation = '🚨 Nguy cơ tử vong 30 ngày rất cao! Nhập viện khẩn cấp, đánh giá chỉ định Hồi sức tích cực (ICU).';
    }

    this.setResultSeverity(resBox, groupClass);
    const detailText = picked.length ? ` [${picked.join(', ')}]` : '';
    const scoreDisplay = isClassI ? 'Class I' : `${Math.round(score)}`;
    const copyText = `PSI/PORT = ${isClassI ? 'Class I (≤50t, không yếu tố nguy cơ)' : `${Math.round(score)} điểm — ${riskClass}`} (tử vong 30 ngày ~${mortality})${detailText}.`;
    this.lastResults.psi_port = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${groupClass}">
        <span class="calc-result-val">${scoreDisplay}</span>
        <span class="calc-result-unit">${isClassI ? '(bước 1 chuẩn Fine)' : 'điểm'}</span>
      </div>
      <div class="calc-result-details">
        <span class="calc-badge-res">Tử vong 30 ngày: ${mortality}</span>
        <span class="calc-badge-res">II: ≤70 · III: 71–90 · IV: 91–130 · V: &gt;130</span>
      </div>
      <div class="calc-stage-title ${groupClass}">${riskClass}</div>
      <div class="calc-advice-box">💡 <strong>Hướng dẫn xử trí:</strong> ${recommendation}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetPsiPort() {
    if (document.getElementById('psiAge')) document.getElementById('psiAge').value = '55';
    this.state.psiGender = 'male';
    this.setPsiGender('male');
    [
      'psi_nursing', 'psi_cancer', 'psi_liver', 'psi_chf', 'psi_cvd', 'psi_renal',
      'psi_ams', 'psi_rr', 'psi_sbp', 'psi_temp', 'psi_hr',
      'psi_ph', 'psi_bun', 'psi_na', 'psi_glu', 'psi_hct', 'psi_o2', 'psi_effusion'
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.checked = false;
    });
    this.calcPsiPort();
  }

  // ============================================================================
  // 23. KDIGO — PHÂN ĐỘ TỔN THƯƠNG THẬN CẤP (AKI STAGE 1–3)
  // ============================================================================
  templateToolKdigoAki() {
    const uStage = this.state.akiUrineStage ?? 0;
    const urineOpts = [
      { v: 0, label: 'Bình thường / Không rõ', sub: 'Độ 0' },
      { v: 1, label: '< 0,5 mL/kg/h × 6–12h', sub: 'AKI 1' },
      { v: 2, label: '< 0,5 mL/kg/h × ≥ 12h', sub: 'AKI 2' },
      { v: 3, label: '< 0,3 mL/kg/h × ≥ 24h hoặc Vô niệu ≥ 12h', sub: 'AKI 3' }
    ];

    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🫘 KDIGO — Phân Độ Tổn Thương Thận Cấp (AKI)</div>
          <div class="calc-subtitle">Chẩn đoán &amp; phân độ AKI Stage 1–3 theo Creatinin máu, lưu lượng nước tiểu &amp; chỉ định lọc máu — tự điền Creatinin từ CLS NB</div>
        </div>

        <div class="calc-form-grid">
          <div class="calc-field">
            <label for="akiCreUnit">Đơn vị Creatinin</label>
            <select id="akiCreUnit" class="calc-select" onchange="window.clinicalHub.calcKdigoAki()">
              <option value="umol" selected>µmol/L (chuẩn SI)</option>
              <option value="mgdl">mg/dL</option>
            </select>
          </div>
          <div class="calc-field">
            <label for="akiCreBaseline">Creatinin nền (Baseline, trong 7 ngày)</label>
            <input type="number" id="akiCreBaseline" class="calc-input" value="80" min="1" step="0.1" oninput="window.clinicalHub.calcKdigoAki()">
          </div>
          <div class="calc-field">
            <label for="akiCreCurrent">Creatinin hiện tại</label>
            <input type="number" id="akiCreCurrent" class="calc-input" value="130" min="1" step="0.1" oninput="window.clinicalHub.calcKdigoAki()">
          </div>
        </div>

        <div class="calc-checklist" style="margin-top: 8px;">
          <label class="calc-check-item">
            <input type="checkbox" id="akiWithin48h" checked onchange="window.clinicalHub.calcKdigoAki()">
            <div class="calc-check-content">
              <span class="calc-check-title">Mức tăng Creatinin xảy ra trong vòng 48 giờ</span>
              <span class="calc-check-desc">Áp dụng tiêu chuẩn tăng ≥ 26,5 µmol/L (≥ 0,3 mg/dL) trong 48h cho AKI Stage 1</span>
            </div>
            <span class="calc-check-points">48h</span>
          </label>
          <label class="calc-check-item">
            <input type="checkbox" id="akiRrt" onchange="window.clinicalHub.calcKdigoAki()">
            <div class="calc-check-content">
              <span class="calc-check-title">Đã khởi trị Lọc máu / Thay thế thận (RRT)</span>
              <span class="calc-check-desc">Tự động phân độ AKI Stage 3 bất kể mức Creatinin</span>
            </div>
            <span class="calc-check-points">Stage 3</span>
          </label>
        </div>

        <div class="calc-seg-stack" style="margin-top: 10px;">
          <div class="calc-seg-row">
            <div class="calc-seg-label">Tiêu chuẩn Lưu lượng nước tiểu (Urine Output)</div>
            <div class="calc-seg-pills cols-2-equal" id="akiUrineGroup">
              ${urineOpts.map(o => `
                <button type="button" class="calc-pill-btn ${uStage === o.v ? 'active' : ''}" data-aki-u="${o.v}"
                  onclick="window.clinicalHub.setAkiUrineStage(${o.v})">
                  <span>${o.label}</span><small>${o.sub}</small>
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="akiResultBox"></div>
        ${this.renderToolActions('kdigo_aki', 'resetKdigoAki', 'Sao chép KDIGO AKI')}
      </div>
    `;
  }

  setAkiUrineStage(stage) {
    this.state.akiUrineStage = Number(stage) || 0;
    const grp = document.getElementById('akiUrineGroup');
    grp?.querySelectorAll('.calc-pill-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.akiU) === this.state.akiUrineStage);
    });
    this.calcKdigoAki();
  }

  calcKdigoAki() {
    const unit = document.getElementById('akiCreUnit')?.value || 'umol';
    const baseRaw = parseFloat(document.getElementById('akiCreBaseline')?.value);
    const curRaw = parseFloat(document.getElementById('akiCreCurrent')?.value);
    const within48h = !!document.getElementById('akiWithin48h')?.checked;
    const rrt = !!document.getElementById('akiRrt')?.checked;
    const urineStage = Number(this.state.akiUrineStage ?? 0);

    ['akiWithin48h', 'akiRrt'].forEach(id => {
      const el = document.getElementById(id);
      el?.closest('.calc-check-item')?.classList.toggle('active', !!el?.checked);
    });

    const resBox = document.getElementById('akiResultBox');
    if (!resBox) return;

    const toUmol = (v) => (unit === 'mgdl' ? v * 88.4 : v);
    const baseUmol = !isNaN(baseRaw) && baseRaw > 0 ? toUmol(baseRaw) : null;
    const curUmol = !isNaN(curRaw) && curRaw > 0 ? toUmol(curRaw) : null;

    let creStage = 0;
    let ratio = null;
    let deltaUmol = null;
    const reasons = [];

    if (curUmol !== null && baseUmol !== null) {
      ratio = curUmol / baseUmol;
      deltaUmol = curUmol - baseUmol;
      if (ratio >= 3.0 || curUmol >= 353.6) {
        creStage = 3;
      } else if (ratio >= 2.0) {
        creStage = 2;
      } else if (ratio >= 1.5 || (within48h && deltaUmol >= 26.5)) {
        creStage = 1;
      }
      if (creStage > 0) {
        const unitLabel = unit === 'mgdl' ? 'mg/dL' : 'µmol/L';
        const deltaRaw = curRaw - baseRaw;
        reasons.push(`Cre ${baseRaw}→${curRaw} ${unitLabel} (×${ratio.toFixed(2)}, Δ${deltaRaw >= 0 ? '+' : ''}${deltaRaw.toFixed(1)})`);
      }
    } else if (curUmol !== null && curUmol >= 353.6) {
      creStage = 3;
      reasons.push(`Cre ≥ 353,6 µmol/L`);
    }

    if (urineStage > 0) {
      const uLabels = ['', 'Nước tiểu <0,5 mL/kg/h (6–12h)', 'Nước tiểu <0,5 mL/kg/h (≥12h)', 'Thiểu niệu nặng/Vô niệu'];
      reasons.push(uLabels[urineStage]);
    }
    if (rrt) reasons.push('Đang lọc máu (RRT)');

    const finalStage = Math.max(creStage, urineStage, rrt ? 3 : 0);

    let stageTitle = '', groupClass = '', advice = '';
    if (finalStage === 0) {
      stageTitle = 'Không đạt tiêu chuẩn AKI (Stage 0)';
      groupClass = 'res-good';
      advice = 'Chưa đủ tiêu chuẩn tổn thương thận cấp theo KDIGO. Tiếp tục theo dõi Creatinin & lượng nước tiểu ở BN nguy cơ cao.';
    } else if (finalStage === 1) {
      stageTitle = 'AKI Giai đoạn 1 (Stage 1 — Nhẹ)';
      groupClass = 'res-moderate';
      advice = 'Ngừng ngay thuốc độc thận (NSAID, Aminoglycosid, cản quang nếu có thể), tối ưu thể tích tuần hoàn & huyết áp, chỉnh liều kháng sinh theo CrCl, theo dõi Creatinin & nước tiểu sát.';
    } else if (finalStage === 2) {
      stageTitle = 'AKI Giai đoạn 2 (Stage 2 — Trung bình)';
      groupClass = 'res-severe';
      advice = 'Kiểm soát chặt cân bằng dịch, điện giải (K⁺), toan kiềm; rà soát chỉnh liều toàn bộ thuốc thải qua thận; cân nhắc hội chẩn chuyên khoa Thận học.';
    } else {
      stageTitle = '🚨 AKI Giai đoạn 3 (Stage 3 — Nặng)';
      groupClass = 'res-critical';
      advice = 'Nguy cơ cao biến chứng đe dọa tính mạng (tăng K⁺ máu, phù phổi cấp, toan chuyển hóa nặng, hội chứng ure máu cao). Hội chẩn Thận / Hồi sức tích cực đánh giá chỉ định lọc máu cấp cứu (AEIOU).';
    }

    this.setResultSeverity(resBox, groupClass);
    const reasonStr = reasons.length ? ` (${reasons.join('; ')})` : '';
    const copyText = `KDIGO AKI: ${finalStage === 0 ? 'Chưa đạt tiêu chuẩn AKI' : `Stage ${finalStage}`}${reasonStr}.`;
    this.lastResults.kdigo_aki = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${groupClass}">
        <span class="calc-result-val">${finalStage === 0 ? 'Stage 0' : `Stage ${finalStage}`}</span>
        <span class="calc-result-unit">${finalStage === 0 ? '(Không AKI)' : 'KDIGO AKI'}</span>
      </div>
      <div class="calc-result-details">
        ${ratio !== null ? `<span class="calc-badge-res">Tỷ lệ Cre: ×${ratio.toFixed(2)}</span>` : ''}
        ${deltaUmol !== null ? `<span class="calc-badge-res">ΔCre: ${deltaUmol >= 0 ? '+' : ''}${deltaUmol.toFixed(1)} µmol/L</span>` : ''}
        <span class="calc-badge-res">Theo Cre: Độ ${creStage}</span>
        <span class="calc-badge-res">Theo nước tiểu: Độ ${urineStage}</span>
      </div>
      <div class="calc-stage-title ${groupClass}">${stageTitle}</div>
      <div class="calc-advice-box">💡 <strong>Hướng dẫn xử trí (KDIGO):</strong> ${advice}</div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetKdigoAki() {
    if (document.getElementById('akiCreUnit')) document.getElementById('akiCreUnit').value = 'umol';
    if (document.getElementById('akiCreBaseline')) document.getElementById('akiCreBaseline').value = '80';
    if (document.getElementById('akiCreCurrent')) document.getElementById('akiCreCurrent').value = '80';
    if (document.getElementById('akiWithin48h')) document.getElementById('akiWithin48h').checked = true;
    if (document.getElementById('akiRrt')) document.getElementById('akiRrt').checked = false;
    this.setAkiUrineStage(0);
  }

  // ============================================================================
  // 24. TỶ SỐ NEUTROPHIL/LYMPHOCYTE (NLR) & CRP/ALBUMIN (CAR)
  // ============================================================================
  templateToolNlrCar() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🧬 Tỷ Số Neutrophil/Lymphocyte (NLR) &amp; CRP/Albumin (CAR)</div>
          <div class="calc-subtitle">Chỉ dấu đánh giá mức độ đáp ứng viêm, nhiễm khuẩn &amp; tiên lượng nặng — tự điền từ CLS (NEU, LYM, CRP, Albumin) khi gắn NB</div>
        </div>

        <div class="calc-seg-label" style="margin: 4px 0 6px; font-weight: 600;">1. Tỷ số NLR (NEU / LYM — nhập cùng đơn vị % hoặc G/L)</div>
        <div class="calc-form-grid">
          <div class="calc-field">
            <label for="nlrNeu">Bạch cầu đa nhân trung tính (NEU)</label>
            <input type="number" id="nlrNeu" class="calc-input" value="78" min="0" step="0.1" placeholder="VD: 78 (%) hoặc 9.5 (G/L)" oninput="window.clinicalHub.calcNlrCar()">
          </div>
          <div class="calc-field">
            <label for="nlrLym">Bạch cầu Lympho (LYM)</label>
            <input type="number" id="nlrLym" class="calc-input" value="12" min="0" step="0.1" placeholder="VD: 12 (%) hoặc 1.2 (G/L)" oninput="window.clinicalHub.calcNlrCar()">
          </div>
        </div>

        <div class="calc-seg-label" style="margin: 12px 0 6px; font-weight: 600;">2. Tỷ số CRP / Albumin (CAR = CRP [mg/L] / Albumin [g/L])</div>
        <div class="calc-form-grid">
          <div class="calc-field">
            <label for="carCrp">CRP huyết thanh</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="carCrp" class="calc-input" value="65" min="0" step="0.1" placeholder="VD: 65" oninput="window.clinicalHub.calcNlrCar()" style="flex: 1;">
              <select id="carCrpUnit" class="calc-select" onchange="window.clinicalHub.calcNlrCar()" style="width: 96px;">
                <option value="mgl" selected>mg/L</option>
                <option value="mgdl">mg/dL</option>
              </select>
            </div>
          </div>
          <div class="calc-field">
            <label for="carAlb">Albumin máu</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="carAlb" class="calc-input" value="34" min="0" step="0.1" placeholder="VD: 34" oninput="window.clinicalHub.calcNlrCar()" style="flex: 1;">
              <select id="carAlbUnit" class="calc-select" onchange="window.clinicalHub.calcNlrCar()" style="width: 96px;">
                <option value="gl" selected>g/L</option>
                <option value="gdl">g/dL</option>
              </select>
            </div>
          </div>
        </div>

        <div class="calc-result-box" id="nlrCarResultBox"></div>
        ${this.renderToolActions('nlr_car', 'resetNlrCar', 'Sao chép NLR & CAR')}
      </div>
    `;
  }

  calcNlrCar() {
    const neu = parseFloat(document.getElementById('nlrNeu')?.value);
    const lym = parseFloat(document.getElementById('nlrLym')?.value);
    const crpRaw = parseFloat(document.getElementById('carCrp')?.value);
    const crpUnit = document.getElementById('carCrpUnit')?.value || 'mgl';
    const albRaw = parseFloat(document.getElementById('carAlb')?.value);
    const albUnit = document.getElementById('carAlbUnit')?.value || 'gl';

    const resBox = document.getElementById('nlrCarResultBox');
    if (!resBox) return;

    const hasNlr = !isNaN(neu) && !isNaN(lym) && neu >= 0 && lym > 0;
    const hasCar = !isNaN(crpRaw) && !isNaN(albRaw) && crpRaw >= 0 && albRaw > 0;

    if (!hasNlr && !hasCar) {
      resBox.innerHTML = `<div class="calc-advice-box">⚠️ Nhập ít nhất một cặp chỉ số (NEU &amp; LYM hoặc CRP &amp; Albumin) để tính.</div>`;
      this.lastResults.nlr_car = '';
      return;
    }

    const sevOrder = { 'res-good': 0, 'res-mild': 1, 'res-moderate': 2, 'res-severe': 3, 'res-critical': 4 };
    let worstSev = 'res-good';
    const pickWorst = (cls) => {
      if ((sevOrder[cls] ?? 0) > (sevOrder[worstSev] ?? 0)) worstSev = cls;
    };

    const badges = [];
    const notes = [];
    const copyParts = [];
    let mainVal = '';
    let mainUnit = '';

    if (hasNlr) {
      const nlr = neu / lym;
      let nlrLabel = '', nlrCls = 'res-good';
      if (nlr < 3.0) { nlrLabel = 'Bình thường / Stress nhẹ'; nlrCls = 'res-good'; }
      else if (nlr < 6.0) { nlrLabel = 'Vùng xám / Viêm nhẹ–vừa'; nlrCls = 'res-mild'; }
      else if (nlr < 9.0) { nlrLabel = 'Viêm / Nhiễm khuẩn vừa'; nlrCls = 'res-moderate'; }
      else if (nlr < 18.0) { nlrLabel = 'Nhiễm khuẩn nặng / Stress cao'; nlrCls = 'res-severe'; }
      else { nlrLabel = 'Rất nặng (cảnh báo Sepsis)'; nlrCls = 'res-critical'; }
      pickWorst(nlrCls);
      badges.push(`<span class="calc-badge-res">NLR = ${nlr.toFixed(2)} (${nlrLabel})</span>`);
      notes.push(`<strong>NLR = ${nlr.toFixed(2)}</strong> (NEU ${neu} / LYM ${lym}): ${nlrLabel}. Ngưỡng tham khảo Zahorec: &lt;3 bình thường · 3–6 vùng xám · 6–9 vừa · 9–18 nặng · &gt;18 rất nặng.`);
      copyParts.push(`NLR = ${nlr.toFixed(2)} (${nlrLabel})`);
      mainVal = `NLR ${nlr.toFixed(2)}`;
    }

    if (hasCar) {
      const crpMgL = crpUnit === 'mgdl' ? crpRaw * 10 : crpRaw;
      const albGL = albUnit === 'gdl' ? albRaw * 10 : albRaw;
      const car = crpMgL / albGL;
      let carLabel = '', carCls = 'res-good';
      if (car < 0.5) { carLabel = 'Thấp / Viêm nhẹ'; carCls = 'res-good'; }
      else if (car < 2.0) { carLabel = 'Trung bình (viêm hệ thống)'; carCls = 'res-moderate'; }
      else if (car < 5.0) { carLabel = 'Cao (nguy cơ diễn tiến nặng)'; carCls = 'res-severe'; }
      else { carLabel = 'Rất cao (tiên lượng nặng)'; carCls = 'res-critical'; }
      pickWorst(carCls);
      badges.push(`<span class="calc-badge-res">CAR = ${car.toFixed(2)} (${carLabel})</span>`);
      notes.push(`<strong>CAR = ${car.toFixed(2)}</strong> (CRP ${crpMgL.toFixed(1)} mg/L / Alb ${albGL.toFixed(1)} g/L): ${carLabel}. Ngưỡng tham khảo: &lt;0,5 thấp · 0,5–2,0 TB · 2,0–5,0 cao · &gt;5,0 rất cao.`);
      copyParts.push(`CRP/Albumin (CAR) = ${car.toFixed(2)} (${carLabel})`);
      if (mainVal) {
        mainVal += ` · CAR ${car.toFixed(2)}`;
      } else {
        mainVal = `CAR ${car.toFixed(2)}`;
        mainUnit = 'mg/g';
      }
    }

    this.setResultSeverity(resBox, worstSev);
    const copyText = `${copyParts.join('; ')}.`;
    this.lastResults.nlr_car = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${worstSev}">
        <span class="calc-result-val" style="font-size: 1.55rem;">${mainVal}</span>
        ${mainUnit ? `<span class="calc-result-unit">${mainUnit}</span>` : ''}
      </div>
      <div class="calc-result-details">
        ${badges.join('')}
      </div>
      <div class="calc-advice-box">
        ${notes.map(n => `<div>• ${n}</div>`).join('')}
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetNlrCar() {
    ['nlrNeu', 'nlrLym', 'carCrp', 'carAlb'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    if (document.getElementById('carCrpUnit')) document.getElementById('carCrpUnit').value = 'mgl';
    if (document.getElementById('carAlbUnit')) document.getElementById('carAlbUnit').value = 'gl';
    this.calcNlrCar();
  }

  // ============================================================================
  // 25. ÁP LỰC THẨM THẤU MÁU (POSM, TONICITY & OSMOLAR GAP)
  // ============================================================================
  templateToolPosm() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🫧 Áp Lực Thẩm Thấu Máu (Posm, Tonicity &amp; Osmolar Gap)</div>
          <div class="calc-subtitle">Tính Posm toàn phần, Posm hiệu dụng (Tonicity — loại trừ Ure) &amp; Khoảng trống thẩm thấu (tầm soát HHS, hạ Na⁺, ngộ độc rượu độc)</div>
        </div>

        <div class="calc-form-grid">
          <div class="calc-field">
            <label for="posmNa">Natri máu — Na⁺ (mmol/L)</label>
            <input type="number" id="posmNa" class="calc-input" value="138" min="80" max="200" step="0.5" oninput="window.clinicalHub.calcPosm()">
          </div>
          <div class="calc-field">
            <label for="posmGlu">Đường huyết (Glucose)</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="posmGlu" class="calc-input" value="5.5" min="0" max="1500" step="0.1" oninput="window.clinicalHub.calcPosm()" style="flex: 1;">
              <select id="posmGluUnit" class="calc-select" onchange="window.clinicalHub.calcPosm()" style="width: 102px;">
                <option value="mmol" selected>mmol/L</option>
                <option value="mgdl">mg/dL</option>
              </select>
            </div>
          </div>
          <div class="calc-field">
            <label for="posmUre">Ure máu / BUN</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="posmUre" class="calc-input" value="5.0" min="0" max="400" step="0.1" oninput="window.clinicalHub.calcPosm()" style="flex: 1;">
              <select id="posmUreUnit" class="calc-select" onchange="window.clinicalHub.calcPosm()" style="width: 122px;">
                <option value="ure_mmol" selected>Ure mmol/L</option>
                <option value="bun_mgdl">BUN mg/dL</option>
                <option value="ure_mgdl">Ure mg/dL</option>
              </select>
            </div>
          </div>
          <div class="calc-field">
            <label for="posmEthanol">Ethanol máu (tùy chọn — ngộ độc rượu)</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="posmEthanol" class="calc-input" value="" min="0" max="1000" step="0.1" placeholder="Để trống nếu không đo" oninput="window.clinicalHub.calcPosm()" style="flex: 1;">
              <select id="posmEthanolUnit" class="calc-select" onchange="window.clinicalHub.calcPosm()" style="width: 102px;">
                <option value="mmol" selected>mmol/L</option>
                <option value="mgdl">mg/dL</option>
              </select>
            </div>
          </div>
          <div class="calc-field">
            <label for="posmMeasured">Posm đo trực tiếp bằng máy (mOsm/kg — tùy chọn tính Gap)</label>
            <input type="number" id="posmMeasured" class="calc-input" value="" min="150" max="500" step="0.5" placeholder="VD: 315 (để tính Osmolar Gap)" oninput="window.clinicalHub.calcPosm()">
          </div>
        </div>

        <div class="calc-result-box" id="posmResultBox"></div>
        ${this.renderToolActions('posm', 'resetPosm', 'Sao chép Posm')}
      </div>
    `;
  }

  calcPosm() {
    const na = parseFloat(document.getElementById('posmNa')?.value);
    const gluRaw = parseFloat(document.getElementById('posmGlu')?.value);
    const gluUnit = document.getElementById('posmGluUnit')?.value || 'mmol';
    const ureRaw = parseFloat(document.getElementById('posmUre')?.value);
    const ureUnit = document.getElementById('posmUreUnit')?.value || 'ure_mmol';
    const etohVal = document.getElementById('posmEthanol')?.value?.trim();
    const etohRaw = etohVal ? parseFloat(etohVal) : 0;
    const etohUnit = document.getElementById('posmEthanolUnit')?.value || 'mmol';
    const measVal = document.getElementById('posmMeasured')?.value?.trim();
    const measured = measVal ? parseFloat(measVal) : null;

    const resBox = document.getElementById('posmResultBox');
    if (!resBox) return;

    if (isNaN(na) || na <= 0 || isNaN(gluRaw) || gluRaw < 0 || isNaN(ureRaw) || ureRaw < 0) {
      resBox.innerHTML = `<div class="calc-advice-box">⚠️ Vui lòng nhập đầy đủ Na⁺, Glucose và Ure/BUN hợp lệ.</div>`;
      this.lastResults.posm = '';
      return;
    }

    const gluMmol = gluUnit === 'mgdl' ? gluRaw / 18 : gluRaw;
    const ureMmol = ureUnit === 'bun_mgdl' ? ureRaw / 2.8 : (ureUnit === 'ure_mgdl' ? ureRaw / 6.0 : ureRaw);
    const etohMmol = (!isNaN(etohRaw) && etohRaw > 0) ? (etohUnit === 'mgdl' ? etohRaw / 4.6 : etohRaw) : 0;

    const tonicity = Math.round((2 * na + gluMmol) * 10) / 10;
    const posmCalc = Math.round((2 * na + gluMmol + ureMmol + etohMmol) * 10) / 10;
    const hasMeas = measured !== null && !isNaN(measured) && measured > 0;
    const osmGap = hasMeas ? Math.round((measured - posmCalc) * 10) / 10 : null;

    let cls = 'res-good';
    let stageTitle = '🟢 ÁP LỰC THẨM THẤU MÁU BÌNH THƯỜNG (275 – 295 mOsm/kg)';
    const notes = [];

    if (tonicity >= 320 || posmCalc >= 320) {
      cls = 'res-critical';
      stageTitle = '🚨 TĂNG ÁP LỰC THẨM THẤU RẤT CAO (≥ 320 mOsm/kg — CẢNH BÁO HHS)';
    } else if (tonicity > 300) {
      cls = 'res-severe';
      stageTitle = '⚠️ TĂNG TRƯƠNG LỰC MẠNH (Tonicity > 300 mOsm/kg)';
    } else if (posmCalc > 295) {
      cls = tonicity <= 295 ? 'res-mild' : 'res-moderate';
      stageTitle = tonicity <= 295
        ? '🟡 POSM TOÀN PHẦN CAO DO URE — TONICITY BÌNH THƯỜNG'
        : '⚠️ TĂNG ÁP LỰC THẨM THẤU MÁU (> 295 mOsm/kg)';
    } else if (posmCalc < 275 || tonicity < 275) {
      cls = (posmCalc < 260 || tonicity < 260) ? 'res-critical' : 'res-moderate';
      stageTitle = (posmCalc < 260 || tonicity < 260)
        ? '🚨 NHƯỢC TRƯƠNG NẶNG (< 260 mOsm/kg — NGUY CƠ PHÙ NÃO)'
        : '⚠️ NHƯỢC TRƯƠNG (< 275 mOsm/kg)';
    }

    if (tonicity >= 300) {
      notes.push(`<strong>ALTT hiệu dụng (Tonicity = 2Na⁺ + Glu) = ${tonicity} mOsm/kg:</strong> Tăng rõ (ADA 2024: &gt;300 mOsm/kg; ngưỡng cổ điển HHS ≥320 mOsm/kg) → Đánh giá mất nước tự do nặng, đường huyết &amp; tri giác.`);
    } else if (posmCalc > 295 && tonicity <= 295) {
      notes.push(`<strong>Phân biệt quan trọng:</strong> Posm toàn phần (${posmCalc}) tăng chủ yếu do Ure máu cao (${ureMmol.toFixed(1)} mmol/L), trong khi <strong>Tonicity (${tonicity} mOsm/kg) vẫn bình thường</strong> vì Ure thấm tự do qua màng tế bào (không gây kéo nước nội bào).`);
    } else if (tonicity < 275) {
      notes.push(`<strong>ALTT hiệu dụng (Tonicity) = ${tonicity} mOsm/kg (&lt;275):</strong> Xác nhận hạ Natri máu nhược trương thật sự → Đánh giá thể tích dịch ngoại bào, Uosm &amp; UNa.`);
    } else {
      notes.push(`<strong>ALTT hiệu dụng (Tonicity) = ${tonicity} mOsm/kg:</strong> Đẳng trương bình thường (275–295 mOsm/kg).`);
    }

    if (etohMmol > 0) {
      notes.push(`Đã cộng đóng góp Ethanol = <strong>+${etohMmol.toFixed(1)} mOsm/kg</strong> vào Posm tính toán.`);
    }

    const badges = [
      `<span class="calc-badge-res">Posm ước tính: ${posmCalc} mOsm/kg</span>`,
      `<span class="calc-badge-res">Tonicity (hiệu dụng): ${tonicity} mOsm/kg</span>`
    ];
    let gapCopy = '';
    if (osmGap !== null) {
      const gapHigh = osmGap > 10;
      if (gapHigh && (cls === 'res-good' || cls === 'res-mild')) cls = osmGap > 20 ? 'res-critical' : 'res-severe';
      badges.push(`<span class="calc-badge-res">Osmolar Gap: ${osmGap > 0 ? '+' : ''}${osmGap} mOsm/kg (${gapHigh ? 'Tăng >10' : 'BT ≤10'})</span>`);
      if (gapHigh) {
        notes.push(`🚨 <strong>Tăng Khoảng trống thẩm thấu (Osmolar Gap = ${osmGap} mOsm/kg &gt; 10):</strong> Gợi ý có chất thẩm thấu không đo được — cảnh giác <strong>ngộ độc Methanol, Ethylene glycol, Isopropanol</strong>, truyền Mannitol, Propylene glycol hoặc tăng Lipid/Protein máu nặng.`);
      } else {
        notes.push(`<strong>Osmolar Gap = ${osmGap} mOsm/kg (≤ 10):</strong> Trong giới hạn bình thường (không gợi ý chất thẩm thấu lạ tích tụ lớn).`);
      }
      gapCopy = `; Osmolar Gap = ${osmGap} mOsm/kg (${gapHigh ? 'Tăng >10' : 'Bình thường'})`;
    }

    this.setResultSeverity(resBox, cls);
    const copyText = `Posm ước tính = ${posmCalc} mOsm/kg (Tonicity = ${tonicity} mOsm/kg; Na ${na}, Glu ${gluMmol.toFixed(1)}, Ure ${ureMmol.toFixed(1)} mmol/L${etohMmol > 0 ? `, EtOH ${etohMmol.toFixed(1)}` : ''})${gapCopy} — ${this.stripLeadingEmoji(stageTitle)}.`;
    this.lastResults.posm = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${cls}">
        <span class="calc-result-val">${posmCalc}</span>
        <span class="calc-result-unit">mOsm/kg (Posm) · Tonicity ${tonicity}</span>
      </div>
      <div class="calc-result-details">${badges.join('')}</div>
      <div class="calc-stage-title ${cls}">${stageTitle}</div>
      <div class="calc-advice-box">
        ${notes.map(n => `<div>• ${n}</div>`).join('')}
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetPosm() {
    if (document.getElementById('posmNa')) document.getElementById('posmNa').value = '138';
    if (document.getElementById('posmGlu')) document.getElementById('posmGlu').value = '5.5';
    if (document.getElementById('posmGluUnit')) document.getElementById('posmGluUnit').value = 'mmol';
    if (document.getElementById('posmUre')) document.getElementById('posmUre').value = '5.0';
    if (document.getElementById('posmUreUnit')) document.getElementById('posmUreUnit').value = 'ure_mmol';
    if (document.getElementById('posmEthanol')) document.getElementById('posmEthanol').value = '';
    if (document.getElementById('posmMeasured')) document.getElementById('posmMeasured').value = '';
    this.calcPosm();
  }

  // ============================================================================
  // 26. PHÂN BIỆT AKI QUA NƯỚC TIỂU: FENa (%), FEUre (%) & TỶ SỐ BUN/CRE
  // ============================================================================
  templateToolAkiUrine() {
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🫘 Phân Biệt AKI: FENa (%), FEUre (%) &amp; Tỷ Số BUN/Cre</div>
          <div class="calc-subtitle">Phân biệt tổn thương thận cấp trước thận vs Hoại tử ống thận cấp (ATN) — hỗ trợ đổi đơn vị riêng cho Cre máu (µmol/L) &amp; Cre niệu (mmol/L)</div>
        </div>

        <div class="calc-seg-label" style="margin: 4px 0 6px; font-weight: 600;">1. Xét nghiệm Máu (tự điền từ CLS khi gắn người bệnh)</div>
        <div class="calc-form-grid">
          <div class="calc-field">
            <label for="akiU_pCr">Creatinin máu (P_Cr)</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="akiU_pCr" class="calc-input" value="180" min="0" step="0.1" oninput="window.clinicalHub.calcAkiUrine()" style="flex: 1;">
              <select id="akiU_pCrUnit" class="calc-select" onchange="window.clinicalHub.calcAkiUrine()" style="width: 102px;">
                <option value="umol" selected>µmol/L</option>
                <option value="mgdl">mg/dL</option>
              </select>
            </div>
          </div>
          <div class="calc-field">
            <label for="akiU_pNa">Natri máu — P_Na (mmol/L)</label>
            <input type="number" id="akiU_pNa" class="calc-input" value="138" min="80" max="200" step="0.5" oninput="window.clinicalHub.calcAkiUrine()">
          </div>
          <div class="calc-field">
            <label for="akiU_pUre">Ure / BUN máu (P_Ure)</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="akiU_pUre" class="calc-input" value="16" min="0" step="0.1" oninput="window.clinicalHub.calcAkiUrine()" style="flex: 1;">
              <select id="akiU_pUreUnit" class="calc-select" onchange="window.clinicalHub.calcAkiUrine()" style="width: 118px;">
                <option value="ure_mmol" selected>Ure mmol/L</option>
                <option value="bun_mgdl">BUN mg/dL</option>
              </select>
            </div>
          </div>
        </div>

        <div class="calc-seg-label" style="margin: 12px 0 6px; font-weight: 600;">2. Xét nghiệm Nước tiểu bất kỳ — Spot Urine (nhập tùy chỉ số hiện có)</div>
        <div class="calc-form-grid">
          <div class="calc-field">
            <label for="akiU_uCr">Creatinin niệu (U_Cr — chú ý đơn vị!)</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="akiU_uCr" class="calc-input" value="10" min="0" step="0.1" placeholder="VD: 10 mmol/L" oninput="window.clinicalHub.calcAkiUrine()" style="flex: 1;">
              <select id="akiU_uCrUnit" class="calc-select" onchange="window.clinicalHub.calcAkiUrine()" style="width: 102px;">
                <option value="mmol" selected>mmol/L</option>
                <option value="umol">µmol/L</option>
                <option value="mgdl">mg/dL</option>
              </select>
            </div>
          </div>
          <div class="calc-field">
            <label for="akiU_uNa">Natri niệu — U_Na (mmol/L · tính FENa)</label>
            <input type="number" id="akiU_uNa" class="calc-input" value="20" min="0" max="500" step="0.5" placeholder="VD: 20" oninput="window.clinicalHub.calcAkiUrine()">
          </div>
          <div class="calc-field">
            <label for="akiU_uUre">Ure / BUN niệu (U_Ure · tính FEUre)</label>
            <div style="display: flex; gap: 6px;">
              <input type="number" id="akiU_uUre" class="calc-input" value="250" min="0" step="1" placeholder="VD: 250" oninput="window.clinicalHub.calcAkiUrine()" style="flex: 1;">
              <select id="akiU_uUreUnit" class="calc-select" onchange="window.clinicalHub.calcAkiUrine()" style="width: 118px;">
                <option value="ure_mmol" selected>Ure mmol/L</option>
                <option value="bun_mgdl">BUN mg/dL</option>
              </select>
            </div>
          </div>
        </div>

        <div class="calc-checklist" style="margin-top: 8px;">
          <label class="calc-check-item">
            <input type="checkbox" id="akiU_diuretic" onchange="window.clinicalHub.calcAkiUrine()">
            <div class="calc-check-content">
              <span class="calc-check-title">Bệnh nhân đang dùng thuốc lợi tiểu (Furosemide, Thiazide...)</span>
              <span class="calc-check-desc">FENa dễ tăng giả khi dùng lợi tiểu → ưu tiên đánh giá theo FEUre (&lt;35% trước thận; &gt;50% ATN)</span>
            </div>
            <span class="calc-check-points">Ưu tiên FEUre</span>
          </label>
        </div>

        <div class="calc-result-box" id="akiUrineResultBox"></div>
        ${this.renderToolActions('aki_urine', 'resetAkiUrine', 'Sao chép FENa / FEUre')}
      </div>
    `;
  }

  calcAkiUrine() {
    const pCrRaw = parseFloat(document.getElementById('akiU_pCr')?.value);
    const pCrUnit = document.getElementById('akiU_pCrUnit')?.value || 'umol';
    const pNa = parseFloat(document.getElementById('akiU_pNa')?.value);
    const pUreRaw = parseFloat(document.getElementById('akiU_pUre')?.value);
    const pUreUnit = document.getElementById('akiU_pUreUnit')?.value || 'ure_mmol';

    const uCrRaw = parseFloat(document.getElementById('akiU_uCr')?.value);
    const uCrUnit = document.getElementById('akiU_uCrUnit')?.value || 'mmol';
    const uNa = parseFloat(document.getElementById('akiU_uNa')?.value);
    const uUreRaw = parseFloat(document.getElementById('akiU_uUre')?.value);
    const uUreUnit = document.getElementById('akiU_uUreUnit')?.value || 'ure_mmol';
    const onDiuretic = !!document.getElementById('akiU_diuretic')?.checked;

    const resBox = document.getElementById('akiUrineResultBox');
    if (!resBox) return;

    const toCrUmol = (val, unit) => {
      if (isNaN(val) || val <= 0) return null;
      if (unit === 'mmol') return val * 1000;
      if (unit === 'mgdl') return val * 88.42;
      return val; // umol
    };
    const toUreMmol = (val, unit) => {
      if (isNaN(val) || val < 0) return null;
      if (unit === 'bun_mgdl') return val / 2.801;
      return val; // ure_mmol
    };

    const pCrUmol = toCrUmol(pCrRaw, pCrUnit);
    const uCrUmol = toCrUmol(uCrRaw, uCrUnit);
    const pUreMmol = toUreMmol(pUreRaw, pUreUnit);
    const uUreMmol = toUreMmol(uUreRaw, uUreUnit);

    const hasFena = pCrUmol !== null && uCrUmol !== null && !isNaN(pNa) && pNa > 0 && !isNaN(uNa) && uNa >= 0;
    const hasFeure = pCrUmol !== null && uCrUmol !== null && pUreMmol !== null && pUreMmol > 0 && uUreMmol !== null;
    const hasBunCr = pCrUmol !== null && pUreMmol !== null && pUreMmol > 0;

    if (!hasFena && !hasFeure && !hasBunCr) {
      resBox.innerHTML = `<div class="calc-advice-box">⚠️ Nhập ít nhất (P_Ure + P_Cr) để tính BUN/Cre, hoặc thêm (U_Cr + U_Na / U_Ure) để tính FENa / FEUre.</div>`;
      this.lastResults.aki_urine = '';
      return;
    }

    const sevOrder = { 'res-good': 0, 'res-mild': 1, 'res-moderate': 2, 'res-severe': 3, 'res-critical': 4 };
    let worstSev = 'res-good';
    const pickWorst = (c) => {
      if ((sevOrder[c] ?? 0) > (sevOrder[worstSev] ?? 0)) worstSev = c;
    };

    const mainParts = [];
    const badges = [];
    const notes = [];
    const copyParts = [];

    if (hasFena) {
      const fena = (uNa * pCrUmol) / (pNa * uCrUmol) * 100;
      const fenaStr = fena < 10 ? fena.toFixed(2) : fena.toFixed(1);
      let label = '', cls = 'res-moderate';
      if (fena < 1) { label = 'Gợi ý AKI Trước thận (<1%)'; cls = 'res-mild'; }
      else if (fena <= 2) { label = 'Vùng xám / không đặc hiệu (1–2%)'; cls = 'res-moderate'; }
      else { label = 'Gợi ý ATN / Tổn thương tại thận (>2%)'; cls = onDiuretic ? 'res-moderate' : 'res-severe'; }
      if (!onDiuretic) pickWorst(cls);
      mainParts.push(`FENa ${fenaStr}%`);
      badges.push(`<span class="calc-badge-res">FENa: ${fenaStr}% (${label}${onDiuretic ? ' · Nhiễu lợi tiểu' : ''})</span>`);
      notes.push(`<strong>FENa = ${fenaStr}%</strong> (${label}): &lt;1% trước thận · 1–2% vùng xám · &gt;2% ATN.${onDiuretic ? ' ⚠️ <strong>Đang dùng lợi tiểu: FENa có thể tăng giả — hãy dựa vào FEUre!</strong>' : ' Lưu ý: trước thận giả thấp (&lt;1%) cũng có thể gặp trong sốc nhiễm khuẩn sớm, thuốc cản quang, tiêu cơ vân, viêm cầu thận cấp.'}`);
      copyParts.push(`FENa = ${fenaStr}% (${label}${onDiuretic ? ', lưu ý đang dùng lợi tiểu' : ''})`);
    }

    if (hasFeure) {
      const feure = (uUreMmol * pCrUmol) / (pUreMmol * uCrUmol) * 100;
      const feureStr = feure.toFixed(1);
      let label = '', cls = 'res-moderate';
      if (feure < 35) { label = 'Gợi ý AKI Trước thận (<35%)'; cls = 'res-mild'; }
      else if (feure <= 50) { label = 'Vùng xám (35–50%)'; cls = 'res-moderate'; }
      else { label = 'Gợi ý ATN / Tổn thương tại thận (>50%)'; cls = 'res-severe'; }
      pickWorst(cls);
      mainParts.push(`FEUre ${feureStr}%`);
      badges.push(`<span class="calc-badge-res">FEUre: ${feureStr}% (${label})</span>`);
      notes.push(`<strong>FEUre = ${feureStr}%</strong> (${label}): &lt;35% trước thận · 35–50% vùng xám · &gt;50% ATN. Tin cậy ngay cả khi bệnh nhân đang dùng thuốc lợi tiểu.`);
      copyParts.push(`FEUre = ${feureStr}% (${label})`);
    }

    if (hasBunCr) {
      const bunMgDl = pUreMmol * 2.801;
      const pCrMgDl = pCrUmol / 88.42;
      const bunCr = bunMgDl / pCrMgDl;
      const ureCrMolar = pUreMmol / (pCrUmol / 1000);
      let label = '', cls = 'res-good';
      if (bunCr > 20) { label = 'Tăng (>20) — Gợi ý Trước thận / Mất nước / XHTH trên'; cls = 'res-moderate'; }
      else if (bunCr >= 10) { label = 'Bình thường hoặc AKI tại thận (10–20)'; cls = 'res-good'; }
      else { label = 'Thấp (<10) — Gợi ý suy gan / suy dinh dưỡng / tiêu cơ vân'; cls = 'res-mild'; }
      if (!hasFena && !hasFeure) pickWorst(cls);
      if (!mainParts.length) mainParts.push(`BUN/Cre ${bunCr.toFixed(1)}`);
      badges.push(`<span class="calc-badge-res">BUN/Cre: ${bunCr.toFixed(1)} (Ure/Cre mol: ${ureCrMolar.toFixed(0)})</span>`);
      notes.push(`<strong>Tỷ số BUN/Creatinine = ${bunCr.toFixed(1)}</strong> (tương đương Ure/Cre SI = ${ureCrMolar.toFixed(0)}): ${label}.`);
      copyParts.push(`BUN/Cre = ${bunCr.toFixed(1)} (${label})`);
    }

    this.setResultSeverity(resBox, worstSev);
    const copyText = `${copyParts.join('; ')}.`;
    this.lastResults.aki_urine = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${worstSev}">
        <span class="calc-result-val" style="font-size: 1.5rem;">${mainParts.join(' · ')}</span>
      </div>
      <div class="calc-result-details">${badges.join('')}</div>
      <div class="calc-advice-box">
        ${notes.map(n => `<div>• ${n}</div>`).join('')}
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetAkiUrine() {
    ['akiU_pCr', 'akiU_pNa', 'akiU_pUre', 'akiU_uCr', 'akiU_uNa', 'akiU_uUre'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    if (document.getElementById('akiU_diuretic')) document.getElementById('akiU_diuretic').checked = false;
    this.calcAkiUrine();
  }

  // ============================================================================
  // 27. KALI NƯỚC TIỂU (URINE K+/Cr, TTKG) & URINE ANION GAP (UAG)
  // ============================================================================
  templateToolUrineKUag() {
    const tab = this.state.urineKTab || 'k';
    const ctx = this.state.urineKContext || 'hypo';
    return `
      <div class="calc-panel">
        <div class="calc-panel-header">
          <div class="calc-title">🧫 Kali Nước Tiểu (Urine K⁺/Cr, TTKG) &amp; Urine Anion Gap (UAG)</div>
          <div class="calc-subtitle">Phân biệt mất Kali qua thận vs ngoài thận (UKCR &amp; TTKG kèm kiểm tra điều kiện hợp lệ) và nguyên nhân toan chuyển hóa AG bình thường (UAG)</div>
        </div>

        <div class="calc-segmented-tabs">
          <button type="button" class="calc-seg-tab ${tab === 'k' ? 'active' : ''}"
            onclick="window.clinicalHub.setUrineKTab('k')">⚡ Kali niệu (K⁺/Cr &amp; TTKG)</button>
          <button type="button" class="calc-seg-tab ${tab === 'uag' ? 'active' : ''}"
            onclick="window.clinicalHub.setUrineKTab('uag')">🧪 Urine Anion Gap (UAG)</button>
        </div>

        ${tab === 'k' ? `
          <div class="calc-seg-stack" style="margin: 8px 0 10px;">
            <div class="calc-seg-row">
              <div class="calc-seg-label">Bối cảnh rối loạn Kali máu hiện tại</div>
              <div class="calc-seg-pills cols-2-equal" id="ukContextGroup">
                <button type="button" class="calc-pill-btn ${ctx === 'hypo' ? 'active' : ''}" data-uk-ctx="hypo"
                  onclick="window.clinicalHub.setUrineKContext('hypo')">
                  <span>📉 Hạ Kali máu</span><small>K⁺ máu &lt; 3,5 mmol/L</small>
                </button>
                <button type="button" class="calc-pill-btn ${ctx === 'hyper' ? 'active' : ''}" data-uk-ctx="hyper"
                  onclick="window.clinicalHub.setUrineKContext('hyper')">
                  <span>📈 Tăng Kali máu</span><small>K⁺ máu &gt; 5,0 mmol/L</small>
                </button>
              </div>
            </div>
          </div>

          <div class="calc-seg-label" style="margin: 4px 0 6px; font-weight: 600;">1. Tỷ lệ Kali / Creatinin nước tiểu (Urine K⁺/Cr Ratio — ưu tiên thực hành)</div>
          <div class="calc-form-grid">
            <div class="calc-field">
              <label for="uk_uK">Kali nước tiểu — U_K (mmol/L)</label>
              <input type="number" id="uk_uK" class="calc-input" value="25" min="0" max="400" step="0.5" oninput="window.clinicalHub.calcUrineKUag()">
            </div>
            <div class="calc-field">
              <label for="uk_uCr">Creatinin nước tiểu (U_Cr)</label>
              <div style="display: flex; gap: 6px;">
                <input type="number" id="uk_uCr" class="calc-input" value="8" min="0" step="0.1" oninput="window.clinicalHub.calcUrineKUag()" style="flex: 1;">
                <select id="uk_uCrUnit" class="calc-select" onchange="window.clinicalHub.calcUrineKUag()" style="width: 102px;">
                  <option value="mmol" selected>mmol/L</option>
                  <option value="umol">µmol/L</option>
                  <option value="mgdl">mg/dL</option>
                </select>
              </div>
            </div>
          </div>

          <div class="calc-seg-label" style="margin: 12px 0 6px; font-weight: 600;">2. Độ chênh Kali qua ống thận (TTKG — tùy chọn, cần thêm U_Osm &amp; P_Osm)</div>
          <div class="calc-form-grid">
            <div class="calc-field">
              <label for="uk_pK">Kali máu — P_K (mmol/L)</label>
              <input type="number" id="uk_pK" class="calc-input" value="2.8" min="1" max="10" step="0.1" oninput="window.clinicalHub.calcUrineKUag()">
            </div>
            <div class="calc-field">
              <label for="uk_pOsm">ALTT máu — P_Osm (mOsm/kg)</label>
              <input type="number" id="uk_pOsm" class="calc-input" value="285" min="180" max="450" step="1" placeholder="VD: 285" oninput="window.clinicalHub.calcUrineKUag()">
            </div>
            <div class="calc-field">
              <label for="uk_uOsm">ALTT nước tiểu — U_Osm (mOsm/kg)</label>
              <input type="number" id="uk_uOsm" class="calc-input" value="520" min="30" max="1400" step="1" placeholder="Phải > P_Osm" oninput="window.clinicalHub.calcUrineKUag()">
            </div>
            <div class="calc-field">
              <label for="uk_uNa">Natri niệu — U_Na (mmol/L · kiểm tra &gt; 25)</label>
              <input type="number" id="uk_uNa" class="calc-input" value="" min="0" max="500" step="1" placeholder="Tùy chọn (hợp lệ khi > 25)" oninput="window.clinicalHub.calcUrineKUag()">
            </div>
          </div>
        ` : `
          <div class="calc-seg-label" style="margin: 8px 0 6px; font-weight: 600;">Khoảng trống Anion nước tiểu: UAG = U_Na + U_K − U_Cl (đánh giá NAGMA)</div>
          <div class="calc-form-grid">
            <div class="calc-field">
              <label for="uagUNa">Natri nước tiểu — U_Na (mmol/L)</label>
              <input type="number" id="uagUNa" class="calc-input" value="45" min="0" max="500" step="1" oninput="window.clinicalHub.calcUrineKUag()">
            </div>
            <div class="calc-field">
              <label for="uagUK">Kali nước tiểu — U_K (mmol/L)</label>
              <input type="number" id="uagUK" class="calc-input" value="25" min="0" max="400" step="1" oninput="window.clinicalHub.calcUrineKUag()">
            </div>
            <div class="calc-field">
              <label for="uagUCl">Clo nước tiểu — U_Cl (mmol/L)</label>
              <input type="number" id="uagUCl" class="calc-input" value="90" min="0" max="500" step="1" oninput="window.clinicalHub.calcUrineKUag()">
            </div>
          </div>
        `}

        <div class="calc-result-box" id="urineKUagResultBox"></div>
        ${this.renderToolActions('urine_k_uag', 'resetUrineKUag', tab === 'k' ? 'Sao chép K⁺/Cr & TTKG' : 'Sao chép UAG')}
      </div>
    `;
  }

  setUrineKTab(tab) {
    this.state.urineKTab = tab === 'uag' ? 'uag' : 'k';
    this.renderActiveTool();
  }

  setUrineKContext(ctx) {
    this.state.urineKContext = ctx === 'hyper' ? 'hyper' : 'hypo';
    const grp = document.getElementById('ukContextGroup');
    grp?.querySelectorAll('.calc-pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.ukCtx === this.state.urineKContext);
    });
    this.calcUrineKUag();
  }

  calcUrineKUag() {
    const resBox = document.getElementById('urineKUagResultBox');
    if (!resBox) return;

    const tab = this.state.urineKTab || 'k';
    if (tab === 'uag') {
      const uNa = parseFloat(document.getElementById('uagUNa')?.value);
      const uK = parseFloat(document.getElementById('uagUK')?.value);
      const uCl = parseFloat(document.getElementById('uagUCl')?.value);
      if (isNaN(uNa) || isNaN(uK) || isNaN(uCl) || uNa < 0 || uK < 0 || uCl < 0) {
        resBox.innerHTML = `<div class="calc-advice-box">⚠️ Vui lòng nhập đủ U_Na, U_K và U_Cl (mmol/L).</div>`;
        this.lastResults.urine_k_uag = '';
        return;
      }

      const uag = Math.round((uNa + uK - uCl) * 10) / 10;
      const sign = uag > 0 ? '+' : '';
      let cls = 'res-good', stageTitle = '', advice = '';
      if (uag < 0) {
        cls = 'res-good';
        stageTitle = '🟢 UAG ÂM (< 0 mmol/L) — THẬN TĂNG BÀI TIẾT NH₄⁺ TỐT';
        advice = 'Trong bối cảnh toan chuyển hóa AG bình thường (NAGMA): gợi ý <strong>mất HCO₃⁻ ngoài thận</strong> (tiêu chảy nặng, rò mật/tụy/ruột, dẫn lưu niệu quản-ruột) hoặc nhiễm toan ống lượn gần (RTA type 2 ở giai đoạn đã đạt ngưỡng tái hấp thu).';
      } else if (uag === 0) {
        cls = 'res-mild';
        stageTitle = '🟡 UAG = 0 mmol/L (RANH GIỚI)';
        advice = 'Giá trị ranh giới, cần đối chiếu lâm sàng và cân nhắc tính thêm Khoảng trống thẩm thấu nước tiểu (Urine Osmolar Gap) để ước lượng NH₄⁺ chính xác hơn.';
      } else {
        cls = 'res-severe';
        stageTitle = '🚨 UAG DƯƠNG (> 0 mmol/L) — GIẢM BÀI TIẾT NH₄⁺ TẠI THẬN';
        advice = 'Trong bối cảnh NAGMA: gợi ý <strong>Toan hóa ống thận (RTA type 1 hoặc type 4)</strong> hoặc suy thận giảm sản xuất NH₄⁺.';
      }

      const extraWarn = uNa < 25
        ? `<div style="margin-top:4px;">⚠️ <strong>Cảnh báo:</strong> U_Na (${uNa} mmol/L) &lt; 25 mmol/L làm giảm lưu lượng Na⁺ tới ống góp, có thể gây <strong>UAG dương giả</strong>.</div>`
        : '';
      const caveat = `<div style="margin-top:4px;">• <strong>Lưu ý cạm bẫy:</strong> UAG kém chính xác nếu nước tiểu có nhiều anion không đo được (ketone niệu/DKA, D-lactate, lithium, kháng sinh nhóm penicillin/carbenicillin liều cao).</div>`;

      this.setResultSeverity(resBox, cls);
      const copyText = `Urine Anion Gap (UAG) = ${sign}${uag} mmol/L (U_Na ${uNa} + U_K ${uK} − U_Cl ${uCl}) — ${this.stripLeadingEmoji(stageTitle)}${uNa < 25 ? ' (lưu ý U_Na <25)' : ''}.`;
      this.lastResults.urine_k_uag = copyText;

      resBox.innerHTML = `
        <div class="calc-result-main ${cls}">
          <span class="calc-result-val">${sign}${uag}</span>
          <span class="calc-result-unit">mmol/L (UAG)</span>
        </div>
        <div class="calc-result-details">
          <span class="calc-badge-res">U_Na + U_K = ${Math.round((uNa + uK) * 10) / 10} mmol/L</span>
          <span class="calc-badge-res">U_Cl = ${uCl} mmol/L</span>
        </div>
        <div class="calc-stage-title ${cls}">${stageTitle}</div>
        <div class="calc-advice-box">
          <div>💡 <strong>Biện luận NAGMA:</strong> ${advice}</div>
          ${extraWarn}
          ${caveat}
        </div>
        ${this.renderCopyPreview(copyText)}
      `;
      return;
    }

    // Tab Kali niệu: Urine K+/Cr Ratio & TTKG
    const ctx = this.state.urineKContext || 'hypo';
    const uK = parseFloat(document.getElementById('uk_uK')?.value);
    const uCrRaw = parseFloat(document.getElementById('uk_uCr')?.value);
    const uCrUnit = document.getElementById('uk_uCrUnit')?.value || 'mmol';
    const pK = parseFloat(document.getElementById('uk_pK')?.value);
    const pOsm = parseFloat(document.getElementById('uk_pOsm')?.value);
    const uOsm = parseFloat(document.getElementById('uk_uOsm')?.value);
    const uNaVal = document.getElementById('uk_uNa')?.value?.trim();
    const uNa = uNaVal ? parseFloat(uNaVal) : null;

    const uCrMmol = (!isNaN(uCrRaw) && uCrRaw > 0)
      ? (uCrUnit === 'umol' ? uCrRaw / 1000 : (uCrUnit === 'mgdl' ? uCrRaw * 0.08842 : uCrRaw))
      : null;

    const hasUkcr = !isNaN(uK) && uK >= 0 && uCrMmol !== null;
    const hasTtkg = !isNaN(uK) && uK >= 0 && !isNaN(pK) && pK > 0 && !isNaN(uOsm) && uOsm > 0 && !isNaN(pOsm) && pOsm > 0;

    if (!hasUkcr && !hasTtkg) {
      resBox.innerHTML = `<div class="calc-advice-box">⚠️ Nhập (U_K + U_Cr) để tính tỷ lệ Urine K⁺/Cr, hoặc thêm (P_K + P_Osm + U_Osm) để tính TTKG.</div>`;
      this.lastResults.urine_k_uag = '';
      return;
    }

    const sevOrder = { 'res-good': 0, 'res-mild': 1, 'res-moderate': 2, 'res-severe': 3, 'res-critical': 4 };
    let worstSev = 'res-good';
    const pickWorst = (c) => {
      if ((sevOrder[c] ?? 0) > (sevOrder[worstSev] ?? 0)) worstSev = c;
    };

    const mainParts = [];
    const badges = [];
    const notes = [];
    const copyParts = [];

    if (hasUkcr) {
      const ukcrMmol = uK / uCrMmol;
      const ukcrMeqG = ukcrMmol * 8.842;
      let label = '', cls = 'res-good', detail = '';
      if (ctx === 'hypo') {
        if (ukcrMmol > 1.5) {
          label = 'Mất Kali qua thận (>1,5 mmol/mmol)';
          cls = 'res-severe';
          detail = 'Thận thải K⁺ không thích hợp dù đang hạ K⁺ máu → tìm nguyên nhân: lợi tiểu, cường Aldosterone, hạ Mg²⁺ máu, RTA, nôn ói kèm kiềm chuyển hóa, hội chứng Bartter/Gitelman.';
        } else {
          label = 'Mất Kali ngoài thận / chuyển dịch (≤1,5 mmol/mmol)';
          cls = 'res-good';
          detail = 'Thận bảo tồn K⁺ tốt → gợi ý mất K⁺ qua tiêu hóa (tiêu chảy, nhuận tràng) hoặc chuyển dịch nội bào (Insulin, cường giáp/liệt chu kỳ, chủ vận beta-2).';
        }
      } else {
        if (ukcrMmol < 2.0) {
          label = 'Bài tiết Kali nước tiểu thấp (<2,0 mmol/mmol)';
          cls = 'res-severe';
          detail = 'Dù đang tăng K⁺ máu nhưng thận bài tiết K⁺ kém → gợi ý giảm/kháng Aldosterone, thuốc (ACEi/ARB, spironolactone, trimethoprim, NSAID) hoặc suy thận.';
        } else {
          label = 'Thận đang tăng bài tiết K⁺ (≥2,0 mmol/mmol)';
          cls = 'res-mild';
          detail = 'Thận còn đáp ứng thải K⁺ → xem xét quá tải nguồn K⁺ nhập vào, tiêu cơ vân, ly giải u hoặc chuyển dịch K⁺ từ nội bào ra ngoài.';
        }
      }
      pickWorst(cls);
      mainParts.push(`K⁺/Cr ${ukcrMmol.toFixed(2)}`);
      badges.push(`<span class="calc-badge-res">Urine K⁺/Cr: ${ukcrMmol.toFixed(2)} mmol/mmol (${ukcrMeqG.toFixed(1)} mEq/g Cr)</span>`);
      notes.push(`<strong>Urine K⁺/Cr = ${ukcrMmol.toFixed(2)} mmol/mmol (${ukcrMeqG.toFixed(1)} mEq/g Cr)</strong> — <strong>${label}:</strong> ${detail}`);
      copyParts.push(`Urine K+/Cr = ${ukcrMmol.toFixed(2)} mmol/mmol (${ukcrMeqG.toFixed(1)} mEq/g Cr; ${label})`);
    }

    if (hasTtkg) {
      const ttkg = (uK / pK) / (uOsm / pOsm);
      const invalidOsm = uOsm <= pOsm;
      const lowOsmWarn = !invalidOsm && uOsm < 300;
      const lowUNaWarn = uNa !== null && !isNaN(uNa) && uNa <= 25;
      const isInvalid = invalidOsm || lowUNaWarn;

      let ttkgLabel = '', cls = 'res-moderate';
      if (ctx === 'hypo') {
        if (ttkg < 3) { ttkgLabel = 'Bảo tồn K⁺ tốt (<3: mất ngoài thận)'; cls = 'res-good'; }
        else if (ttkg <= 4) { ttkgLabel = 'Vùng ranh giới (3–4)'; cls = 'res-mild'; }
        else { ttkgLabel = 'Mất K⁺ qua thận (>4)'; cls = 'res-severe'; }
      } else {
        if (ttkg < 5) { ttkgLabel = 'Giảm tiết/kháng Aldosterone rõ (<5)'; cls = 'res-severe'; }
        else if (ttkg < 8) { ttkgLabel = 'Giảm đáp ứng Aldosterone vừa/ranh giới (5–7)'; cls = 'res-moderate'; }
        else { ttkgLabel = 'Đáp ứng Aldosterone bình thường (≥8)'; cls = 'res-mild'; }
      }

      if (isInvalid) {
        pickWorst('res-moderate');
      } else {
        pickWorst(cls);
      }

      const validityReasons = [];
      if (invalidOsm) validityReasons.push(`U_Osm (${uOsm}) ≤ P_Osm (${pOsm})`);
      if (lowOsmWarn) validityReasons.push(`U_Osm (${uOsm}) < 300 mOsm/kg`);
      if (lowUNaWarn) validityReasons.push(`U_Na (${uNa}) ≤ 25 mmol/L`);

      mainParts.push(`TTKG ${ttkg.toFixed(2)}${isInvalid ? ' ⚠️' : ''}`);
      badges.push(`<span class="calc-badge-res">TTKG: ${ttkg.toFixed(2)} (${isInvalid ? '⚠️ Không hợp lệ' : ttkgLabel})</span>`);

      if (isInvalid) {
        notes.push(`🚨 <strong>CẢNH BÁO TTKG = ${ttkg.toFixed(2)} KHÔNG HỢP LỆ / KHÔNG ĐÁNG TIN CẬY:</strong> Vi phạm điều kiện áp dụng (${validityReasons.join('; ')}). Cần đánh giá bằng <strong>Urine K⁺/Cr Ratio</strong>.`);
      } else {
        notes.push(`<strong>TTKG = ${ttkg.toFixed(2)}</strong> (${ctx === 'hypo' ? 'Hạ K⁺ máu' : 'Tăng K⁺ máu'} — <strong>${ttkgLabel}</strong>).${lowOsmWarn ? ` ⚠️ Lưu ý: U_Osm (${uOsm}) &lt; 300 mOsm/kg có thể giảm độ tin cậy.` : ''}`);
      }
      notes.push(`<em>Lưu ý cập nhật (Kamel &amp; Halperin):</em> Do Ure được tái hấp thu tại ống góp tủy, TTKG hiện chỉ nên dùng tham khảo phối hợp — <strong>ưu tiên đối chiếu với Urine K⁺/Cr Ratio</strong>.`);
      copyParts.push(`TTKG = ${ttkg.toFixed(2)}${isInvalid ? ` [KHÔNG HỢP LỆ: ${validityReasons.join(', ')}]` : ` (${ttkgLabel})`}`);
    }

    this.setResultSeverity(resBox, worstSev);
    const ctxTag = ctx === 'hypo' ? 'Hạ K+ máu' : 'Tăng K+ máu';
    const copyText = `Đánh giá Kali niệu (${ctxTag}): ${copyParts.join('; ')}.`;
    this.lastResults.urine_k_uag = copyText;

    resBox.innerHTML = `
      <div class="calc-result-main ${worstSev}">
        <span class="calc-result-val" style="font-size: 1.5rem;">${mainParts.join(' · ')}</span>
      </div>
      <div class="calc-result-details">${badges.join('')}</div>
      <div class="calc-advice-box">
        ${notes.map(n => `<div>• ${n}</div>`).join('')}
      </div>
      ${this.renderCopyPreview(copyText)}
    `;
  }

  resetUrineKUag() {
    const tab = this.state.urineKTab || 'k';
    if (tab === 'uag') {
      ['uagUNa', 'uagUK', 'uagUCl'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
    } else {
      ['uk_uK', 'uk_uCr', 'uk_pK', 'uk_pOsm', 'uk_uOsm', 'uk_uNa'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
    }
    this.calcUrineKUag();
  }

  // ============================================================================
  // SAO CHÉP KẾT QUẢ VÀO CLIPBOARD
  // ============================================================================
  copyResult(toolKey) {
    const textToCopy = (this.lastResults[toolKey] || '').trim();
    if (!textToCopy) {
      if (window.showToast) window.showToast('⚠️ Không có dữ liệu để sao chép');
      return;
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(textToCopy).then(() => {
        if (window.showToast) {
          window.showToast({
            title: '📋 ĐÃ SAO CHÉP KẾT QUẢ',
            message: 'Đã lưu vào bộ nhớ tạm. Bác sĩ có thể dán (Ctrl+V) vào Bệnh án hoặc Zalo.',
            type: 'success',
            icon: '✅'
          });
        }
      }).catch(() => this.fallbackCopyText(textToCopy));
    } else {
      this.fallbackCopyText(textToCopy);
    }
  }

  fallbackCopyText(text) {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.opacity = '0';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand('copy');
      if (window.showToast) window.showToast('📋 Đã sao chép kết quả vào bộ nhớ tạm');
    } catch (e) {
      console.warn('Không thể sao chép kết quả:', e);
    }
    document.body.removeChild(textArea);
  }
}

// Khởi tạo global instance
if (typeof window !== 'undefined') {
  window.clinicalHub = new ClinicalHub();
  document.addEventListener('DOMContentLoaded', () => {
    window.clinicalHub.init();
  });
}
