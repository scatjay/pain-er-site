/* 提案室簡化版（A 樣稿，只動顯示層）：一次看一件事、一步一個主鈕。
   做法：不改任何欄位 id、儲存路徑、送審條件；只在舊畫面上加「步驟」外殼（顯示／隱藏＋少量新元件），資料全走原本的 proposal_ui.js／proposal_proto_ui.js。
   開關：proposal.html 的 window.PX_SIMPLE（1＝新版、0＝一行退回舊版）；網址 ?ui=old 也可切回舊版；?steps=5 看完整五步（選題、選功能）。
   步驟：①選題 ②選功能（連去案例學習單，可跳過） ③做 ④貼回來 ⑤交。W10–W15 的各份只顯示 ③④⑤，題目與功能收在「更多」；a3 的完整提案（方向、對準表、現實題、提案牆）在 ⑤ 預設展開。
   只用瀏覽器本機 localStorage（erg:pxs:學號）記「選過題、看過功能」，不寫 Firebase。 */
(function () {
  'use strict';
  var Q = new URLSearchParams(location.search);
  var ON = window.PX_SIMPLE !== 0 && Q.get('ui') !== 'old';
  var X = window.ERG_PXS = { on: ON };
  if (!ON) return;
  /* 案例學習單（母線 11-30 改版中）的位址：做好後換成正式連結；網址 hash 帶案例代碼 */
  var CASEBOOK_URL = window.PX_CASEBOOK_URL || 'https://claude.ai/code/artifact/CASEBOOK-TBD';
  var FLIPCLASS_URL = 'https://flipclass.stust.edu.tw/';
  var FIVE = Q.get('steps') === '5' && CASEBOOK_URL.indexOf('CASEBOOK-TBD') < 0;   /* 案例學習單正式網址還沒換上時不開放第②步（否則學生會點到不存在的頁面） */
  var NAMES = { 1: '選題', 2: '選功能', 3: '做', 4: '貼回來', 5: '交' };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var cur = 0, fullOpen = null, built = false, userFull = false;

  /* ———— 樣式 ———— */
  var CSS = [
    'body.pxs #layout{display:block;max-width:760px;margin:0 auto;padding:12px 16px 120px}',
    'body.pxs aside{position:static;max-height:none;overflow:visible;height:0;padding:0;margin:0}',
    'body.pxs #main{display:flex;flex-direction:column;min-width:0}',
    'body.pxs #main>*{display:none!important}',
    /* 這一步要看的區塊 */
    'body.pxs[data-pxs="1"] #pxsPick,body.pxs[data-pxs="2"] #pxsFn{display:block!important;order:1}',
    'body.pxs[data-pxs="3"] #secProto,body.pxs[data-pxs="4"] #secProto,body.pxs[data-pxs="5"] #secProto{display:block!important;order:1}',
    'body.pxs[data-pxs="5"] #secExport{display:block!important;order:2}',
    'body.pxs[data-pxs="5"] #pxsFullWrap{display:block!important;order:3}',
    'body.pxs[data-pxs="5"].pxs-full #secCards,body.pxs[data-pxs="5"].pxs-full #secDir,body.pxs[data-pxs="5"].pxs-full #secRows,body.pxs[data-pxs="5"].pxs-full #secReal,body.pxs[data-pxs="5"].pxs-full #secWall{display:block!important;order:4}',
    'body.pxs[data-pxs="5"].pxs-full #secCards:empty{display:none!important}',
    /* 原型區：只留「這一步」的內容 */
    'body.pxs #secProto>*{display:none!important}',
    'body.pxs #secProto>.pt-blk{border-top:0;margin:0;padding:0}',
    'body.pxs[data-pxs="3"] #secProto>.pt-blk[data-s="1"],body.pxs[data-pxs="4"] #secProto>.pt-blk[data-s="2"],body.pxs[data-pxs="5"] #secProto>.pt-blk[data-s="3"]{display:block!important}',
    'body.pxs[data-pxs="3"].pxs-pick #secProto>.pt-blk[data-s="0"]{display:block!important;border-bottom:2px dashed var(--line);padding-bottom:10px;margin-bottom:10px}',
    'body.pxs[data-pxs="3"] #secProto>.pxs-tools{display:flex!important}',
    'body.pxs[data-pxs="3"].pxs-fg #secProto>#figaiBox{display:block!important}',
    'body.pxs #secProto .pt-blk>.pt-h:first-child{display:none}',
    'body.pxs[data-pxs="4"] #secProto .pt-blk>.pt-note,body.pxs[data-pxs="3"] #secProto .pt-blk[data-s="1"]>.pt-note+.pt-note{display:none}',
    'body.pxs #secProto .pt-lk label:nth-of-type(2),body.pxs #secProto .pt-ach{display:none}',
    /* 頂列 */
    'body.pxs #top .line>.muted,body.pxs #top .line>#modeTag,body.pxs #nextLine,body.pxs #progress,body.pxs #lvBar,body.pxs #lvNav,body.pxs #caseSel,body.pxs #caseTried{display:none!important}',
    'body.pxs #top .line>#saved{display:inline;font-size:12px}',
    'body.pxs #top{padding:8px 16px}',
    '.pxs-line{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
    '.pxs-mode[hidden]{display:none}',
    'body.pxs .muted,body.pxs .pt-note,body.pxs .lbl,body.pxs label,body.pxs .pt-chip,body.pxs .pt-prog,body.pxs .hrow,body.pxs .chip,body.pxs .pchip,body.pxs .cnt,body.pxs .pt-lbl,body.pxs .wk-box,body.pxs .src,body.pxs .gap,body.pxs #saved{font-size:15px}',
    '.pxs-mode{display:inline-flex;border:2px solid var(--ink);border-radius:99px;overflow:hidden}',
    '.pxs-mode button{border:0;border-radius:0;box-shadow:none;background:var(--panel);color:var(--fg);min-height:44px;padding:0 14px;font-size:15px}',
    '.pxs-mode button.on{background:var(--ct);color:var(--ct-on,#fff)}',
    '.pxs-menu{position:relative}.pxs-menu>summary{list-style:none;cursor:pointer;min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center;border:2px solid var(--ink);border-radius:99px;padding:0 14px;font-weight:700;background:var(--panel);font-size:15px}',
    '.pxs-menu>summary::-webkit-details-marker{display:none}',
    '.pxs-menu>div{position:absolute;right:0;top:48px;z-index:30;background:var(--panel);border:var(--bw) solid var(--ink);border-radius:var(--r-m);box-shadow:var(--sh-l) var(--sh-l) 0 var(--ink);padding:8px;display:flex;flex-direction:column;gap:6px;min-width:190px}',
    '.pxs-menu>div .btn,.pxs-menu>div button{margin:0;min-height:44px;text-align:left;font-size:15px;padding:8px 12px;box-shadow:none}',
    '.pxs-steps{display:flex;gap:6px;align-items:center;margin:8px 0 4px;padding:0;list-style:none;flex-wrap:wrap}',
    '.pxs-pill{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 12px 0 6px;border:2px solid var(--ink);border-radius:99px;background:var(--panel);color:var(--fg);font:inherit;font-size:15px;font-weight:700;box-shadow:none}',
    '.pxs-pill i{font-style:normal;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:var(--bg);border:2px solid var(--ink);font-size:15px}',
    '.pxs-pill.on{background:var(--ct);color:var(--ct-on,#fff)}.pxs-pill.on i{background:var(--panel);color:var(--ink)}',
    '.pxs-pill.done{background:var(--soft-g);cursor:pointer;min-height:44px}.pxs-pill.todo{opacity:.55;border-style:dashed}',
    '.pxs-next{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:var(--soft-y);border:var(--bw-s) solid var(--ink);border-radius:var(--r-m);padding:8px 12px;margin-top:6px}',
    '.pxs-next .pxs-t{flex:1 1 240px;font-size:16px;font-weight:700;line-height:1.5}',
    '.pxs-main{min-height:48px;padding:0 20px;font-size:16px;background:var(--ct);color:var(--ct-on,#fff);border-color:var(--ink);white-space:nowrap}',
    '.pxs-main[disabled]{background:var(--panel);color:var(--muted)}',
    '.pxs-link{display:inline-flex;align-items:center;min-height:44px}',
    'body.pxs .pxs-nolk{display:none!important}',
    /* ① 選題、② 選功能 */
    '.pxs-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:10px 0}',
    '.pxs-tile{text-align:left;background:var(--panel);color:var(--fg);box-shadow:none;display:flex;flex-direction:column;gap:2px;padding:10px 12px;min-height:84px;border-top:8px solid var(--tc,var(--ct));border-radius:var(--r-m)}',
    '.pxs-tile b{font-size:16px}.pxs-tile span{font-weight:400;font-size:14px;color:var(--muted)}.pxs-tile.on{outline:3px solid var(--tc,var(--ct));outline-offset:2px}',
    '#pxsPick h2,#pxsFn h2{font-size:20px;margin:0 0 4px}',
    '.pxs-tools{display:none;gap:8px;flex-wrap:wrap;margin:0 0 10px}.pxs-tools button{min-height:44px;font-size:15px;box-shadow:none;background:var(--panel);color:var(--fg)}',
    /* ⑤ 交：自述、列印等「更多」預設收起 */
    'body.pxs .pxs-more{display:none!important}body.pxs.pxs-moreopen .pxs-more{display:block!important}body.pxs.pxs-moreopen .pxs-more.bar{display:flex!important}',
    'body.pxs #secExport>h2,body.pxs #secExport .wk-h,body.pxs #secExport #wkSelfNote{display:none}',
    'body.pxs #secExport .wk-h2{margin:8px 0 2px}',
    '#pxsFullWrap{display:none}#pxsFullWrap button{min-height:44px;width:100%;text-align:left;font-size:15px;background:var(--panel);color:var(--fg)}',
    '#pxsMoreBtn{min-height:44px;font-size:15px;background:var(--panel);color:var(--fg);box-shadow:none;margin:8px 0}',
    /* 助手：一個浮動鈕，點開是底部抽屜（電腦版也一樣） */
    'body.pxs #coachFab{display:flex}',
    'body.pxs #coachBox{position:fixed;left:50%;right:auto;width:min(720px,100%);bottom:0;max-height:72vh;overflow:auto;z-index:25;margin:0;border-radius:16px 16px 0 0;border-bottom:0;transform:translate(-50%,110%);transition:transform .22s;box-shadow:0 -6px 0 var(--ink);padding-bottom:calc(14px + env(safe-area-inset-bottom))}',
    'body.pxs.coach-open #coachBox{transform:translate(-50%,0)}body.pxs.coach-open #coachFab{display:none}',
    'body.pxs #coachBox .only-m{display:inline-block}',
    'body.pxs button[data-coach]{display:none}',
    'body.pxs #toast{bottom:84px;max-width:92vw}',
    'body.pxs .cnt{text-align:left}body.pxs{padding-bottom:calc(84px + env(safe-area-inset-bottom))}',
    /* 學生看得到的字一律 ≥15（舊畫面留下的 11–13 號字在簡化版統一放大） */
    'body.pxs #caseChip,body.pxs #caseChip .cc,body.pxs .dirbtn span,body.pxs .cl,body.pxs .rowc .lbl,body.pxs .ai-badge,body.pxs .fg-tag,body.pxs .fg-note,body.pxs .pt-small,body.pxs .evc .src,body.pxs button.mini,body.pxs .btn.mini,body.pxs .pt-tool span,body.pxs .pt-gate span,body.pxs .fg-steps small,body.pxs .hist,body.pxs .cnt,body.pxs .chip .x,body.pxs h3,body.pxs .wk-why{font-size:15px}',
    /* 觸控目標一律 ≥44（舊畫面只在手機寬度才放大，電腦寬度與 iPad 寬也要） */
    'body.pxs button,body.pxs .btn,body.pxs select,body.pxs input:not([type=checkbox]):not([type=radio]),body.pxs textarea{min-height:44px}body.pxs button.mini,body.pxs .btn.mini{min-width:44px;padding:8px 12px}body.pxs .chip .x{min-width:44px;min-height:44px;font-size:18px}body.pxs .ck,body.pxs label.ck{min-height:44px;align-items:center}body.pxs textarea{min-height:76px}',
    '@media (max-width:860px){body.pxs #layout{padding:8px 10px 100px}body.pxs #top{padding:8px 10px}.pxs-pill{font-size:15px;padding-right:10px}}'
  ].join('\n');
  function ensureStyle() { if ($('pxsCss')) return; var st = document.createElement('style'); st.id = 'pxsCss'; st.textContent = CSS; document.head.appendChild(st); }

  /* ———— 本機記憶（只在這個瀏覽器，不寫 Firebase） ———— */
  function key() { var S = window.ERG_PX_S; return 'erg:pxs:' + ((S && S.sid) || ''); }
  function lsGet() { try { return JSON.parse(window.localStorage.getItem(key()) || '{}') || {}; } catch (e) { return {}; } }
  function lsSet(o) { try { window.localStorage.setItem(key(), JSON.stringify(o)); } catch (e) {} }
  function mark(k, caseId) { var o = lsGet(); o[k] = o[k] || {}; o[k][caseId] = 1; lsSet(o); }
  function has(k, caseId) { var o = lsGet(); return !!(o[k] && o[k][caseId]); }

  /* ———— 資料怎麼說：現在該在哪一步 ———— */
  function ctx() {
    var S = window.ERG_PX_S, APP = window.ERG_PX_APP, PU = window.ERG_PROTO_UI, WK = window.ERG_WEEKLY, v = null, p = null, kinds = [], link = false, chg = false;
    try { v = APP && APP.weeklyView(); } catch (e) {}
    try { p = PU && PU.snap(); } catch (e) {}
    try { kinds = (WK && v) ? WK.linkKinds(v.unit.id) : []; link = kinds.some(function (k) { return PU.linkOk(k); }); } catch (e) {}
    chg = !!(p && String(p.chg || '').trim());
    var prog = !!(S && S.doc && (S.doc.dir.pick || S.doc.rows.length)) || !!p;
    return { S: S, v: v, p: p, kinds: kinds, link: link, chg: chg, prog: prog, caseId: S && S.caseId };
  }
  function autoStep(c) {
    if (FIVE) {
      if (!(Q.has('case') || has('picked', c.caseId) || c.prog)) return 1;
      if (!(has('fn', c.caseId) || c.prog)) return 2;
    }
    if (!c.link) return 3;
    if (!c.chg) return 4;
    return 5;
  }
  function go(n, scroll) { cur = n; document.body.setAttribute('data-pxs', String(n)); X.refresh(); if (scroll !== false) { try { window.scrollTo(0, 0); } catch (e) {} } }

  /* ———— 外殼：只建一次 ———— */
  function build() {
    if (built) return; var top = $('top'), main = $('main'), line = top && top.querySelector('.line'); if (!top || !main || !line) return; built = true;
    document.body.classList.add('pxs'); ensureStyle();
    var mode = document.createElement('div'); mode.className = 'pxs-mode'; mode.id = 'pxsMode'; mode.setAttribute('role', 'group'); mode.setAttribute('aria-label', '模式');
    mode.innerHTML = '<button type="button" data-v="1">新手</button><button type="button" data-v="2">進階</button>'; mode.hidden = true;
    var menu = document.createElement('details'); menu.className = 'pxs-menu'; menu.id = 'pxsMenu';
    var inner = document.createElement('div');
    ['sbLink', 'reviseLink', 'lobbyLink'].forEach(function (id) { var a = $(id); if (a) inner.appendChild(a); });
    inner.insertAdjacentHTML('beforeend', '<button type="button" data-pxs-act="pick">換題目</button><button type="button" data-pxs-act="full">完整提案</button>');
    menu.innerHTML = '<summary>更多</summary>'; menu.appendChild(inner);
    line.appendChild(mode); line.appendChild(menu);
    var nav = document.createElement('div'); nav.id = 'pxsNav'; nav.innerHTML = '<ol class="pxs-steps" id="pxsSteps" aria-label="步驟"></ol><div class="pxs-next" id="pxsNext" role="status" aria-live="polite"></div>';
    top.insertBefore(nav, $('nextLine'));
    /* ① 選題、② 選功能 */
    var pick = document.createElement('section'); pick.className = 'card'; pick.id = 'pxsPick';
    var fn = document.createElement('section'); fn.className = 'card'; fn.id = 'pxsFn';
    var fw = document.createElement('div'); fw.id = 'pxsFullWrap'; fw.innerHTML = '<button type="button" data-pxs-act="fulltoggle" aria-expanded="false">完整提案（方向、對準表、現實題、提案牆）</button>';
    main.insertBefore(pick, main.firstChild); main.insertBefore(fn, pick.nextSibling); main.appendChild(fw);
    document.addEventListener('click', onClick, true);
    document.addEventListener('input', function (e) { if (e.target && e.target.closest && e.target.closest('#secProto')) later(X.refresh); });
    document.addEventListener('change', function (e) { if (e.target && e.target.closest && e.target.closest('#secProto')) later(X.refresh); });
    try { new MutationObserver(function () { later(tweak); }).observe($('secProto'), { childList: true }); } catch (e) {}
    try { new MutationObserver(function () { later(X.refresh); }).observe($('secExport'), { childList: true, subtree: false }); } catch (e) {}
  }
  var lt = 0;
  function later(fn) { clearTimeout(lt); lt = setTimeout(fn, 60); }

  /* ———— 每次畫面更新後：整理原型區（週次下拉、「換指引卡」鈕） ———— */
  function tweak() {
    var sp = $('secProto'); if (!sp) return;
    /* 這一份用不到的連結欄（例如 W11 只要 AI Studio，Figma 與 Claude Design 欄）先收起來；已經填了字的不收，免得舊稿的字看不到 */
    try { var kk = ctx().kinds; if (kk && kk.length) Array.prototype.forEach.call(sp.querySelectorAll('.pt-lk[data-kind]'), function (d) { var inp = d.querySelector('input[data-pt=url]'); d.classList.toggle('pxs-nolk', kk.indexOf(d.dataset.kind) < 0 && !(inp && inp.value.trim())); }); } catch (e) {}
    var gates = sp.querySelector('.pt-gates');
    if (gates && !sp.querySelector('.pxs-weeksel')) {
      var btns = gates.querySelectorAll('button[data-pt=part]'), sel = document.createElement('label'); sel.className = 'pxs-weeksel'; sel.style.cssText = 'display:block;margin:6px 0';
      var h = '<span class="lbl">這一份</span><select aria-label="換這一份">';
      Array.prototype.forEach.call(btns, function (b) { var t = (b.querySelector('b') || b).textContent; h += '<option value="' + b.dataset.n + '"' + (b.classList.contains('on') ? ' selected' : '') + '>' + esc(t) + '</option>'; });
      sel.innerHTML = h + '</select>'; gates.parentNode.insertBefore(sel, gates); gates.style.display = 'none';
      sel.querySelector('select').addEventListener('change', function (e) { var b = sp.querySelector('.pt-gate[data-n="' + e.target.value + '"]'); if (b) b.click(); });
    }
    if (!sp.querySelector('.pxs-tools') && sp.querySelector('.pt-blk')) {
      var tl = document.createElement('div'); tl.className = 'pxs-tools';
      tl.innerHTML = '<button type="button" data-pxs-act="pickcard" aria-expanded="' + (document.body.classList.contains('pxs-pick') ? 'true' : 'false') + '">換指引卡或週次</button>' + ($('figaiBox') ? '<button type="button" data-pxs-act="fg" aria-expanded="' + (document.body.classList.contains('pxs-fg') ? 'true' : 'false') + '">卡住了？看步驟教學</button>' : '');
      sp.insertBefore(tl, sp.firstChild);
    }
    var fb = $('figaiBox'); if (fb && fb.parentNode === sp && !sp.querySelector('.pxs-tools button[data-pxs-act=fg]')) { var t2 = sp.querySelector('.pxs-tools'); if (t2) t2.insertAdjacentHTML('beforeend', '<button type="button" data-pxs-act="fg" aria-expanded="false">卡住了？看步驟教學</button>'); }
  }

  /* ———— ① 選題、② 選功能 的內容 ———— */
  function renderPick(c) {
    var PX = window.ERG_PX, S = c.S, testMode = /^ER-TEST/.test(S.sess) || S.sess === 'LOCAL'; if (!PX || !PX.CASES) return;
    var dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var list = PX.CASES.filter(function (x) { return x.live || testMode; });
    var el = $('pxsPick'), sig = list.map(function (x) { return x.k; }).join() + '|' + S.caseId + '|' + dark; if (el.dataset.sig === sig) return; el.dataset.sig = sig;
    el.innerHTML = '<h2>選一個題目</h2><div class="muted">點一張就好。選了之後，你的提案、紀錄都會跟著這個題目走；之後想換也可以。</div><div class="pxs-tiles">' + list.map(function (x) {
      var d = PX.decoOf(x.k), col = PX.decoColors(x.k, dark);
      return '<button type="button" class="pxs-tile' + (x.k === S.caseId ? ' on' : '') + '" data-pxs-case="' + x.k + '" style="--tc:' + col.ct + '"><b>' + esc(d.icon + ' ' + x.title) + '</b><span>' + esc(d.line) + '</span></button>';
    }).join('') + '</div>';
  }
  function renderFn(c) {
    var PX = window.ERG_PX, S = c.S, d = PX.decoOf(S.caseId), el = $('pxsFn'), href = CASEBOOK_URL + '#case=' + encodeURIComponent(S.caseId), sig = S.caseId + '|' + href; if (el.dataset.sig === sig) return; el.dataset.sig = sig;
    el.innerHTML = '<h2>選一個要改的功能</h2><div class="muted">題目：' + esc(d.icon + ' ' + PX.caseTitle(S.caseId)) + '。到案例學習單，看這個題目有哪些功能可以改，挑一個你想做的。不想挑也可以直接做。</div>' +
      '<p><a class="btn pxs-link" id="pxsCaseLink" href="' + esc(href) + '" target="_blank" rel="noopener" data-pxs-act="fnseen">看案例學習單的功能 ↗</a></p>';
  }

  /* ———— 頂列：步驟條、下一步（只有一條）、模式切換 ———— */
  X.refresh = function () {
    if (!built) return; var c = ctx(); if (!c.S || !c.S.loaded) return;
    if (!cur) cur = autoStep(c);
    document.body.setAttribute('data-pxs', String(cur));
    var steps = (FIVE || cur < 3) ? [1, 2, 3, 4, 5] : [3, 4, 5];
    var no = 0;
    $('pxsSteps').innerHTML = steps.map(function (n) {
      no += 1; var lab = (FIVE || cur < 3 ? n : no) + '', t = '<i>' + lab + '</i>' + NAMES[n];
      if (n === cur) return '<li><span class="pxs-pill on" aria-current="step">' + t + '</span></li>';
      if (n < cur) return '<li><button type="button" class="pxs-pill done" data-pxs-go="' + n + '" aria-label="回到「' + NAMES[n] + '」">' + t + '</button></li>';
      return '<li><span class="pxs-pill todo">' + t + '</span></li>';
    }).join('');
    var txt = '', btn = '', v = c.v;
    if (cur === 1) { txt = '先選一個題目（點一張）。已經選好的話，直接往下。'; btn = '<button type="button" class="pxs-main" data-pxs-go="' + (FIVE ? 2 : 3) + '">用目前的題目 →</button>'; }
    else if (cur === 2) { txt = '想先看有哪些功能可以改？到案例學習單挑一個；不想挑，直接做。'; btn = '<button type="button" class="pxs-main" data-pxs-act="fnskip">跳過，直接做 →</button>'; }
    else if (cur === 3) { txt = '照順序做：開工具、複製指令、貼進去做出來。'; btn = '<button type="button" class="pxs-main" data-pxs-go="4">做好了，去貼連結 →</button>'; }
    else if (cur === 4) { txt = c.link && c.chg ? '連結和「改了什麼」都有了。' : '把作品連結貼上，再寫一句這一版改了什麼。'; btn = '<button type="button" class="pxs-main" data-pxs-go="5"' + (c.link && c.chg ? '' : ' disabled') + '>貼好了，去交 →</button>'; }
    else {
      var gate = v && v.gate, puL = window.ERG_PROTO_UI && window.ERG_PROTO_UI.lv ? window.ERG_PROTO_UI.lv() : { chosen: true }, needMode = !!(v && v.unit && v.unit.modes) && !puL.chosen; txt = needMode ? '這一份要先選一個模式才能送審（右上的「新手」「進階」，或下面的按鈕都可以）。' : gate ? (gate.ok ? (v.isFinal ? '要交的都齊了，可以送審。' : '「' + v.unit.name + '」要交的都齊了。這一份交到 flipclass 就好。') : '還差一步：' + gate.why) : '看看下面還缺什麼。';
      var sb = $('submitBtn');   /* 最後版本：頂端主鈕＝送審鈕的分身（送審鈕在頁面下方，手機上要捲很遠；按下去就是按真的那顆，條件與寫入路徑不變） */
      btn = (v && !v.isFinal) ? '<a class="btn pxs-main pxs-link" href="' + FLIPCLASS_URL + '" target="_blank" rel="noopener">去 flipclass 交 ↗</a>' : (v && v.isFinal ? '<button type="button" class="pxs-main" data-pxs-act="submit"' + ((sb && !sb.disabled) ? '' : ' disabled') + '>' + esc(sb && /已送審/.test(sb.textContent) ? '今天已送審' : '送審最後版本 →') + '</button>' : '');
    }
    $('pxsNext').innerHTML = '<span class="pxs-t">' + esc(txt) + '</span>' + btn;
    /* 模式：只有分模式的那幾份才出現（f1、a1 全班同一套）；沒選過時兩顆都不亮，要選一個才能送審 */
    var pu = window.ERG_PROTO_UI, lv = pu && pu.lv ? pu.lv() : { lv: 1, chosen: false }, modes = !!(v && v.unit && v.unit.modes), mb = $('pxsMode');
    if (mb) { mb.hidden = !modes; Array.prototype.forEach.call(mb.querySelectorAll('button'), function (b) { b.classList.toggle('on', !!lv.chosen && (Number(b.dataset.v) === 1 ? lv.lv === 1 : lv.lv >= 2)); b.setAttribute('aria-pressed', b.classList.contains('on') ? 'true' : 'false'); }); }
    if (cur === 1) renderPick(c); if (cur === 2) renderFn(c);
    /* 完整提案：a3 的 ⑤ 預設展開，其他收合 */
    if (fullOpen === null) fullOpen = !!(v && v.unit && v.unit.id === 'a3');
    document.body.classList.toggle('pxs-full', !!fullOpen);
    var fb = document.querySelector('#pxsFullWrap button'); if (fb) { fb.setAttribute('aria-expanded', fullOpen ? 'true' : 'false'); fb.textContent = (fullOpen ? '▾ ' : '▸ ') + '完整提案（方向、對準表、現實題、提案牆）'; }
    var mo = $('pxsMoreBtn'), ex = $('secExport');
    if (ex && cur === 5 && !mo && ex.querySelector('.pxs-more')) { var b2 = document.createElement('button'); b2.type = 'button'; b2.id = 'pxsMoreBtn'; b2.dataset.pxsAct = 'more'; b2.textContent = '更多（我做過的事、另存列印）'; ex.insertBefore(b2, ex.querySelector('.bar') || null); }
    tweak();
  };

  function onClick(e) {
    var t = e.target; if (!t || !t.closest) return;
    var g = t.closest('[data-pxs-go]'), a = t.closest('[data-pxs-act]'), cs = t.closest('[data-pxs-case]'), md = t.closest('#pxsMode button[data-v]');
    var S = window.ERG_PX_S;
    if (md) { var U = window.ERG_UILV; try { U.writeLocal(window.localStorage, S.sid, Number(md.dataset.v), Date.now()); } catch (er) {} try { window.ERG_PROTO_UI.render(); } catch (er2) {} X.refresh(); return; }
    if (cs) { var k = cs.dataset.pxsCase; mark('picked', k); if (k === S.caseId) { go(FIVE ? 2 : 3); return; } try { S.store.logEvent(S.sid, 'dir', 'case:' + k); } catch (er) {} var q = new URLSearchParams(location.search); q.set('case', k); location.search = q.toString(); return; }
    if (g) { e.preventDefault(); var n = Number(g.dataset.pxsGo); if (cur === 1) mark('picked', S.caseId); if (cur === 2) mark('fn', S.caseId); go(n); return; }
    if (a) {
      var act = a.dataset.pxsAct, menu = $('pxsMenu');
      if (act === 'pick') { e.preventDefault(); if (menu) menu.open = false; go(1); }
      else if (act === 'full') { e.preventDefault(); if (menu) menu.open = false; fullOpen = true; go(5); }
      else if (act === 'fulltoggle') { fullOpen = !fullOpen; userFull = true; X.refresh(); }
      else if (act === 'more') { document.body.classList.toggle('pxs-moreopen'); a.setAttribute('aria-expanded', document.body.classList.contains('pxs-moreopen') ? 'true' : 'false'); }
      else if (act === 'pickcard') { document.body.classList.toggle('pxs-pick'); a.setAttribute('aria-expanded', document.body.classList.contains('pxs-pick') ? 'true' : 'false'); }
      else if (act === 'fg') { document.body.classList.toggle('pxs-fg'); a.setAttribute('aria-expanded', document.body.classList.contains('pxs-fg') ? 'true' : 'false'); }
      else if (act === 'submit') { e.preventDefault(); var sbt = $('submitBtn'); if (sbt && !sbt.disabled) sbt.click(); }
      else if (act === 'fnseen') { mark('fn', S.caseId); }
      else if (act === 'fnskip') { mark('fn', S.caseId); go(3); }
      return;
    }
  }

  /* 給 proposal_ui.js 的 goTo 用：要去的地方在「完整提案」裡就先展開、再切到對的那一步 */
  X.beforeGoTo = function (where) {
    if (!built) return;
    if (where === 'proto') { if (cur < 3 || cur > 4) go(3, false); }
    else if (where === 'export' || where === 'rev') { if (cur !== 5) go(5, false); }
    else { fullOpen = true; if (cur !== 5) go(5, false); else X.refresh(); }
  };
  /* proposal_ui.js 每次整頁重畫後呼叫 */
  X.render = function () { if (!built) build(); X.refresh(); };
  var tries = 0; (function boot() { var S = window.ERG_PX_S; if (S && S.loaded && !built) { build(); X.refresh(); return; } if (!built && tries++ < 200) setTimeout(boot, 100); })();
})();
