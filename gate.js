// 加密登入版載入器（通用）。由 build.py 在最前面填入 SITE_CONFIG。
// 流程：Google 登入 → 從 RTDB 讀 AES 金鑰（權限只看資料庫規則）→ 解密 payload → 在記憶體裡的虛擬檔案系統載入這一頁。
// payload：前 12 位元組 IV＋AES-256-GCM 密文（含 16 位元組標籤，無附加資料）。解開是 {"v":2,"files":{路徑:{"t":"text"|"b64","d":內容}}}。
var SITE_CONFIG = {"firebase": {"apiKey": "AIzaSyDD0t3h27gEkfNhdbiTqu4cqn2YAU3LaLg", "authDomain": "gen-lang-client-0556836042.firebaseapp.com", "databaseURL": "https://gen-lang-client-0556836042-default-rtdb.asia-southeast1.firebasedatabase.app", "projectId": "gen-lang-client-0556836042", "appId": "1:911490667259:web:32ee1c648fa14dc390565e"}, "keyPath": "siteKeys/painEr", "teacherKeyPath": "siteKeys/painEr_t", "teacherPages": ["teacher.html", "teacher_hub.html", "sb_dashboard.html", "proposal_dashboard.html"], "gzip": false};
(function () {
  var CS = document.currentScript, ROOT = new URL('.', CS.src), V = 'https://www.gstatic.com/firebasejs/10.12.2/';
  var $ = function (id) { return document.getElementById(id); };
  var TEACHER = {}; (SITE_CONFIG.teacherPages || []).forEach(function (p) { TEACHER[p] = 1; });
  function say(t) { if ($('msg')) $('msg').textContent = t || ''; }
  function err(t) { if ($('err')) $('err').textContent = t || ''; }
  function busy(b) { if ($('go')) $('go').disabled = !!b; }
  function load(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('載入失敗：' + src)); }; document.head.appendChild(s); }); }
  function b64bytes(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  var TYPES = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', html: 'text/html', htm: 'text/html', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain', xml: 'application/xml', wasm: 'application/wasm' };

  /* ---------- 虛擬檔案系統 ---------- */
  var FS = {}, BLOB = {}, BUSY = {};
  var BLOBREAL = {}; // blob 網址 → 真實網址（讓 document.currentScript.src 看起來是原本的網址，站內用它推算相對路徑的程式才不會壞）
  function has(p) { return Object.prototype.hasOwnProperty.call(FS, p); }
  function norm(p) { var o = []; p.split('/').forEach(function (s) { if (s === '..') o.pop(); else if (s && s !== '.') o.push(s); }); return o.join('/'); }
  function resolve(base, rel) { rel = rel.split('#')[0].split('?')[0]; if (rel.charAt(0) === '/') return norm(rel); var dir = base.indexOf('/') >= 0 ? base.slice(0, base.lastIndexOf('/') + 1) : ''; return norm(dir + rel); }
  function isRel(u) { return !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u); }
  function ext(p) { return p.split('.').pop().toLowerCase(); }
  function isModuleJs(t) { return /(^|[\n;])\s*(import|export)\b[^(]/.test(t) || /\bimport\s*\(/.test(t); }
  function absUrl(p) { return new URL(p.split('/').map(encodeURIComponent).join('/'), ROOT).href; }
  function cssRewrite(t, path) {
    function sub(u) { u = u.trim(); if (!isRel(u) || /^data:/i.test(u)) return null; var p = resolve(path, u); return has(p) ? blobFor(p) : null; }
    t = t.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, function (m, q, u) { var b = sub(u); return b ? 'url("' + b + '")' : m; });
    return t.replace(/@import\s+(["'])([^"']+)\1/g, function (m, q, u) { var b = sub(u); return b ? '@import "' + b + '"' : m; });
  }
  function jsRewrite(t, path) {
    t = t.replace(/import\.meta\.url/g, JSON.stringify(absUrl(path))); // 模組以 blob 載入時 import.meta.url 會變 blob:，換成原本的絕對網址
    return t.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\n]+)\2/g, function (m, a, q, s) {
      if (!/^(\.{0,2}\/)/.test(s)) return m; var p = resolve(path, s); return has(p) ? a + q + absUrl(p) + q : m;
    });
  }
  function blobFor(p) {
    if (BLOB[p]) return BLOB[p]; if (BUSY[p]) return null; BUSY[p] = 1;
    var f = FS[p], e = ext(p), type = TYPES[e] || 'application/octet-stream', data;
    if (f.t === 'b64') data = b64bytes(f.d);
    else { data = f.d; if (e === 'css') data = cssRewrite(data, p); else if ((e === 'js' || e === 'mjs') && isModuleJs(data)) data = jsRewrite(data, p); }
    BLOB[p] = URL.createObjectURL(new Blob([data], { type: type })); BLOBREAL[BLOB[p]] = absUrl(p); delete BUSY[p]; return BLOB[p];
  }
  function mapUrl(u, tag) {
    var x; try { x = new URL(String(u), document.baseURI); } catch (e) { return null; }
    if (x.origin !== ROOT.origin || x.pathname.indexOf(ROOT.pathname) !== 0) return null;
    var p; try { p = decodeURIComponent(x.pathname.slice(ROOT.pathname.length)); } catch (e) { return null; }
    if (tag === 'IFRAME' && /\.html?$/i.test(p)) return null;
    return has(p) ? blobFor(p) : null;
  }
  function vpath(loc) { var p = decodeURIComponent(loc.pathname.slice(ROOT.pathname.length)); return (!p || p.charAt(p.length - 1) === '/') ? p + 'index.html' : p; }

  /* 只做一次的全域補丁（同一個 window，換頁後仍有效） */
  var patched = false;
  function patchOnce() {
    if (patched) return; patched = true;
    var of = window.fetch;
    window.fetch = function (i, init) {
      try { if (typeof i === 'string' || i instanceof URL) { var m = mapUrl(i); if (m) return of.call(this, m, init); } else if (i && i.url) { var m2 = mapUrl(i.url); if (m2) return of.call(this, new Request(m2, i), init); } } catch (e) {}
      return of.apply(this, arguments);
    };
    var oo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { var mm = mapUrl(u); if (mm) arguments[1] = mm; return oo.apply(this, arguments); };
    var OW = window.Worker; if (OW) { window.Worker = function (u, o) { return new OW(mapUrl(u) || u, o); }; window.Worker.prototype = OW.prototype; }
    ['HTMLImageElement', 'HTMLSourceElement', 'HTMLMediaElement', 'HTMLIFrameElement', 'HTMLEmbedElement', 'HTMLTrackElement', 'HTMLScriptElement'].forEach(function (n) {
      var P = window[n] && window[n].prototype; if (!P) return; var d = Object.getOwnPropertyDescriptor(P, 'src'); if (!d || !d.set) return;
      Object.defineProperty(P, 'src', { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { d.set.call(this, mapUrl(v, this.tagName) || v); } });
    });
    (function () { var d = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src'); if (!d || !d.get) return;
      Object.defineProperty(HTMLScriptElement.prototype, 'src', { configurable: true, enumerable: d.enumerable, get: function () { var v = d.get.call(this); return BLOBREAL[v] || v; }, set: d.set }); })();
    var sa = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (n, v) { if (/^(src|href|poster)$/i.test(n) && typeof v === 'string' && /^(IMG|SOURCE|VIDEO|AUDIO|TRACK|EMBED|IFRAME|LINK|SCRIPT)$/.test(this.tagName)) { var m = mapUrl(v, this.tagName); if (m) v = m; } return sa.call(this, n, v); };
  }

  /* ---------- 顯示一頁 ---------- */
  var SHIM = '<script>(function(){var G=window.__gate;'
    + 'addEventListener("popstate",function(){G.pop();});'
    + 'document.addEventListener("click",function(e){if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");if(!a||a.target==="_blank"||a.hasAttribute("download"))return;if(G.link(a.getAttribute("href")))e.preventDefault();},true);'
    + 'document.addEventListener("submit",function(e){var f=e.target;if(!f||f.method&&f.method.toLowerCase()==="post")return;var u=new URL(f.getAttribute("action")||"",document.baseURI);var q=new URLSearchParams(new FormData(f));u.search=q.toString();if(G.link(u.pathname.slice(G.rootPath)+u.search,true))e.preventDefault();},true);'
    + 'var TAGS=/^(IMG|SOURCE|VIDEO|AUDIO|TRACK|EMBED|IFRAME|LINK|OBJECT)$/;function fix(el){if(el.nodeType!==1)return;if(TAGS.test(el.tagName)){["src","href","poster","data"].forEach(function(a){var v=el.getAttribute&&el.getAttribute(a);if(v&&!/^(blob:|data:)/.test(v)){var m=G.map(v,el.tagName);if(m&&m!==v)el.setAttribute(a,m);}});}var k=el.children;for(var i=0;k&&i<k.length;i++)fix(k[i]);}'
    + 'new MutationObserver(function(ms){ms.forEach(function(m){if(m.type==="attributes")fix(m.target);else m.addedNodes.forEach(fix);});}).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:["src","href","poster","data"]});'
    + 'addEventListener("DOMContentLoaded",function(){var b=document.createElement("button");b.type="button";b.id="gateOut";b.textContent="登出";'
    + 'b.style.cssText="position:fixed;top:8px;right:8px;z-index:2147483000;min-height:44px;min-width:64px;padding:8px 14px;border-radius:10px;border:2px solid #8FA3A8;background:rgba(20,30,34,.92);color:#E5ECEE;font:700 16px sans-serif;cursor:pointer";'
    + 'b.onclick=function(){G.signOut();};document.body.appendChild(b);'
    + 'if(location.hash){try{var t=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(t)t.scrollIntoView();}catch(e){}}});})();<\/script>';

  function pageHtml(path) {
    var html = FS[path].d;
    function attr(tag, m) { return tag.replace(/(\s)(src|href|poster|data)=(["'])([^"']*)\3/gi, function (mm, sp, n, q, u) { if (!isRel(u)) return mm; var p = resolve(path, u); return has(p) && !/^(a|area)$/i.test(m) && !(/^iframe$/i.test(m) && /\.html?$/i.test(p)) ? sp + n + '=' + q + blobFor(p) + q : mm; }); }
    html = html.replace(/<(script|link|img|source|video|audio|iframe|embed|track|object)\b[^>]*>/gi, function (tag, name) { return attr(tag, name); });
    html = html.replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, function (m, a, css) { return '<style' + a + '>' + cssRewrite(css, path) + '</style>'; });
    var map = {};
    Object.keys(FS).forEach(function (p) { var e = ext(p); if ((e === 'js' || e === 'mjs') && FS[p].t === 'text' && isModuleJs(FS[p].d)) map[absUrl(p)] = blobFor(p); });
    var im = Object.keys(map).length ? '<script type="importmap">' + JSON.stringify({ imports: map }).replace(/</g, '\\u003c') + '<\/script>' : '';
    var i = html.search(/<head[^>]*>/i);
    if (i >= 0) { var j = html.indexOf('>', i) + 1; return html.slice(0, j) + im + SHIM + html.slice(j); }
    var k = html.search(/<html[^>]*>/i); if (k >= 0) { var l = html.indexOf('>', k) + 1; return html.slice(0, l) + '<head>' + im + SHIM + '</head>' + html.slice(l); }
    return '<head>' + im + SHIM + '</head>' + html;
  }
  function show(path) {
    if (!has(path)) throw new Error('找不到頁面：' + path);
    var h = pageHtml(path); window.__vp = path;
    document.open(); document.write(h); document.close();
  }
  function urlFor(path) { return new URL(path.split('/').map(encodeURIComponent).join('/'), ROOT); }

  /* ---------- 金鑰與解密 ---------- */
  var fb = null, loaded = {};
  function readKey(keyPath) {
    return firebase.database().ref(keyPath).get().then(function (s) { if (!s.exists() || typeof s.val() !== 'string') throw { code: 'no-key' }; return s.val(); });
  }
  function decryptPayload(file, key64) {
    return Promise.all([fetch(new URL(file, ROOT).href, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('讀不到內容檔（' + r.status + '）'); return r.arrayBuffer(); }),
      crypto.subtle.importKey('raw', b64bytes(key64), 'AES-GCM', false, ['decrypt'])]).then(function (a) {
      var buf = new Uint8Array(a[0]); return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, a[1], buf.slice(12));
    }).then(function (plain) { return SITE_CONFIG.gzip ? new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : plain; }).then(function (plain) { var o = JSON.parse(new TextDecoder().decode(plain)); Object.keys(o.files).forEach(function (p) { FS[p] = o.files[p]; }); });
  }
  function ensure(which) { // which: 'main' | 'teacher'
    if (loaded[which]) return loaded[which];
    var kp = which === 'main' ? SITE_CONFIG.keyPath : SITE_CONFIG.teacherKeyPath, pf = which === 'main' ? 'payload.bin' : 'payload_teacher.bin';
    return (loaded[which] = readKey(kp).then(function (k) { return decryptPayload(pf, k); }).catch(function (e) { delete loaded[which]; throw e; }));
  }
  function ensureFor(path) { return ensure('main').then(function () { return TEACHER[path] ? ensure('teacher') : null; }); }

  window.__gate = {
    rootPath: ROOT.pathname.length, map: mapUrl,
    signOut: function () { var p; try { p = fb.auth().signOut(); } catch (e) {} return Promise.resolve(p).then(null, function () {}).then(function () { location.replace(location.href.split('#')[0]); }); },
    link: function (href, already) {
      if (!href) return false;
      var u; if (already) u = new URL(href, ROOT); else { if (!isRel(href)) { try { var x = new URL(href); if (x.origin !== ROOT.origin) return false; u = x; } catch (e) { return false; } } else u = new URL(href, document.baseURI); }
      if (u.origin !== ROOT.origin || u.pathname.indexOf(ROOT.pathname) !== 0) return false;
      var p = vpath(u), isPage = /\.html?$/i.test(p) || p.charAt(p.length - 1) === '/';
      if (!isPage) return false;
      if (!has(p) && !TEACHER[p]) return false;
      if (u.pathname === location.pathname && u.search === location.search && u.hash && !already) { return false; } // 同頁錨點交給瀏覽器
      ensureFor(p).then(function () { if (!has(p)) throw new Error('x'); history.pushState(null, '', u.href); show(p); }).catch(function (e) { alert((e && /permission|PERMISSION_DENIED|no-key/i.test(e.code || e.message || '')) ? '這個帳號沒有權限。' : '打不開這一頁。'); });
      return true;
    }
  };
  window.__gate.pop = function () { var p = vpath(location); if (has(p)) { try { show(p); } catch (e) {} } else location.reload(); };

  function boot() {
    load(V + 'firebase-app-compat.js').then(function () { return load(V + 'firebase-auth-compat.js'); }).then(function () { return load(V + 'firebase-database-compat.js'); }).then(function () {
      firebase.initializeApp(SITE_CONFIG.firebase); fb = firebase;
      var auth = firebase.auth(), prov = new firebase.auth.GoogleAuthProvider(), started = false;
      window.__gateSignOut = function () { return auth.signOut(); };
      $('out').onclick = function () { window.__gate.signOut(); };
      auth.getRedirectResult().catch(function (e) { err('登入失敗：' + (e.code || '') + ' ' + (e.message || e)); });
      $('go').onclick = function () {
        err(''); busy(true); say('正在開登入視窗…');
        auth.signInWithPopup(prov).catch(function (e) {
          if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) { say('彈出視窗被擋，改用整頁登入…'); return auth.signInWithRedirect(prov); }
          busy(false); say(''); err('登入失敗：' + (e.code || '') + ' ' + (e.message || e));
        });
      };
      auth.onAuthStateChanged(function (u) {
        if ($('out')) if ($('out')) $('out').hidden = !u; // 換頁後殼頁元素已不在（站內程式再觸發登入狀態事件時不要報錯）
        if (!u) { busy(false); return; }
        if (started) return; started = true; busy(true);
        say('已登入：' + (u.email || '') + '，正在確認權限…');
        var page = window.__SITE_PAGE || vpath(location);
        ensureFor(page).then(function () { patchOnce(); say('驗證通過，正在載入…'); show(page); }).catch(function (e) {
          var c = (e && (e.code || e.message)) || String(e), denied = /permission|PERMISSION_DENIED|no-key/i.test(c);
          err(denied ? '這個帳號沒有權限。' : '打不開：' + c); say(''); started = false;
          if (denied) auth.signOut(); else busy(false);
        });
      });
    }).catch(function (e) { err('登入元件載入失敗，請確認網路後重新整理。（' + (e.message || e) + '）'); busy(true); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
