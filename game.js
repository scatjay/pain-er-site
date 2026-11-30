/* 痛點急診室：外殼（登入、選角色、大廳）。房間裡的遊戲在 room.js。
   資料層是本機（localStorage＋分頁間廣播），跨電腦同步與校信箱／Gmail 綁定要等新的獨立 Firebase 專案。 */
(function () {
  'use strict';
  /* 10-13：任何一支程式檔沒載到（網路不穩時會發生），整頁會壞掉而且沒有任何訊息。先檢查，缺了就請使用者重新整理。 */
  (function () {
    var need = ['ERG_CORE', 'ERG_AVATAR', 'ERG_CHARS', 'ERG_CHECKPOINTS', 'ERG_LOGIC', 'ERG_CASES', 'ERG_LAYOUT', 'ERG_PERSONAS', 'ERG_DATA'], miss = need.filter(function (k) { return !window[k]; });
    if (!miss.length) return;
    var d = document.createElement('div'); d.id = 'loadFail'; d.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:#fff;color:var(--ink-fixed);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;font-size:var(--fs-4)';
    d.innerHTML = '<b>頁面沒有載入完整</b><div>可能是網路不穩。請按下面的按鈕重新整理。</div>'; var b = document.createElement('button'); b.textContent = '重新整理'; b.onclick = function () { location.reload(); }; d.appendChild(b);
    (document.body || document.documentElement).appendChild(d); if (window.console) console.error('缺少程式檔：' + miss.join(', '));
    throw new Error('頁面沒有載入完整：' + miss.join(', '));
  })();
  var CORE = window.ERG_CORE, AV = window.ERG_AVATAR, CH = window.ERG_CHARS, CP = window.ERG_CHECKPOINTS, L = window.ERG_LOGIC;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* 這個單元（衛教簡訊微專題）三個班、三週共用同一個場次，進度才能跨天接著做。
     10-13 以前是「每天一個場次」：隔天大廳就看不到前一天的房間、檢核點歸零。下一個單元要重新開始時改這個值（資料庫規則只允許 ER-八位數字）。
     老師後台 teacher.html 與 tools/er_ops.py 也用同一個值，要一起改。 */
  var UNIT_SESS = 'ER-20261013';
  function sess() {
    /* 測試用（只在本機伺服器有效）：?tsess=NAME ⇒ 場次 ER-TEST-NAME。測試開的房間、聊天、名單都不會出現在當天上課的場次裡。 */
    var ts = (location.search.match(/[?&]tsess=([A-Za-z0-9]{1,12})/) || [])[1];
    if (ts && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return 'ER-TEST-' + ts;
    return UNIT_SESS;
  }

  /* 三班輪播展示（老師專用，?demo=rotate，邏輯在 demo_rotate.js）：資料層換成記憶體（不碰 localStorage、不連 Firebase 資料庫），所有寫入都被擋下 */
  var DEMO = /[?&]demo=rotate/.test(location.search);
  function memWin() { var m = {}; return { Date: Date, console: window.console, localStorage: { getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; }, key: function (i) { return Object.keys(m)[i] || null; }, get length() { return Object.keys(m).length; } } }; }
  var data = CORE.makeData(DEMO ? memWin() : window), DB = data.DB, ONLINE = false;
  /* 線上模式：有 Firebase 設定、SDK 載入成功、網址沒有 ?local=1 ⇒ 資料層換成 remote_db（同介面）。否則維持本機。 */
  (function () {
    try {
      if (DEMO || /[?&]local=1/.test(location.search) || !window.ERG_FB || !window.firebase || !window.ERG_REMOTE) return;
      if (!firebase.apps || !firebase.apps.length) firebase.initializeApp(window.ERG_FB);
      var fdb = firebase.database(), root = fdb.ref('er/' + sess());
      DB = window.ERG_REMOTE.makeRemoteDb({ root: root, sess: sess(), deferred: true, notify: data.fire, log: function (m) { if (/🔴/.test(m)) console.error('[remote_db]', m); else console.warn('[remote_db]', m); }, me: function () { var A = window.ERG_APP; return A && A.me ? A.me.sid : null; } });   /* deferred：登入後才掛監聽（規則要 auth） */
      data.DB = DB; ONLINE = true;
      /* 省連線：分頁被收到背景超過 60 秒就斷線，回到前景再連（免費方案同時連線上限 100；手機切去別的 App 也算背景） */
      var offT = null;
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) { offT = setTimeout(function () { try { fdb.goOffline(); } catch (e) {} }, 60000); }
        else { clearTimeout(offT); if (!window.ERG_KICKED) { try { fdb.goOnline(); } catch (e) {} } }
      });
      /* 連線狀態：給介面用（訪談面板看 daemon 心跳也靠它） */
      fdb.ref('.info/connected').on('value', function (s) { window.ERG_ONLINE_STATE = !!s.val(); data.fire('online'); });
      /* 代理程式節點很小：心跳、模型、liveNow（上課時段或老師手動開放才 true）。沒有 liveNow 欄位（舊版代理程式）視為開放 */
      /* 10-19：只聽四個很小的欄位（心跳、liveNow、上限原因與一句話），不再聽整個 er/_daemon；guard 其他欄位（花費、觸發次數…）只給老師後台，免得每 15 秒推給每位學生 */
      var dm = { liveNow: undefined, reason: '', msg: '' }, dmGot = {};
      function pushDaemon() { window.ERG_DAEMON_HB = Number(dm.heartbeat || 0); window.ERG_LIVE_OPEN = dm.liveNow === undefined ? true : !!dm.liveNow; window.ERG_LIVE_GUARD = (dm.reason === 'day_cap' || dm.reason === 'week_cap') ? { reason: dm.reason, msg: String(dm.msg || '') } : null; data.fire('daemon'); }
      [['heartbeat', 'er/_daemon/heartbeat'], ['liveNow', 'er/_daemon/liveNow'], ['reason', 'er/_daemon/guard/reason'], ['msg', 'er/_daemon/guard/msg']].forEach(function (kv) {
        fdb.ref(kv[1]).on('value', function (s) { var v = s.val(); dm[kv[0]] = (v === null && kv[0] === 'liveNow') ? undefined : v; dmGot[kv[0]] = 1; if (dmGot.heartbeat && dmGot.liveNow) pushDaemon(); /* 心跳與 liveNow 都到了才通知，避免先閃一下「連不上」 */ });
      });
    } catch (e) { console.error('Firebase 啟動失敗，改用本機資料層', e); DB = data.DB; ONLINE = false; }
  })();
  var CASELIST = window.ERG_CASES.build(window.ERG, window.ERG_LAYOUT, window.ERG_PERSONAS, window.ERG_DATA).list;
  function caseMeta(id) { for (var i = 0; i < CASELIST.length; i++) if (CASELIST[i].meta.id === id) return CASELIST[i].meta; return CASELIST[0].meta; }

  var APP = window.ERG_APP = { DB: DB, data: data, storage: data.storage, online: ONLINE, me: { sid: null, cls: null, profile: null }, SESS: sess(), $: $, esc: esc,
    CASELIST: CASELIST, caseMeta: caseMeta, enterLobby: enterLobby, show: show, lit: 0, evaluate: evaluateAll,
    /* 11-02 模式（新手／專家，ui_level_ui.js）要用的：大廳重畫、進房、故事板進度、往週還差幾項 */
    demo: DEMO, renderLobby: function () { return renderLobby(); }, joinCode: function (c) { return joinCode(c); },
    w8Data: function () { return (typeof W8P !== 'undefined' && W8P.sid === APP.me.sid) ? W8P.data : null; },
    pastLeft: function () { try { var e = evaluateAll(), ev = window.ERG_WEEK2 ? window.ERG_WEEK2.evaluate(week2Ctx()) : { total: 0, lit: 0 }, rv = reviewState(GUIDE.r); return (e ? e.ev.total - e.ev.lit : 0) + (ev.total - ev.lit) + (rv.k === 'ok' ? 0 : 1); } catch (x) { return null; } } };

  function show(id) {
    ['login', 'avatar', 'lobby'].forEach(function (s) { $(s).classList.toggle('on', s === id); });
    $('game').classList.toggle('on', id === 'game');
  }

  /* ───── 檢核點（跨房間）───── */
  /* 11-30 王韋杰「勘查卡六張卻 0/3」：畫布還沒從雲端讀回（或讀取丟例外）時，原本一律當成「沒有卡」→ 顯示 0/3。
     現在這種房間不算 0，改在 flags.pending 記下，畫面顯示「讀取中」，下一輪重畫（大廳、房內每幾秒會重畫）讀完就補上。 */
  function markersByRoom(flags) {
    var out = {};
    DB.listRooms(APP.SESS).forEach(function (r) {
      var full = null; try { full = DB.getRoom(r.code); } catch (e) {}
      if (!full || !full.members || !full.members[APP.me.sid]) return;      /* 別人的房間不必讀畫布（也就不會去訂閱它） */
      if (flags && DB.sceneReady && !DB.sceneReady(r.code)) flags.pending = true;
      try { out[r.code] = L.listMarkers(DB.getScene(r.code).concat(CORE.mcardEls(DB.getRoom(r.code)))).map(function (m) { return { id: m.id, type: m.type, author: m.author, refs: m.refs }; }); } catch (e) { out[r.code] = []; if (flags) flags.pending = true; try { console.warn('markersByRoom', r.code, e); } catch (x) {} }
    });
    return out;
  }
  function evaluateAll() {
    var sid = APP.me.sid; if (!sid) return null;
    var rooms = DB.listRooms(APP.SESS).map(function (r) { return DB.getRoom(r.code); });
    var mine = rooms.filter(function (r) { return String(r.host) === String(sid) && r.members && r.members[sid]; });
    var meta = function (id) { return caseMeta(id || 'sms'); };   /* 10-27：每間房用自己的案例（再設計方向清單才對得上） */
    var flags = { pending: false };
    var st = CORE.checkpointState(DB, APP.SESS, sid, APP.me.profile, markersByRoom(flags), meta);
    var ev = CP.evaluate(st);
    APP.lit = ev.lit;
    return { state: st, ev: ev, meta: meta, pending: flags.pending };
  }

  /* ───── 登入 ─────
     線上模式：Google 登入（校信箱或 Gmail）→ 第一次要綁定姓名＋學號＋班級（存 er/users/{uid}）→ 之後只要登入。
     本機模式（?local=1，測試用）：直接填學號進入，沒有 Google。 */
  var AUTH = null, isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  function finishLogin(sid, cls, email, name, uid) {
    APP.me.sid = sid; APP.me.cls = cls; try { syncMats(); } catch (e) {} APP.me.email = email; APP.me.name = name || ''; APP.me.uid = uid || null;
    var prof = CORE.getProfile(APP.storage, sid);
    if (!prof) { var d = AV.defaultFor(sid); prof = { sid: sid, cls: cls, avatar: d, speed: '標準', chosen: false, sound: true }; }
    prof.cls = cls; prof.email = email; prof.name = name || prof.name || ''; APP.me.profile = prof; CORE.saveProfile(APP.storage, sid, prof);
    /* 線上模式：把學號、班級、信箱登記到 er/{sess}/profiles，老師頁面與審查寄信用 */
    if (ONLINE) { try { firebase.database().ref('er/' + APP.SESS + '/profiles/' + sid).update({ cls: cls, email: email, name: name || '', uid: uid || '', t: Date.now(), ua: isMobile ? 'mobile' : 'desktop' }); } catch (e) { console.warn(e); } }
    if (ONLINE && DB.attach) DB.attach();
    try { sessionStorage.setItem('erg2_sid', sid); sessionStorage.setItem('erg2_cls', cls); } catch (e) {}
    $('loginErr').textContent = '';
    try { if (window.ERG_UILV_UI) window.ERG_UILV_UI.boot({ sid: sid, sess: APP.SESS, online: ONLINE, demo: DEMO, cls: cls }); } catch (e) { console.error('模式設定啟動失敗', e); }   /* 11-02：沒選過＝專家（畫面不變） */
    claimDevice(sid, function () { if (!prof.chosen) openAvatar(true); else enterLobby(); });
  }

  /* ───── 同一個帳號一次只能在一個地方使用（楊老師 10-12 裁示）─────
     er/{場次}/active/{學號} = { dev, ua, t }。dev 是這個分頁的代號（存在 sessionStorage，重新整理不變）。
     進來時如果別的 dev 還在，就問要不要改用這裡；改用之後，另一邊的監聽會看到 dev 換人，自己停下來（斷線、不再存檔）。
     斷線時由伺服器把節點拿掉（onDisconnect），所以節點還在＝另一邊真的還連著。 */
  var DEV = (function () { var d = null; try { d = sessionStorage.getItem('erg_dev'); if (!d) { d = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('erg_dev', d); } } catch (e) {} return d || Math.random().toString(36).slice(2, 10); })();
  var activeRef = null, KICKED = false;
  function sysOverlay(html) {
    var o = $('sysOverlay');
    if (!o) { o = document.createElement('div'); o.id = 'sysOverlay'; o.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:rgba(16,25,31,.78);display:flex;align-items:center;justify-content:center;padding:16px'; document.body.appendChild(o); }
    o.innerHTML = '<div class="card" style="max-width:440px;width:100%;margin:0">' + html + '</div>'; o.style.display = 'flex'; return o;
  }
  function hideOverlay() { var o = $('sysOverlay'); if (o) o.style.display = 'none'; }
  /* 10-13 楊老師：「我的帳號讓我可以多個地方登入」（上課時投影、手機、另一台電腦同時開）。
     只認登入的 Google 信箱，不認學號——學生把學號打成 TEACHER 也沒用。這些帳號不登記 active：不會把別台踢掉，也不會被踢。
     代價：兩台同時在同一間房操作時，後存的會蓋掉先存的（位置、筆記）。 */
  var MULTI_LOGIN = ['scatjay@gmail.com'];
  function multiLoginOk() { try { var u = firebase.auth().currentUser; return !!(u && u.email && MULTI_LOGIN.indexOf(String(u.email).toLowerCase()) >= 0); } catch (e) { return false; } }
  function claimDevice(sid, proceed) {
    if (!ONLINE || multiLoginOk()) { proceed(); return; }
    var fdb = firebase.database(); activeRef = fdb.ref('er/' + APP.SESS + '/active/' + sid);
    function mine() { return { dev: DEV, ua: isMobile ? 'mobile' : 'desktop', t: firebase.database.ServerValue.TIMESTAMP }; }
    function take() {
      hideOverlay();
      activeRef.onDisconnect().remove(); activeRef.set(mine());
      activeRef.on('value', function (s) {
        var v = s.val(); if (KICKED) return;
        if (v && v.dev && v.dev !== DEV) { kicked(); return; }
        if (!v && window.ERG_ONLINE_STATE !== false) { activeRef.onDisconnect().remove(); activeRef.set(mine()); }   /* 斷線重連後節點被伺服器拿掉了：重新登記 */
      });
      proceed();
    }
    activeRef.once('value').then(function (s) {
      var v = s.val();
      if (v && v.dev && v.dev !== DEV) {
        sysOverlay('<b style="font-size:var(--fs-4)">這個帳號已經在另一個地方開著</b><p style="margin:8px 0">另一邊是' + (v.ua === 'mobile' ? '手機' : '電腦') + '。同一個帳號一次只能在一個地方使用。</p>' +
          '<div class="row"><button id="devTake">改用這裡</button><button class="ghost" id="devCancel">取消</button></div><p class="muted" style="font-size:var(--fs-1);margin:8px 0 0">按「改用這裡」之後，另一邊會停下來，並顯示「已在別的地方登入」。進度存在雲端，不會不見。</p>');
        $('devTake').onclick = take; $('devCancel').onclick = function () { hideOverlay(); if ($('logoutBtn')) $('logoutBtn').click(); };
      } else take();
    }, function () { take(); });
  }
  function kicked() {
    KICKED = true; window.ERG_KICKED = true;
    var fdb = firebase.database(), off = function () { try { fdb.goOffline(); } catch (e) {} };
    /* 先取消「斷線時刪除」再斷線：那個節點現在是另一邊的，不能被這一邊斷線時順手刪掉 */
    try { activeRef.off(); activeRef.onDisconnect().cancel(off); } catch (e) { off(); }
    setTimeout(off, 1500);
    sysOverlay('<b style="font-size:var(--fs-4)">這個帳號剛剛在另一個地方登入了</b><p style="margin:8px 0">同一個帳號一次只能在一個地方使用，所以這裡已經停止，不會再存檔。你的進度在雲端，另一邊接著做就可以。</p><div class="row"><button id="devBack">改回這裡使用</button></div>');
    $('devBack').onclick = function () { location.reload(); };
  }
  function readBindForm() {
    var sid = $('sidInput').value.trim(), cls = $('clsInput').value, name = ($('nameInput') ? $('nameInput').value.trim() : '');
    if (!CORE.validSid(sid)) { $('loginErr').textContent = '學號要 3 到 16 個英文字母或數字'; return null; }
    if (ONLINE && !name) { $('loginErr').textContent = '請填姓名'; return null; }
    return { sid: sid, cls: cls, name: name };
  }
  function doLogin() {   /* 本機模式 */
    var f = readBindForm(); if (!f) return;
    var email = ($('emailInput') ? $('emailInput').value.trim() : '') || (f.sid.toLowerCase() + '@office.stust.edu.tw');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('loginErr').textContent = '信箱格式不對'; return; }
    finishLogin(f.sid, f.cls, email, f.name, null);
  }
  function setAuthUi(step) {   /* 'google' | 'bind' | 'local' */
    $('authStep').style.display = step === 'google' ? '' : 'none';
    $('bindForm').style.display = step === 'google' ? 'none' : '';
    $('emailLabel').style.display = step === 'local' ? '' : 'none';
    $('bindIntro').style.display = step === 'bind' ? '' : 'none';
    $('bindEmail').style.display = step === 'bind' ? '' : 'none';
    $('loginBtn').textContent = step === 'bind' ? '綁定並進入' : '進入';
    if ($('bindLogout')) $('bindLogout').style.display = step === 'bind' ? '' : 'none';   /* 登入錯帳號時可以直接換 */
  }
  function authMsg(t) { $('authMsg').textContent = t; }
  document.addEventListener('click', function (e) { var b = e.target && e.target.closest ? e.target.closest('[data-logout]') : null; if (b && $('logoutBtn')) $('logoutBtn').click(); });
  function explainAuth(e) {
    var c = (e && e.code) || '';
    authMsg(c === 'auth/operation-not-allowed' ? 'Google 登入還沒開通，請告訴老師。' :
      (c === 'auth/popup-blocked' || c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') ? (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ? '登入視窗被擋或被關掉了。請再按一次「用 Google 登入」，等視窗跳出來選帳號。' : '登入視窗被擋或被關掉了，再按一次會改用整頁跳轉登入。') :
      c === 'auth/unauthorized-domain' ? '這個網址還沒加進授權網域，請告訴老師。' :
      c === 'auth/network-request-failed' ? '網路連不上，請檢查連線後再試。' : ('登入失敗：' + (e && e.message ? e.message : e)));
    console.warn('auth', e);
  }
  if (ONLINE) {
    AUTH = firebase.auth(); setAuthUi('google');
    var provider = function () { var p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; };
    /* 登入方式（10-12 改）：手機也先用彈出視窗。整頁跳轉（redirect）在本站行不通——登入網域是 firebaseapp.com、網站在 github.io，
       手機 Chrome 與 Safari 會擋跨網域的登入資料，跳回來等於沒登入而且不報錯。跳轉只留作彈出視窗被擋時的備援，並記旗標以便回來後說明。 */
    var redirFail = false;
    var triedPopup = false, INAPP = /Line\/|FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|; wv\)/i.test(navigator.userAgent);
    var inappMsg = '這是 App 內建的瀏覽器（例如 LINE、FB），Google 不允許在這裡登入。請點右上角選單「用預設瀏覽器開啟」，或把網址貼到 Chrome／Safari。';
    function goRedirect() { try { sessionStorage.setItem('erg_redir', '1'); } catch (e) {} AUTH.signInWithRedirect(provider()).catch(explainAuth); }
    var PHONE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    var popupHelp = '瀏覽器擋住了 Google 的登入視窗。請再按一次「用 Google 登入」。還是沒有跳出來：iPhone 到「設定 → Safari」把「阻擋彈出式視窗」關掉再回來按，或改用 Chrome 開這個網址。';
    if (INAPP) authMsg(inappMsg);
    /* 10-29 陳安柔：故事板按「回去訪談」整頁跳到大廳，Firebase 還在還原登入的那一兩秒，畫面先停在『用 Google 登入』，看起來像要重新登入。還原完成之前先說明、鈕先停用。 */
    if (!INAPP) { $('googleBtn').disabled = true; authMsg('正在確認你有沒有登入過…（不用重新登入，請稍等）'); }
    $('googleBtn').onclick = function () {
      if (INAPP) { authMsg(inappMsg); return; }
      authMsg('登入中…（會跳出 Google 的視窗）');
      /* 10-13 上課中 iPhone 實際發生：第二次按登入會改走整頁跳轉，iPhone 跳到 Google 的錯誤頁「Unable to process request due to missing initial state」就卡住。
         手機一律不走整頁跳轉（本站跨網域，跳轉在手機上本來就不會成功）；視窗被擋就說明怎麼打開，讓他再按一次。電腦才保留跳轉當備援。 */
      if (triedPopup && !PHONE) { goRedirect(); return; }
      triedPopup = true;
      AUTH.signInWithPopup(provider()).catch(function (e) { var c = (e && e.code) || ''; if (c === 'auth/popup-blocked' || c === 'auth/operation-not-supported-in-this-environment') { if (PHONE) authMsg(popupHelp); else goRedirect(); } else explainAuth(e); });
    };
    var redirBack = false; try { redirBack = sessionStorage.getItem('erg_redir') === '1'; sessionStorage.removeItem('erg_redir'); } catch (e) {}
    AUTH.getRedirectResult().then(function (r) { if (redirBack && !(r && r.user) && !AUTH.currentUser) { redirFail = true; authMsg('跳轉登入在這個瀏覽器沒有成功（瀏覽器擋了跨網站的登入資料）。請再按一次登入並允許彈出視窗；還是不行就改用 Chrome 或 Safari 開這個網址。'); } }).catch(explainAuth);
    if (/[?&]anon=1/.test(location.search)) AUTH.signInAnonymously().catch(explainAuth);   /* 測試用：匿名帳號走綁定流程 */
    /* 測試用（只在本機伺服器有效）：?devsid=XXX 直接以該學號進入線上模式，不經 Google */
    var devsid = (location.search.match(/[?&]devsid=([A-Za-z0-9_-]{3,16})/) || [])[1];
    if (devsid && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) { var go = function () { finishLogin(devsid, '其他', devsid.toLowerCase() + '@test.local', '測試' + devsid, (AUTH.currentUser || {}).uid || null); }; AUTH.signInAnonymously().then(go, function () { go(); }); }
    AUTH.onAuthStateChanged(function (user) {
      $('googleBtn').disabled = false;
      if (!user) { setAuthUi('google'); if (!INAPP && !redirFail && !redirBack) authMsg(''); show('login'); return; }
      var email = user.email || ('anon-' + user.uid.slice(0, 6) + '@test.local');
      firebase.database().ref('er/users/' + user.uid).once('value', function (s) {
        var rec = s.val();
        if (rec && rec.sid) { finishLogin(rec.sid, rec.cls || '其他', email, rec.name, user.uid); return; }
        setAuthUi('bind'); $('bindEmail').textContent = '登入帳號：' + email;
        if ($('nameInput') && !$('nameInput').value) $('nameInput').value = user.displayName || '';
        if (!$('sidInput').value && /^[a-z0-9]+@office\.stust\.edu\.tw$/i.test(email)) $('sidInput').value = email.split('@')[0];
        /* 老師自己用前台：自動帶老師的綁定值（也可以改） */
        if (email === 'scatjay@gmail.com') { if (!$('sidInput').value) $('sidInput').value = 'TEACHER'; if (!$('nameInput').value) $('nameInput').value = '楊老師'; $('clsInput').value = '其他'; }
        $('loginBtn').onclick = function () {
          var f = readBindForm(); if (!f) return;
          var rec2 = { sid: f.sid, name: f.name, cls: f.cls, email: email, t: Date.now() };
          var idxRef = firebase.database().ref('er/sidIndex/' + f.sid);
          $('loginBtn').disabled = true;
          idxRef.once('value').then(function (ix) {
            var o = ix.val();
            if (o && o.uid && o.uid !== user.uid) {      /* 這個學號已經綁在別的 Google 帳號上：多半是打錯學號，或是之前用另一個帳號登入過 */
              var em = String(o.email || ''), at = em.indexOf('@'), masked = at > 2 ? em.slice(0, 2) + '***' + em.slice(at) : '另一個帳號';
              $('loginErr').textContent = '學號 ' + f.sid + ' 已經綁在 ' + masked + '。請確認學號有沒有打錯；如果那是你之前用過的帳號，請登出後改用它登入，或請老師解除綁定。';
              $('loginBtn').disabled = false; return null;
            }
            return firebase.database().ref('er/users/' + user.uid).set(rec2).then(function () {
              idxRef.set({ uid: user.uid, email: email, name: f.name, t: rec2.t });
              $('loginBtn').disabled = false; finishLogin(f.sid, f.cls, email, f.name, user.uid);
            });
          }).catch(function (e) { $('loginBtn').disabled = false; $('loginErr').textContent = '綁定失敗：' + e.message; });
        };
      }, function (e) { $('loginErr').textContent = '讀取綁定資料失敗：' + e.message; setAuthUi('bind'); });
    });
    $('logoutBtn').onclick = function () { try { sessionStorage.removeItem('erg2_sid'); } catch (e) {} APP.me = { sid: null, cls: null, profile: null }; AUTH.signOut().then(function () { show('login'); }); };
  } else {
    setAuthUi('local');
    $('loginBtn').onclick = doLogin;
    $('sidInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
    $('logoutBtn').onclick = function () { try { sessionStorage.removeItem('erg2_sid'); } catch (e) {} APP.me = { sid: null, cls: null, profile: null }; show('login'); };
    try { var s0 = DEMO ? null : sessionStorage.getItem('erg2_sid'); if (s0) { $('sidInput').value = s0; $('clsInput').value = sessionStorage.getItem('erg2_cls') || '二甲'; var p0 = CORE.getProfile(APP.storage, s0); if (p0 && p0.email && $('emailInput')) $('emailInput').value = p0.email; setTimeout(doLogin, 0); } } catch (e) {}
    /* 打學號時自動帶出校信箱；學生要改 Gmail 再自己改 */
    if ($('emailInput')) $('sidInput').addEventListener('input', function () { var e = $('emailInput'); if (!e.dataset.touched) e.value = $('sidInput').value.trim().toLowerCase() + '@office.stust.edu.tw'; });
    if ($('emailInput')) $('emailInput').addEventListener('input', function () { $('emailInput').dataset.touched = '1'; });
  }

  /* ───── 選角色 ───── */
  var avDraft = null, avFirst = false, avStageNote = null;
  function charSvg(look, i, mood) { return CH.character(AV.toCharLook(look), { seed: i || 3, mood: mood || 'idle', size: 1.25 }); }
  /* 11-04 階段造型：階段訊號在這裡組好交給 AV.stageOf（avatar.js 不碰資料庫）。階段只升不降，最高階段記在本機，避免資料還沒讀回來時暫時掉階。 */
  function stageSignals() {
    var sg = { sbFilled: 0, dirPicked: false, rowsDecided: 0, pxAch: window.ERG_MY_PX_ACH || [] };
    try { ((window.ERG_MY_SBD && window.ERG_MY_SBD.rooms) || []).forEach(function (rm) { var c = rm.mine || {}; Object.keys(c).forEach(function (k) { var x = c[k] || {}; if (String(x.what || '').trim() || String(x.think || '').trim()) sg.sbFilled += 1; }); }); } catch (e) {}
    try { if ((window.ERG_MY_SB_ACH || []).length) sg.sbFilled = Math.max(sg.sbFilled, 1); } catch (e) {}
    try { var docs = window.ERG_MY_PX_DOC || {}; Object.keys(docs).forEach(function (cid) { var d = docs[cid] || {}; if (d.dir && d.dir.pick) sg.dirPicked = true; var rows = d.rows || []; (Array.isArray(rows) ? rows : Object.keys(rows).map(function (k) { return rows[k]; })).forEach(function (r) { if (r && String(r.decide || '').trim()) sg.rowsDecided += 1; }); }); } catch (e) {}
    return sg;
  }
  function stageStore(key, val) { try { if (val === undefined) return Number(window.localStorage.getItem(key)) || 1; window.localStorage.setItem(key, String(val)); } catch (e) {} return 1; }
  APP.stage = function () { var st = AV.stageOf(stageSignals()), k = 'erg_stage_' + (APP.me && APP.me.sid), mx = stageStore(k); if (st > mx) { stageStore(k, st); mx = st; } return mx; };
  /* 走到新階段時回傳 { stage, labels }（並記下已通知）；沒有新階段回傳 null */
  APP.stageNotice = function () {
    var st = APP.stage(), k = 'erg_stageseen_' + (APP.me && APP.me.sid), seen = stageStore(k);
    if (st <= seen) return null;
    stageStore(k, st); return { stage: st, labels: AV.newlyUnlocked({ stage: seen }, { stage: st }).map(function (u) { return u.label; }) };
  };
  APP.progress = function () { var pr = (APP.me && APP.me.profile && APP.me.profile.progress) || {}; return { lit: APP.lit || 0, badges: pr.badges || 0, ask: pr.ask || 1, ctx: pr.ctx || 1, stage: APP.stage() }; };
  function openAvatar(first) {
    avFirst = !!first; var ev = evaluateAll(); APP.lit = ev ? ev.ev.lit : 0;
    avDraft = CORE.clone(APP.me.profile.avatar); avStageNote = APP.stageNotice(); show('avatar'); renderAvatar();
  }
  function renderAvatar() {
    var look = avDraft.look, lit = APP.progress ? APP.progress() : APP.lit, litN = AV.prog(lit).lit;
    window.ERG_AVATAR_DRAFT = avDraft; setTimeout(function () { if (window.ERG_AVATAR3D) window.ERG_AVATAR3D.render(avDraft); }, 0);   /* 3D 視圖（?view=3d）的角色預覽用；沒載入 view3d.js 時沒有作用 */
    $('avPreview').innerHTML = charSvg(look, 7) + '<div style="font-weight:900;margin-top:4px">' + esc(APP.me.sid) + '</div>';
    $('avGrid').innerHTML = AV.PRESETS.map(function (p, i) {
      return '<button class="avCard' + (avDraft.preset === p.id ? ' on' : '') + '" data-preset="' + p.id + '">' + charSvg(p.look, i + 1) + '<div style="font-size:var(--fs-1);font-weight:900">' + esc(p.name) + '</div></button>';
    }).join('');
    Array.prototype.forEach.call($('avGrid').querySelectorAll('[data-preset]'), function (b) {
      b.onclick = function () { var p = AV.preset(b.getAttribute('data-preset')); avDraft = { preset: p.id, look: CORE.clone(p.look) }; renderAvatar(); };
    });
    var P0 = AV.prog(lit), html = '<div style="grid-column:1/-1"><div style="font-size:var(--fs-2);font-weight:900">階段造型　<span class="muted" style="font-weight:700;font-size:var(--fs-1)">目前第 ' + P0.stage + ' 階段・' + esc(AV.stageName(P0.stage)) + '（走得越遠，樣式差越多）</span></div>' +
      (avStageNote ? '<div id="avStageNew" role="status" style="margin:6px 0;padding:8px 10px;border:var(--bw-s) solid var(--ink);border-radius:var(--r-m);background:var(--yellow);color:var(--ink-fixed);font-weight:900">你走到第 ' + avStageNote.stage + ' 階段「' + esc(AV.stageName(avStageNote.stage)) + '」，解鎖新造型：' + esc(avStageNote.labels.join('、')) + '</div>' : '') +
      '<div style="display:flex;flex-wrap:wrap;gap:var(--s2);margin-top:6px">' + AV.stageLooks(lit).map(function (g) {
        return '<button class="avCard' + (g.locked ? ' lock' : '') + '" data-stagelook="' + g.id + '" style="width:104px;min-height:48px;' + (g.locked ? 'opacity:.5' : '') + '"' + (g.locked ? ' disabled title="' + esc(g.hint) + '"' : '') + '>' +
          (g.locked ? '<div style="font-size:30px;line-height:82px">🔒</div>' : charSvg(AV.applyStage(look, g.id), 21 + g.stage)) +
          '<div style="font-size:var(--fs-1);font-weight:900">' + esc(g.name) + '</div>' +
          (g.locked ? '<div class="muted" style="font-size:var(--fs-1)">' + esc(g.hint) + '</div>' : '') + '</button>';
      }).join('') + '</div></div>';
    ['head', 'body', 'hair', 'eyes', 'mouth', 'prop', 'cloth', 'pattern', 'cheek'].forEach(function (part) {
      html += '<div><div style="font-size:var(--fs-2);font-weight:900">' + AV.LABEL[part] + '</div><div class="partRow">' +
        AV.options(part, lit).map(function (o) {
          return '<button class="opt pill' + (look[part] === o.value ? ' on' : '') + (o.locked ? ' lock' : '') + '" data-part="' + part + '" data-val="' + esc(o.value) + '"' + (o.locked ? ' disabled title="' + esc(o.hint) + '"' : '') + '>' + esc(o.name) + (o.locked ? ' 🔒' : '') + '</button>';
        }).join('') + '</div></div>';
    });
    [['skin', '膚色'], ['outfit', '衣服顏色']].concat(look.hair === 'cap' || look.hair === 'beanie' || look.hair === 'beret' || look.hair === 'bandana' || look.cloth === 'cape' ? [['capColor', '帽子與披風顏色']] : []).concat(['bun', 'pony', 'long', 'spiky', 'bob', 'afro', 'twinbuns'].indexOf(look.hair) >= 0 ? [['hairColor', '髮色']] : []).forEach(function (pc) {
      html += '<div><div style="font-size:var(--fs-2);font-weight:900">' + pc[1] + '</div><div class="partRow">' + AV.options(pc[0], lit).map(function (o) {
        return '<button class="sw' + (look[pc[0]] === o.value ? ' on' : '') + '" style="background:' + o.value + (o.locked ? ';opacity:.35' : '') + '" data-part="' + pc[0] + '" data-val="' + esc(o.value) + '"' + (o.locked ? ' disabled' : '') + ' aria-label="' + pc[1] + ' ' + o.value + '"></button>';
      }).join('') + '</div></div>';
    });
    $('avParts').innerHTML = html; avStageNote = null;
    Array.prototype.forEach.call($('avParts').querySelectorAll('[data-stagelook]'), function (b) {
      b.onclick = function () { try { var nx = AV.applyStage(avDraft.look, b.getAttribute('data-stagelook')); var v = AV.validate(nx, lit); if (!v.ok) throw new Error(v.errors[0].msg); avDraft.look = nx; avDraft.preset = ''; $('avErr').textContent = ''; renderAvatar(); } catch (e) { $('avErr').textContent = e.message; } };
    });
    Array.prototype.forEach.call($('avParts').querySelectorAll('[data-part]'), function (b) {
      b.onclick = function () { try { avDraft.look = AV.set(avDraft.look, b.getAttribute('data-part'), b.getAttribute('data-val'), lit); avDraft.preset = ''; $('avErr').textContent = ''; renderAvatar(); } catch (e) { $('avErr').textContent = e.message; } };
    });
    var P = AV.prog(lit), left = AV.UNLOCKS.filter(function (u) { return !AV.met(u, P); }), next = left[0];
    $('avUnlockInfo').textContent = '已點亮 ' + P.lit + ' 個檢核點、拿到 ' + P.badges + ' 個成就、探問 Lv.' + P.ask + '、情境感知 Lv.' + P.ctx + '、第 ' + P.stage + ' 階段' + (left.length ? '；還有 ' + left.length + ' 個外觀沒解鎖，例如「' + next.label + '」（' + AV.hint(next).replace('才能用', '解鎖') + '）' : '；外觀全部解鎖');
  }
  $('avRandom').onclick = function () { avDraft = { preset: '', look: AV.randomize(String(Date.now()), APP.progress ? APP.progress() : APP.lit) }; renderAvatar(); };
  $('avDone').onclick = function () {
    if (!avDraft) return;   /* 外觀畫面還沒打開（avDraft 還是空的）就被點到：什麼都不做，不丟錯 */
    var v = AV.validate(avDraft.look, APP.progress ? APP.progress() : APP.lit); if (!v.ok) { $('avErr').textContent = v.errors[0].msg; return; }
    APP.me.profile.avatar = avDraft; APP.me.profile.chosen = true; CORE.saveProfile(APP.storage, APP.me.sid, APP.me.profile); enterLobby();
  };
  $('avatarBtn').onclick = function () { openAvatar(false); };

  /* ───── 大廳 ───── */
  function enterLobby() {
    if (window.ERG_ROOM && window.ERG_ROOM.leave) window.ERG_ROOM.leave(true);
    show('lobby'); $('whoami').textContent = (APP.me.name ? APP.me.name + '・' : '') + APP.me.sid + '　' + APP.me.cls; $('sessLabel').textContent = APP.SESS;
    if (!$('dowSel').children.length) { var td = window.ERG_CALENDAR.fromDate(new Date()); $('dowSel').innerHTML = window.ERG_CALENDAR.NAMES.map(function (n, i) { return '<option value="' + i + '"' + (i === td ? ' selected' : '') + '>' + n + (i >= 5 ? '（週末休息）' : '') + '</option>'; }).join(''); }
    if (!$('caseSel').children.length) $('caseSel').innerHTML = CASELIST.map(function (c, i) { return '<option value="' + esc(c.meta.id) + '" title="' + esc(c.meta.name) + '">' + (i + 1) + '. ' + esc(c.meta.short) + '</option>'; }).join('');   /* 10-12：選單用「編號. 短名」，長名稱在手機會被切掉 */
    /* 10-16：案例共 N 種，每次進大廳隨機先選一種（避免大家都只進第一種），旁邊寫明共幾種、可以自己換 */
    (function () { var sel = $('caseSel'), n = CASELIST.length; if (!sel || !n) return; sel.selectedIndex = Math.floor(Math.random() * n);
      var h = $('caseHint'); if (!h) { h = document.createElement('div'); h.id = 'caseHint'; h.className = 'muted'; h.style.cssText = 'font-size:var(--fs-2);margin:2px 0 4px'; sel.parentNode.parentNode.insertBefore(h, sel.parentNode.nextSibling); }
      h.textContent = '案例共 ' + n + ' 種（每次進來先隨機選一種，可以自己換），每一種的人物、線索和結論都不一樣。'; })();
    renderLobby();
    /* 故事板頂列的「🩺 回去訪談」連到 index.html#room=房號：進大廳後直接進那間房（等房間索引載入，最多 15 秒） */
    var hm = /[#&]room=([A-Z0-9]{4})/.exec(location.hash || '');
    if (hm && !window.__ergHashRoom) {
      var tkm = /[#&]talk=([a-z_0-9]+)/.exec(location.hash || ''); if (tkm) window.__ergTalk = tkm[1];   /* 11-02：故事板新手模式「回去問○○」帶來的，進房後直接開專心對談 */
      window.__ergHashRoom = hm[1]; try { history.replaceState(null, '', location.pathname + location.search); } catch (x) {}
      (function tryHash(code, n) { if (!ONLINE || DB.hasRoom(code)) { joinCode(code); return; } if (n < 30) setTimeout(function () { tryHash(code, n + 1); }, 500); })(hm[1], 0);
    }
  }
  /* ───── 第 2 週（2/3）：檢核點＋給你的指引＋回應指引（10-19 楊老師；檢核規則在 week2.js） ─────
     指引：er/{場次}/guide/{學號}（tools/er_guide_publish.py 發布，不含姓名）；回應：er/{場次}/guideResp/{學號} = { a, b, c, t }。
     兩個都只在進大廳時各讀一次（不訂閱），送出時寫一次。 */
  var GUIDE = { loaded: false, busy: false, g: null, r: null, h: null, sid: '' };
  function loadGuide() {
    var sid = APP.me.sid; if (!sid || !ONLINE || GUIDE.busy || (GUIDE.loaded && GUIDE.sid === sid)) return;
    GUIDE.busy = true; var fdb = firebase.database(), base = 'er/' + APP.SESS + '/';
    /* 10-26：學號大小寫。指引（guide）是老師端用小寫學號發布的，學生登入時打大寫（4B4K0216）就讀不到 → 沒有指引、沒有基準、追加成就永遠 0/3（約三成同學）。
       先讀自己打的那一種，沒有再試小寫、大寫。 */
    var variants = [sid]; [String(sid).toLowerCase(), String(sid).toUpperCase()].forEach(function (x) { if (variants.indexOf(x) < 0) variants.push(x); });
    var readAny = function (node) {
      var i = 0;
      var step = function () { if (i >= variants.length) return Promise.resolve({ val: function () { return null; } }); return fdb.ref(base + node + '/' + variants[i++]).once('value').then(function (s) { return s.val() != null ? s : step(); }); };
      return step();
    };
    Promise.all([readAny('guide'), readAny('guideResp'), readAny('guideHist').catch(function () { return { val: function () { return null; } }; })]).then(function (v) {
      GUIDE.g = v[0].val(); GUIDE.r = v[1].val(); GUIDE.h = v[2].val(); GUIDE.sid = sid;
      /* 老師帳號沒有自己的指引：讀一份去識別的示範（guide/_demo），上課可以直接展示學生看到的樣子 */
      if (!GUIDE.g && multiLoginOk()) return fdb.ref(base + 'guide/_demo').once('value').then(function (d) { GUIDE.g = d.val(); if (GUIDE.g) GUIDE.g.demo = true; GUIDE.loaded = true; GUIDE.busy = false; if ($('lobby').classList.contains('on')) renderLobby(); });
      GUIDE.loaded = true; GUIDE.busy = false;
      if ($('lobby').classList.contains('on')) renderLobby();
    }, function () { GUIDE.busy = false; GUIDE.loaded = true; GUIDE.sid = sid; });
  }
  function week2Ctx() {
    try { if (typeof ensureMyScore === 'function') ensureMyScore(); } catch (x) {}
    var sid = String(APP.me.sid), pf = (APP.me.profile && APP.me.profile.progress) || {}, sc = window.ERG_MY_SCORE || {}, seen = {};
    DB.listRooms(APP.SESS).forEach(function (r) { var x = DB.getRoom(r.code) || {}; if (x.members && x.members[sid]) seen[x.case || 'sms'] = 1; });
    /* 10-20：本機存的進度（profile.progress）只在這台裝置的房間裡更新，換裝置或離開房間後會落後；已發布的成績（score）跨裝置。兩邊取大的（二丙 0179 成就總數增加但追加成就 0/3） */
    var mx = function (a, b) { return Math.max(Number(a) || 0, Number(b) || 0); };
    var g = GUIDE.g || {}, cur = { ask: mx(mx(pf.ask, sc.skAsk), 1), ctx: mx(mx(pf.ctx, sc.skCtx), 1), badges: window.ERG_WEEK2.badgeCount(mx(mx(pf.badges, (sc.badgeIds || []).length), sc.badges), sc.badgeIds) };
    var hasG = !!(g.items && g.items.length);
    return { sk: { ask: cur.ask, ctx: cur.ctx }, badges: cur.badges, cases: Object.keys(seen).length, base: g.base || (APP.me.profile && APP.me.profile.w2base) || cur, resp: GUIDE.r || {}, hasGuide: hasG, guide: g,
      guideSeen: hasG && GUIDE.loaded };   /* 指引已經顯示在大廳＝讀過，「下一步」不再永遠卡在「去讀指引」，改指向個人檢核點最前面沒做完的一件（10-20 檢討） */
  }
  function guideHtml() {
    var g = GUIDE.g;
    if (!ONLINE) return '';
    if (!GUIDE.loaded) return '<div class="muted" style="font-size:var(--fs-2)">正在讀取給你的指引…</div>';
    if (!g || !g.items || !g.items.length) return '<div class="muted" style="font-size:var(--fs-2)">目前沒有給你的個別指引。照上面四項做，「回應指引」那一格寫你這週做了哪些改善就可以。</div>';
    return '<details id="guideBox" open><summary style="cursor:pointer;font-weight:900">📩 給你的指引（' + (g.demo ? '老師帳號看到的是一位同學的去識別範例' : '依你 10/19 的進度寫的') + '，共 ' + g.items.length + ' 件）</summary>' +
      '<ol style="margin:6px 0 0;padding-left:20px;font-size:var(--fs-2);line-height:1.55">' + g.items.map(function (i) {
        return '<li style="margin:6px 0"><b>' + esc(i.title) + '</b><div>怎麼做：' + esc(i.how) + '</div>' +
          (i.qs && i.qs.length ? '<div>可以這樣問：' + i.qs.map(function (q) { return esc(q); }).join('　') + '</div>' : '') +
          '<div><b>怎麼算完成：</b>' + esc(i.criteria) + '</div><div class="muted">什麼時候做：' + esc(i.when) + (i.where ? '｜在哪裡看進度：' + esc(i.where) : '') + '</div>' +
          (i.small ? '<div class="muted">卡住時先做這一小步：' + esc(i.small) + '</div>' : '') + '</li>';
      }).join('') + '</ol>' + ivHtml(g.iv) + '</details>';
  }
  /* 上週訪談的回饋（tools/er_interview_review.py --publish 寫入 guide/{學號}/iv；楊老師確認後才發布） */
  function ivHtml(iv) {
    if (!iv || !iv.good) return '';
    return '<div id="ivBox" style="margin:8px 0 0;padding:8px 12px;border:var(--bw-s) solid var(--ink);border-radius:var(--r-m);font-size:var(--fs-2);line-height:1.6"><b>🗣️ 你上週的訪談</b>' +
      '<div>👍 ' + esc(iv.good) + '</div><div>🔧 ' + esc(iv.fix) + '</div><div>💬 下次可以這樣問：' + esc(iv.eg) + '</div></div>';
  }
  /* 「自己完成了沒有」：每一週收合標題都用同一種標示（W6、W7 共用） */
  function wkBadge(done, left, lit, total, nextText, extra) {
    return done ? '<span class="wkDone ok">✅ 已完成（' + lit + '/' + total + '）' + esc(extra || '') + '</span>' : '<span class="wkDone todo">⬜ 還差 ' + left + ' 項（' + lit + '/' + total + '）' + esc(extra || '') + (nextText ? '｜下一步：' + esc(nextText) : '') + '</span>';
  }
  function reviewState(r) {
    if (!GUIDE.loaded) return { k: 'load', t: '讀取中' };
    if (!r || !r.t) return { k: 'none', t: '還沒送' };
    var rev = r.rev; if (!rev || Number(rev.at || 0) < Number(r.t)) return { k: 'wait', t: '審核中' };
    return rev.ok ? { k: 'ok', t: '通過' } : { k: 'fix', t: '需要補強' };
  }
  function week2Html() {
    var c = week2Ctx(), ev = window.ERG_WEEK2.evaluate(c), r = c.resp || {}, MIN = window.ERG_WEEK2.RESP_MIN;
    var ta = function (k, label, ph) { return '<label style="display:block;margin:6px 0 2px;font-size:var(--fs-2)"><b>' + label + '</b></label><textarea id="gr_' + k + '" rows="2" maxlength="400" placeholder="' + esc(ph) + '" style="width:100%;box-sizing:border-box">' + esc(GUIDE.draft && GUIDE.draft[k] !== undefined ? GUIDE.draft[k] : (r[k] || '')) + '</textarea>'; };
    var w8 = w8Started(), rv = reviewState(GUIDE.r), rvOk = rv.k === 'ok', left = (ev.total - ev.lit) + (rvOk ? 0 : 1);
    var head = '痛點急診室 2/3（W7）' + (w8 ? '前幾週的事' : '這週要做的事') + '　' + (w8 ? wkBadge(ev.passed && rvOk, left, ev.lit, ev.total, ev.next ? ev.next.text : (rvOk ? '' : '送出「回應指引」'), '｜回應指引：' + rv.t) : ev.lit + ' / ' + ev.total + (ev.passed ? '　<span class="tag ok">全部完成</span>' : ''));
    return (w8 ? '<details id="week2Box"' + ((week2Open === null ? !(ev.passed && rvOk) : week2Open) ? ' open' : '') + '><summary style="cursor:pointer"><b style="font-size:var(--fs-3)">' + head + '</b></summary>' : '<div id="week2Box"><div class="row"><b style="flex:1;font-size:var(--fs-4)">' + head + '</b></div>') +
      '<div class="muted" style="font-size:var(--fs-2);margin:2px 0 6px">這週繼續升級技能、追加成就，<b>最重要的是照「給你的指引」去做，並寫下你做了什麼</b>。10/20 到 W8~9 結束全天都可以訪談。1/3（W6）還沒完成的，下面可以繼續做。</div>' +
      (ev.next ? '<div id="w2Next" style="margin:6px 0;padding:6px 10px;border:var(--bw) solid var(--ink);border-radius:var(--r-m);background:var(--yellow);color:var(--ink-fixed);font-size:var(--fs-3)"><b>這週下一步</b>　' + esc(ev.next.text) + '</div>' : '') +
      window.ERG_CHECKPOINTS.listHtml(ev, { compact: true }) +
      '<div style="margin-top:8px">' + guideHtml() + '</div>' +
      (ONLINE ? '<div id="guideResp" style="margin-top:8px"><b>✍️ 回應指引</b>　<span class="muted" style="font-size:var(--fs-1)">每格 ' + MIN + ' 字以上，簡單具體就好；W7 作業貼同樣的內容並附截圖</span>' +
        ta('a', '1. 指引建議我做哪幾件？', '寫件名就好，例如：問出 8 題不一樣的問題、把探問升到 Lv.2') +
        ta('b', '2. 我做了什麼、結果如何？', '每件一句，要具體，例如：追問了 5 次「那時候你怎麼做」，探問升到 Lv.2') +
        ta('c', '3. 還沒做到的、卡在哪、下一步？', '例如：還沒問到病人本人，因為找不到他在哪；下次先去候診區') +
        '<div class="row" style="margin-top:6px"><button id="grSend"' + (sentToday(r) ? ' disabled' : '') + '>' + (sentToday(r) ? '今天已送出' : (r.t ? '再次送審' : '送出審核')) + '</button><span id="grMsg" class="muted" style="font-size:var(--fs-2)">' + (sentToday(r) ? '一天只能送出一次審核，明天可以改好再送。' : '一天只能送出一次審核（每晚審一次），三格都寫好再送。') + '</span></div>' + reviewHtml(r) + '</div>' : '') +
      (w8 ? '</details>' : '</div>');
  }
  /* 10-26 楊老師「W7 已經不是本週了」：10/27 07:10 起大廳最上方換成 W8（故事板卡），W7 收成預設摺起來的「上週」，回應指引仍可補送 */
  var W8_START = Date.parse('2026-10-26T20:00:00+08:00'), week2Open = null;   /* 11-10：null＝還沒手動開關過，預設「沒做完就展開」（4b4k0190 找不到回應指引：W8 起它被收進摺起的「前幾週的事」）；10-27 楊老師：新單元前一晚就切（原本上課前 1 小時），讓老師先確認 */
  /* 10-28 楊老師：有開啟閱讀當週教材的成就。大廳「本週教材」連結；點開記在本機（week_materials.js），成就「翻開本週教材」讀它 */
  function syncMats() { try { var M = window.ERG_MATS; if (M && APP.me.sid) window.ERG_MY_MATS = M.weeksOpened(localStorage, APP.me.sid); } catch (e) {} }
  function matsHtml() {
    var M = window.ERG_MATS; if (!M || !APP.me.sid) return '';
    function list(wk) { var ls = M.links(wk, APP.me.cls); if (!ls.length) return ''; var done = M.openedIds(localStorage, APP.me.sid, wk);
      return ls.map(function (l) { return '<a class="ghost matLink" data-mat="' + l.id + '" data-wk="' + wk + '" href="' + l.url + '" target="_blank" rel="noopener">' + (done.indexOf(l.id) >= 0 ? '✓ ' : '') + esc(l.title) + '</a>'; }).join(''); }
    var h = '', cw8 = w8Started() ? list('w8') : '', cw9 = w8Started() ? list('w9') : '', cur = (cw8 ? '<b style="font-size:var(--fs-1)">W8</b>' + cw8 : '') + (cw9 ? '<b style="font-size:var(--fs-1)">W9</b>' + cw9 : '');   /* 11-02：本週卡標題 W8~9，裡面 W8、W9 兩小節分開列（各用原資料鍵）；沒有連結（空設定）就整塊不顯示 */
    if (cur) h += '<div class="card" id="matCard" style="margin:8px 0 0"><b>📖 本週教材（W8~9）</b><span class="muted" style="font-size:var(--fs-1)">　打開讀一讀，會拿到成就「翻開本週教材」（只記有打開）</span><div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">' + cur + '</div></div>';
    var w8 = w8Started() ? '' : list('w8'), w7 = list('w7'), w6 = list('w6');
    if (w8 || w7 || w6) h += '<details class="card" id="matOld" style="margin:8px 0 0"><summary><b>📚 前幾週教材（W6、W7）</b><span class="muted" style="font-size:var(--fs-1)">　補讀也會拿到成就</span></summary><div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">'
      + (w8 ? '<b style="font-size:var(--fs-1)">W8~9</b>' + w8 : '') + (w7 ? '<b style="font-size:var(--fs-1)">W7</b>' + w7 : '') + (w6 ? '<b style="font-size:var(--fs-1)">W6</b>' + w6 : '') + '</div></details>';
    return h;
  }
  function bindMats(card) {
    Array.prototype.forEach.call(card.querySelectorAll('[data-mat]'), function (a) { a.addEventListener('click', function () { if (DEMO) return; try { window.ERG_MATS.record(localStorage, APP.me.sid, a.getAttribute('data-wk') || 'w8', a.getAttribute('data-mat')); syncMats(); if (a.textContent.indexOf('✓') !== 0) a.textContent = '✓ ' + a.textContent; } catch (e) {} }); });
  }
  function w8Started() { var q = location.search.match(/[?&]w8=(0|1)/); if (q) return q[1] === '1'; return Date.now() >= W8_START; }
  window.ERG_W8_ON = w8Started;   /* 10-27：成就分頁用它決定哪一組單元排最前面、展開 */
  /* 10-19 楊老師：送出後顯示「審核中」，一天只能送一次（每天晚上用 Claude 批次審一次，tools/er_guide_review.py 寫回 guideResp/{學號}/rev） */
  function dayKey(t) { var d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function sentToday(r) { return !!(r && r.t && dayKey(r.t) === dayKey(Date.now())); }
  function reviewHtml(r) {
    if (!r || !r.t) return '';
    var rev = r.rev, when = new Date(r.t).toLocaleString('zh-TW', { hour12: false });
    if (!rev || Number(rev.at || 0) < Number(r.t)) return '<div id="grReview" style="margin-top:6px;padding:6px 10px;border:var(--bw-s) solid var(--ink);border-radius:var(--r-m);font-size:var(--fs-2)">🕓 <b>審核中</b>　' + esc(when) + ' 送出。約每 2 小時審一次（早上 8:30 起到晚上 11:30），審好後回到大廳就會看到結果。</div>';
    return '<div id="grReview" style="margin-top:6px;padding:6px 10px;border:var(--bw) solid ' + (rev.ok ? 'var(--ok)' : 'var(--bad)') + ';border-radius:var(--r-m);font-size:var(--fs-2)">' + (rev.ok ? '✅ <b>通過</b>' : '↩️ <b>需要補強</b>') + '　' + esc(rev.fb || '') + (rev.ok ? '' : '<div class="muted">照上面的建議改好，明天可以再送一次。</div>') + '</div>' + histHtml();
  }
  /* 10-23 楊老師：審核結果要能在自己的頁面備查。每次審核（含重新送出的舊紀錄）都留在 guideHist/{學號}/{送出時間}，只讀、不訂閱。 */
  function histHtml() {
    var h = GUIDE.h; if (!h || typeof h !== 'object') return '';
    var ks = Object.keys(h).sort(function (a, b) { return Number(b) - Number(a); }); if (!ks.length) return '';
    var rows = ks.map(function (k) {
      var x = h[k] || {}, e = x.eff || {}, when = new Date(Number(x.t || k)).toLocaleString('zh-TW', { hour12: false });
      return '<div style="padding:6px 0;border-top:1px solid var(--line,#ccc)"><b>' + (x.ok ? '✅ 通過' : '↩️ 需要補強') + '</b>　' + esc(when) + ' 送出' + (e.total ? '　<span class="muted">指引 ' + esc(e.total) + ' 項：完成 ' + esc(e.done) + '、有進步 ' + esc(e.moved) + '</span>' : '') +
        '<div style="margin-top:2px">' + esc(x.fb || '') + '</div>' +
        '<details style="margin-top:2px"><summary class="muted">我當時寫的</summary><div class="muted" style="white-space:pre-wrap">1. ' + esc(x.a || '') + '\n2. ' + esc(x.b || '') + '\n3. ' + esc(x.c || '') + '</div></details></div>';
    }).join('');
    return '<details id="grHist" style="margin-top:8px;font-size:var(--fs-2)"><summary><b>📒 我的審核紀錄</b>（' + ks.length + ' 次，也會寄到學校信箱）</summary>' + rows + '</details>';
  }
  /* 房間裡的「檢核」分頁也顯示第 2 週（不含指引全文與回應表單：那兩個在大廳） */
  APP.week2Summary = function () {
    if (!window.ERG_WEEK2) return ''; loadGuide(); var ev = window.ERG_WEEK2.evaluate(week2Ctx());
    return '<div id="cpWeek2" class="card" style="margin:0 0 10px;padding:8px 12px"><div class="row"><b style="flex:1">痛點急診室 2/3（W7）這週要做的事　' + ev.lit + ' / ' + ev.total + '</b>' + (ev.passed ? '<span class="tag ok">全部完成</span>' : '') + '</div>' +
      (ev.next ? '<div style="margin:4px 0;font-size:var(--fs-2)"><b>這週下一步</b>　' + esc(ev.next.text) + '</div>' : '') + window.ERG_CHECKPOINTS.listHtml(ev, { compact: true }) +
      '<div class="muted" style="font-size:var(--fs-1)">「給你的指引」和「回應指引」在大廳（按「回大廳」）。</div></div>';
  };
  function bindWeek2() {
    var b = $('grSend'); if (!b) return;
    b.onclick = function () {
      var v = { a: $('gr_a').value.trim(), b: $('gr_b').value.trim(), c: $('gr_c').value.trim() }, MIN = window.ERG_WEEK2.RESP_MIN, short = [];
      ['a', 'b', 'c'].forEach(function (k, i) { if (v[k].replace(/\s/g, '').length < MIN) short.push('第 ' + (i + 1) + ' 格'); });
      if (short.length) { $('grMsg').textContent = short.join('、') + '還不到 ' + MIN + ' 字，再寫具體一點'; return; }
      if (sentToday(GUIDE.r)) { $('grMsg').textContent = '今天已經送過了，明天可以再送。'; return; }
      b.disabled = true; $('grMsg').textContent = '送出中…';
      v.t = firebase.database.ServerValue.TIMESTAMP; if (GUIDE.r && GUIDE.r.passed) v.passed = GUIDE.r.passed;   /* 通過過一次就保留（再送審不會讓打勾消失） */
      firebase.database().ref('er/' + APP.SESS + '/guideResp/' + APP.me.sid).set(v).then(function () {
        GUIDE.r = { a: v.a, b: v.b, c: v.c, t: Date.now(), passed: (GUIDE.r || {}).passed || null }; GUIDE.draft = null; renderLobby(); var m = $('grMsg'); if (m) m.textContent = '已送出，進入審核。一天只能送一次，明天可以再改。';
      }, function (err) { b.disabled = false; $('grMsg').textContent = '沒有送出（' + ((err && err.code) || '連線問題') + '），請再按一次'; });
    };
  }
  /* 11-02 老師給這位同學的提醒：guide/{學號}/teacherNote = { text, at }。大廳最上方一張卡，「知道了」後依 at 記在本機，同一則不再出現。
     只有 teacherNote、沒有 items 的 guide 在別處一律當作沒有指引（guideHtml／week2Ctx 都看 items）。沒有此欄位時不動畫面。 */
  function tnKey() { return 'erg_tn_' + String(APP.me.sid || ''); }
  function tnSeen(n) { try { return localStorage.getItem(tnKey()) === String(n.at); } catch (e) { return false; } }
  function renderTeacherNote() {
    var wrap = document.querySelector('#lobby .wrap'); if (!wrap) return;
    var g = GUIDE.g, n = g && g.teacherNote, old = $('tnCard');
    var show = !!(n && typeof n.text === 'string' && n.text.trim() && !tnSeen(n));
    if (!show) { if (old) old.remove(); return; }
    var sig = String(n.at) + '|' + n.text;
    if (old && old.getAttribute('data-sig') === sig) { if (wrap.firstChild !== old) wrap.insertBefore(old, wrap.firstChild); return; }
    if (old) old.remove();
    var d = document.createElement('div'); d.id = 'tnCard'; d.className = 'nvKeep nvBox'; d.setAttribute('data-sig', sig);
    d.style.cssText = 'margin:0 0 8px;padding:8px 12px;border:var(--bw) solid var(--ink);border-radius:var(--r-m);background:var(--yellow);color:var(--ink-fixed,#1e1e1e);font-size:var(--fs-3)';
    var h = document.createElement('b'); h.textContent = '📌 老師提醒';
    var t = document.createElement('div'); t.style.cssText = 'margin:4px 0 6px;white-space:pre-wrap;line-height:1.55'; t.textContent = n.text;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'tnOk'; b.textContent = '知道了';
    b.onclick = function () { try { localStorage.setItem(tnKey(), String(n.at)); } catch (e) {} d.remove(); };
    d.appendChild(h); d.appendChild(t); d.appendChild(b); wrap.insertBefore(d, wrap.firstChild);
  }
  APP.setGuideForTest = function (g) { GUIDE.g = g; GUIDE.loaded = true; GUIDE.sid = APP.me.sid; renderLobby(); };   /* 瀏覽器測試用（本機模式沒有指引資料） */
  /* ───── 提案室每週送審（第二階段）：大廳「這週要做」卡 ─────
     11-09 20:48 節奏改變：W10–W14 各份只交 flipclass、不到提案室送審；提案室只收最後版本（a3）。卡上寫本週要交什麼、交到 flipclass 的作業區。
     只有 a3 那一週才讀審核（不是 a3 的週不讀 prx 節點，省流量）：prx/{場次}/rev/{學號}/sms（審核建議，最近 8 天）與 prx/{場次}/sub/{學號}/sms（送審，最新 3 天；只拿來判「審核中」）。
     兩個節點規則本來就允許本人讀。讀不到（沒登入、規則拒絕、斷線）就明講讀不到。本機模式沒有資料層。審核是每晚 23:30 一批。畫面字串與整理都在 proposal_weekly.js（ERG_WEEKLY）。 */
  var WEEKLY = { loaded: false, busy: false, failed: false, subs: {}, revs: {}, sid: '' };
  function loadWeekly() {
    var sid = APP.me.sid; if (!sid || WEEKLY.busy || (WEEKLY.loaded && WEEKLY.sid === sid)) return;
    if (!ONLINE || DEMO || !window.firebase) { WEEKLY.loaded = true; WEEKLY.sid = sid; return; }
    WEEKLY.busy = true; var fdb = firebase.database(), base = 'prx/' + APP.SESS + '/';
    Promise.all([fdb.ref(base + 'rev/' + sid + '/sms').orderByKey().limitToLast(8).once('value'), fdb.ref(base + 'sub/' + sid + '/sms').orderByKey().limitToLast(3).once('value')]).then(function (v) {
      var subs = {}, sv = v[1].val() || {}; Object.keys(sv).forEach(function (d) { subs[d] = { t: Number(sv[d] && sv[d].t) || 0 }; });   /* 只留送審時間，不留整份快照 */
      WEEKLY.revs = v[0].val() || {}; WEEKLY.subs = subs; WEEKLY.sid = sid; WEEKLY.loaded = true; WEEKLY.failed = false; WEEKLY.busy = false;
      if ($('lobby').classList.contains('on')) renderLobby();
    }, function () { WEEKLY.sid = sid; WEEKLY.loaded = true; WEEKLY.failed = true; WEEKLY.busy = false; if ($('lobby').classList.contains('on')) renderLobby(); });
  }
  function renderWeekly() {
    var W = window.ERG_WEEKLY, box = $('proposalBox'); if (!W || !box || DEMO) return;
    W.ensureStyle(document);
    var el = $('weeklyBox');
    if (!el) { el = document.createElement('div'); el.id = 'weeklyBox'; el.className = 'card wk'; box.parentNode.insertBefore(el, box); }
    var u = W.unitNow({ cls: APP.me.cls, now: Date.now(), search: location.search, host: location.hostname }), over = /[?&]unit=/.test(location.search) && /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
    if (W.isFinal(u.id)) loadWeekly();   /* 只有最後版本那一週才讀審核（其餘週不讀，省流量） */
    var m = W.lobbyModel({ cls: APP.me.cls, now: Date.now(), unit: u.id, subs: WEEKLY.subs, revs: WEEKLY.revs, loaded: WEEKLY.loaded, failed: WEEKLY.failed });
    var html = W.lobbyHtml(m, { unitParam: over });
    if (el.getAttribute('data-sig') === html) return;   /* 大廳每隔幾秒重畫：沒變就不動，免得展開的「看完整建議」被收起來 */
    var open = !!(el.querySelector('#wkMore') && el.querySelector('#wkMore').open);
    el.innerHTML = html; el.setAttribute('data-sig', html);
    if (open && el.querySelector('#wkMore')) el.querySelector('#wkMore').open = true;
  }
  APP.setWeeklyForTest = function (d) { d = d || {}; WEEKLY.subs = d.subs || {}; WEEKLY.revs = d.revs || {}; WEEKLY.loaded = true; WEEKLY.failed = !!d.failed; WEEKLY.sid = APP.me.sid; renderLobby(); };   /* 瀏覽器測試用（本機模式沒有資料層） */
  function renderLobby() {
    loadGuide();
    try { renderTeacherNote(); } catch (e) {}
    try { renderWeekly(); } catch (e) { console.error('每週送審卡', e); }
    /* 老師帳號的前台大廳才有「三班輪播展示」入口（學生看不到；展示模式本身不顯示） */
    (function () { var row = document.querySelector('#lobby .row'), b = $('demoEntry'), ok = !DEMO && multiLoginOk();
      if (!ok) { if (b) b.parentNode.removeChild(b); return; }
      if (row && !b) { b = document.createElement('button'); b.type = 'button'; b.className = 'ghost'; b.id = 'demoEntry'; b.textContent = '🎬 三班輪播展示'; b.title = '三班輪流展示去識別化學生的大廳（不連資料庫、不寫入）';
        b.onclick = function () { location.href = 'index.html?demo=rotate'; }; row.insertBefore(b, row.children[1] || null); } })();
    if ($('gr_a')) GUIDE.draft = { a: $('gr_a').value, b: $('gr_b').value, c: $('gr_c').value };   /* 還沒送出的字留著 */
    var e = evaluateAll(), box = $('progressBox');
    if (e) {
      var first = e.ev.list.filter(function (x) { return !x.ok; })[0];
      var w1 = '<details id="w1Wrap"><summary><b>痛點急診室 1/3（W6）的檢核點</b>　' + (e.pending ? '<span class="muted">讀取中…（畫布還在載入，先不顯示數字）</span>' : wkBadge(e.ev.passed, e.ev.total - e.ev.lit, e.ev.lit, e.ev.total, e.ev.next ? e.ev.next.text : '')) + '</summary>' +
        '<div class="dots" style="margin:6px 0">' + e.ev.list.map(function (x) { return '<i class="' + (x.ok ? 'lit' : '') + '" title="' + esc(x.label) + '" style="width:20px;height:20px"></i>'; }).join('') + '</div>' +
        (e.ev.next ? '<div id="lobbyNext" style="margin:6px 0;padding:6px 10px;border:var(--bw) solid var(--ink);border-radius:var(--r-m);background:var(--yellow);color:var(--ink-fixed);font-size:var(--fs-3)"><b>下一步</b>　' + esc(e.ev.next.text) + '</div>' : '') +
        '<details id="lobbyCk"' + (window.innerWidth >= 900 && !e.ev.passed ? ' open' : '') + '><summary style="cursor:pointer;font-size:var(--fs-2)" class="muted">六個檢核點要做什麼（完成 ✔、還沒 ✘）</summary>' + window.ERG_CHECKPOINTS.listHtml(e.ev, { compact: true }) + '</details></details>';
      var ae = document.activeElement; if (ae && /^gr_[abc]$/.test(ae.id || '')) { /* 正在寫回應：不重畫，免得字被洗掉、游標跳走 */ }
      else { var dOpen = {}, dAll = box.querySelectorAll('details'); Array.prototype.forEach.call(dAll, function (d, i) { dOpen[d.id || ('#' + i)] = d.open; });   /* 10-29 彭安妮：大廳每隔幾秒重畫，打開的面板（W6 檢核點、審核紀錄…）被洗回收合。重畫前記住每個 details 開著沒，畫完還原 */
      box.innerHTML = (window.ERG_WEEK2 ? '<div class="wkBox">' + week2Html() + '</div>' : '') + '<div class="wkBox">' + w1 + '</div>';   /* W7、W6 同一層、樣式一致、預設都收合（w8Started 之後） */
      Array.prototype.forEach.call(box.querySelectorAll('details'), function (d, i) { var k = d.id || ('#' + i); if (dOpen[k] !== undefined) d.open = dOpen[k]; }); }
      bindWeek2();
      var wb = $('week2Box'); if (wb && wb.tagName === 'DETAILS') wb.ontoggle = function () { week2Open = wb.open; };
    }
    /* 三個班共用一個場次，房間會有一兩百間：我的房間全列；別人的房間先列「房主在線」「同班」「比較新」的，最多 20 間，其餘請同學給代碼。 */
    var rooms = DB.listRooms(APP.SESS), tb = $('roomRows'); tb.innerHTML = '';
    if (window.ERG_SOCIAL && window.ERG_SOCIAL.refreshOnce) window.ERG_SOCIAL.refreshOnce();   /* 10-19：社群面板收合時不聽全班名單，進大廳讀一次（60 秒內不重讀） */
    var on = (window.ERG_SOCIAL && window.ERG_SOCIAL.online && window.ERG_SOCIAL.online()) || {}, nowT = Date.now(), CAP = 20;
    var rows = rooms.map(function (r) { var full = DB.getRoom(r.code); var p = on[r.host]; return { r: r, full: full, mine: !!(full.members && full.members[APP.me.sid]), online: !!(p && nowT - Number(p.t || 0) < ((window.ERG_PRES && window.ERG_PRES.ONLINE_MS) || 300000)), same: !!(full.cls && full.cls === APP.me.cls) }; });
    /* 11-05 4b4k0171：去過的房間太多，置頂一長串。「移出清單」只是不再列在大廳（存在這台裝置），進度、成就、檢核點都照舊，要看隨時可以叫回來 */
    var hideKey = 'erg_hide_rooms_' + APP.me.sid, hid = {}; try { (JSON.parse(localStorage.getItem(hideKey) || '[]') || []).forEach(function (c) { hid[c] = 1; }); } catch (x) {}
    var setHid = function (code, on) { if (on) hid[code] = 1; else delete hid[code]; try { localStorage.setItem(hideKey, JSON.stringify(Object.keys(hid))); } catch (x) {} try { if (ONLINE && window.firebase && window.ERG_SYNC_ME) window.ERG_SYNC_ME.setHide(window.firebase, APP.SESS, APP.me.sid, code, !!on); } catch (x) {} renderLobby(); };   /* 11-10：清單也寫進雲端，手機與電腦同一份 */
    var showHid = !!window.ERG_SHOW_HIDDEN_ROOMS, nHid = rows.filter(function (x) { return x.mine && hid[x.r.code]; }).length;
    var mineRows = rows.filter(function (x) { return x.mine && (showHid || !hid[x.r.code]); }), others = rows.filter(function (x) { return !x.mine; });
    others.sort(function (a, b) { return (b.online - a.online) || (b.same - a.same) || (Number(b.full.createdAt || 0) - Number(a.full.createdAt || 0)); });
    mineRows.concat(others.slice(0, CAP)).forEach(function (x) {
      var r = x.r, full = x.full, mine = x.mine;
      var tr = document.createElement('tr');
      tr.innerHTML = '<td><b>' + esc(r.code) + '</b>' + (mine ? ' <span class="tag">我在裡面</span>' : (x.online ? ' <span class="tag ok">在線</span>' : '')) + '</td><td>' + esc(caseMeta(full.case || 'sms').short || caseMeta(full.case || 'sms').name) + '・' + (full.shift === 'night' ? '夜班' : '日班') + '</td><td>' + esc(full.hostName || r.host) + (full.cls ? ' <span class="muted" style="font-size:var(--fs-1)">' + esc(full.cls) + '</span>' : '') + '</td><td title="這間房到現在一共有幾位進來過（滿 4 位之後新來的只能旁觀）">' + r.count + ' 人' + (r.count >= 4 ? '（滿）' : '') + '</td><td></td>';
      var b = document.createElement('button'); b.className = 'ghost'; b.textContent = mine ? '回去' : (r.count >= 4 ? '旁觀' : '加入');
      b.onclick = function () { joinCode(r.code); }; tr.lastChild.appendChild(b);
      if (mine) { var hb = document.createElement('button'); hb.className = 'ghost'; hb.setAttribute('data-hide', r.code); hb.style.marginLeft = '6px'; hb.textContent = hid[r.code] ? '放回清單' : '移出清單'; hb.title = '只是不再列在大廳，進度和成就都保留'; hb.onclick = function () { setHid(r.code, !hid[r.code]); }; tr.lastChild.appendChild(hb); }
      tb.appendChild(tr);
    });
    var more = $('roomsMore'); if (!more) { more = document.createElement('div'); more.id = 'roomsMore'; more.className = 'muted'; more.style.cssText = 'font-size:var(--fs-2);margin-top:6px'; var nr = $('noRooms'); nr.parentNode.insertBefore(more, nr.nextSibling); }
    var hl = $('hiddenToggle'); if (!hl) { hl = document.createElement('button'); hl.id = 'hiddenToggle'; hl.className = 'ghost'; hl.style.cssText = 'margin-top:6px'; more.parentNode.insertBefore(hl, more.nextSibling); }
    hl.style.display = (nHid || showHid) ? '' : 'none'; hl.textContent = showHid ? '收起已移出的房間' : '看已移出清單的房間（' + nHid + ' 間）'; hl.onclick = function () { window.ERG_SHOW_HIDDEN_ROOMS = !window.ERG_SHOW_HIDDEN_ROOMS; renderLobby(); };
    more.textContent = others.length > CAP ? ('另外還有 ' + (others.length - CAP) + ' 間沒有列出來。要進同學的房間，請他把四個字的房間代碼給你，在上面的「加入」輸入。') : '';
    $('noRooms').style.display = tb.children.length ? 'none' : 'block';
    try { renderStoryboardEntry(); } catch (x) { console.error('故事板入口', x); }
    try { loadCold(); renderColdCard(); } catch (x) { console.error('今日推薦', x); }   /* 11-03 冷門房間／人物推薦卡 */
    try { if (window.ERG_UILV_UI) window.ERG_UILV_UI.lobby(); } catch (x) { console.error('模式（大廳）', x); }   /* 11-02：新手大廳版面＋進大廳詢問；專家什麼都不改 */
  }

  /* 11-03 楊老師：比較少人去的房間、比較少人聊的人物給新成就，並隨機推薦給還沒完成的同學，更新在大廳。
     清單由 tools/er_cold_publish.py 每天算好寫到 er/{場次}/cold（約 0.3～0.6 KB）；這裡只讀這一個小節點，不讀別人的房間或逐字稿。
     學生自己的紀錄（去過哪些房間、問了幾題）從自己的房間算，成就判定在 achievements.js（panels.js 的 coldCtx 帶清單進去）。 */
  var COLDX = { busy: false, t: 0, open: false };
  function loadCold() {
    if (!ONLINE || !window.firebase || DEMO || !APP.me.sid || COLDX.busy) return;
    if (COLDX.t && Date.now() - COLDX.t < 3 * 3600000) return;
    COLDX.busy = true;
    try {
      window.firebase.database().ref('er/' + APP.SESS + '/cold').once('value', function (snap) {
        COLDX.busy = false; COLDX.t = Date.now(); var v = snap.val();
        window.ERG_COLD_LIST = v && typeof v === 'object' && (v.rooms || v.people) ? v : null;
        try { if ($('lobby') && $('lobby').classList.contains('on')) renderColdCard(); } catch (x) {}
      }, function () { COLDX.busy = false; COLDX.t = Date.now() - 170 * 60000; });   /* 讀失敗：10 分鐘後再試 */
    } catch (e) { COLDX.busy = false; }
  }
  function myColdPlayers() {
    var sid = String(APP.me.sid), ps = [];
    DB.listRooms(APP.SESS).forEach(function (r) { var full = DB.getRoom(r.code); if (full && full.members && full.members[sid]) { var pl = CORE.getPlayer(full, sid); if (pl) ps.push(pl); } });
    return ps;
  }
  function renderColdCard() {
    var C = window.ERG_COLD, L = window.ERG_COLD_LIST, card = $('coldCard');
    if (!C || DEMO || !APP.me.sid || !L) { if (card) card.style.display = 'none'; return; }
    var sc = window.ERG_MY_SCORE || {}, kept = Array.isArray(sc.badgeIds) ? sc.badgeIds : Object.keys(sc.badgeIds || {}).map(function (k) { return sc.badgeIds[k]; });
    var have = { cold_room: kept.indexOf('cold_room') >= 0, cold_person: kept.indexOf('cold_person') >= 0 };
    var hit = C.hits(L, myColdPlayers()), rec = C.recommend(L, APP.me.sid, Date.now(), hit, have);
    if (!card) {
      card = document.createElement('div'); card.id = 'coldCard'; card.className = 'card';
      var sb = $('sbCard'), anchor = $('createBtn') && $('createBtn').closest('.card');
      if (sb && sb.parentNode) sb.parentNode.insertBefore(card, sb.nextSibling); else if (anchor) anchor.parentNode.insertBefore(card, anchor.nextSibling); else return;
    }
    card.style.display = '';
    var arr = function (a) { return Array.isArray(a) ? a : (a && typeof a === 'object' ? Object.keys(a).map(function (k) { return a[k]; }) : []); };
    var rooms = arr(L.rooms).filter(function (r) { return r && r.id; }), people = arr(L.people).filter(function (x) { return x && x.id; });
    var tick = function (ok, t) { return (ok ? '✓ ' : '') + esc(t); };
    var list = '<details id="coldList"' + (COLDX.open ? ' open' : '') + '><summary class="muted" style="cursor:pointer;font-size:var(--fs-2)">這陣子少有人去的地方和少有人聊的人物</summary><div style="font-size:var(--fs-2);line-height:1.7;margin-top:4px">' +
      (rooms.length ? '<div><b>房間</b>　' + rooms.map(function (r) { return tick(hit.roomIds.indexOf(r.id) >= 0, r.name || r.id); }).join('、') + '</div>' : '') +
      (people.length ? '<div><b>人物</b>　' + hit.prog.map(function (x) { return tick(x.v >= x.need, x.name) + (x.v > 0 && x.v < x.need ? '（' + x.v + '/' + x.need + '）' : ''); }).join('、') + '</div>' : '') +
      '<div class="muted" style="font-size:var(--fs-1)">每天會換一次。拿到成就之後，清單換了也不會收回。</div></div></details>';
    var body;
    if (rec.done) body = '<div id="coldReco" style="margin:6px 0;padding:6px 10px;border:var(--bw) solid var(--ok);border-radius:var(--r-m);font-size:var(--fs-3)">✅ <b>已完成</b>　「冷門房探險家」和「冷門人物知音」你都拿到了。之後有新的角落，這裡會再出現。</div>';
    else body = '<div id="coldReco" style="margin:6px 0;padding:6px 10px;border:var(--bw) solid var(--ink);border-radius:var(--r-m);background:var(--yellow);color:var(--ink-fixed);font-size:var(--fs-3)"><b>' + (rec.kind === 'room' ? '🧗 去走走' : '🎧 去聊聊') + '</b>　' + esc(rec.text) + (rec.kind === 'person' ? '　<b>目前 ' + rec.v + '/' + rec.need + ' 題</b>' : '') + '</div>' +
      '<div class="muted" style="font-size:var(--fs-1)">完成會拿到成就「' + (rec.kind === 'room' ? '冷門房探險家' : '冷門人物知音') + '」。' + (have.cold_room || have.cold_person ? (have.cold_room ? '「冷門房探險家」你已經拿到了。' : '「冷門人物知音」你已經拿到了。') : '') + '</div>';
    card.innerHTML = '<div class="row"><b style="flex:1;font-size:var(--fs-4)">🧭 今日推薦：呼呼醫院的角落</b></div>' + body + list;
    var d = $('coldList'); if (d) d.ontoggle = function () { COLDX.open = d.open; };
  }
  window.ERG_RENDER_COLD = renderColdCard;

  /* 第 8 週：大廳兩個入口（進急診室／UX 故事板）＋我進過的房間。資料都來自我自己的房間（已經在監聽的），不另外讀資料庫 */
  var sbBound = false, sbTouched = false;
  /* W8 卡頂端的完成列：訪談卡來自大廳的房間資料；人物誌人數、故事板格數、關鍵時刻、圖片讀 sbx（只讀自己房間的板，一次）。讀不到就寫「打開故事板後更新」，不假裝成 0 */
  var W8P = { sid: '', codes: '', busy: false, data: null };
  function loadW8P(codes) {
    var key = codes.join(','), sid = APP.me.sid; if (!ONLINE || !codes.length || W8P.busy || (W8P.sid === sid && W8P.codes === key)) return;
    W8P.busy = true; var fdb = firebase.database(), base = 'sbx/' + APP.SESS + '/', got = { personas: 0, filled: 0, moment: false, img: false, opened: false, code: '' }, bad = false;   /* 11-02：opened＝第一次開故事板時系統記的 firstOpenAt；code＝格子寫最多的那間（大廳「下一步」鈕要帶學生回那一間） */
    var jobs = [], sbd = {};   /* sbd：10-27 W8 技能／成就用的原始資料（achievements.js skillsW8），同一批讀取，不多讀 */
    codes.forEach(function (code) {
      var rm = sbd[code] = { code: code, wall: null, mine: null, meta: null };
      jobs.push(fdb.ref(base + 'sbm/' + code + '/' + sid).once('value').then(function (s) { var mv = s.val() || {}; rm.meta = mv; if (mv.firstOpenAt) got.opened = true; got.personas = Math.max(got.personas, Number(mv.personaCount) || 0); }));
      [['wall', 'wall'], ['u_' + sid, 'mine']].forEach(function (bb) {
        var b = bb[0];
        jobs.push(fdb.ref(base + 'sb/' + code + '/' + b + '/cells').once('value').then(function (s) {
          var v = s.val() || {}; rm[bb[1]] = v; var ks = Object.keys(v), n = 0; ks.forEach(function (k) { var c = v[k] || {}; if (String(c.what || '').trim() || String(c.think || '').trim()) { n += 1; if (c.moment) got.moment = true; } if (c.img) got.img = true; }); if (n > got.filled) { got.filled = n; got.code = code; }
        }));
      });
    });
    Promise.all(jobs).catch(function () { bad = true; }).then(function () { W8P.busy = false; W8P.sid = sid; W8P.codes = key; W8P.data = bad ? null : got; if (!bad) { window.ERG_MY_SBD = { sid: sid, rooms: Object.keys(sbd).map(function (k) { return sbd[k]; }) }; try { if (window.ERG_PUBLISH_SCORE) window.ERG_PUBLISH_SCORE(); } catch (x) {} } if ($('lobby').classList.contains('on')) { try { renderStoryboardEntry(); } catch (x) {} } });
  }
  function w8Steps(rows) {
    var P = W8P.sid === APP.me.sid ? W8P.data : null;
    return [{ key: 'cards', label: '有訪談卡的房間 ≥1', ok: rows.some(function (x) { return x.open; }) }, { key: 'persona', label: '人物誌 2 位', ok: P ? P.personas >= 2 : null }, { key: 'cells', label: '故事板 6 格有內容', ok: P ? P.filled >= 6 : null },
      { key: 'moment', label: '標出關鍵時刻', ok: P ? !!P.moment : null }, { key: 'img', label: window.ERG_STORYBOARD.IMG_GOAL, ok: P ? !!P.img : null }];   /* 11-02：第五項＝AI 生成圖片（故事板任一格放了圖）；每個還缺的項目接「現在去做」＋按鈕（SB.guideSteps） */
  }
  function renderStoryboardEntry() {
    var SB = window.ERG_STORYBOARD, RL = window.ERG_REPORT_LEVEL, PER = window.ERG_PERSONAS; if (!SB || !RL || !APP.me.sid) return;
    var card = $('sbCard');
    if (!card) { card = document.createElement('div'); card.id = 'sbCard'; card.className = 'card'; var pb = w8Started() && $('progressBox') && $('progressBox').closest('.card'), anchorCard = $('createBtn').closest('.card'); if (pb) pb.parentNode.insertBefore(card, pb); else anchorCard.parentNode.insertBefore(card, anchorCard.nextSibling); }
    SB.injectCss(document);
    var sid = String(APP.me.sid), pr = (APP.me.profile && APP.me.profile.progress) || {}, mobile = /Mobi|Android|iPhone/i.test(navigator.userAgent) || location.pathname.indexOf('m.html') >= 0;
    var mine = [], seenMap = {}; try { seenMap = JSON.parse(localStorage.getItem('erg_room_seen_' + sid) || '{}') || {}; } catch (x) {}
    DB.listRooms(APP.SESS).forEach(function (r) {
      var full = DB.getRoom(r.code); if (!full || !full.members || !full.members[sid]) return;
      var pl = CORE.getPlayer(full, sid) || { interviews: [], conclusions: [] }, mk = [];
      try { mk = L.listMarkers((DB.getScene && DB.getScene(r.code) || []).concat(CORE.mcardEls(full))).filter(function (m) { return String(m.author) === sid; }); } catch (x) {}
      var mem = full.members[sid] || {}, seen = Number(seenMap[r.code]) || 0;
      mine.push({ code: r.code, caseId: full.case || 'sms', interviews: pl.interviews, conclusions: pl.conclusions, markers: mk, mainPersona: caseMeta(full.case || 'sms').mainPersona, seenAt: seen || Number(mem.joinedAt) || 0, seenKind: seen ? 'last' : 'join' });
    });
    var skill = { ask: pr.ask || 1, ctx: pr.ctx || 1 }, caseNames = {};
    CASELIST.forEach(function (c) { caseNames[c.meta.id] = c.meta.short || c.meta.name; });
    function personaNames(c) { var o = {}; (PER.PERSONAS || []).forEach(function (p) { o[p.id] = p.name; }); (c.personas || []).forEach(function (p) { o[p.id] = p.name; }); return o; }
    var sel = ($('caseSel') && $('caseSel').value) || 'sms'; if (!sbTouched && mine.length) sel = mine[mine.length - 1].caseId;   /* 還沒動過案例選單：先看我最近進的那個案例 */
    var cobj = CASELIST.filter(function (c) { return c.meta.id === sel; })[0] || CASELIST[0];
    var keyIds = SB.keyIds(sel, cobj.meta, cobj.personas || []), recs = [];
    mine.filter(function (x) { return x.caseId === sel; }).forEach(function (x) { recs = recs.concat(x.interviews || []); });
    var e1 = SB.interviewedSummary(recs, keyIds, personaNames(cobj)); e1.caseName = cobj.meta.short || cobj.meta.name;
    var rows = SB.roomRows(mine, skill, caseNames);
    var lastRoom = ''; try { lastRoom = localStorage.getItem('erg_last_room_' + sid) || ''; } catch (x) {}
    /* 主按鈕開「能開故事板的房間（有 ≥1 張訪談卡）」裡最近進過的那間；沒有任何一間能開就灰掉，旁邊寫還缺什麼，並給「回去訪談」去補 */
    var openRows = rows.filter(function (x) { return x.open; });
    var mainPick = SB.pickMainRoom(rows, lastRoom), mainRoom = mainPick ? mainPick.code : '';   /* 11-02：開訪談卡最多的那間（一樣多才看最近進過的）；原本是最近進過的 */
    var bestRow = rows.slice().sort(function (a, b) { return (b.started - a.started) || (b.code === lastRoom) - (a.code === lastRoom); })[0] || null;
    var steps = w8Steps(rows);
    card.innerHTML = '<div class="row"><b style="flex:1;font-size:var(--fs-4)">' + (w8Started() ? '本週任務（W8~9）：把訪談接成故事板' : '第 8～9 週　UX 故事板') + '</b></div>' + (w8Started() ? SB.reminderHtml(SB.w9Reminder({ main: mainRoom ? { code: mainRoom } : null, P: W8P.sid === APP.me.sid ? W8P.data : null, mobile: mobile, cls: APP.me.cls })) : '') + SB.lobbyHtml({ mobile: mobile, entry1: e1, rooms: rows, main: mainRoom ? { code: mainRoom, cards: mainPick.cards, most: openRows.length > 1 } : null, mainRoom: bestRow ? bestRow.code : '', mainNeed: SB.need(bestRow || { cards: 0, started: 0 }), prog: { steps: SB.guideSteps(steps, { main: mainRoom ? { code: mainRoom } : null, P: W8P.sid === APP.me.sid ? W8P.data : null, mobile: mobile, revisit: bestRow ? bestRow.code : '' }), act: SB.nextAction({ main: mainRoom ? { code: mainRoom } : null, P: W8P.sid === APP.me.sid ? W8P.data : null, mobile: mobile }) } });
    card.insertAdjacentHTML('beforeend', matsHtml());
    if (DEMO) {   /* 展示模式：卡片預設收合，只露標題列與一行摘要，點一下才展開；展開狀態只存在記憶體，重整就回到收合 */
      var dgot = steps.filter(function (x) { return x.ok === true; }).length, dact = SB.nextAction({ main: mainRoom ? { code: mainRoom } : null, P: W8P.sid === APP.me.sid ? W8P.data : null, mobile: mobile });
      var dline = 'W8~9 本週任務｜' + (!mainRoom ? '下一步：先去問人，拿到第一張訪談卡' : (dact ? '下一步：' + dact.label : '故事板都完成了')) + '｜完成 ' + dgot + '/' + steps.length;
      card.innerHTML = '<details id="demoSbFold" class="demoFold"' + (APP.demoOpen && APP.demoOpen.sb ? ' open' : '') + '><summary>' + esc(dline) + '</summary>' + card.innerHTML + '</details>';
      var df = $('demoSbFold'); if (df) df.ontoggle = function () { APP.demoOpen.sb = df.open; };
    }
    bindMats(card); syncMats();
    loadW8P(mine.map(function (x) { return x.code; }));
    var b1 = $('sbEnter1'); if (b1) b1.onclick = function () { var t = $('createBtn'); t.scrollIntoView({ block: 'center' }); t.focus(); };
    Array.prototype.forEach.call(card.querySelectorAll('[data-create]'), function (b) { b.onclick = function () { var t = $('createBtn'); t.scrollIntoView({ block: 'center' }); t.focus(); }; });   /* 「去訪談」：還沒有房間時，帶去開房間／加入那一欄 */
    var b0 = $('sbMain0'); if (b0) b0.onclick = function () { var t = $('createBtn'); t.scrollIntoView({ block: 'center' }); t.focus(); };   /* 還沒有房間：先去開房間或加入 */
    Array.prototype.forEach.call(card.querySelectorAll('[data-revisit]'), function (b) { b.onclick = function () { joinCode(b.getAttribute('data-revisit')); }; });   /* 🩺 回去訪談＝進這間房（跟大廳原本進房同一個函式） */
    var b2 = $('sbEnter2'); if (b2) b2.onclick = function () {
      var best = rows.slice().sort(function (a, b) { return b.cards - a.cards; })[0], def = best && best.cards ? best.caseId : sel, ctx = { cases: {} };
      CASELIST.forEach(function (c) { var nm = personaNames(c); ctx.cases[c.meta.id] = { mainName: nm[c.meta.mainPersona] || '主角', goal: c.meta.goal, focus: c.meta.focus, caseName: c.meta.name }; });
      window.ERG_ROOM.openModal('<div id="sbHost"></div>'); $('modalBox').style.maxWidth = '1000px';
      SB.mountGuide($('sbHost'), { caseId: def, ctx: ctx, onClose: function () { window.ERG_ROOM.closeModal(); $('modalBox').style.maxWidth = ''; } });
    };
    Array.prototype.forEach.call(card.querySelectorAll('[data-export]'), function (b) {
      b.onclick = function () { b.disabled = true; var old = b.textContent; b.textContent = '整理中…'; window.ERG_PANELS.exportFromLobby(b.getAttribute('data-export'), function () { b.disabled = false; b.textContent = old; }); };
    });
    Array.prototype.forEach.call(card.querySelectorAll('[data-history]'), function (b) {
      b.onclick = function () { b.disabled = true; window.ERG_PANELS.historyFromLobby(b.getAttribute('data-history'), function () { b.disabled = false; }); };
    });
    if (!sbBound && $('caseSel')) { sbBound = true; $('caseSel').addEventListener('change', function () { sbTouched = true; try { renderStoryboardEntry(); } catch (x) {} }); }
  }
  $('createBtn').onclick = function () {
    var r = DB.createRoom(APP.SESS, APP.me.sid); DB.patchRoom(r.code, { case: $('caseSel').value, dow: Number($('dowSel').value), shift: $('shiftSel').value || 'day', cls: APP.me.cls || '', hostName: APP.me.name || APP.me.sid }); openRoom(r.code);
  };
  $('joinBtn').onclick = function () { joinCode($('codeInput').value.trim().toUpperCase()); };
  function joinCode(code) { try { $('lobbyErr').textContent = ''; openRoom(code); } catch (e) { $('lobbyErr').textContent = e.message; } }
  /* 線上模式：別人的房間平常只有索引，要先把整間房載進來才能進去（不然會用空白紀錄蓋掉原本的進度） */
  var openT = null;
  function openRoom(code) {
    if (DEMO) { if (window.ERG_DEMO && window.ERG_DEMO.note) window.ERG_DEMO.note(); return; }   /* 展示模式不進房間 */
    try { if (code && APP.me.sid) localStorage.setItem('erg_last_room_' + APP.me.sid, code); } catch (x) {}   /* 故事板的主按鈕要開「最近進過的那間」 */
    try { if (code && APP.me.sid) { var sk = 'erg_room_seen_' + APP.me.sid, sm = JSON.parse(localStorage.getItem(sk) || '{}'); sm[code] = Date.now(); localStorage.setItem(sk, JSON.stringify(sm)); } } catch (x) {}   /* 10-27 楊老師：大廳房間列顯示上次進入時間（伺服器只存加入時間，這裡記在這台裝置） */
    if (ONLINE && DB.watchRoom) {
      if (!code || !DB.hasRoom(code)) throw new Error(DB.ready() ? '找不到這個房間代碼' : '資料還在載入，請再試一次');
      DB.watchRoom(code);
      if (!DB.roomReady(code) || (DB.sceneReady && !DB.sceneReady(code))) {
        var tries = 0; clearInterval(openT); $('lobbyErr').textContent = '正在載入房間…';
        openT = setInterval(function () {
          tries += 1;
          if (DB.roomReady(code) && (!DB.sceneReady || DB.sceneReady(code))) { clearInterval(openT); $('lobbyErr').textContent = ''; window.ERG_ROOM.enter(code); }
          else if (tries > 50) { clearInterval(openT); $('lobbyErr').textContent = '房間載入太久，請再按一次。'; }
        }, 200);
        return;
      }
    }
    window.ERG_ROOM.enter(code);
  }
  data.listeners.push(function (topic) { if (topic === 'lobby' && $('lobby').classList.contains('on')) renderLobby(); });
  /* 11-05：大廳的檢核點要讀各房間的畫布（卡片、便利貼），畫布是第一次問到才開始訂閱、讀回來要一下子。原本讀回來沒有人重畫大廳，
     重新整理後進大廳會看到檢核點全是 ✘（要點進房間才恢復）；每間房第一次讀回來時，補畫一次大廳（4b4k0020、4b4k0190、4b4k0171）。 */
  var sceneSeen = {}, sceneT = 0;
  data.listeners.push(function (topic) {
    if (typeof topic !== 'string' || topic.indexOf('scene:') !== 0 || sceneSeen[topic]) return; sceneSeen[topic] = 1;
    clearTimeout(sceneT); sceneT = setTimeout(function () { try { if ($('lobby').classList.contains('on')) renderLobby(); } catch (e) {} }, 400);
  });
  /* 存檔被資料庫拒絕時要讓人看得到（以前只印在主控台，沒有人知道）。30 秒內只提醒一次。 */
  var dbErrT = 0;
  data.listeners.push(function (topic) {
    if (topic !== 'dberror' || Date.now() - dbErrT < 30000) return; dbErrT = Date.now();
    var msg = '⚠ 剛才那一步沒有存到雲端。請按「回報」告訴老師你剛剛在做什麼。';
    if (window.ERG_ROOM && window.ERG_ROOM.cur && window.ERG_ROOM.toast) window.ERG_ROOM.toast(msg); else if ($('lobbyErr')) $('lobbyErr').textContent = msg;
  });

  /* 成就：①頁面可見且在房間裡，每分鐘 playMin +1；②把自己的指標摘要寫到 er/{sess}/score/{sid}（小節點，全班可讀、排行用）。
     10-19 降流量：變動判斷不含 playMin（累計滿 5 分鐘或離開頁面才補寫，見 achievements.js scoreDecide）；
     整份 score 節點只在「成就」分頁開著時才訂閱（平時只讀自己那一筆一次，用來避免把之前拿到的成就蓋掉）。 */
  var lastScore = null, myScoreAsked = false;
  function stageToast() { try { if (!APP.me || !APP.me.sid || $('avatar').classList.contains('on') || !(window.ERG_ROOM && window.ERG_ROOM.cur && window.ERG_ROOM.toast)) return; var n = APP.stageNotice(); if (n) window.ERG_ROOM.toast('你走到第 ' + n.stage + ' 階段「' + AV.stageName(n.stage) + '」，解鎖新造型：' + n.labels.join('、') + '（到「選角色」看看）'); } catch (e) {} }
  function ensureMyScore() {
    try { loadCold(); } catch (x) {}   /* 11-03 冷門清單（成就判定要用；一個很小的節點，3 小時內不重讀） */
    if (myScoreAsked || !ONLINE || !window.firebase || !APP.me.sid) return;
    myScoreAsked = true;
    syncMats();
    try { if (window.ERG_SYNC_ME) window.ERG_SYNC_ME.pull(window.firebase, APP.SESS, APP.me.sid, localStorage, function (ch) { if (ch) { try { if ($('lobby') && $('lobby').classList.contains('on')) renderLobby(); } catch (x) {} } }); } catch (x) {}   /* 11-10 4b4k0171：回報紀錄與清除清單以雲端為準，登入後讀一次（只讀自己的節點） */
    window.firebase.database().ref('er/' + APP.SESS + '/score/' + APP.me.sid).once('value', function (snap) { window.ERG_MY_SCORE = snap.val() || {}; window.ERG_SCORES_READY = true; try { if ($('lobby') && $('lobby').classList.contains('on')) renderLobby(); } catch (x) {} }, function () { myScoreAsked = false; });   /* 10-27：在大廳（還沒進房間）也要讀自己的成績，讀到之後重畫大廳，不然指引卡一直顯示「現在共 0 枚」（曾亮瑜、何詩涵都是在大廳回報） */
    try { window.firebase.database().ref('prx/' + APP.SESS + '/ach/' + APP.me.sid).once('value', function (snap) { window.ERG_MY_PX_ACH = Object.keys(snap.val() || {}); stageToast(); }, function () {}).catch(function () {}); } catch (e) {}
    try { window.firebase.database().ref('prx/' + APP.SESS + '/doc/' + APP.me.sid).once('value', function (snap) { window.ERG_MY_PX_DOC = snap.val() || {}; stageToast(); }, function () {}).catch(function () {}); } catch (e) {}   /* 11-04：階段造型的訊號（只讀自己的提案文件） */   /* 11-03：提案室原型成就 */
    try { window.firebase.database().ref('sbx/' + APP.SESS + '/sbach/' + APP.me.sid).once('value', function (snap) { var v = snap.val() || {}; window.ERG_MY_SB_ACH = String(v.ids || '').split(',').filter(Boolean); }, function () {}); } catch (e) {}   /* 10-26：W8 故事板成就 */
  }
  function publishScore(force) {
    var R = window.ERG_ROOM, c = R && R.cur, A = window.ERG_ACH, P = window.ERG_PANELS;
    if (!ONLINE || !window.firebase || !c || !A || !APP.me.sid) return;
    ensureMyScore(); scoreWatch.tick();
    if (!window.ERG_SCORES_READY) return;   /* 10-15：還沒讀到自己之前發布的成就就先不寫，不然會把別間房拿到的蓋成較少 */
    var s = A.summary(c.player, P && P.achCtx ? P.achCtx() : {}); var prevSc = window.ERG_MY_SCORE || {}; s.skAsk = Math.max(Number(s.skAsk) || 1, Number(prevSc.skAsk) || 0); s.skCtx = Math.max(Number(s.skCtx) || 1, Number(prevSc.skCtx) || 0);   /* 11-30：這些累計欄位也只准往大寫——成績是照『現在這間房』算的，換到累計較少的房間會把已發布的較大值蓋掉（劉人僡便利貼 26→0、張伯傑房間數 13→2）。playMin 是逐房累加、另有節流邏輯，不在這裡處理 */ ['cards', 'chatTurns', 'chatUniq', 'conclusions', 'events', 'partners'].forEach(function (k) { s[k] = Math.max(Number(s[k]) || 0, Number(prevSc[k]) || 0); });   /* 11-10 4b4k0171：新房間的技能預設 1 不可蓋掉已發布的較高等級（等級不倒退） */
    s.name = APP.me.name || APP.me.sid; s.cls = APP.me.cls || ''; s.t = Date.now();
    var d = A.scoreDecide(lastScore, s, force === true);
    if (!d.write) return; lastScore = { sig: d.sig, playMin: Number(s.playMin) || 0 };
    try { window.firebase.database().ref('er/' + APP.SESS + '/score/' + APP.me.sid).set(s); } catch (e) { if (window.console) console.warn('score 寫入失敗', e); }
  }
  window.ERG_PUBLISH_SCORE = publishScore;
  setInterval(function () {
    var R = window.ERG_ROOM, c = R && R.cur; if (!c || document.hidden) return;
    c.player.playMin = (Number(c.player.playMin) || 0) + 1; if (R.persist) R.persist(true); publishScore();
  }, 60000);
  document.addEventListener('visibilitychange', function () { if (document.hidden) publishScore(true); });   /* 離開頁面時把累計分鐘補寫一次 */
  var scoreWatch = {
    inner: null,
    ensure: function () {
      if (!this.inner) this.inner = window.ERG_ACH.makeScoreWatch({
        getTab: function () { var R = window.ERG_ROOM; return R && R.cur ? R.cur.tab : ''; },
        subscribe: function () {
          var ref = window.firebase.database().ref('er/' + APP.SESS + '/score');
          var cb = ref.on('value', function (snap) { window.ERG_SCORES = snap.val() || {}; var R = window.ERG_ROOM; if (R && R.cur && R.cur.tab === 'ach' && window.ERG_PANELS) window.ERG_PANELS.renderAch(); });
          return function () { ref.off('value', cb); };
        }
      });
      return this.inner.ensure();
    },
    tick: function () { return this.inner ? this.inner.tick() : false; }
  };
  function ensureScoreWatch() { if (!ONLINE || !window.firebase || !APP.me.sid || !window.ERG_ACH) return; ensureMyScore(); scoreWatch.ensure(); }
  window.ERG_ENSURE_SCORE_WATCH = ensureScoreWatch;

  /* 三班輪播展示：把 demo_rotate.js 轉好的資料放進記憶體資料層，然後進大廳（大廳程式原樣算畫面）。沒有任何寫入雲端的路徑 */
  if (DEMO) {
    APP.demo = true; APP.demoOpen = { sb: false, w2: false };
    APP.isTeacherEmail = function (e) { return MULTI_LOGIN.indexOf(String(e || '').toLowerCase()) >= 0; };
    APP.demoPersonaIds = function (cid) { var c = CASELIST.filter(function (x) { return x.meta.id === cid; })[0] || CASELIST[0]; return window.ERG_STORYBOARD.keyIds(c.meta.id, c.meta, c.personas || []); };
    APP.demoApply = function (pack) {
      var st = data.storage, ks = [], i; for (i = 0; i < st.length; i++) ks.push(st.key(i)); ks.forEach(function (k) { st.removeItem(k); });
      var me = pack.me; APP.me.sid = me.sid; APP.me.cls = me.cls; APP.me.name = me.name; APP.me.email = ''; APP.me.uid = null; APP.me.profile = pack.profile; CORE.saveProfile(APP.storage, me.sid, pack.profile);
      var mainCode = '';
      pack.rooms.forEach(function (r) {
        var room = DB.createRoom(APP.SESS, r.host), patch = { case: r.case, dow: 1, shift: 'day', cls: r.cls, hostName: r.hostName };
        if (r.player) { patch.players = {}; patch.players[r.host] = r.player; }
        DB.patchRoom(room.code, patch); if (r.main) mainCode = room.code;
      });
      var w = {}; Object.keys(pack.w8p).forEach(function (k) { w[k] = pack.w8p[k]; }); w.code = mainCode;
      W8P = { sid: me.sid, codes: '', busy: false, data: w }; sbTouched = false;
      GUIDE.loaded = true; GUIDE.sid = me.sid; GUIDE.g = null; GUIDE.r = null; GUIDE.h = null;   /* 展示模式沒有指引資料：別一直顯示「讀取中」 */
      enterLobby();
    };
  }
  window.__ERG_DEBUG = { APP: APP, DB: DB };
})();
