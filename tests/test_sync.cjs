const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');

console.log('=== KIỂM THỬ ĐỒNG BỘ ĐA THIẾT BỊ & CÁCH LY WORKSPACE (MEDWARD PRO) ===\n');

function createMockStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
    key: (i) => Array.from(store.keys())[i] || null,
    get length() { return store.size; }
  };
}

function createFakeSupabaseClient(dbRows, options = {}) {
  const removedChannels = [];
  const channelCallbacks = [];
  let failDengueColOnce = !!options.failDengueCol;
  let simulateOffline = !!options.simulateOffline;

  const client = {
    _removedChannels: removedChannels,
    _channelCallbacks: channelCallbacks,
    setOffline(v) { simulateOffline = v; },
    auth: {
      getSession: async () => ({ data: { session: { user: { id: '11111111-1111-4111-8111-111111111111' } } } }),
      getUser: async () => ({ data: { user: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: async () => ({ data: { session: null }, error: null }),
      signOut: async () => ({ error: null })
    },
    channel(name) {
      const ch = {
        _name: name,
        _statusCb: null,
        on() { return ch; },
        subscribe(cb) {
          ch._statusCb = cb;
          channelCallbacks.push(cb);
          return ch;
        },
        unsubscribe() {}
      };
      return ch;
    },
    removeChannel(ch) {
      removedChannels.push(ch);
      if (ch._statusCb) ch._statusCb('CLOSED');
    },
    from(table) {
      let filters = [];
      let op = 'select';
      let opPayload = null;
      let opOptions = null;
      let selectCols = '*';
      let orderCols = [];
      let limitVal = null;
      let singleMode = false;
      let maybeSingleMode = false;

      const exec = async () => {
        if (simulateOffline) {
          throw new Error('Network offline');
        }
        if (table === 'profiles') {
          if (op === 'select' && String(selectCols).trim() === '*') {
            return { data: null, error: { code: '42501', message: 'permission denied for table profiles' } };
          }
          return { data: singleMode || maybeSingleMode ? null : [], error: null };
        }
        if (table !== 'patients') {
          return { data: singleMode || maybeSingleMode ? null : [], error: null };
        }

        const evalOrClause = (row, expr) => {
          const parts = String(expr || '').split(',').map(s => s.trim()).filter(Boolean);
          return parts.some(part => {
            const m = part.match(/^([a-zA-Z0-9_]+)\.(eq|is)\.(.+)$/);
            if (!m) return false;
            const [, col, kind, rawVal] = m;
            if (kind === 'is' && rawVal === 'null') return row[col] === null || row[col] === undefined;
            if (kind === 'eq') {
              if (rawVal === 'true') return row[col] === true;
              if (rawVal === 'false') return row[col] === false;
              return String(row[col]) === rawVal;
            }
            return false;
          });
        };

        const matchesFilters = (row) => filters.every(f => {
          if (f.type === 'eq') return row[f.col] === f.val;
          if (f.type === 'lt') return String(row[f.col]) < String(f.val);
          if (f.type === 'in') return f.vals.includes(row[f.col]);
          if (f.type === 'or') return evalOrClause(row, f.expr);
          return true;
        });

        if (op === 'select') {
          let rows = dbRows.filter(matchesFilters).map(r => ({ ...r }));
          if (orderCols.length > 0) {
            rows.sort((a, b) => {
              for (const o of orderCols) {
                const av = a[o.col] ?? '';
                const bv = b[o.col] ?? '';
                if (av < bv) return o.asc ? -1 : 1;
                if (av > bv) return o.asc ? 1 : -1;
              }
              return 0;
            });
          }
          if (limitVal !== null) rows = rows.slice(0, limitVal);
          return { data: (singleMode || maybeSingleMode) ? (rows[0] || null) : rows, error: null };
        }

        if (op === 'upsert') {
          const items = Array.isArray(opPayload) ? opPayload : [opPayload];
          // Mô phỏng PostgREST PGRST102: tất cả object trong mảng bulk upsert phải có cùng tập key
          if (Array.isArray(opPayload) && items.length > 1) {
            const firstKeys = Object.keys(items[0]).sort().join(',');
            for (let k = 1; k < items.length; k++) {
              const curKeys = Object.keys(items[k]).sort().join(',');
              if (curKeys !== firstKeys) {
                return {
                  data: null,
                  error: { code: 'PGRST102', message: 'All object keys must match' }
                };
              }
            }
          }
          if (failDengueColOnce && items.some(it => it && 'dengue_trends' in it)) {
            return {
              data: null,
              error: { code: 'PGRST204', message: "Could not find the 'dengue_trends' column of 'patients' in the schema cache" }
            };
          }
          const conflictMode = opOptions?.onConflict || 'id';
          const ignoreDuplicates = !!opOptions?.ignoreDuplicates;
          const out = [];
          for (const item of items) {
            if (options.enforceUniqueUidDate && item.patient_uid && item.report_date && conflictMode === 'id') {
              const uidDup = dbRows.find(r =>
                r.patient_uid === item.patient_uid &&
                r.report_date === item.report_date &&
                r.id !== item.id
              );
              if (uidDup) {
                return {
                  data: null,
                  error: { code: '23505', message: 'duplicate key value violates unique constraint "idx_patients_uid_report_date"' }
                };
              }
            }
            const idx = (conflictMode === 'patient_uid,report_date')
              ? dbRows.findIndex(r => r.patient_uid === item.patient_uid && r.report_date === item.report_date)
              : dbRows.findIndex(r => r.id === item.id);
            if (idx >= 0) {
              if (ignoreDuplicates) continue;
              const updated = {
                ...dbRows[idx],
                ...item,
                version: (dbRows[idx].version || 1) + 1
              };
              dbRows[idx] = updated;
              out.push({ ...updated });
            } else {
              const inserted = { ...item, version: item.version || 1 };
              dbRows.push(inserted);
              out.push({ ...inserted });
            }
          }
          return { data: (singleMode || maybeSingleMode) ? (out[0] || null) : out, error: null };
        }

        if (op === 'update') {
          const updatedRows = [];
          for (let i = 0; i < dbRows.length; i++) {
            if (matchesFilters(dbRows[i])) {
              dbRows[i] = { ...dbRows[i], ...opPayload, version: (dbRows[i].version || 1) + 1 };
              updatedRows.push({ ...dbRows[i] });
            }
          }
          return { data: updatedRows, error: null };
        }

        if (op === 'delete') {
          const before = dbRows.length;
          for (let i = dbRows.length - 1; i >= 0; i--) {
            if (matchesFilters(dbRows[i])) dbRows.splice(i, 1);
          }
          return { data: null, error: null, count: before - dbRows.length };
        }

        return { data: [], error: null };
      };

      const builder = {
        select(cols = '*') { selectCols = cols; return builder; },
        upsert(payload, opts = {}) { op = 'upsert'; opPayload = payload; opOptions = opts; return builder; },
        update(payload) { op = 'update'; opPayload = payload; return builder; },
        delete() { op = 'delete'; return builder; },
        eq(col, val) { filters.push({ type: 'eq', col, val }); return builder; },
        lt(col, val) { filters.push({ type: 'lt', col, val }); return builder; },
        in(col, vals) { filters.push({ type: 'in', col, vals }); return builder; },
        or(expr) { filters.push({ type: 'or', expr }); return builder; },
        order(col, { ascending = true } = {}) { orderCols.push({ col, asc: ascending }); return builder; },
        limit(n) { limitVal = n; return builder; },
        single() { singleMode = true; return exec(); },
        maybeSingle() { maybeSingleMode = true; return exec(); },
        then(resolve, reject) { return exec().then(resolve, reject); }
      };
      return builder;
    }
  };
  return client;
}

function createAppEnv(dbRows, doctor, clientOpts = {}) {
  const localStorage = createMockStorage();
  const fakeSupabaseClient = createFakeSupabaseClient(dbRows, clientOpts);

  localStorage.setItem('medward_supabase_config_v2', JSON.stringify({
    url: 'https://test.supabase.co',
    key: 'test-key'
  }));
  localStorage.setItem('medward_active_workspace_v2', JSON.stringify(doctor));

  const docObj = {
    activeElement: null,
    body: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
    documentElement: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {}
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    Date,
    Math,
    JSON,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Blob: class MockBlob { constructor(parts) { this.size = String(parts.join('')).length; } },
    crypto: { randomUUID: () => crypto.randomUUID() },
    localStorage,
    sessionStorage: createMockStorage(),
    navigator: { onLine: true },
    document: docObj,
    addEventListener: () => {},
    removeEventListener: () => {},
    window: null
  };
  sandbox.window = sandbox;
  sandbox.supabase = { createClient: () => fakeSupabaseClient };
  sandbox.authController = {
    isLoggedIn: true,
    getActiveDoctor: () => doctor,
    isDongAdmin: (d) => (d?.id === 'doc_dongnh' || d?.username === 'dongnh'),
    getKnownDoctors: () => [
      { id: 'doc_dongnh', username: 'dongnh', full_name: 'BS. Nguyễn Hữu Đông', role: 'admin' },
      { id: 'doc_b', username: 'bsb', full_name: 'BS. Trần Văn B', role: 'doctor' }
    ],
    updateHeaderPill: () => {},
    updateUserUI: () => {}
  };

  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync('js/config.js', 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync('js/supabase_service.js', 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync('js/patient_service.js', 'utf8'), sandbox);

  // Override init side effects that run async timers
  sandbox.supabaseService.client = fakeSupabaseClient;
  sandbox.supabaseService.isCloudEnabled = true;

  return { sandbox, fakeSupabaseClient, localStorage };
}

async function createSettledAppEnv(dbRows, doctor, clientOpts = {}) {
  const env = createAppEnv(dbRows, doctor, clientOpts);
  await new Promise(r => setTimeout(r, 30));
  return env;
}

(async () => {
  const todayIso = (() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  })();
  const yesterdayIso = (() => {
    const n = new Date();
    n.setDate(n.getDate() - 1);
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  })();

  const docA = { id: 'doc_dongnh', username: 'dongnh', full_name: 'BS. Nguyễn Hữu Đông', role: 'admin' };
  const docB = { id: 'doc_b', username: 'bsb', full_name: 'BS. Trần Văn B', role: 'doctor' };

  const idA1 = '11111111-1111-4111-8111-000000000001';
  const idA2 = '11111111-1111-4111-8111-000000000002';
  const idB1 = '22222222-2222-4222-8222-000000000001';
  const idB2 = '22222222-2222-4222-8222-000000000002';

  // TEST 1: Chống Zombie Record khi Device A xóa và Device B thức dậy (syncWithCloudOnResume)
  {
    const db = [
      { id: idA1, report_date: todayIso, ten: 'BN A1', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, updated_at: new Date().toISOString() },
      { id: idA2, report_date: todayIso, ten: 'BN A2', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, updated_at: new Date().toISOString() }
    ];
    const devA = await createSettledAppEnv(db, docA);
    const devB = await createSettledAppEnv(db, docA);

    await devA.sandbox.patientController.reloadFromSource(false);
    await devB.sandbox.patientController.reloadFromSource(false);
    assert.strictEqual(devB.sandbox.patientController.patientList.length, 2);

    // Device A xóa BN A2 (soft delete trên Cloud)
    devA.sandbox.patientController.patientList = devA.sandbox.patientController.patientList.filter(p => p.id !== idA2);
    await devA.sandbox.supabaseService.deletePatient(idA2);
    assert.strictEqual(db.find(r => r.id === idA2).is_deleted, true);

    // Device B thức dậy -> KHÔNG được hồi sinh BN A2
    await devB.sandbox.patientController.syncWithCloudOnResume(false);
    assert.strictEqual(devB.sandbox.patientController.patientList.length, 1);
    assert.strictEqual(devB.sandbox.patientController.patientList[0].id, idA1);
    assert.strictEqual(db.find(r => r.id === idA2).is_deleted, true);

    // Trường hợp bản ghi bị hard delete thẳng trong DB: Device B vẫn KHÔNG được đẩy lại nếu không nằm trong pendingSyncIds
    db.splice(db.findIndex(r => r.id === idA1), 1);
    await devB.sandbox.patientController.syncWithCloudOnResume(false);
    assert.strictEqual(devB.sandbox.patientController.patientList.length, 0);
    assert.strictEqual(db.filter(r => r.id === idA1).length, 0);
    console.log('✓ Test 1: Chống hồi sinh Zombie Record (soft & hard delete): PASS');
  }

  // TEST 2: Bảo toàn chỉnh sửa offline khi có mạng lại (pendingSyncIds)
  {
    const db = [
      { id: idA1, report_date: todayIso, ten: 'BN A1', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, updated_at: '2026-11-11T08:00:00.000Z' }
    ];
    const devB = createAppEnv(db, docA);
    await devB.sandbox.patientController.reloadFromSource(false);

    // Mất mạng và thêm bệnh nhân mới offline
    devB.fakeSupabaseClient.setOffline(true);
    const offlineNewId = '33333333-3333-4333-8333-000000000001';
    const offlinePatient = {
      id: offlineNewId,
      report_date: todayIso,
      ten: 'BN OFFLINE MOI',
      doctor_id: 'doc_dongnh',
      doctor_name: docA.full_name,
      updated_at: new Date().toISOString()
    };
    devB.sandbox.patientController.patientList.push(offlinePatient);
    const saveRes = await devB.sandbox.supabaseService.savePatient(offlinePatient, todayIso);
    assert.strictEqual(saveRes.offlineSaved, true);
    assert(saveRes.error instanceof Error);
    assert(devB.sandbox.supabaseService.getPendingSyncIds().has(offlineNewId));

    // Mạng phục hồi -> syncWithCloudOnResume đẩy BN offline lên Cloud
    devB.fakeSupabaseClient.setOffline(false);
    await devB.sandbox.patientController.syncWithCloudOnResume(false);
    // Cho savePatient async hoàn tất
    await new Promise(r => setTimeout(r, 50));
    assert(db.some(r => r.id === offlineNewId && r.ten === 'BN OFFLINE MOI'));
    assert.strictEqual(devB.sandbox.supabaseService.getPendingSyncIds().has(offlineNewId), false);
    console.log('✓ Test 2: Bảo toàn & đẩy lại bệnh nhân tạo offline khi có mạng lại: PASS');
  }

  // TEST 3: Cách ly Workspace giữa các Bác sĩ (Realtime, Resume, FullReplace Excel, ClearAll)
  {
    const db = [
      { id: idA1, report_date: todayIso, ten: 'BN CUA BS DONG', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, updated_at: new Date().toISOString() },
      { id: idB1, report_date: todayIso, ten: 'BN CUA BS B', doctor_id: 'doc_b', doctor_name: docB.full_name, is_deleted: false, version: 1, updated_at: new Date().toISOString() }
    ];
    const envA = await createSettledAppEnv(db, docA);
    const envB = await createSettledAppEnv(db, docB);

    await envA.sandbox.patientController.reloadFromSource(false);
    await envB.sandbox.patientController.reloadFromSource(false);
    assert.strictEqual(envA.sandbox.patientController.patientList.length, 1);
    assert.strictEqual(envA.sandbox.patientController.patientList[0].id, idA1);
    assert.strictEqual(envB.sandbox.patientController.patientList.length, 1);
    assert.strictEqual(envB.sandbox.patientController.patientList[0].id, idB1);

    // Realtime INSERT từ BS B KHÔNG được nhảy vào workspace BS A
    envA.sandbox.patientController.applyRealtimePayload({
      eventType: 'INSERT',
      new: { id: idB2, report_date: todayIso, ten: 'BN MOI BS B', doctor_id: 'doc_b', doctor_name: docB.full_name, is_deleted: false }
    });
    assert.strictEqual(envA.sandbox.patientController.patientList.length, 1);

    // Resume sync trên máy BS A KHÔNG được kéo BN của BS B
    await envA.sandbox.patientController.syncWithCloudOnResume(false);
    assert.strictEqual(envA.sandbox.patientController.patientList.length, 1);
    assert.strictEqual(envA.sandbox.patientController.patientList[0].id, idA1);

    // BS B nạp đè Excel (isFullReplace: true) chỉ thay thế BN của BS B, KHÔNG đụng vào BN của BS Đông
    await envB.sandbox.supabaseService.syncBatchPatients(
      [{ id: idB2, report_date: todayIso, ten: 'BN THAY THE BS B', doctor_id: 'doc_b', doctor_name: docB.full_name }],
      todayIso,
      { isFullReplace: true, doctor: docB, isAll: false }
    );
    assert.strictEqual(db.find(r => r.id === idA1).is_deleted, false, 'Không được xóa BN của BS khác khi FullReplace');
    assert.strictEqual(db.find(r => r.id === idB1).is_deleted, true, 'Phải soft-delete BN cũ của chính BS B');
    assert.strictEqual(db.find(r => r.id === idB2).is_deleted, false);

    // BS B xóa trắng danh sách (clearAllPatients) KHÔNG được xóa BN của BS Đông
    await envB.sandbox.supabaseService.clearAllPatients(todayIso, docB, false);
    assert.strictEqual(db.find(r => r.id === idA1).is_deleted, false, 'Không được xóa BN của BS khác khi clearAll');
    assert.strictEqual(db.find(r => r.id === idB2).is_deleted, true);
    console.log('✓ Test 3: Cách ly hoàn toàn Workspace giữa các Bác sĩ: PASS');
  }

  // TEST 4: Rollover ngày mới khi BS khác đã sang ngày mới + persist lên Cloud
  {
    const db = [
      // BS A đã sang ngày hôm nay
      { id: idA1, report_date: todayIso, ten: 'BN A HOM NAY', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1 },
      // BS B vẫn còn ở ngày hôm qua
      { id: idB1, report_date: yesterdayIso, ten: 'BN B1 HOM QUA', doctor_id: 'doc_b', doctor_name: docB.full_name, is_deleted: false, version: 1 },
      { id: idB2, report_date: yesterdayIso, ten: 'BN B2 HOM QUA', doctor_id: 'doc_b', doctor_name: docB.full_name, is_deleted: false, version: 1 }
    ];
    const envB = await createSettledAppEnv(db, docB);
    await envB.sandbox.patientController.reloadFromSource(false);

    // BS B vẫn phải nhận được 2 ca từ hôm qua VÀ Cloud phải cập nhật report_date = todayIso cho cả 2 ca
    assert.strictEqual(envB.sandbox.patientController.patientList.length, 2);
    assert.strictEqual(db.find(r => r.id === idB1).report_date, todayIso);
    assert.strictEqual(db.find(r => r.id === idB2).report_date, todayIso);
    console.log('✓ Test 4: Rollover ngày mới riêng từng bác sĩ & lưu report_date hôm nay lên Cloud: PASS');
  }

  // TEST 5: Realtime DELETE payload {} + chống vòng lặp reconnect + fallback cột dengue_trends
  {
    const db = [];
    const env = createAppEnv(db, docA, { failDengueCol: true });
    let receivedEvents = [];
    env.sandbox.supabaseService.onRealtimeUpdate((p) => receivedEvents.push(p));

    // Payload DELETE kiểu Supabase v2 (new = {}, old = { id, last_client_id: chính_client_này })
    env.sandbox.supabaseService.notifyRealtimeSubscribers({
      eventType: 'DELETE',
      new: {},
      old: { id: idA1, last_client_id: env.sandbox.supabaseService.clientId }
    });
    assert.strictEqual(receivedEvents.length, 1, 'Không được nuốt sự kiện DELETE từ máy khác chỉ vì old.last_client_id trùng');

    // Chống vòng lặp reconnect khi channel đang CONNECTING hoặc old channel emit CLOSED
    env.sandbox.supabaseService.setupRealtimeSubscription();
    assert.strictEqual(env.sandbox.supabaseService.realtimeStatus, 'CONNECTING');
    const firstCb = env.fakeSupabaseClient._channelCallbacks[0];
    // checkRealtimeHealth() ngay lúc CONNECTING không được hủy kênh
    env.sandbox.supabaseService.checkRealtimeHealth();
    assert.strictEqual(env.fakeSupabaseClient._channelCallbacks.length, 1);
    firstCb('SUBSCRIBED');
    assert.strictEqual(env.sandbox.supabaseService.realtimeStatus, 'CONNECTED');
    // Reconnect mới -> callback CLOSED của kênh cũ không được phá trạng thái kênh mới
    env.sandbox.supabaseService.setupRealtimeSubscription();
    firstCb('CLOSED');
    assert.strictEqual(env.sandbox.supabaseService.realtimeStatus, 'CONNECTING');

    // Fallback tự động khi bảng Cloud chưa có cột dengue_trends
    const pWithTrend = {
      id: '44444444-4444-4444-8444-000000000001',
      ten: 'BN SXH',
      doctor_id: 'doc_dongnh',
      doctor_name: docA.full_name,
      dengue_trends: [{ id: '1', hct: 44, tc: 65 }]
    };
    const res = await env.sandbox.supabaseService.savePatient(pWithTrend, todayIso);
    assert.strictEqual(res.error, null);
    assert.strictEqual(env.sandbox.supabaseService.supportsDengueTrendsCol, false);
    assert.strictEqual(db.length, 1);
    console.log('✓ Test 5: Realtime DELETE {}, chống vòng lặp reconnect & fallback cột dengue_trends: PASS');
  }

  // TEST 6: quickAssignDoctor cập nhật doctor_id & debounce handleCellInput không lưu nhầm khi mảng đổi thứ tự
  {
    const db = [
      { id: idA1, report_date: todayIso, phong_giuong: 'D1.15-1', ten: 'BN MOT', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, created_at: new Date().toISOString() },
      { id: idA2, report_date: todayIso, phong_giuong: 'D1.10-1', ten: 'BN HAI', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, created_at: new Date().toISOString() }
    ];
    const env = await createSettledAppEnv(db, docA);
    await env.sandbox.patientController.reloadFromSource(false);

    // Gõ sửa trên BN MOT (index 0 lúc bắt đầu gõ)
    env.sandbox.patientController.handleCellInput(idA1, 'chan_doan', 'Viêm phổi mới', null);

    // Trước khi hết 800ms, sắp xếp lại danh sách (idA1 chuyển từ index 0 sang index 1)
    env.sandbox.patientController.patientList.reverse();

    await new Promise(r => setTimeout(r, 900));
    const savedA1 = db.find(r => r.id === idA1);
    const savedA2 = db.find(r => r.id === idA2);
    assert.strictEqual(savedA1.chan_doan, 'Viêm phổi mới', 'Debounce phải tìm lại đúng ca theo patientId dù thứ tự mảng đã đổi');
    assert.notStrictEqual(savedA2.chan_doan, 'Viêm phổi mới');

    // Chuyển bác sĩ nhanh -> phải cập nhật cả doctor_id lẫn doctor_name
    env.sandbox.patientController.quickAssignDoctor(idA1);
    await new Promise(r => setTimeout(r, 50));
    const reassigned = env.sandbox.patientController.patientList.find(p => p.id === idA1);
    assert.strictEqual(reassigned.doctor_id, 'doc_b');
    assert.strictEqual(reassigned.doctor_name, docB.full_name);
    console.log('✓ Test 6: An toàn debounce theo patientId & quickAssignDoctor cập nhật doctor_id: PASS');
  }

  // TEST 7: Bảo toàn 100% dữ liệu của ĐÚNG ngày làm việc gần nhất (không xóa/sửa dữ liệu, KHÔNG trộn ngày cũ hơn)
  {
    const twoDaysAgoIso = (() => {
      const n = new Date();
      n.setDate(n.getDate() - 2);
      return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    })();

    const db = [
      // Ca 1 từ hôm qua (ngày làm việc gần nhất của BS Đông) có thông tin bàn giao pending
      {
        id: idA1,
        patient_uid: idA1,
        report_date: yesterdayIso,
        ten: 'BN HOM QUA',
        doctor_id: 'doc_dongnh',
        doctor_name: docA.full_name,
        chan_doan: 'Sốt xuất huyết Dengue ngày 4',
        y_lenh: 'Ringer lactat 500ml',
        them_thuoc: 'Paracetamol 500mg 1v khi sốt >= 38.5',
        handover_status: 'pending',
        handover_issues: 'Theo dõi dấu hiệu cảnh báo, tiểu cầu giảm',
        handover_actions: 'Làm lại CTM lúc 14h',
        is_deleted: false,
        version: 1
      },
      // Ca 2 từ 2 ngày trước của cùng BS Đông (đã không còn trong danh sách hôm qua -> KHÔNG được trộn vào hôm nay!)
      {
        id: idA2,
        patient_uid: idA2,
        report_date: twoDaysAgoIso,
        ten: 'BN HAI NGAY TRUOC',
        doctor_id: 'doc_dongnh',
        doctor_name: docA.full_name,
        chan_doan: 'Viêm phổi cộng đồng',
        y_lenh: 'Ceftriaxone 2g/ngày',
        them_thuoc: '',
        handover_status: 'none',
        handover_issues: '',
        handover_actions: '',
        is_deleted: false,
        version: 1
      },
      // Ca 3 từ 2 ngày trước của BS B (BS B nghỉ hôm qua -> ngày làm việc gần nhất của BS B là 2 ngày trước)
      {
        id: idB1,
        patient_uid: idB1,
        report_date: twoDaysAgoIso,
        ten: 'BN BS B HAI NGAY TRUOC',
        doctor_id: 'doc_b',
        doctor_name: docB.full_name,
        chan_doan: 'Nhiễm trùng tiểu',
        y_lenh: 'Ciprofloxacin',
        is_deleted: false,
        version: 1
      }
    ];

    const envA = await createSettledAppEnv(db, docA);
    // Sáng sớm BS Đông mở app vào ngày mới -> CHỈ chuyển đầy đủ dữ liệu hôm qua, KHÔNG trộn ca 2 ngày trước
    await envA.sandbox.patientController.reloadFromSource(false);

    assert.strictEqual(envA.sandbox.patientController.patientList.length, 1, 'Chỉ chuyển danh sách của ngày làm việc gần nhất, không trộn ngày cũ hơn');
    const p1 = envA.sandbox.patientController.patientList[0];
    assert.strictEqual(p1.patient_uid, idA1);
    assert.strictEqual(p1.handover_status, 'pending', 'handover_status phải được giữ nguyên');
    assert.strictEqual(p1.handover_issues, 'Theo dõi dấu hiệu cảnh báo, tiểu cầu giảm', 'handover_issues phải được giữ nguyên');
    assert.strictEqual(p1.handover_actions, 'Làm lại CTM lúc 14h', 'handover_actions phải được giữ nguyên');
    assert.strictEqual(p1.chan_doan, 'Sốt xuất huyết Dengue ngày 4');
    assert.strictEqual(p1.report_date, todayIso);

    // BS B nghỉ hôm qua -> khi BS B mở không gian riêng, vẫn nhận đầy đủ danh sách ngày làm việc gần nhất của riêng BS B (2 ngày trước)
    const envB = await createSettledAppEnv(db, docB);
    await envB.sandbox.patientController.reloadFromSource(false);
    assert.strictEqual(envB.sandbox.patientController.patientList.length, 1, 'BS nghỉ hôm qua vẫn chuyển được danh sách từ ngày làm việc gần nhất của họ');
    assert.strictEqual(envB.sandbox.patientController.patientList[0].patient_uid, idB1);
    assert.strictEqual(envB.sandbox.patientController.patientList[0].report_date, todayIso);

    console.log('✓ Test 7: Chỉ chuyển đầy đủ ngày làm việc gần nhất (không trộn nhiều ngày cũ & bảo toàn 100% nội dung): PASS');
  }

  // TEST 8: purgeOldData() không xóa dữ liệu cũ trên database Supabase
  {
    const oldDateIso = '2026-01-01';
    const db = [
      { id: idA1, report_date: oldDateIso, ten: 'BN CU NAM NGOAI', doctor_id: 'doc_dongnh', is_deleted: false }
    ];
    const env = await createSettledAppEnv(db, docA);
    const purgeRes = await env.sandbox.supabaseService.purgeOldData();
    assert.strictEqual(purgeRes.success, true);
    // Ca cũ trên db vẫn phải còn nguyên vẹn, không bị xóa
    assert.strictEqual(db.length, 1);
    assert.strictEqual(db[0].id, idA1);
    console.log('✓ Test 8: purgeOldData() không xóa dữ liệu cũ trên database: PASS');
  }

  // TEST 9: Bảo toàn dữ liệu Local khi Cloud ngày mới rỗng (không ghi đè rỗng vào local)
  {
    const db = []; // Cloud hoàn toàn rỗng
    const env = await createSettledAppEnv(db, docA);

    // Giả lập trên local đã có sẵn 2 bệnh nhân từ ngày hôm trước
    const localPatients = [
      { id: idA1, ten: 'BN LOCAL 1', doctor_id: 'doc_dongnh', report_date: yesterdayIso },
      { id: idA2, ten: 'BN LOCAL 2', doctor_id: 'doc_dongnh', report_date: yesterdayIso }
    ];
    env.localStorage.setItem(env.sandbox.patientController.getDoctorSpaceKey('doc_dongnh'), JSON.stringify(localPatients));

    // Reload từ nguồn vào ngày mới hôm nay
    await env.sandbox.patientController.reloadFromSource(false);

    // Dữ liệu local không được phép bị xóa sạch (rollover ngày mới giữ nguyên patient_uid gốc)
    assert.strictEqual(env.sandbox.patientController.patientList.length, 2, 'Local không bị xóa sạch khi Cloud rỗng');
    assert.strictEqual(env.sandbox.patientController.patientList[0].patient_uid || env.sandbox.patientController.patientList[0].id, idA1);
    console.log('✓ Test 9: Bảo toàn dữ liệu Local khi Cloud ngày mới rỗng: PASS');
  }

  // TEST 10: Chống hồi sinh Zombie đa thiết bị qua reloadFromSource sau khi máy khác Clear All
  {
    const db = [
      { id: idA1, report_date: todayIso, ten: 'BN A1', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, updated_at: new Date().toISOString() },
      { id: idA2, report_date: todayIso, ten: 'BN A2', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, updated_at: new Date().toISOString() }
    ];
    const devA = await createSettledAppEnv(db, docA);
    const devB = await createSettledAppEnv(db, docA);

    await devA.sandbox.patientController.reloadFromSource(false);
    await devB.sandbox.patientController.reloadFromSource(false);
    assert.strictEqual(devB.sandbox.patientController.patientList.length, 2);

    // Máy A bấm Xóa danh sách hôm nay (chỉ lưu clearedKey ở Máy A + soft-delete trên Cloud)
    await devA.sandbox.supabaseService.clearAllPatients(todayIso, docA, false);
    assert(db.every(r => r.is_deleted === true));

    // Máy B F5 / gọi reloadFromSource -> dù local cache Máy B vẫn còn 2 ca cũ, KHÔNG được hồi sinh lên Cloud
    await devB.sandbox.patientController.reloadFromSource(false);
    assert.strictEqual(devB.sandbox.patientController.patientList.length, 0, 'Máy B sau reloadFromSource phải trống giống Cloud');
    assert(db.every(r => r.is_deleted === true), 'Không được hồi sinh ca đã clear lên lại Cloud');
    console.log('✓ Test 10: Chống hồi sinh Zombie khi reloadFromSource sau Clear All đa thiết bị: PASS');
  }

  // TEST 11: Đa bác sĩ - cloudHasRecords không làm rớt ca local của BS khác trong syncWithCloudOnResume
  {
    // Cloud hôm nay chỉ có ca của BS B, hoàn toàn chưa có ca của BS A
    const db = [
      { id: idB1, report_date: todayIso, ten: 'BN CUA BS B', doctor_id: 'doc_b', doctor_name: docB.full_name, is_deleted: false, version: 1, updated_at: new Date().toISOString() }
    ];
    const envA = await createSettledAppEnv(db, docA);
    // BS A có 1 ca local ngày mới (không nằm trong pendingSyncIds)
    const localPatA = { id: idA1, report_date: todayIso, ten: 'BN LOCAL BS A', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false };
    envA.sandbox.patientController.patientList = [localPatA];
    envA.sandbox.patientController.saveLocalCache();

    await envA.sandbox.patientController.syncWithCloudOnResume(false);
    await new Promise(r => setTimeout(r, 40));
    assert.strictEqual(envA.sandbox.patientController.patientList.length, 1, 'Ca local của BS A không được rớt chỉ vì BS B đã có ca trên Cloud');
    assert(db.some(r => r.id === idA1 && !r.is_deleted), 'Ca local của BS A phải được đẩy lên Cloud an toàn');
    console.log('✓ Test 11: Cô lập cloudHasRecords theo Workspace từng bác sĩ khi syncWithCloudOnResume: PASS');
  }

  // TEST 12: Xem ngày lịch sử -> getCurrentDateString & syncWithCloudOnResume bám đúng currentDate
  {
    const [yy, mm, dd] = yesterdayIso.split('-');
    const yesterdayDMY = `${dd}/${mm}/${yy}`;
    const db = [
      { id: idA1, report_date: todayIso, ten: 'BN HOM NAY', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1 },
      { id: idA2, report_date: yesterdayIso, ten: 'BN HOM QUA', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1 }
    ];
    const envA = await createSettledAppEnv(db, docA);
    await envA.sandbox.patientController.changeReportDate(yesterdayDMY);
    assert.strictEqual(envA.sandbox.patientController.getCurrentDateString(), yesterdayDMY);
    assert.strictEqual(envA.sandbox.patientController.patientList.length, 1);
    assert.strictEqual(envA.sandbox.patientController.patientList[0].id, idA2);

    // Resume sync khi đang đứng ở ngày hôm qua -> KHÔNG được kéo BN hôm nay đè vào danh sách ngày hôm qua
    await envA.sandbox.patientController.syncWithCloudOnResume(false);
    assert.strictEqual(envA.sandbox.patientController.patientList.length, 1);
    assert.strictEqual(envA.sandbox.patientController.patientList[0].id, idA2);
    console.log('✓ Test 12: getCurrentDateString & syncWithCloudOnResume tôn trọng ngày lịch sử đang xem: PASS');
  }

  // TEST 13: Chặn Realtime cũ ghi đè sau khi lưu từ Modal + chặt chẽ matchesDoctorWorkspace
  {
    const db = [
      { id: idA1, report_date: todayIso, ten: 'BN MODAL', chan_doan: 'Ban đầu', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 2, updated_at: '2026-11-15T10:00:00.000Z' }
    ];
    const envA = await createSettledAppEnv(db, docA);
    await envA.sandbox.patientController.reloadFromSource(false);

    // Giả lập patch cũ bị trễ trong hàng đợi Realtime (version 1 < local version 2)
    envA.sandbox.patientController.pendingRealtimePatches.push({
      eventType: 'UPDATE',
      new: { id: idA1, report_date: todayIso, ten: 'BN MODAL', chan_doan: 'Dữ liệu cũ bị trễ', doctor_id: 'doc_dongnh', version: 1, updated_at: '2026-11-15T09:00:00.000Z' }
    });
    const stale = envA.sandbox.patientController.pendingRealtimePatches.shift();
    envA.sandbox.patientController.applyRealtimePayload(stale);
    assert.strictEqual(envA.sandbox.patientController.patientList[0].chan_doan, 'Ban đầu', 'Patch version cũ không được ghi đè bản mới hơn');

    // BS tên chứa chữ "Đồng" không được nhận nhầm thành BS Đông admin
    const docOtherDong = { id: 'doc_tran_dong', username: 'dongtv', full_name: 'BS. Trần Văn Đồng', role: 'doctor' };
    assert.strictEqual(envA.sandbox.supabaseService.isDongDoctor(docOtherDong), false);
    assert.strictEqual(envA.sandbox.supabaseService.isDongDoctor(docA), true);

    // syncBatchPatients khi hoàn toàn offline phải trả về offlineSaved: true và đánh dấu pendingSync
    envA.fakeSupabaseClient.setOffline(true);
    const failBatch = await envA.sandbox.supabaseService.syncBatchPatients(
      [{ id: idA2, ten: 'BN OFFLINE BATCH', doctor_id: 'doc_dongnh' }],
      todayIso,
      { doctor: docA, isAll: false }
    );
    assert.strictEqual(failBatch.offlineSaved, true);
    assert(failBatch.error instanceof Error);
    console.log('✓ Test 13: Chống Realtime stale overwrite, matchesDoctorWorkspace chặt chẽ & syncBatchPatients báo lỗi khi fail: PASS');
  }

  // TEST 14: Chống PGRST102 (đồng nhất key batch upsert) & tự hồi phục xung đột 23505 (patient_uid, report_date)
  {
    const canonicalId = '55555555-5555-4555-8555-000000000001';
    const duplicateId = '55555555-5555-4555-8555-000000000002';
    const sharedUid = '66666666-6666-4666-8666-000000000001';
    const db = [
      { id: canonicalId, patient_uid: sharedUid, report_date: todayIso, ten: 'BN DA CO TREN CLOUD', doctor_id: 'doc_dongnh', is_deleted: false, version: 1 }
    ];
    const env = await createSettledAppEnv(db, docA, { enforceUniqueUidDate: true });

    // Batch gồm 2 bản ghi có tập thuộc tính khác nhau (1 có handover_at + dengue_trends, 1 không) -> không được lỗi PGRST102
    const batchRes = await env.sandbox.supabaseService.syncBatchPatients([
      { id: idA1, ten: 'BN CO HANDOVER', doctor_id: 'doc_dongnh', handover_at: '2026-12-18T08:00:00Z', dengue_trends: [{ id: '1', hct: 40, tc: 100 }] },
      { id: idA2, ten: 'BN KHONG HANDOVER', doctor_id: 'doc_dongnh', handover_at: null }
    ], todayIso, { doctor: docA, isAll: false });
    assert.strictEqual(batchRes.error, null, 'Batch khác key phải được chuẩn hóa đồng nhất, không bị PGRST102');

    // savePatient với UUID khác nhưng cùng (patient_uid, report_date) -> phải tự nhận diện lỗi 23505 và đồng bộ về canonicalId
    const conflictingLocal = { id: duplicateId, patient_uid: sharedUid, report_date: todayIso, ten: 'BN SUA TU MAY 2', doctor_id: 'doc_dongnh' };
    const saveRes = await env.sandbox.supabaseService.savePatient(conflictingLocal, todayIso);
    assert.strictEqual(saveRes.error, null, 'savePatient phải tự xử lý xung đột 23505 trên (patient_uid, report_date)');
    assert.strictEqual(conflictingLocal.id, canonicalId);
    assert.strictEqual(db.find(r => r.id === canonicalId).ten, 'BN SUA TU MAY 2');
    console.log('✓ Test 14: Đồng nhất key chống PGRST102 & tự phục hồi xung đột 23505 (patient_uid, report_date): PASS');
  }

  // TEST 15: Xác thực PIN Cloud khi bảng profiles trống vs đã có tài khoản Cloud (bảo mật fail-closed)
  {
    const env = await createSettledAppEnv([], docA);
    const sb = env.sandbox.supabaseService;
    // 15.1: Bảng profiles trên Cloud đang trống (get_department_doctors = [], verify_doctor_pin = false)
    sb.client.rpc = async (fnName) => {
      if (fnName === 'verify_doctor_pin') return { data: false, error: null };
      if (fnName === 'get_department_doctors') return { data: [], error: null };
      return { data: null, error: null };
    };
    // Nạp AuthController vào sandbox để kiểm thử trực tiếp verifyDoctorPinAsync
    vm.runInContext(fs.readFileSync('js/auth.js', 'utf8'), env.sandbox, { filename: 'auth.js' });
    const authCtrl = env.sandbox.authController;
    const dongNoLocalPin = { ...docA, pin: '' };
    assert.strictEqual(await authCtrl.verifyDoctorPinAsync(dongNoLocalPin, '123456'), true, 'BS. Đông phải vào được bằng 123456 khi profiles Cloud đang trống');
    assert.strictEqual(await authCtrl.verifyDoctorPinAsync(dongNoLocalPin, '000000'), false, 'PIN sai phải bị từ chối kể cả khi profiles Cloud trống');

    // 15.2: Tài khoản BS. Đông ĐÃ tồn tại trên Cloud với PIN riêng 999888 -> tuyệt đối không cho fallback 123456
    sb.client.rpc = async (fnName, params) => {
      if (fnName === 'verify_doctor_pin') {
        return { data: params.p_username === 'dongnh' && params.p_pin === '999888', error: null };
      }
      if (fnName === 'get_department_doctors') {
        return { data: [{ id: 'uuid-dong', username: 'dongnh', full_name: 'BS. Nguyễn Hữu Đông' }], error: null };
      }
      return { data: null, error: null };
    };
    assert.strictEqual(await authCtrl.verifyDoctorPinAsync(docA, '123456'), false, 'Khi đã có trên Cloud, PIN mặc định 123456 phải bị chặn nếu Cloud đổi PIN');
    assert.strictEqual(await authCtrl.verifyDoctorPinAsync(docA, '999888'), true, 'PIN đúng trên Cloud phải mở khóa thành công');

    // 15.3: Lỗi mạng/RPC khi kiểm tra danh bạ Cloud -> phải fail-closed, không được fallback 123456
    sb.client.rpc = async (fnName) => {
      if (fnName === 'verify_doctor_pin') return { data: false, error: null };
      if (fnName === 'get_department_doctors') return { data: null, error: { message: 'network error' } };
      return { data: null, error: null };
    };
    assert.strictEqual(await authCtrl.verifyDoctorPinAsync(dongNoLocalPin, '123456'), false, 'Không kiểm tra được danh bạ Cloud thì phải fail-closed');

    // 15.4: Tài khoản bác sĩ mới tạo cục bộ (chưa đồng bộ lên Cloud) dùng đúng PIN cục bộ
    sb.client.rpc = async (fnName) => {
      if (fnName === 'verify_doctor_pin') return { data: false, error: null };
      if (fnName === 'get_department_doctors') {
        return { data: [{ id: 'uuid-dong', username: 'dongnh', full_name: 'BS. Nguyễn Hữu Đông' }], error: null };
      }
      return { data: null, error: null };
    };
    const localNewDoc = { id: 'doc_bsmoi', username: 'bsmoi', full_name: 'BS. Mới', pin: '246810' };
    assert.strictEqual(await authCtrl.verifyDoctorPinAsync(localNewDoc, '246810'), true, 'Tài khoản cục bộ chưa lên Cloud phải mở khóa được bằng PIN đã đặt');
    assert.strictEqual(await authCtrl.verifyDoctorPinAsync(localNewDoc, '123456'), false, 'Tài khoản cục bộ không được mở khóa bằng 123456 nếu đã đặt PIN khác');

    console.log('✓ Test 15: Xác thực PIN Cloud/Bootstrap an toàn (trống profiles, đã đổi PIN Cloud, fail-closed, tài khoản cục bộ): PASS');
  }

  // TEST 16: purgeOldData() dọn trọn chuỗi patient_uid đã ra viện/xóa (chống hồi sinh Zombie sau 2 ngày)
  {
    const day3Ago = (() => {
      const n = new Date();
      n.setDate(n.getDate() - 3);
      return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    })();
    const day2Ago = (() => {
      const n = new Date();
      n.setDate(n.getDate() - 2);
      return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    })();
    const uidDischarged = '77777777-7777-4777-8777-000000000001';
    const uidActiveRolled = '77777777-7777-4777-8777-000000000002';
    const uidStaleActive = '77777777-7777-4777-8777-000000000003';
    const db = [
      // Ca 1: 3 ngày trước đang điều trị, 2 ngày trước ra viện -> cả 2 dòng phải bị xóa để không hồi sinh
      { id: '77777777-7777-4777-8777-100000000001', patient_uid: uidDischarged, report_date: day3Ago, ten: 'BN DA RA VIEN', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false },
      { id: '77777777-7777-4777-8777-100000000002', patient_uid: uidDischarged, report_date: day2Ago, ten: 'BN DA RA VIEN', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: true },
      // Ca 2: 3 ngày trước đã rollover sang hôm nay -> xóa snapshot cũ 3 ngày trước, giữ hôm nay
      { id: '77777777-7777-4777-8777-200000000001', patient_uid: uidActiveRolled, report_date: day3Ago, ten: 'BN DANG DIEU TRI', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false },
      { id: '77777777-7777-4777-8777-200000000002', patient_uid: uidActiveRolled, report_date: todayIso, ten: 'BN DANG DIEU TRI', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false },
      // Ca 3: chưa mở app 3 ngày, vẫn đang điều trị -> phải giữ nguyên
      { id: '77777777-7777-4777-8777-300000000001', patient_uid: uidStaleActive, report_date: day3Ago, ten: 'BN CHUA ROLLOVER', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false }
    ];
    const env = await createSettledAppEnv(db, docA);
    const purgeRes = await env.sandbox.supabaseService.purgeOldData({ keepPreviousDays: 1 });
    assert.strictEqual(purgeRes.success, true);
    assert.strictEqual(db.some(r => r.patient_uid === uidDischarged), false, 'Phải xóa toàn bộ chuỗi lịch sử của ca đã ra viện để không hồi sinh Zombie');
    assert.strictEqual(db.filter(r => r.patient_uid === uidActiveRolled).length, 1, 'Phải dọn snapshot cũ khi đã rollover sang hôm nay');
    assert.strictEqual(db.find(r => r.patient_uid === uidActiveRolled).report_date, todayIso);
    assert.strictEqual(db.filter(r => r.patient_uid === uidStaleActive).length, 1, 'Phải giữ nguyên ca đang điều trị chưa chuyển ngày');
    console.log('✓ Test 16: purgeOldData() dọn trọn chuỗi patient_uid chống hồi sinh Zombie & giữ ca chưa rollover: PASS');
  }

  // TEST 17: Offline rollover rồi có mạng lại -> đối soát theo patient_uid không nhân đôi và không ghi đè chỉnh sửa mới trên Cloud
  {
    const sharedUid = '88888888-8888-4888-8888-000000000001';
    const cloudIdToday = '88888888-8888-4888-8888-100000000001';
    const localIdOffline = '88888888-8888-4888-8888-200000000001';
    const db = [
      {
        id: cloudIdToday,
        patient_uid: sharedUid,
        report_date: todayIso,
        ten: 'BN CHUYEN NGAY 2 MAY',
        y_lenh: 'Y lệnh mới cập nhật trên điện thoại',
        doctor_id: 'doc_dongnh',
        doctor_name: docA.full_name,
        is_deleted: false,
        version: 2,
        updated_at: new Date().toISOString()
      }
    ];
    const envB = await createSettledAppEnv(db, docA, { enforceUniqueUidDate: true });
    // Giả lập Máy B chuyển ngày lúc offline tạo UUID khác cho cùng patient_uid
    const offlineClone = {
      id: localIdOffline,
      patient_uid: sharedUid,
      report_date: todayIso,
      ten: 'BN CHUYEN NGAY 2 MAY',
      y_lenh: 'Y lệnh cũ từ hôm qua',
      doctor_id: 'doc_dongnh',
      doctor_name: docA.full_name,
      is_deleted: false,
      version: 1,
      _isRolloverClone: true,
      updated_at: new Date().toISOString()
    };
    envB.sandbox.patientController.patientList = [offlineClone];
    envB.sandbox.supabaseService.markPendingSync(localIdOffline);
    envB.sandbox.patientController.saveLocalCache();

    // Khi có mạng lại -> syncWithCloudOnResume phải nhận đúng bản Cloud, không nhân đôi và không ghi đè Cloud
    await envB.sandbox.patientController.syncWithCloudOnResume(false);
    assert.strictEqual(envB.sandbox.patientController.patientList.length, 1, 'Không được nhân đôi NB cùng patient_uid');
    assert.strictEqual(envB.sandbox.patientController.patientList[0].id, cloudIdToday, 'Phải dùng UUID chuẩn từ Cloud');
    assert.strictEqual(envB.sandbox.patientController.patientList[0].y_lenh, 'Y lệnh mới cập nhật trên điện thoại');
    assert.strictEqual(db.find(r => r.id === cloudIdToday).y_lenh, 'Y lệnh mới cập nhật trên điện thoại', 'Không được ghi đè y lệnh mới trên Cloud');

    // Realtime INSERT cùng patient_uid cũng không được nhân đôi
    envB.sandbox.patientController.patientList = [{ ...offlineClone, id: '88888888-8888-4888-8888-300000000001' }];
    envB.sandbox.patientController.applyRealtimePayload({
      eventType: 'INSERT',
      new: db[0]
    });
    assert.strictEqual(envB.sandbox.patientController.patientList.length, 1);
    assert.strictEqual(envB.sandbox.patientController.patientList[0].id, cloudIdToday);
    console.log('✓ Test 17: Đối soát theo patient_uid khi 2 máy chuyển ngày (Resume + Realtime) không nhân đôi/ghi đè: PASS');
  }

  // TEST 18: checkMidnightRollover() offline tự fallback chuyển ngày cục bộ + chống chạy song song
  {
    const db = [];
    const env = await createSettledAppEnv(db, docA, { simulateOffline: true });
    env.sandbox.patientController.patientList = [
      { id: idA1, patient_uid: idA1, report_date: yesterdayIso, ten: 'BN CON DIEU TRI', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false },
      { id: idA2, patient_uid: idA2, report_date: yesterdayIso, ten: 'BN DA RA VIEN', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: true }
    ];
    env.localStorage.setItem(env.sandbox.patientController.getDoctorSpaceKey('doc_dongnh'), JSON.stringify(env.sandbox.patientController.patientList));
    env.sandbox.patientController.setLastActiveDate(yesterdayIso);

    // Gọi song song 2 lần như visibilitychange + pageshow -> chỉ chạy 1 luồng duy nhất và chuyển ngày cục bộ an toàn
    const [r1, r2] = await Promise.all([
      env.sandbox.patientController.checkMidnightRollover(),
      env.sandbox.patientController.checkMidnightRollover()
    ]);
    assert.strictEqual(r1, true);
    assert.strictEqual(r2, true);
    assert.strictEqual(env.sandbox.patientController.patientList.length, 1, 'Phải lọc bỏ ca đã ra viện khi chuyển ngày offline');
    assert.strictEqual(env.sandbox.patientController.patientList[0].report_date, todayIso, 'report_date phải cập nhật sang hôm nay dù đang offline');
    assert.strictEqual(env.localStorage.getItem('medward_last_active_date'), todayIso);
    console.log('✓ Test 18: checkMidnightRollover() single-flight & fallback offline đúng ngày mới: PASS');
  }

  // TEST 19: Không hồi sinh ca đã ra viện hôm qua từ localStorage cũ của máy thứ 2
  {
    const uidOld = '99999999-9999-4999-8999-000000000001';
    const db = [
      // Hôm qua trên Cloud ca này đã ra viện
      { id: '99999999-9999-4999-8999-100000000001', patient_uid: uidOld, report_date: yesterdayIso, ten: 'BN RA VIEN HOM QUA', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: true }
    ];
    const envB = await createSettledAppEnv(db, docA);
    // Máy B vẫn còn cache cũ lúc ca này chưa ra viện
    envB.localStorage.setItem(envB.sandbox.patientController.getDoctorSpaceKey('doc_dongnh'), JSON.stringify([
      { id: '99999999-9999-4999-8999-100000000001', patient_uid: uidOld, report_date: yesterdayIso, ten: 'BN RA VIEN HOM QUA', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false }
    ]));
    await envB.sandbox.patientController.reloadFromSource(false);
    assert.strictEqual(envB.sandbox.patientController.patientList.length, 0, 'Không được hồi sinh ca đã ra viện hôm qua từ localStorage máy thứ 2');
    assert.strictEqual(db.filter(r => r.report_date === todayIso).length, 0, 'Không được đẩy ca đã ra viện hôm qua lên Cloud hôm nay');
    console.log('✓ Test 19: Chống hồi sinh ca đã ra viện/xóa hôm qua từ localStorage máy thứ 2: PASS');
  }

  // TEST 20: Chống trộn danh sách nhiều ngày khi hôm qua đã nạp đè HIS/Excel (sau 16h)
  {
    const day2Ago = (() => {
      const n = new Date();
      n.setDate(n.getDate() - 2);
      return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    })();
    const day3Ago = (() => {
      const n = new Date();
      n.setDate(n.getDate() - 3);
      return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    })();
    const db = [
      // 3 ngày trước: danh sách cũ (UUID khác)
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001', patient_uid: 'aaaaaaaa-aaaa-4aaa-8aaa-100000000001', report_date: day3Ago, ten: 'BN NGAY 3 TRUOC', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false, sort_order: 0 },
      // 2 ngày trước: danh sách cũ (UUID khác)
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002', patient_uid: 'aaaaaaaa-aaaa-4aaa-8aaa-100000000002', report_date: day2Ago, ten: 'BN NGAY 2 TRUOC', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false, sort_order: 0 },
      // Hôm qua sáng (trước 16h): đã bị soft-delete khi nạp đè danh sách chiều 16h
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003', patient_uid: 'aaaaaaaa-aaaa-4aaa-8aaa-100000000003', report_date: yesterdayIso, ten: 'BN SANG HOM QUA DA THAY THE', doctor_id: 'doc_dongnh', is_deleted: true, is_discharged: false, sort_order: 0 },
      // Hôm qua chiều (sau 16h): 2 ca đang điều trị chuẩn + 1 ca đã ra viện
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004', patient_uid: 'aaaaaaaa-aaaa-4aaa-8aaa-100000000004', report_date: yesterdayIso, ten: 'BN CHIEU HOM QUA 1', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false, sort_order: 0 },
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000005', patient_uid: 'aaaaaaaa-aaaa-4aaa-8aaa-100000000005', report_date: yesterdayIso, ten: 'BN CHIEU HOM QUA 2', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false, sort_order: 1 },
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000006', patient_uid: 'aaaaaaaa-aaaa-4aaa-8aaa-100000000006', report_date: yesterdayIso, ten: 'BN RA VIEN CHIEU HOM QUA', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: true, sort_order: 2 }
    ];

    const env = await createSettledAppEnv(db, docA, { enforceUniqueUidDate: true });
    await env.sandbox.patientController.reloadFromSource(false);

    const namesToday = Array.from(env.sandbox.patientController.patientList, p => p.ten);
    assert.deepStrictEqual(namesToday, ['BN CHIEU HOM QUA 1', 'BN CHIEU HOM QUA 2'], 'Hôm nay CHỈ được nhận đúng các ca đang điều trị chiều hôm qua, không trộn 2-3 ngày trước');
    assert.strictEqual(db.filter(r => r.report_date === todayIso && !r.is_deleted).length, 2);
    console.log('✓ Test 20: Chỉ chuyển đúng danh sách chiều hôm qua (sau 16h), tuyệt đối không trộn các ngày trước đó: PASS');
  }

  // TEST 21: Reload / thiết bị thứ 2 mở ngày hôm nay SAU KHI hôm nay đã có danh sách (VD: nạp đè HIS/Excel) -> không trộn lại ca hôm qua
  {
    const db = [
      { id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001', patient_uid: 'bbbbbbbb-bbbb-4bbb-8bbb-100000000001', report_date: yesterdayIso, ten: 'BN CU HOM QUA', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false },
      { id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000002', patient_uid: 'bbbbbbbb-bbbb-4bbb-8bbb-100000000002', report_date: todayIso, ten: 'BN MOI NAP HOM NAY', doctor_id: 'doc_dongnh', is_deleted: false, is_discharged: false }
    ];
    const dev2 = await createSettledAppEnv(db, docA, { enforceUniqueUidDate: true });
    await dev2.sandbox.patientController.reloadFromSource(false);
    assert.strictEqual(dev2.sandbox.patientController.patientList.length, 1, 'Ngày hôm nay đã có dữ liệu -> thiết bị thứ 2/F5 không được kéo lại ca hôm qua trộn vào');
    assert.strictEqual(dev2.sandbox.patientController.patientList[0].ten, 'BN MOI NAP HOM NAY');
    console.log('✓ Test 21: Ngày hôm nay đã khởi tạo thì F5 / thiết bị khác không trộn lại ca hôm qua: PASS');
  }

  // TEST 22: Chế độ Toàn Khoa không trộn nhiều ngày và không ghi đè BS đã khởi tạo hôm nay
  {
    const day2Ago = (() => {
      const n = new Date();
      n.setDate(n.getDate() - 2);
      return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    })();
    const db = [
      { id: 'cccccccc-cccc-4ccc-8ccc-000000000001', patient_uid: 'cccccccc-cccc-4ccc-8ccc-100000000001', report_date: day2Ago, ten: 'BN 2 NGAY TRUOC', doctor_id: 'doc_dongnh', is_deleted: false },
      { id: 'cccccccc-cccc-4ccc-8ccc-000000000002', patient_uid: 'cccccccc-cccc-4ccc-8ccc-100000000002', report_date: yesterdayIso, ten: 'BN A CU HOM QUA', doctor_id: 'doc_dongnh', is_deleted: false },
      { id: 'cccccccc-cccc-4ccc-8ccc-000000000003', patient_uid: 'cccccccc-cccc-4ccc-8ccc-100000000003', report_date: yesterdayIso, ten: 'BN B HOM QUA', doctor_id: 'doc_b', doctor_name: docB.full_name, is_deleted: false },
      // BS Đông hôm nay đã nạp danh sách mới hoàn toàn (khác patient_uid), còn BS B chưa mở app hôm nay
      { id: 'cccccccc-cccc-4ccc-8ccc-000000000004', patient_uid: 'cccccccc-cccc-4ccc-8ccc-100000000004', report_date: todayIso, ten: 'BN A MOI HOM NAY', doctor_id: 'doc_dongnh', is_deleted: false }
    ];
    const envAll = await createSettledAppEnv(db, docA, { enforceUniqueUidDate: true });
    envAll.sandbox.patientController.activeWorkspaceDoctorId = 'all';
    await envAll.sandbox.patientController.reloadFromSource(false);
    const names = Array.from(envAll.sandbox.patientController.patientList, p => p.ten).sort();
    assert.deepStrictEqual(names, ['BN A MOI HOM NAY', 'BN B HOM QUA'], 'Toàn Khoa chỉ bổ sung BS chưa sang ngày từ ngày gần nhất, không trộn 2 ngày trước và không kéo lại ca cũ của BS đã làm hôm nay');
    console.log('✓ Test 22: Chế độ Toàn Khoa tách ngày chặt chẽ và bảo toàn workspace BS đã khởi tạo hôm nay: PASS');
  }

  // TEST 23: Chuyển ngày thủ công từ hôm qua sang hôm nay ghi đè sạch danh sách bị trộn trên hôm nay, giữ nguyên lịch sử hôm qua
  {
    const [yy, mm, dd] = yesterdayIso.split('-');
    const yesterdayDMY = `${dd}/${mm}/${yy}`;
    const db = [
      { id: 'dddddddd-dddd-4ddd-8ddd-000000000001', patient_uid: 'dddddddd-dddd-4ddd-8ddd-100000000001', report_date: yesterdayIso, ten: 'BN CHUAN CHIEU HOM QUA', doctor_id: 'doc_dongnh', is_deleted: false },
      // Hôm nay đang bị dữ liệu trộn rác từ trước
      { id: 'dddddddd-dddd-4ddd-8ddd-000000000002', patient_uid: 'dddddddd-dddd-4ddd-8ddd-100000000002', report_date: todayIso, ten: 'BN RAC BI TRON', doctor_id: 'doc_dongnh', is_deleted: false }
    ];
    const env = await createSettledAppEnv(db, docA, { enforceUniqueUidDate: true });
    await env.sandbox.patientController.changeReportDate(yesterdayDMY);
    assert.strictEqual(env.sandbox.patientController.patientList.length, 1);

    const selected = new Set([env.sandbox.patientController.patientList[0].id]);
    await env.sandbox.patientController.performSmartDailyRollover(1, yesterdayDMY, todayIso, true, selected);
    // Đợi hàng đợi pendingBatchQueue (nếu changeReportDate vừa kích hoạt đồng bộ nền chuẩn hóa) xả xong
    await new Promise(r => setTimeout(r, 80));

    assert.strictEqual(env.sandbox.patientController.patientList.length, 1, 'Chuyển ngày thủ công phải thay thế sạch dữ liệu bị trộn hôm nay');
    assert.strictEqual(env.sandbox.patientController.patientList[0].ten, 'BN CHUAN CHIEU HOM QUA');
    assert.strictEqual(env.sandbox.patientController.patientList[0].report_date, todayIso);
    assert.strictEqual(db.find(r => r.ten === 'BN RAC BI TRON').is_deleted, true, 'Bản ghi rác bị trộn hôm nay phải bị soft-delete');
    assert.strictEqual(db.find(r => r.report_date === yesterdayIso && r.ten === 'BN CHUAN CHIEU HOM QUA').is_deleted, false, 'Lịch sử hôm qua phải còn nguyên vẹn');
    console.log('✓ Test 23: Chuyển ngày thủ công từ ngày cũ thay thế sạch dữ liệu bị trộn trên ngày hôm nay: PASS');
  }

  // TEST 24: Đa tài khoản — khớp doctor_id nhất quán (doc_<username> & legacy doc_<timestamp>), dọn tài khoản đã xóa trên Cloud, khóa sync khi lock, reset undo khi đổi workspace, backup xung đột Realtime
  {
    const docNewDevA = { id: 'doc_m9x7abc1', username: 'bsan', full_name: 'BS. Nguyễn Văn An', role: 'doctor' };
    const docNewDevB = { id: 'doc_bsan', username: 'bsan', full_name: 'BS. Nguyễn Văn An', role: 'doctor' };
    const db = [
      { id: 'eeeeeeee-eeee-4eee-8eee-000000000001', report_date: todayIso, ten: 'BN CUA BS AN TU MAY A', doctor_id: 'doc_m9x7abc1', doctor_name: 'BS. Nguyễn Văn An', is_deleted: false, version: 1, updated_at: new Date().toISOString() },
      { id: 'eeeeeeee-eeee-4eee-8eee-000000000002', report_date: todayIso, ten: 'BN CUA BS AN TU MAY B', doctor_id: 'doc_bsan', doctor_name: 'BS. Nguyễn Văn An', is_deleted: false, version: 1, updated_at: new Date().toISOString() },
      { id: 'eeeeeeee-eeee-4eee-8eee-000000000003', report_date: todayIso, ten: 'BN CUA BS DONG', doctor_id: 'doc_dongnh', doctor_name: docA.full_name, is_deleted: false, version: 1, updated_at: new Date().toISOString() }
    ];

    const envDevA = await createSettledAppEnv(db, docNewDevA);
    const envDevB = await createSettledAppEnv(db, docNewDevB);

    await envDevA.sandbox.patientController.reloadFromSource(false);
    await envDevB.sandbox.patientController.reloadFromSource(false);
    assert.strictEqual(envDevA.sandbox.patientController.patientList.length, 2, 'Máy A (ID legacy) phải thấy cả 2 ca của BS An, không lẫn BS Đông');
    assert.strictEqual(envDevB.sandbox.patientController.patientList.length, 2, 'Máy B (doc_<username>) phải thấy cả 2 ca của BS An, không lẫn BS Đông');

    // Khóa màn hình -> syncWithCloudOnResume không được chạy
    envDevB.sandbox.authController.isLoggedIn = false;
    db.push({ id: 'eeeeeeee-eeee-4eee-8eee-000000000004', report_date: todayIso, ten: 'BN MOI KHI KHOA', doctor_id: 'doc_bsan', doctor_name: 'BS. Nguyễn Văn An', is_deleted: false, version: 1, updated_at: new Date().toISOString() });
    await envDevB.sandbox.patientController.syncWithCloudOnResume(false);
    assert.strictEqual(envDevB.sandbox.patientController.patientList.length, 2, 'Không được đồng bộ nền khi màn hình đang khóa');
    envDevB.sandbox.authController.isLoggedIn = true;

    // Xung đột Realtime trên bản ghi dirty phải sao lưu vào medward_sync_conflicts_v1
    const dirtyId = 'eeeeeeee-eeee-4eee-8eee-000000000002';
    envDevB.sandbox.supabaseService.markPendingSync(dirtyId);
    envDevB.sandbox.patientController.applyRealtimePayload({
      eventType: 'UPDATE',
      new: {
        id: dirtyId,
        report_date: todayIso,
        ten: 'BN CUA BS AN TU MAY B',
        chan_doan: 'Cập nhật từ máy khác',
        doctor_id: 'doc_bsan',
        doctor_name: 'BS. Nguyễn Văn An',
        is_deleted: false,
        version: 5,
        updated_at: new Date(Date.now() + 60000).toISOString()
      }
    });
    const conflicts = JSON.parse(envDevB.localStorage.getItem('medward_sync_conflicts_v1') || '[]');
    assert(conflicts.some(c => c.patient_id === dirtyId), 'Xung đột Realtime phải sao lưu bản local vào medward_sync_conflicts_v1');

    // Đổi workspace phải xóa sạch undoStack & pendingRealtimePatches
    envDevB.sandbox.patientController.undoStack.push({ id: 'u1', type: 'delete_patient' });
    envDevB.sandbox.patientController.pendingRealtimePatches.push({ eventType: 'UPDATE', new: {} });
    await envDevB.sandbox.patientController.switchWorkspaceDoctor('doc_bsan');
    assert.strictEqual(envDevB.sandbox.patientController.undoStack.length, 0, 'switchWorkspaceDoctor phải xóa undoStack');
    assert.strictEqual(envDevB.sandbox.patientController.pendingRealtimePatches.length, 0, 'switchWorkspaceDoctor phải xóa pendingRealtimePatches');

    // fetchDepartmentDoctors phải gỡ bỏ bác sĩ từng có profile_uuid nhưng đã bị xóa trên Cloud
    envDevB.localStorage.setItem('medward_doctor_workspaces_v2', JSON.stringify([
      { id: 'doc_dongnh', username: 'dongnh', full_name: 'BS. Nguyễn Hữu Đông', role: 'admin', profile_uuid: 'uuid-dong' },
      { id: 'doc_deleted', username: 'bsdeleted', full_name: 'BS. Đã Xóa', role: 'doctor', profile_uuid: 'uuid-deleted' },
      { id: 'doc_localonly', username: 'bslocal', full_name: 'BS. Cục Bộ Chưa Sync', role: 'doctor' }
    ]));
    envDevB.sandbox.supabaseService.client.rpc = async (fnName) => {
      if (fnName === 'get_department_doctors') {
        return { data: [{ id: 'uuid-dong', username: 'dongnh', full_name: 'BS. Nguyễn Hữu Đông', role: 'admin' }], error: null };
      }
      return { data: null, error: null };
    };
    const syncedDocs = await envDevB.sandbox.supabaseService.fetchDepartmentDoctors();
    assert.strictEqual(syncedDocs.some(d => d.username === 'bsdeleted'), false, 'Tài khoản đã bị xóa khỏi Cloud phải bị gỡ ở máy khác');
    assert.strictEqual(syncedDocs.some(d => d.username === 'bslocal'), true, 'Tài khoản cục bộ chưa đồng bộ phải được giữ lại');

    // Mốc ngày hoạt động riêng theo từng bác sĩ (getLastActiveDate / setLastActiveDate)
    envDevA.sandbox.patientController.setLastActiveDate(yesterdayIso, 'doc_bsan');
    envDevA.sandbox.patientController.setLastActiveDate(todayIso, 'doc_dongnh');
    assert.strictEqual(envDevA.sandbox.patientController.getLastActiveDate('doc_bsan'), yesterdayIso, 'Mốc ngày của BS khác không bị ghi đè bởi BS Đông');

    console.log('✓ Test 24: Đa tài khoản (đồng nhất ID, khóa sync khi lock, backup conflict Realtime, reset undo, dọn zombie doctor, mốc ngày riêng): PASS');
  }

  // ============================================================================
  // TEST 25: Chặn phiên anonymous Auth, bảo toàn cờ cleared_date theo ngày,
  //          flushPendingRealtimePatches khi đóng Modal & flush autosave khi đổi ngày
  // ============================================================================
  {
    const env25 = await createSettledAppEnv([], docA);
    const svc = env25.sandbox.supabaseService;
    const pc = env25.sandbox.patientController;
    const todayIso = svc.formatDateToISO(new Date());
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yesterdayIso = svc.formatDateToISO(yest);

    // 25a. Không chấp nhận phiên anonymous (is_anonymous = true) và không fallback sang signInAnonymously
    let anonSignOutCalled = false;
    let anonSignInCalled = false;
    svc.client.auth = {
      getSession: async () => ({ data: { session: { access_token: 'anon-tok', user: { id: 'anon-1', is_anonymous: true } } } }),
      signOut: async () => { anonSignOutCalled = true; return { error: null }; },
      signInWithPassword: async () => ({ data: null, error: new Error('Invalid login credentials') }),
      signUp: async () => ({ data: { user: { id: 'u1' }, session: null }, error: null }),
      signInAnonymously: async () => { anonSignInCalled = true; return { data: { session: { access_token: 'anon-2', user: { id: 'anon-2', is_anonymous: true } } }, error: null }; }
    };
    const sess = await svc.ensureAuthenticatedSession({ username: 'dongnh', email: 'nguyenhuudongy18@gmail.com', pin: '123456' }, '123456');
    assert.strictEqual(sess, null, 'Không được trả về phiên anonymous');
    assert.strictEqual(anonSignOutCalled, true, 'Phải đăng xuất phiên anonymous cũ để thử đăng nhập thật');
    assert.strictEqual(anonSignInCalled, false, 'Tuyệt đối không được gọi signInAnonymously()');
    assert.strictEqual(svc.hasAuthSession, false, 'hasAuthSession phải là false khi không có phiên xác thực thật');

    // 25b. _clearIntentionalEmptyFlag chỉ xóa cờ đúng ngày được lưu, không xóa cờ ngày hôm nay khi sửa ngày cũ
    env25.localStorage.setItem('medward_cleared_date_all', todayIso);
    env25.localStorage.setItem('medward_cleared_date_doc_dongnh', todayIso);
    svc._clearIntentionalEmptyFlag(yesterdayIso, { id: 'doc_dongnh', username: 'dongnh' });
    assert.strictEqual(env25.localStorage.getItem('medward_cleared_date_all'), todayIso, 'Sửa ngày cũ không được xóa cờ cleared_date_all của hôm nay');
    assert.strictEqual(env25.localStorage.getItem('medward_cleared_date_doc_dongnh'), todayIso, 'Sửa ngày cũ không được xóa cờ cleared_date của bác sĩ cho hôm nay');
    svc._clearIntentionalEmptyFlag(todayIso, { id: 'doc_dongnh', username: 'dongnh' });
    assert.strictEqual(env25.localStorage.getItem('medward_cleared_date_doc_dongnh'), null, 'Lưu vào đúng ngày hôm nay phải gỡ cờ cleared_date hôm nay');

    // 25c. flushPendingRealtimePatches tồn tại và được gọi khi đóng Modal chi tiết
    assert.strictEqual(typeof pc.flushPendingRealtimePatches, 'function', 'PatientController phải có flushPendingRealtimePatches()');
    const rtId = 'ffffffff-ffff-4fff-8fff-000000000025';
    pc.patientList = [{ id: rtId, report_date: todayIso, ten: 'BN TEST RT', doctor_id: 'doc_dongnh', version: 1 }];
    pc.pendingRealtimePatches = [{
      eventType: 'UPDATE',
      new: { id: rtId, report_date: todayIso, ten: 'BN TEST RT DA CAP NHAT', doctor_id: 'doc_dongnh', is_deleted: false, version: 2, updated_at: new Date().toISOString() }
    }];
    pc.closePatientDetailModal();
    assert.strictEqual(pc.pendingRealtimePatches.length, 0, 'closePatientDetailModal phải flush hết pendingRealtimePatches');
    assert.strictEqual(pc.patientList[0].ten, 'BN TEST RT DA CAP NHAT', 'Dữ liệu Realtime trong hàng đợi phải được áp dụng ngay khi đóng Modal');

    // 25d. changeReportDate phải gọi flushPendingAutoSaves trước khi đổi currentDate
    let flushedBeforeDate = null;
    const origFlush = pc.flushPendingAutoSaves.bind(pc);
    const origReload = pc.reloadFromSource.bind(pc);
    pc.currentDate = pc.getTodayDMY();
    pc.flushPendingAutoSaves = async () => {
      flushedBeforeDate = pc.currentDate;
      return origFlush();
    };
    pc.reloadFromSource = async () => ({ fromCloud: false });
    await pc.changeReportDate(yesterdayIso);
    assert.strictEqual(flushedBeforeDate, pc.getTodayDMY(), 'changeReportDate phải flush autosave với ngày cũ trước khi đổi currentDate');
    pc.flushPendingAutoSaves = origFlush;
    pc.reloadFromSource = origReload;

    console.log('✓ Test 25: Chặn phiên anonymous Auth, bảo toàn cờ cleared_date, flush Realtime khi đóng Modal & flush autosave khi đổi ngày: PASS');
  }

  console.log('\n🎉 TẤT CẢ 25 BỘ KIỂM THỬ ĐỒNG BỘ & CHUYỂN NGÀY MỚI ĐỀU ĐẠT 100%!');
})().catch((err) => {
  console.error('❌ Test sync thất bại:', err);
  process.exit(1);
});
