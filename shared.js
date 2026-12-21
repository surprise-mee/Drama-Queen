/* SEL猜心演究室 — 共用設定與連線 */

/* ★ Firebase 設定（Firestore 資料庫）。網址加 ?mock=1，或在試玩台裡開，就改用本機測試模式 */
var FIREBASE_CONFIG = {
  apiKey: "AIzaSyDlCzatFzh15JIdxe4gTL8ELqiu5IXx2GM",
  authDomain: "drama-queen-b4f09.firebaseapp.com",
  projectId: "drama-queen-b4f09",
  storageBucket: "drama-queen-b4f09.firebasestorage.app",
  messagingSenderId: "683036426920",
  appId: "1:683036426920:web:0db1633e02cd6885df789d"
};
var CONFIG = {
  POLL_MS: 1000,
  PLAYER_PAGE: 'index.html',
  LAB_PAGE: 'lab/index.html'
};

/* 本機存取（有些環境會擋 localStorage，失敗時改存在記憶體） */
var _mem = {};
function _k(k) { return IS_MOCK ? 'xj_mock_' + k : k; }  // 試玩台和正式版的資料分開存
var store = {
  get: function (k) { k = _k(k); try { return localStorage.getItem(k); } catch (e) { return _mem[k] == null ? null : _mem[k]; } },
  set: function (k, v) { k = _k(k); try { localStorage.setItem(k, v); } catch (e) { _mem[k] = v; } },
  del: function (k) { k = _k(k); try { localStorage.removeItem(k); } catch (e) { delete _mem[k]; } }
};
/* 網址加 ?dev=名字 可以在同一台電腦模擬不同手機 */
var DEV = new URLSearchParams(location.search).get('dev') || '';
var SESSION_KEY = 'xj_session' + (DEV ? '_' + DEV : '');

var GAME_NAME = 'SEL猜心演究室';
var GROUPS = ['A', 'B', 'C', 'D', 'E'];
var GROUP_COLOR = { A: '#FF8A7A', B: '#6EC1FF', C: '#5ED3A8', D: '#FFCF4D', E: '#B39CFF' };
var CARD_LABEL = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
var ROUND_RULE = {
  1: { title: '第一輪：一句話', rule: '可搭配表情與肢體，但只能說一句話', sec: 10, mult: 3 },
  2: { title: '第二輪：補充一句話', rule: '可再補充一句話，提供更多判斷線索', sec: 10, mult: 2 },
  3: { title: '第三輪：自由演繹', rule: '不受句數限制，完整演繹情境', sec: 20, mult: 1 }
};
var POS_LABEL = { 1: '第 1（最小）', 2: '第 2', 3: '第 3', 4: '第 4', 5: '第 5（最大）' };


/* 試玩台：同一頁裡的主持人畫面和手機共用一個記憶體房間 */
function sharedMem() {
  var w = window;
  for (var i = 0; i < 5; i++) {
    try { if (w.__XJ_STORE) return w.__XJ_STORE; } catch (e) { return null; }
    if (w.parent === w) break;
    w = w.parent;
  }
  return null;
}
var IS_MOCK = !!sharedMem() || /[?&]mock=1/.test(location.search) || typeof firebase === 'undefined';
var mockStore = {
  get: function (code) {
    var m = sharedMem(), s = m ? m['xj_room_' + code] : store.get('xj_room_' + code);
    return s ? JSON.parse(s) : null;
  },
  set: function (code, st) {
    var m = sharedMem(), s = JSON.stringify(st);
    if (m) m['xj_room_' + code] = s; else store.set('xj_room_' + code, s);
  }
};

function api(action, params) {
  params = params || {};
  var p = { action: action };
  Object.keys(params).forEach(function (k) {
    var v = params[k];
    if (v === undefined || v === null) return;
    p[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  });
  if (IS_MOCK) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try { resolve(XJ.handle(p, mockStore)); } catch (e) { reject(e); }
      }, 60);
    });
  }
  return fbApi(p).catch(function (e) {
    if (e && e.userFacing) throw e;
    console.error(e);
    throw new Error('連線不穩，請再按一次');
  });
}

/* ---------- Firebase（Firestore）：每個房間是 rooms/房號 一份文件 ---------- */
var FB = { db: null, live: {} };
function fbDb() {
  if (!FB.db) {
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    FB.db = firebase.firestore();
  }
  return FB.db;
}
function fbRef(code) { return fbDb().collection('rooms').doc(String(code)); }
function fbParse(snap) { return snap && snap.exists ? JSON.parse(snap.data().s) : null; }
/* 即時監聽：房間有變動就更新本機副本，輪詢時直接讀副本，不用一直連線 */
function fbWatch(code) {
  if (FB.live[code]) return;
  var L = FB.live[code] = { st: undefined };
  fbRef(code).onSnapshot(function (snap) {
    L.st = fbParse(snap);
    if (typeof window.onRoomChange === 'function') window.onRoomChange();
  }, function (e) { console.error(e); delete FB.live[code]; });
}
var ROOM_STALE_MS = 6 * 3600 * 1000;  // 超過 6 小時的舊房間，房號可以重用
function fbApi(p) {
  var code = String(p.code || '');
  if (p.action === 'create') return fbCreate(p, 0);
  if (!/^\d{4}$/.test(code)) return Promise.reject(XJerr('找不到這個房號，請確認後再試'));
  fbWatch(code);
  if (p.action === 'state') {
    var L = FB.live[code];
    if (L && L.st !== undefined) return Promise.resolve(XJ.handle(p, { get: function () { return L.st; }, set: function () {} }));
    return fbRef(code).get().then(function (snap) {
      var st = fbParse(snap);
      return XJ.handle(p, { get: function () { return st; }, set: function () {} });
    });
  }
  return fbDb().runTransaction(function (tx) {
    var ref = fbRef(code);
    return tx.get(ref).then(function (snap) {
      var st = fbParse(snap), out = null;
      var res = XJ.handle(p, { get: function () { return st; }, set: function (c, s2) { out = s2; } });
      if (out) tx.set(ref, { s: JSON.stringify(out), t: Date.now() });
      return res;
    });
  }, { maxAttempts: 10 });
}
function fbCreate(p, tries) {
  var made = null;
  var res = XJ.handle(p, { get: function () { return null; }, set: function (c, s2) { made = s2; } });
  var ref = fbRef(made.code);
  return fbDb().runTransaction(function (tx) {
    return tx.get(ref).then(function (snap) {
      if (snap.exists && Date.now() - (snap.data().t || 0) < ROOM_STALE_MS) throw { dup: true };
      tx.set(ref, { s: JSON.stringify(made), t: Date.now() });
    });
  }).then(function () { fbWatch(made.code); return res; }, function (e) {
    if (e && e.dup && tries < 20) return fbCreate(p, tries + 1);
    throw e;
  });
}
function XJerr(m) { var e = new Error(m); e.userFacing = true; return e; }

function deviceToken() {
  if (DEV) return 'dev_' + DEV;
  var t = store.get('xj_device');
  if (!t) {
    t = 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    store.set('xj_device', t);
  }
  return t;
}

/* 確認視窗（取代瀏覽器內建 confirm） */
function ask(msg, okText) {
  return new Promise(function (resolve) {
    var w = document.createElement('div');
    w.className = 'ask-bg';
    w.innerHTML = '<div class="card ask pop"><p>' + esc(msg).replace(/\n/g, '<br>') + '</p>' +
      '<div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn white" data-a="0">取消</button>' +
      '<button class="btn coral" data-a="1">' + esc(okText || '確定') + '</button></div></div>';
    document.body.appendChild(w);
    w.addEventListener('click', function (e) {
      var a = e.target.getAttribute && e.target.getAttribute('data-a');
      if (a === '0' || a === '1') { w.remove(); resolve(a === '1'); }
    });
  });
}

var ICON_MAP = { '🎪': 'joined', '👀': 'watching', '🤫': 'shh', '🥁': 'drum', '🃏': 'cardback', '🔒': 'lock', '🏆': 'trophy', '🥇': 'gold', '🥈': 'silver', '🥉': 'bronze', '🎤': 'mic', '🎭': 'performer', '🎲': 'bettor', '🙋': 'audience', '💰': 'bonus', '🪙': 'chip' };
// 把表情符號換成SEL猜心演究室的圖示（img/icons/*.png）；沒有對應的就原樣顯示
function ico(e, size) {
  var n = ICON_MAP[e];
  if (!n) return e;
  size = size || 28;
  return '<img class="ico" src="img/icons/' + n + '.png" alt="" style="width:' + size + 'px;height:' + size + 'px">';
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function groupLabel(state, g) {
  var n = state && state.slots && state.slots[g] && state.slots[g].name;
  return n ? g + ' 組・' + n : g + ' 組';
}

function toast(msg, kind) {
  var el = document.createElement('div');
  el.className = 'toast ' + (kind || '');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(function () { el.classList.add('show'); }, 10);
  setTimeout(function () { el.classList.remove('show'); setTimeout(function () { el.remove(); }, 300); }, 2600);
}
