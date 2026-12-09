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
    function sub(u) { u = u.trim(); if (!isRel(u) || /^data:/i.test(u)) return null; var p = resolve(path, u); return has(p) ? blobFor(p) : (MBLOB[p] || null); }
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

  /* ---------- 大型媒體檔：個別加密、用到才解密 ---------- */
  // build.py --media：每個媒體檔切成 4MB 段，各段獨立 AES-GCM（IV＋密文＋標籤，附加資料＝「代號|段號」），存成 m/<代號>.enc。
  // 頁面引用的路徑不變：gate 在 <img>/<video>/<source>/poster/fetch/new Image().src/innerHTML 這些入口攔截，下載 .enc → 邊收邊解 → blob 網址。
  var MEDIA = {}, MCH = 4194304, MKEY = null, MBLOB = {}, MPEND = {}, MQ = [], MRUN = 0, GM = '__gm';
  var SA0 = Element.prototype.setAttribute, RA0 = Element.prototype.removeAttribute;
  function isMedia(p) { return Object.prototype.hasOwnProperty.call(MEDIA, p); }
  function mediaPath(u) {
    if (u == null || u === '' || /^(blob:|data:)/i.test(String(u))) return null;
    var x; try { x = new URL(String(u), document.baseURI); } catch (e) { return null; }
    if (x.origin !== ROOT.origin || x.pathname.indexOf(ROOT.pathname) !== 0) return null;
    var p; try { p = decodeURIComponent(x.pathname.slice(ROOT.pathname.length)); } catch (e) { return null; }
    return isMedia(p) ? p : null;
  }
  function pump() { while (MRUN < 4 && MQ.length) MQ.shift()(); }
  function mq(fn) { return new Promise(function (ok, no) { MQ.push(function () { MRUN++; var f; try { f = fn(); } catch (e) { f = Promise.reject(e); } f.then(ok, no).then(function () { MRUN--; pump(); }); }); pump(); }); }
  function mediaLoad(p) {
    if (MBLOB[p]) return Promise.resolve(MBLOB[p]);
    if (MPEND[p]) return MPEND[p];
    var m = MEDIA[p], type = TYPES[ext(p)] || 'application/octet-stream', stride = MCH + 28, idx = 0, parts = [], pieces = [], plen = 0, enc = new TextEncoder();
    function dec(c) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: c.subarray(0, 12), additionalData: enc.encode(m.i + '|' + (idx++)) }, MKEY, c.subarray(12)).then(function (pt) { parts.push(new Uint8Array(pt)); }); }
    function take(n) { var out = new Uint8Array(n), o = 0; while (o < n) { var h = pieces[0], k = Math.min(h.length, n - o); out.set(h.subarray(0, k), o); o += k; if (k === h.length) pieces.shift(); else pieces[0] = h.subarray(k); } plen -= n; return out; }
    return (MPEND[p] = mq(function () {
      return fetch(new URL('m/' + m.i + '.enc', ROOT).href).then(function (r) {
        if (!r.ok) throw new Error('讀不到媒體（' + r.status + '）');
        function drain(done) { var q = Promise.resolve(); while (plen >= stride) (function (c) { q = q.then(function () { return dec(c); }); })(take(stride)); return q.then(function () { if (done && plen) return dec(take(plen)); }); }
        if (!r.body || !r.body.getReader) return r.arrayBuffer().then(function (ab) { pieces.push(new Uint8Array(ab)); plen = ab.byteLength; return drain(true); });
        var rd = r.body.getReader();
        function step() { return rd.read().then(function (s) { if (s.value && s.value.length) { pieces.push(s.value); plen += s.value.length; } return drain(s.done).then(function () { return s.done ? null : step(); }); }); }
        return step();
      }).then(function () { var u = URL.createObjectURL(new Blob(parts, { type: type })); parts = null; return (MBLOB[p] = u); });
    })).catch(function (e) { delete MPEND[p]; throw e; });
  }
  /* 元素的媒體屬性：el.__gm = {屬性: 虛擬路徑}；解密完成才用原生 setAttribute 換成 blob 網址 */
  var IO = null, IOW = typeof WeakMap === 'function' ? new WeakMap() : null;
  function lazyEl(el, attr) {
    if (attr === 'poster' || !IO && !('IntersectionObserver' in window) || !IOW || !el.isConnected) return false;
    var t = el.tagName; if (t === 'SOURCE') { el = el.parentNode; t = el && el.tagName; }
    return t === 'VIDEO' || t === 'AUDIO' || (t === 'IMG' && el.getAttribute('loading') === 'lazy');
  }
  function gmApply(el, attr, p) {
    var tk = el[GM]; if (!tk || tk[attr] !== p || !MBLOB[p] || el.getAttribute(attr) === MBLOB[p]) return;
    SA0.call(el, attr, MBLOB[p]);
    if (el.tagName === 'SOURCE' && el.parentNode && el.parentNode.load) { try { el.parentNode.load(); } catch (e) {} }
  }
  function gmRun(el, attr, p) {
    return mediaLoad(p).then(function () { gmApply(el, attr, p); }, function () { try { el.dispatchEvent(new Event('error')); } catch (e) {} });
  }
  function gmSet(el, attr, p) {
    (el[GM] || (el[GM] = {}))[attr] = p;
    if (MBLOB[p]) return gmApply(el, attr, p);
    if (lazyEl(el, attr)) {
      var tg = el.tagName === 'SOURCE' ? el.parentNode : el;
      if (!IO) IO = new IntersectionObserver(function (es) { es.forEach(function (e) { if (!e.isIntersecting) return; IO.unobserve(e.target); (IOW.get(e.target) || []).forEach(function (x) { gmRun(x[0], x[1], x[2]); }); IOW.delete(e.target); }); }, { rootMargin: '400px' });
      var l = IOW.get(tg) || []; l.push([el, attr, p]); IOW.set(tg, l); IO.observe(tg);
    } else gmRun(el, attr, p);
  }
  function gmScan(el) { // 靜態頁面／innerHTML 改寫出來的 data-gm-* → 登記
    if (!el || el.nodeType !== 1) return;
    ['src', 'href', 'poster', 'data'].forEach(function (a) { var v = el.getAttribute('data-gm-' + a); if (v) { RA0.call(el, 'data-gm-' + a); gmSet(el, a, v); } });
  }
  function gmPending(el) { // 這個媒體元素（含 <source> 子元素）還沒解完的 [元素, 屬性, 路徑]
    var out = [], all = [el].concat([].slice.call(el.querySelectorAll ? el.querySelectorAll('source') : []));
    all.forEach(function (x) { gmScan(x); var t = x[GM]; if (t) Object.keys(t).forEach(function (a) { if (!MBLOB[t[a]] || x.getAttribute(a) !== MBLOB[t[a]]) out.push([x, a, t[a]]); }); });
    return out;
  }
  function htmlRewrite(h) { // innerHTML／insertAdjacentHTML 的字串裡：指到媒體檔的屬性先改成 data-gm-*；指到 payload 內檔案（圖片、影片封面）的先換成 blob，避免瀏覽器先去要明碼網址而 404
    if (typeof h !== 'string' || h.indexOf('<') < 0 || !Object.keys(MEDIA).length) return h;
    return h.replace(/<(img|source|video|audio|track|embed|iframe|object|link)\b[^>]*>/gi, function (tag) {
      return tag.replace(/(\s)(src|href|poster|data)=(["'])([^"']*)\3/gi, function (m, sp, n, q, u) { var uu = u.replace(/&amp;/g, '&'), mp = mediaPath(uu); if (mp) return sp + 'data-gm-' + n.toLowerCase() + '=' + q + mp + q; var b = mapUrl(uu); return b && !/^(iframe|link|object|embed)$/i.test(tag.slice(1).split(/[\s>]/)[0]) ? sp + n + '=' + q + b + q : m; });
    });
  }
  function cssMedia(path) { // 頁面的 <style>、連結的 .css 裡用 url() 指到媒體檔的，先解好（CSS 沒辦法事後換）
    var out = {}, html = FS[path].d;
    function scan(t, base) { t.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, function (m, q, u) { u = u.trim(); if (isRel(u)) { var p = resolve(base, u); if (isMedia(p)) out[p] = 1; } return m; }); }
    (html.match(/<style\b[\s\S]*?<\/style>/gi) || []).forEach(function (t) { scan(t, path); });
    html.replace(/<link\b[^>]*>/gi, function (tag) { var h = /\bhref=["']([^"']+)["']/i.exec(tag); if (h && /stylesheet/i.test(tag) && isRel(h[1])) { var p = resolve(path, h[1]); if (has(p) && FS[p].t === 'text') scan(FS[p].d, p); } return tag; });
    return Object.keys(out);
  }
  function vpath(loc) { var p = decodeURIComponent(loc.pathname.slice(ROOT.pathname.length)); return (!p || p.charAt(p.length - 1) === '/') ? p + 'index.html' : p; }

  /* 只做一次的全域補丁（同一個 window，換頁後仍有效） */
  var patched = false;
  function patchOnce() {
    if (patched) return; patched = true;
    var of = window.fetch;
    window.fetch = function (i, init) {
      try { var mp = (typeof i === 'string' || i instanceof URL) ? mediaPath(i) : (i && i.url ? mediaPath(i.url) : null); if (mp) return mediaLoad(mp).then(function (b) { return of.call(window, b, init); }); } catch (e) {}
      try { if (typeof i === 'string' || i instanceof URL) { var m = mapUrl(i); if (m) return of.call(this, m, init); } else if (i && i.url) { var m2 = mapUrl(i.url); if (m2) return of.call(this, new Request(m2, i), init); } } catch (e) {}
      return of.apply(this, arguments);
    };
    var oo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { var mm = mapUrl(u); if (mm) arguments[1] = mm; return oo.apply(this, arguments); };
    var OW = window.Worker; if (OW) { window.Worker = function (u, o) { return new OW(mapUrl(u) || u, o); }; window.Worker.prototype = OW.prototype; }
    ['HTMLImageElement', 'HTMLSourceElement', 'HTMLMediaElement', 'HTMLIFrameElement', 'HTMLEmbedElement', 'HTMLTrackElement', 'HTMLScriptElement'].forEach(function (n) {
      var P = window[n] && window[n].prototype; if (!P) return; var d = Object.getOwnPropertyDescriptor(P, 'src'); if (!d || !d.set) return;
      Object.defineProperty(P, 'src', { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { var mp = mediaPath(v); if (mp) { gmSet(this, 'src', mp); return; } if (this[GM]) delete this[GM].src; d.set.call(this, mapUrl(v, this.tagName) || v); } });
    });
    (function () { var P = window.HTMLVideoElement && HTMLVideoElement.prototype, d = P && Object.getOwnPropertyDescriptor(P, 'poster'); if (!d || !d.set) return;
      Object.defineProperty(P, 'poster', { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { var mp = mediaPath(v); if (mp) { gmSet(this, 'poster', mp); return; } if (this[GM]) delete this[GM].poster; d.set.call(this, mapUrl(v) || v); } }); })();
    (function () { var op = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { var el = this, args = arguments, ps = gmPending(el).filter(function (x) { return x[1] === 'src'; });
      if (!ps.length) return op.apply(el, args); return Promise.all(ps.map(function (x) { return gmRun(x[0], x[1], x[2]); })).then(function () { return op.apply(el, args); }); }; })();
    (function () { var d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML'); if (d && d.set) Object.defineProperty(Element.prototype, 'innerHTML', { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { d.set.call(this, htmlRewrite(v)); } });
      var o = Object.getOwnPropertyDescriptor(Element.prototype, 'outerHTML'); if (o && o.set) Object.defineProperty(Element.prototype, 'outerHTML', { configurable: true, enumerable: o.enumerable, get: o.get, set: function (v) { o.set.call(this, htmlRewrite(v)); } });
      var ia = Element.prototype.insertAdjacentHTML; Element.prototype.insertAdjacentHTML = function (pos, h) { return ia.call(this, pos, htmlRewrite(h)); }; })();
    (function () { var d = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src'); if (!d || !d.get) return;
      Object.defineProperty(HTMLScriptElement.prototype, 'src', { configurable: true, enumerable: d.enumerable, get: function () { var v = d.get.call(this); return BLOBREAL[v] || v; }, set: d.set }); })();
    var sa = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (n, v) { if (/^(src|href|poster)$/i.test(n) && typeof v === 'string' && /^(IMG|SOURCE|VIDEO|AUDIO|TRACK|EMBED|IFRAME|LINK|SCRIPT)$/.test(this.tagName)) { var mp = mediaPath(v); if (mp) { gmSet(this, n.toLowerCase(), mp); return; } if (this[GM]) delete this[GM][n.toLowerCase()]; var m = mapUrl(v, this.tagName); if (m) v = m; } return sa.call(this, n, v); };
    Element.prototype.removeAttribute = function (n) { if (this[GM]) delete this[GM][String(n).toLowerCase()]; return RA0.call(this, n); };
  }

  /* ---------- 顯示一頁 ---------- */
  var SHIM = '<script>(function(){var G=window.__gate;'
    + 'addEventListener("popstate",function(){G.pop();});'
    + 'document.addEventListener("click",function(e){if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");if(!a)return;var mp=G.mp(a.getAttribute("href"));if(mp){e.preventDefault();G.open(mp,a.target);return;}if(a.target==="_blank"||a.hasAttribute("download"))return;if(G.link(a.getAttribute("href")))e.preventDefault();},true);'
    + 'document.addEventListener("submit",function(e){var f=e.target;if(!f||f.method&&f.method.toLowerCase()==="post")return;var u=new URL(f.getAttribute("action")||"",document.baseURI);var q=new URLSearchParams(new FormData(f));u.search=q.toString();if(G.link(u.pathname.slice(G.rootPath)+u.search,true))e.preventDefault();},true);'
    + 'var TAGS=/^(IMG|SOURCE|VIDEO|AUDIO|TRACK|EMBED|IFRAME|LINK|OBJECT)$/;function fix(el){if(el.nodeType!==1)return;G.scan(el);if(TAGS.test(el.tagName)){["src","href","poster","data"].forEach(function(a){var v=el.getAttribute&&el.getAttribute(a);if(v&&!/^(blob:|data:)/.test(v)){var mp=G.mp(v);if(mp){el.removeAttribute(a);G.gm(el,a,mp);return;}var m=G.map(v,el.tagName);if(m&&m!==v)el.setAttribute(a,m);}});}var k=el.children;for(var i=0;k&&i<k.length;i++)fix(k[i]);}'
    + 'new MutationObserver(function(ms){ms.forEach(function(m){if(m.type==="attributes")fix(m.target);else m.addedNodes.forEach(fix);});}).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:["src","href","poster","data"]});'
    + 'addEventListener("DOMContentLoaded",function(){var b=document.createElement("button");b.type="button";b.id="gateOut";b.textContent="登出";'
    + 'b.style.cssText="position:fixed;top:8px;right:8px;z-index:2147483000;min-height:44px;min-width:64px;padding:8px 14px;border-radius:10px;border:2px solid #8FA3A8;background:rgba(20,30,34,.92);color:#E5ECEE;font:700 16px sans-serif;cursor:pointer";'
    + 'b.onclick=function(){G.signOut();};document.body.appendChild(b);'
    + 'if(location.hash){try{var t=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(t)t.scrollIntoView();}catch(e){}}});})();<\/script>';

  function pageHtml(path) {
    var html = FS[path].d;
    function attr(tag, m) { return tag.replace(/(\s)(src|href|poster|data)=(["'])([^"']*)\3/gi, function (mm, sp, n, q, u) { if (!isRel(u)) return mm; var p = resolve(path, u); if (/^(a|area)$/i.test(m) || (/^iframe$/i.test(m) && /\.html?$/i.test(p))) return mm; return has(p) ? sp + n + '=' + q + blobFor(p) + q : (isMedia(p) ? sp + 'data-gm-' + n.toLowerCase() + '=' + q + p + q : mm); }); }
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
    window.__vp = path;
    return Promise.all(cssMedia(path).map(mediaLoad)).catch(function () {}).then(function () {
      var h = pageHtml(path); document.open(); document.write(h); document.close();
    });
  }
  function urlFor(path) { return new URL(path.split('/').map(encodeURIComponent).join('/'), ROOT); }

  /* ---------- 金鑰與解密 ---------- */
  var fb = null, loaded = {};
  // 12-09：教室網路擋即時連線時 SDK 的 get() 會一直等、畫面停在「正在確認權限」。改成先走一般 HTTPS（REST＋登入憑證，8 秒逾時），失敗才用 SDK（15 秒逾時）。
  function withTimeout(p, ms, tag) { return Promise.race([p, new Promise(function (ok, no) { setTimeout(function () { no(new Error('timeout:' + tag)); }, ms); })]); }
  function readKeyRest(keyPath) {
    var u = firebase.auth().currentUser; if (!u) return Promise.reject(new Error('no-user'));
    return withTimeout(u.getIdToken().then(function (t) {
      return fetch(SITE_CONFIG.firebase.databaseURL.replace(/\/$/, '') + '/' + keyPath + '.json?auth=' + encodeURIComponent(t), { cache: 'no-store' });
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw { code: 'PERMISSION_DENIED' };
      if (!r.ok) throw new Error('rest-' + r.status); return r.json();
    }).then(function (v) { if (typeof v !== 'string') throw { code: 'no-key' }; return v; }), 8000, 'rest');
  }
  function readKeySdk(keyPath) {
    return withTimeout(firebase.database().ref(keyPath).get().then(function (s) { if (!s.exists() || typeof s.val() !== 'string') throw { code: 'no-key' }; return s.val(); }), 15000, 'sdk');
  }
  function readKey(keyPath) {
    return readKeyRest(keyPath).catch(function (e) {
      if (e && (e.code === 'PERMISSION_DENIED' || e.code === 'no-key')) throw e;
      say('換另一條連線再試一次…');
      return readKeySdk(keyPath).catch(function (e2) {
        if (e2 && /timeout/.test(e2.message || '')) throw new Error('連不到資料庫（學校網路可能擋住了）。請換一台電腦，或接手機熱點後重新整理。');
        throw e2;
      });
    });
  }
  // 12-07：學生手機（行動網路／VPN）抓 8 MB 內容檔偶爾「Failed to fetch」。改成重試 3 次（1、3 秒後），
  // 並改用 no-cache（帶 ETag 重新驗證，沒變就 304 不重下載；原本 no-store 每換一頁都重抓整包）。
  // 12-09：教室同時多人下載時會很慢，顯示進度；20 秒完全沒收到資料就中斷重抓。
  function fetchProgress(url) {
    var ac = typeof AbortController === 'function' ? new AbortController() : null, last = Date.now(), tm = null;
    function watch() { tm = setTimeout(function () { if (Date.now() - last > 20000) { if (ac) ac.abort(); } else watch(); }, 2000); }
    watch();
    return fetch(url, ac ? { cache: 'no-cache', signal: ac.signal } : { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('讀不到內容檔（' + r.status + '）');
      var total = +r.headers.get('content-length') || 0;
      if (!r.body || !r.body.getReader) return r.arrayBuffer();
      var rd = r.body.getReader(), parts = [], got = 0;
      function step() { return rd.read().then(function (s) {
        if (s.done) { var out = new Uint8Array(got), o = 0; parts.forEach(function (p) { out.set(p, o); o += p.length; }); return out.buffer; }
        parts.push(s.value); got += s.value.length; last = Date.now();
        if (/payload\.bin/.test(url)) say('正在下載內容：' + (got / 1048576).toFixed(1) + (total ? ' / ' + (total / 1048576).toFixed(1) : '') + ' MB…');
        return step(); }); }
      return step();
    }).then(function (b) { clearTimeout(tm); return b; }, function (e) { clearTimeout(tm); if (e && e.name === 'AbortError') throw new Error('network: 20 秒沒有收到資料'); throw e; });
  }
  function fetchRetry(url, n) {
    return fetchProgress(url)
      .catch(function (e) {
        if (n <= 1) { var m = String((e && e.message) || e); if (/fetch|network|load/i.test(m)) throw new Error('網路中斷，內容沒有下載完成。請換 Wi-Fi、關掉 VPN 或省流量模式後重新整理（' + m + '）'); throw e; }
        return new Promise(function (ok) { setTimeout(ok, n === 3 ? 1000 : 3000); }).then(function () { return fetchRetry(url, n - 1); });
      });
  }
  function decryptPayload(file, key64) {
    return Promise.all([fetchRetry(new URL(file, ROOT).href, 3),
      crypto.subtle.importKey('raw', b64bytes(key64), 'AES-GCM', false, ['decrypt'])]).then(function (a) {
      var buf = new Uint8Array(a[0]); if (file === 'payload.bin') MKEY = a[1]; return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, a[1], buf.slice(12));
    }).then(function (plain) { return SITE_CONFIG.gzip ? new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : plain; }).then(function (plain) { var o = JSON.parse(new TextDecoder().decode(plain)); Object.keys(o.files).forEach(function (p) { FS[p] = o.files[p]; }); if (o.media) Object.keys(o.media).forEach(function (p) { MEDIA[p] = o.media[p]; }); if (o.mc) MCH = o.mc; });
  }
  function ensure(which) { // which: 'main' | 'teacher'
    if (loaded[which]) return loaded[which];
    var kp = which === 'main' ? SITE_CONFIG.keyPath : SITE_CONFIG.teacherKeyPath, pf = which === 'main' ? 'payload.bin' : 'payload_teacher.bin';
    return (loaded[which] = readKey(kp).then(function (k) { say('權限確認完成，正在下載內容（約 9 MB）…'); return decryptPayload(pf, k); }).catch(function (e) { delete loaded[which]; throw e; }));
  }
  function ensureFor(path) { return ensure('main').then(function () { return TEACHER[path] ? ensure('teacher') : null; }); }

  window.__gate = {
    rootPath: ROOT.pathname.length, map: mapUrl, mp: mediaPath, gm: gmSet, scan: gmScan,
    open: function (p, target) { var w = null; if (target === '_blank') { try { w = window.open('', '_blank'); if (w) w.document.write('<meta charset="utf-8"><title>載入中</title><p style="font:16px sans-serif">載入中…</p>'); } catch (e) { w = null; } }
      mediaLoad(p).then(function (u) { if (w && !w.closed) w.location.href = u; else location.href = u; }).catch(function () { if (w) try { w.close(); } catch (e) {} alert('打不開這個檔案。'); }); },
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
        if ($('out')) $('out').hidden = !u; // 換頁後殼頁元素已不在（站內程式再觸發登入狀態事件時不要報錯）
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
