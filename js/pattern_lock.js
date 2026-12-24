// ==============================================================================
// 9-DOT PATTERN LOCK CONTROLLER (VẼ HÌNH MỞ KHÓA 9 NÚT CẢM ỨNG & CHẠM NỐI ĐIỂM)
// MedWard Pro - Hỗ trợ cả 2 chế độ: Vuốt vẽ liên tục (Swipe) & Chạm từng nút (Tap)
// ==============================================================================

class PatternLockController {
  constructor() {
    this.dots = [
      { id: 1, x: 50,  y: 50  },
      { id: 2, x: 150, y: 50  },
      { id: 3, x: 250, y: 50  },
      { id: 4, x: 50,  y: 150 },
      { id: 5, x: 150, y: 150 },
      { id: 6, x: 250, y: 150 },
      { id: 7, x: 50,  y: 250 },
      { id: 8, x: 150, y: 250 },
      { id: 9, x: 250, y: 250 }
    ];

    // Bảng trung gian khi kéo thẳng qua 1 nút (Ví dụ kéo 1 -> 3 sẽ tự động đi qua 2)
    this.intermediateMap = {
      '1-3': 2, '3-1': 2,
      '4-6': 5, '6-4': 5,
      '7-9': 8, '9-7': 8,
      '1-7': 4, '7-1': 4,
      '2-8': 5, '8-2': 5,
      '3-9': 6, '9-3': 6,
      '1-9': 5, '9-1': 5,
      '3-7': 5, '7-3': 5
    };

    // Mẫu mặc định hợp lệ: Chữ L (1-4-7-8-9), Chữ Z (1-2-3-5-7-8-9), Chữ L ngược (1-2-3-6-9), v.v.
    this.defaultPatterns = ['1-4-7-8-9', '1-2-3-6-9', '1-2-3-5-7-8-9', '1-2-3-6', '1-4-7-8', '1-5-9'];

    // Trạng thái cho màn hình mở khóa chính
    this.isDrawing = false;
    this.selectedDots = [];
    this.currentPointer = null;

    // Trạng thái cho modal thiết lập hình vẽ mới
    this.recordStep = 1; // 1: Vẽ lần 1, 2: Xác nhận lần 2
    this.firstPattern = null;
    this.isRecordDrawing = false;
    this.recordSelectedDots = [];
    this._gateResetTimer = null;
    this._recordTimer = null;
    this._isUnlocking = false;

    this.init();
  }

  init() {
    this.setupMainGateLock();
    this.setupRecordLock();
    this.updateProfileBadge();
  }

  // Khởi tạo bàn vẽ trên màn hình mở khóa Gate
  setupMainGateLock() {
    const svg = document.getElementById('patternLockSvg');
    if (!svg) return;
    this.buildSvgMarkup(svg);
    this.attachPointerEvents(svg, false);
    this.renderSvgState(svg, this.selectedDots);
  }

  // Khởi tạo bàn vẽ trên Modal đổi hình vẽ
  setupRecordLock() {
    const svg = document.getElementById('patternRecordSvg');
    if (!svg) return;
    this.buildSvgMarkup(svg);
    this.attachPointerEvents(svg, true);
    this.renderSvgState(svg, this.recordSelectedDots);
  }

  buildSvgMarkup(svg) {
    const filterId = `dotGlow_${svg.id || 'default'}`;
    svg.innerHTML = `
      <defs>
        <filter id="${filterId}" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feComposite in="SourceGraphic" in2="blur" operator="over" />
        </filter>
      </defs>
      <!-- Đường vẽ kết nối các điểm -->
      <path class="pattern-path" d="" fill="none" stroke-linecap="round" stroke-linejoin="round" />
      <!-- Đường kéo theo con trỏ chuột/ngón tay -->
      <line class="pattern-follower" x1="0" y1="0" x2="0" y2="0" stroke-linecap="round" />
      <!-- 9 điểm nút xúc giác có số thứ tự 1-9 -->
      <g class="pattern-dots-group">
        ${this.dots.map(d => `
          <g class="dot-node" data-id="${d.id}" transform="translate(${d.x}, ${d.y})">
            <!-- Vùng cảm ứng mở rộng cho ngón tay -->
            <circle class="dot-hit-zone" r="42" fill="transparent" />
            <!-- Vòng tròn ngoài của nút -->
            <circle class="dot-ring" r="22" />
            <!-- Điểm tâm trung tâm -->
            <circle class="dot-core" r="4" />
            <!-- Số thứ tự 1-9 rõ nét dễ nhận biết -->
            <text class="dot-num" text-anchor="middle" dominant-baseline="central" y="-0.5">${d.id}</text>
          </g>
        `).join('')}
      </g>
    `;
  }

  attachPointerEvents(svg, isRecord) {
    if (svg._patternEventsAttached) return;
    svg._patternEventsAttached = true;

    let pointerDownPt = null;
    let hasMovedSignificantly = false;

    const getPointInSvg = (e) => {
      const rect = svg.getBoundingClientRect();
      const width = rect.width || 300;
      const height = rect.height || 300;
      const scaleX = 300 / width;
      const scaleY = 300 / height;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY
      };
    };

    const getNearestDot = (pt, hitRadius = 40) => {
      for (const d of this.dots) {
        const dist = Math.hypot(d.x - pt.x, d.y - pt.y);
        if (dist <= hitRadius) return d;
      }
      return null;
    };

    const onPointerDown = (e) => {
      if (e.cancelable) e.preventDefault();
      try { svg.setPointerCapture(e.pointerId); } catch (err) {}

      // Hủy timer dọn cũ nếu người dùng bắt đầu vẽ ngay sau khi sai/chuyển bước
      if (isRecord && this._recordTimer) {
        clearTimeout(this._recordTimer);
        this._recordTimer = null;
        svg.classList.remove('pattern-success', 'pattern-error');
      }
      if (!isRecord && this._gateResetTimer) {
        clearTimeout(this._gateResetTimer);
        this._gateResetTimer = null;
        svg.classList.remove('pattern-success', 'pattern-error');
      }

      const pt = getPointInSvg(e);
      pointerDownPt = pt;
      hasMovedSignificantly = false;
      const dot = getNearestDot(pt);

      if (isRecord) {
        this.isRecordDrawing = true;
        if (dot) {
          if (!this.recordSelectedDots.includes(dot.id)) {
            this.handleDotSelection(dot, true);
          }
        }
        this.renderSvgState(svg, this.recordSelectedDots, pt);
      } else {
        this.isDrawing = true;
        if (dot) {
          if (!this.selectedDots.includes(dot.id)) {
            this.handleDotSelection(dot, false);
          }
        }
        this.renderSvgState(svg, this.selectedDots, pt);
      }

      if (dot && navigator.vibrate) {
        try { navigator.vibrate(12); } catch (err) {}
      }
    };

    const onPointerMove = (e) => {
      const isDrawing = isRecord ? this.isRecordDrawing : this.isDrawing;
      if (!isDrawing) return;
      if (e.cancelable) e.preventDefault();

      const pt = getPointInSvg(e);
      if (pointerDownPt && Math.hypot(pt.x - pointerDownPt.x, pt.y - pointerDownPt.y) > 12) {
        hasMovedSignificantly = true;
      }

      const dot = getNearestDot(pt);
      const currentList = isRecord ? this.recordSelectedDots : this.selectedDots;

      if (dot && !currentList.includes(dot.id)) {
        this.handleDotSelection(dot, isRecord);
        if (navigator.vibrate) {
          try { navigator.vibrate(14); } catch (err) {}
        }
      }

      this.renderSvgState(svg, isRecord ? this.recordSelectedDots : this.selectedDots, pt);
    };

    const onPointerUp = (e) => {
      const isDrawing = isRecord ? this.isRecordDrawing : this.isDrawing;
      if (!isDrawing) return;
      if (e.cancelable) e.preventDefault();

      try { svg.releasePointerCapture(e.pointerId); } catch (err) {}

      if (isRecord) {
        this.isRecordDrawing = false;
        this.renderSvgState(svg, this.recordSelectedDots, null);

        // Chỉ tự nộp khi vuốt liên tục; nếu chạm từng nút (Tap mode) thì chờ người dùng chạm đủ số nút mong muốn rồi bấm Xác nhận
        if (hasMovedSignificantly) {
          this.handleRecordPointerUp();
        } else {
          this.updateTapModeStatus(true);
        }
      } else {
        this.isDrawing = false;
        this.renderSvgState(svg, this.selectedDots, null);

        // Chỉ tự nộp khi vuốt liên tục; chế độ chạm từng nút (Tap mode) giữ nguyên để chạm đủ 4, 5, 7... nút rồi bấm MỞ KHÓA NGAY
        if (hasMovedSignificantly) {
          this.handleGatePointerUp();
        } else if (this.selectedDots.length > 0) {
          this.updateTapModeStatus(false);
        }
      }
    };

    svg.addEventListener('pointerdown', onPointerDown, { passive: false });
    svg.addEventListener('pointermove', onPointerMove, { passive: false });
    svg.addEventListener('pointerup', onPointerUp, { passive: false });
    svg.addEventListener('pointercancel', onPointerUp, { passive: false });
  }

  handleDotSelection(dot, isRecord) {
    const list = isRecord ? this.recordSelectedDots : this.selectedDots;
    if (list.length > 0) {
      const lastId = list[list.length - 1];
      const bridgeKey = `${lastId}-${dot.id}`;
      const intermediateId = this.intermediateMap[bridgeKey];
      if (intermediateId && !list.includes(intermediateId)) {
        list.push(intermediateId);
      }
    }
    list.push(dot.id);

    // Cập nhật nhãn trạng thái khi đang chọn
    if (!isRecord) {
      this.updateTapModeStatus(false);
    }
  }

  updateTapModeStatus(isRecord) {
    const list = isRecord ? this.recordSelectedDots : this.selectedDots;
    const statusEl = document.getElementById(isRecord ? 'patternRecordStatus' : 'gatePatternStatus');
    const confirmBtn = document.getElementById(isRecord ? 'btnPatternRecordConfirm' : 'btnPatternConfirm');

    if (statusEl && list.length > 0) {
      statusEl.className = 'gate-pattern-status';
      statusEl.innerHTML = `Đang nối: <strong style="color: #0284c7;">${list.join(' ➔ ')}</strong> (Chạm tiếp rồi bấm Xác nhận, hoặc vuốt liên tục)`;
    }

    if (confirmBtn) {
      confirmBtn.style.display = list.length >= 3 ? 'inline-flex' : 'none';
    }
  }

  confirmRecordPattern() {
    this.handleRecordPointerUp();
  }

  _getDoctorPatternKey(doc = null) {
    const target = doc || window.authController?.getActiveDoctor?.() || window.authController?.getSelectedDoctor?.() || CONFIG.DEFAULT_DEMO_DOCTOR;
    return `medward_pattern_${target?.id || target?.username || 'default'}`;
  }

  renderSvgState(svg, selectedDotIds, pointerPt = null) {
    const pathEl = svg.querySelector('.pattern-path');
    const followerEl = svg.querySelector('.pattern-follower');
    const dotNodes = svg.querySelectorAll('.dot-node');

    // Cập nhật trạng thái từng nút
    dotNodes.forEach(node => {
      const id = parseInt(node.getAttribute('data-id'), 10);
      const isSelected = selectedDotIds.includes(id);
      node.classList.toggle('active', isSelected);
    });

    // Vẽ đường path nối các nút đã chọn
    if (selectedDotIds.length > 0) {
      let d = '';
      selectedDotIds.forEach((id, idx) => {
        const dot = this.dots.find(item => item.id === id);
        if (!dot) return;
        if (idx === 0) {
          d += `M ${dot.x} ${dot.y}`;
        } else {
          d += ` L ${dot.x} ${dot.y}`;
        }
      });
      if (pathEl) pathEl.setAttribute('d', d);
    } else {
      if (pathEl) pathEl.setAttribute('d', '');
    }

    // Vẽ đường kéo động theo con trỏ
    if (pointerPt && selectedDotIds.length > 0 && followerEl) {
      const lastId = selectedDotIds[selectedDotIds.length - 1];
      const lastDot = this.dots.find(item => item.id === lastId);
      if (lastDot) {
        followerEl.setAttribute('x1', lastDot.x);
        followerEl.setAttribute('y1', lastDot.y);
        followerEl.setAttribute('x2', pointerPt.x);
        followerEl.setAttribute('y2', pointerPt.y);
        followerEl.style.display = 'block';
      }
    } else if (followerEl) {
      followerEl.style.display = 'none';
    }
  }

  // Tự động vẽ và mở khóa mẫu mặc định (Chữ L: 1-4-7-8-9) với hiệu ứng thị giác mượt mà
  drawAndUnlockDefaultPattern() {
    this.reset();
    const defaultSeq = [1, 4, 7, 8, 9];
    const svg = document.getElementById('patternLockSvg');
    const statusEl = document.getElementById('gatePatternStatus');

    let step = 0;
    const interval = setInterval(() => {
      step++;
      this.selectedDots = defaultSeq.slice(0, step);
      if (svg) {
        this.renderSvgState(svg, this.selectedDots, null);
      }
      if (statusEl) {
        statusEl.className = 'gate-pattern-status';
        statusEl.innerHTML = `⚡ Đang tự động vẽ: <strong>${this.selectedDots.join(' ➔ ')}</strong>`;
      }
      if (step >= defaultSeq.length) {
        clearInterval(interval);
        setTimeout(() => {
          this.handleGatePointerUp();
        }, 140);
      }
    }, 70);
  }

  // Nút bấm "Xác nhận mở khoá" khi người dùng chạm từng nút
  confirmCurrentPattern() {
    this.handleGatePointerUp();
  }

  // Xử lý kiểm tra mở khóa trên màn hình đăng nhập chính
  async handleGatePointerUp() {
    if (this._isUnlocking) return;
    const statusEl = document.getElementById('gatePatternStatus');
    const svg = document.getElementById('patternLockSvg');
    const wrap = document.getElementById('patternLockWrap');
    const confirmBtn = document.getElementById('btnPatternConfirm');

    if (this.selectedDots.length === 0) return;

    if (this.selectedDots.length < 3) {
      if (statusEl) {
        statusEl.className = 'gate-pattern-status error';
        statusEl.innerText = '⚠️ Vui lòng nối ít nhất 3 điểm!';
      }
      this.triggerErrorFeedback(svg, wrap);
      if (this._gateResetTimer) clearTimeout(this._gateResetTimer);
      this._gateResetTimer = setTimeout(() => this.reset(), 500);
      return;
    }

    const patternCode = this.selectedDots.join('-');
    const selectedDoc = window.authController?.getSelectedDoctor?.() || window.authController?.getActiveDoctor?.() || CONFIG.DEFAULT_DEMO_DOCTOR;
    const docSavedPattern = selectedDoc.pattern ||
                            localStorage.getItem(`medward_pattern_${selectedDoc.id}`) ||
                            (selectedDoc.username ? localStorage.getItem(`medward_pattern_${selectedDoc.username}`) : null);

    // Bảo mật: Tài khoản bác sĩ phải tự cài hình vẽ riêng trên thiết bị này sau khi đăng nhập PIN,
    // không cho phép mẫu mặc định chung mở khóa mọi tài khoản bác sĩ khác!
    if (!docSavedPattern) {
      if (statusEl) {
        statusEl.className = 'gate-pattern-status error';
        statusEl.innerText = `🔒 Tài khoản "${selectedDoc.full_name}" chưa cài hình vẽ riêng trên máy này. Vui lòng mở khóa bằng mã PIN rồi cài hình vẽ trong Hồ sơ!`;
      }
      this.triggerErrorFeedback(svg, wrap);
      if (this._gateResetTimer) clearTimeout(this._gateResetTimer);
      this._gateResetTimer = setTimeout(() => this.reset(), 1800);
      return;
    }

    const isValid = (patternCode === docSavedPattern);

    if (isValid) {
      // Nếu bật Cloud nhưng chưa có phiên Supabase Auth cho đúng tài khoản này (VD: vừa đăng xuất hoặc đổi sang BS khác)
      // và không có PIN cục bộ -> yêu cầu mở khóa bằng PIN 1 lần để thiết lập phiên đồng bộ Cloud (tránh rơi vào RLS 42501)
      if (window.supabaseService?.isCloudEnabled && window.supabaseService?.client && !selectedDoc.pin) {
        let hasMatchingCloudSession = false;
        try {
          const { data: { session } } = await window.supabaseService.client.auth.getSession();
          if (session && !session.user?.is_anonymous) {
            const sessEmail = String(session.user?.email || '').toLowerCase().trim();
            const rawEmail = String(selectedDoc.email || '').toLowerCase().trim();
            const expectedEmail = (rawEmail && rawEmail.includes('@') && !rawEmail.endsWith('@medward.local'))
              ? rawEmail
              : (selectedDoc.username ? window.supabaseService.usernameToEmail(selectedDoc.username).toLowerCase() : '');
            hasMatchingCloudSession = !expectedEmail || !sessEmail || sessEmail === expectedEmail;
          }
        } catch (e) {}

        if (!hasMatchingCloudSession) {
          if (statusEl) {
            statusEl.className = 'gate-pattern-status error';
            statusEl.innerText = `🔑 Hình vẽ đúng! Hãy nhập mã PIN 1 lần cho "${selectedDoc.full_name}" để khôi phục đồng bộ Cloud (các lần khóa màn hình sau dùng hình vẽ bình thường).`;
          }
          if (this._gateResetTimer) clearTimeout(this._gateResetTimer);
          this._gateResetTimer = setTimeout(() => {
            this.reset();
            window.authController?.switchGateMode?.('pin');
          }, 1800);
          return;
        }
      }

      this._isUnlocking = true;
      // Mở khóa thành công cho đúng tài khoản đang chọn!
      if (statusEl) {
        statusEl.className = 'gate-pattern-status success';
        statusEl.innerText = `✓ Hình vẽ chính xác! Đang mở không gian của ${selectedDoc.full_name}...`;
      }
      if (svg) svg.classList.add('pattern-success');
      if (confirmBtn) confirmBtn.style.display = 'none';
      if (navigator.vibrate) {
        try { navigator.vibrate([30, 40, 30]); } catch (e) {}
      }

      if (this._gateResetTimer) clearTimeout(this._gateResetTimer);
      this._gateResetTimer = setTimeout(() => {
        this._isUnlocking = false;
        window.authController?.unlockSession?.(selectedDoc);
        this.reset();
      }, 350);
    } else {
      // Hình vẽ sai
      if (statusEl) {
        statusEl.className = 'gate-pattern-status error';
        statusEl.innerText = `❌ Hình vẽ mở khoá chưa đúng cho tài khoản "${selectedDoc.full_name}"!`;
      }
      this.triggerErrorFeedback(svg, wrap);
      if (this._gateResetTimer) clearTimeout(this._gateResetTimer);
      this._gateResetTimer = setTimeout(() => {
        this.reset();
        if (statusEl) {
          statusEl.className = 'gate-pattern-status';
          statusEl.innerText = 'Vẽ vuốt hoặc chạm lần lượt các nút để mở khoá';
        }
      }, 700);
    }
  }

  triggerErrorFeedback(svg, wrap) {
    if (svg) svg.classList.add('pattern-error');
    if (wrap) {
      wrap.classList.remove('shake-anim');
      void wrap.offsetWidth; // Force reflow
      wrap.classList.add('shake-anim');
    }
    if (navigator.vibrate) {
      try { navigator.vibrate([60, 40, 60]); } catch (e) {}
    }
  }

  // Đặt lại bàn vẽ về ban đầu
  reset() {
    if (this._gateResetTimer) {
      clearTimeout(this._gateResetTimer);
      this._gateResetTimer = null;
    }
    this.selectedDots = [];
    this.isDrawing = false;
    const svg = document.getElementById('patternLockSvg');
    if (svg) {
      svg.classList.remove('pattern-success', 'pattern-error');
      this.renderSvgState(svg, []);
    }
    const statusEl = document.getElementById('gatePatternStatus');
    if (statusEl) {
      statusEl.className = 'gate-pattern-status';
      statusEl.innerText = 'Vẽ vuốt hoặc chạm lần lượt các nút để mở khoá';
    }
    const confirmBtn = document.getElementById('btnPatternConfirm');
    if (confirmBtn) {
      confirmBtn.style.display = 'none';
    }
  }

  // ==============================================================================
  // MODAL ĐỔI / THIẾT LẬP HÌNH VẼ MỚI (PATTERN RECORDER TRONG CÀI ĐẶT)
  // ==============================================================================
  openPatternChangeModal() {
    const modal = document.getElementById('patternChangeModal');
    if (!modal) return;
    this.recordStep = 1;
    this.firstPattern = null;
    this.recordSelectedDots = [];

    const statusEl = document.getElementById('patternRecordStatus');
    if (statusEl) {
      statusEl.className = 'gate-pattern-status';
      statusEl.innerText = 'Bước 1: Vẽ hình khoá mới (Nối từ 3 điểm trở lên)';
    }

    const svg = document.getElementById('patternRecordSvg');
    if (svg) {
      this.buildSvgMarkup(svg);
      this.attachPointerEvents(svg, true);
      this.renderSvgState(svg, []);
      svg.classList.remove('pattern-success', 'pattern-error');
    }

    modal.classList.add('active');
  }

  closePatternChangeModal() {
    if (this._recordTimer) {
      clearTimeout(this._recordTimer);
      this._recordTimer = null;
    }
    const modal = document.getElementById('patternChangeModal');
    if (modal) modal.classList.remove('active');
    this.recordStep = 1;
    this.firstPattern = null;
    this.recordSelectedDots = [];
    const recConfirmBtn = document.getElementById('btnPatternRecordConfirm');
    if (recConfirmBtn) recConfirmBtn.style.display = 'none';
  }

  handleRecordPointerUp() {
    const svg = document.getElementById('patternRecordSvg');
    const wrap = document.getElementById('patternRecordWrap');
    const statusEl = document.getElementById('patternRecordStatus');
    const recConfirmBtn = document.getElementById('btnPatternRecordConfirm');

    if (this.recordSelectedDots.length === 0) return;

    if (this.recordSelectedDots.length < 3) {
      if (statusEl) {
        statusEl.className = 'gate-pattern-status error';
        statusEl.innerText = '⚠️ Hình vẽ quá ngắn! Vui lòng nối từ 3 điểm trở lên.';
      }
      this.triggerErrorFeedback(svg, wrap);
      if (this._recordTimer) clearTimeout(this._recordTimer);
      this._recordTimer = setTimeout(() => {
        this.recordSelectedDots = [];
        if (svg) {
          this.renderSvgState(svg, []);
          svg.classList.remove('pattern-error');
        }
        if (recConfirmBtn) recConfirmBtn.style.display = 'none';
      }, 500);
      return;
    }

    const currentPattern = this.recordSelectedDots.join('-');

    if (this.recordStep === 1) {
      // Đã vẽ xong bước 1
      this.firstPattern = currentPattern;
      this.recordStep = 2;
      if (svg) svg.classList.add('pattern-success');
      if (recConfirmBtn) recConfirmBtn.style.display = 'none';
      if (statusEl) {
        statusEl.className = 'gate-pattern-status success';
        statusEl.innerText = '✓ Đã ghi nhận! Bước 2: Hãy vẽ lại lần nữa để xác nhận.';
      }

      if (this._recordTimer) clearTimeout(this._recordTimer);
      this._recordTimer = setTimeout(() => {
        this.recordSelectedDots = [];
        if (svg) {
          svg.classList.remove('pattern-success');
          this.renderSvgState(svg, []);
        }
        if (statusEl) {
          statusEl.className = 'gate-pattern-status';
          statusEl.innerText = 'Bước 2: Vẽ lại hình vừa rồi để xác nhận';
        }
      }, 600);

    } else if (this.recordStep === 2) {
      // Xác nhận bước 2
      if (currentPattern === this.firstPattern) {
        // Khớp! Lưu hình vẽ riêng cho đúng bác sĩ đang đăng nhập
        const activeDoc = window.authController?.getActiveDoctor?.();
        const docKey = this._getDoctorPatternKey(activeDoc);
        localStorage.setItem(docKey, currentPattern);
        if (activeDoc && activeDoc.pattern) {
          delete activeDoc.pattern;
          window.authController?.saveActiveDoctor?.();
        }
        if (svg) svg.classList.add('pattern-success');
        if (recConfirmBtn) recConfirmBtn.style.display = 'none';
        if (statusEl) {
          statusEl.className = 'gate-pattern-status success';
          statusEl.innerText = '🎉 Cài đặt hình vẽ mở khoá 9 nút thành công!';
        }

        this.updateProfileBadge();

        if (window.showToast) {
          window.showToast('✓ Đã cập nhật hình vẽ mở khoá 9 nút riêng cho tài khoản của bạn!');
        }

        if (this._recordTimer) clearTimeout(this._recordTimer);
        this._recordTimer = setTimeout(() => {
          this.closePatternChangeModal();
        }, 800);

      } else {
        // Không khớp
        if (statusEl) {
          statusEl.className = 'gate-pattern-status error';
          statusEl.innerText = '❌ Hình xác nhận không khớp! Vui lòng vẽ lại từ Bước 1.';
        }
        this.triggerErrorFeedback(svg, wrap);
        if (recConfirmBtn) recConfirmBtn.style.display = 'none';

        if (this._recordTimer) clearTimeout(this._recordTimer);
        this._recordTimer = setTimeout(() => {
          this.recordStep = 1;
          this.firstPattern = null;
          this.recordSelectedDots = [];
          if (svg) {
            svg.classList.remove('pattern-error');
            this.renderSvgState(svg, []);
          }
          if (statusEl) {
            statusEl.className = 'gate-pattern-status';
            statusEl.innerText = 'Bước 1: Vẽ hình khoá mới (Nối từ 3 điểm trở lên)';
          }
        }, 900);
      }
    }
  }

  resetToDefaultPattern() {
    const activeDoc = window.authController?.getActiveDoctor?.();
    if (activeDoc) {
      localStorage.removeItem(`medward_pattern_${activeDoc.id}`);
      if (activeDoc.username) localStorage.removeItem(`medward_pattern_${activeDoc.username}`);
      if (activeDoc.pattern) {
        delete activeDoc.pattern;
        window.authController?.saveActiveDoctor?.();
      }
    }
    localStorage.removeItem('medward_pattern_lock');
    this.updateProfileBadge();
    if (window.showToast) {
      window.showToast('✓ Đã xóa hình vẽ mở khoá cho tài khoản hiện tại (dùng mã PIN để đăng nhập)');
    }
    this.reset();
  }

  updateProfileBadge() {
    const badge = document.getElementById('currentPatternBadge');
    if (!badge) return;
    const activeDoc = window.authController?.getActiveDoctor?.();
    const custom = (activeDoc && (activeDoc.pattern || localStorage.getItem(`medward_pattern_${activeDoc.id}`) || (activeDoc.username && localStorage.getItem(`medward_pattern_${activeDoc.username}`)))) || null;
    if (custom) {
      badge.innerText = 'Hình vẽ riêng (Đã cài)';
      badge.style.background = '#dcfce7';
      badge.style.color = '#15803d';
    } else {
      badge.innerText = 'Chưa cài hình vẽ';
      badge.style.background = '#e0f2fe';
      badge.style.color = '#0369a1';
    }
  }
}

// Khởi tạo global instance
window.patternLock = new PatternLockController();
