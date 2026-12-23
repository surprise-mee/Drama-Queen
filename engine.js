/* SEL猜心演究室 — 遊戲邏輯引擎
 * 同一份程式同時給 Apps Script 後端（Code.gs）與瀏覽器本機測試模式使用。
 */
var XJ = (function () {
  var START = 20;        // 每組開局籌碼
  var MIN_BET = 2;       // 每輪最少下注（盲注）
  var MAX_CLAIM = 5;     // 每輪同一個答案最多押幾枚
  var DIV_CAP = 10;      // 每組每輪分紅上限
  var VOTE_BONUS = 5;    // 最佳戲精獎
  var GROUPS = ['A', 'B', 'C', 'D', 'E'];
  var PHASES = ['lobby', 'topic', 'perform1', 'bet1', 'perform2', 'bet2', 'perform3', 'bet3', 'reveal', 'vote', 'result'];
  var BASE_MULT = [0, 3, 2, 1];

  // 兩個固定題目：左／右，由各組下注手機投票決定（風格參考派對桌遊《腦洞量表》）
  var TOPICS = [
    { name: '向上管理、做好溝通和界線的程度',
      scene: '週五下班前十分鐘，主管在 LINE 群組 tag 你一份簡報，說：「這份下週一晨會要用，不急，週末有空弄就好，謝謝。」',
      lowS: '已讀就好，下週一再做', highS: '核對優先順序和標準', low: '喔沒關係啊，已讀就好，下周一再做', high: '和您核對一下優先順序和標準，能趕我再盡量',
      sel: '自我覺察：辨識「怕被貼上不配合標籤」的焦慮，區分責任感與過度討好。人際關係技巧：在不破壞信任的前提下，用具體時程進行向上管理與界線溝通。',
      img: 'img/topic1.jpg?v=20261221a' },
    { name: '目標模糊時，主動對齊彼此資訊的程度',
      scene: '前輩交接任務說：「這件事很簡單，你就照以前的感覺做，下班前給我。」你照舊檔案做完，前輩看了一眼皺眉：「這樣不對啊，你做之前怎麼沒有先想一下？」',
      lowS: '怪前輩自己說的', highS: '主動請教大方向', low: '是前輩你自己說照以前的感覺做的…', high: '因為之前負責性質比較不同，想和前輩請教，目前這份有幾個大方向是可以修改的？',
      sel: '社會覺察：理解資深工作者常因習慣、經驗或對下屬的信賴而省略背景脈絡，並非刻意刁難。負責任的決策：資訊模糊時主動提問核對目標與期待，負起主動溝通的責任。',
      img: 'img/topic2.jpg?v=20261221a' }
  ];
  var MAX_CARD = 10;     // 數字牌 1～10

  function err(msg) { var e = new Error(msg); e.userFacing = true; return e; }
  function rid(n) {
    var s = '', c = 'abcdefghjkmnpqrstuvwxyz23456789';
    for (var i = 0; i < n; i++) s += c.charAt(Math.floor(Math.random() * c.length));
    return s;
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function roundOf(phase) { var m = /(\d)$/.exec(phase); return m ? Number(m[1]) : 0; }
  function phaseIdx(phase) { return PHASES.indexOf(phase); }

  function newState(code) {
    var slots = {};
    GROUPS.forEach(function (g) { slots[g] = { perf: null, bet: null, name: '', pin: '', draft: [] }; });
    return {
      code: code, hostKey: rid(16), created: Date.now(), v: 1,
      phase: 'lobby', topic: null, topicIdx: -1, tvotes: {},
      cards: null, order: null,
      slots: slots, bets: [], sub: { 1: {}, 2: {}, 3: {} },
      forfeit: {}, forfeitDone: {}, votes: {}, auds: {}
    };
  }

  function resetGame(st) {
    st.phase = 'topic'; st.topic = null; st.topicIdx = -1; st.tvotes = {};
    st.cards = null; st.order = null; st.bets = []; st.sub = { 1: {}, 2: {}, 3: {} };
    st.forfeit = {}; st.forfeitDone = {}; st.votes = {};
    GROUPS.forEach(function (g) { st.slots[g].draft = []; });
  }
  function clearDrafts(st) { GROUPS.forEach(function (g) { st.slots[g].draft = []; }); }
  function cleanList(list, g, max) {
    var out = [];
    (list instanceof Array ? list : []).slice(0, max).forEach(function (b) {
      var t = String(b.t), pos = Number(b.pos), c = Number(b.c);
      if (GROUPS.indexOf(t) < 0 || t === g || !(pos >= 1 && pos <= 5) || !(c >= 1 && c <= 20)) return;
      out.push({ t: t, pos: Math.floor(pos), c: Math.floor(c) });
    });
    return out;
  }

  function spentBy(st, g) {
    var s = 0;
    st.bets.forEach(function (b) { if (b.g === g) s += b.c; });
    return s + (st.forfeit[g] || 0);
  }
  function chipsLeft(st, g) { return START - spentBy(st, g); }

  function parseJSON(x, d) {
    if (x == null || x === '') return d;
    if (typeof x !== 'string') return x;
    try { return JSON.parse(x); } catch (e) { return d; }
  }

  function removeAuds(st, g) {
    if (!st.auds) return;
    Object.keys(st.auds).forEach(function (k) { if (st.auds[k] === g) delete st.auds[k]; });
  }
  function audCount(st, g) {
    var n = 0;
    if (st.auds) Object.keys(st.auds).forEach(function (k) { if (st.auds[k] === g) n++; });
    return n;
  }
  // 下注手機即時回傳下注單草稿，讓同組觀眾一起看、一起討論
  function saveDraft(st, p) {
    var g = p.group;
    if (GROUPS.indexOf(g) < 0 || st.slots[g].bet !== p.token) throw err('這支手機不是 ' + g + ' 組的下注手機');
    if (st.phase.indexOf('bet') !== 0) return false;
    var r = roundOf(st.phase);
    if (st.sub[r][g]) return false;
    var list = cleanList(parseJSON(p.bets, []), g, 20);
    if (JSON.stringify(list) === JSON.stringify(st.slots[g].draft || [])) return false;
    st.slots[g].draft = list;
    return true;
  }

  /* ---------- 玩家動作 ---------- */
  function join(st, p) {
    var role = p.role, g = p.group, token = p.token;
    if (GROUPS.indexOf(g) < 0) throw err('請選擇組別');
    if (!token) throw err('缺少裝置代碼');
    var pin = String(p.pin || '').trim();
    var key = role === 'perf' ? 'perf' : role === 'bet' ? 'bet' : role === 'aud' ? 'aud' : null;
    if (!key) throw err('請選擇身分');
    var slot = st.slots[g];
    if (key === 'aud') {
      if (!slot.pin) throw err(g + ' 組的下注手機還沒加入、還沒設密碼，請等一下再試');
      if (pin !== slot.pin) throw err('密碼不對，請問你們組的下注手機');
    } else {
      if (slot[key] && slot[key] !== token) {
        throw err(g + ' 組的' + (key === 'perf' ? '表演者' : '下注手機') + '已經有人了；如果是換手機，請主持人重設這個位置');
      }
      if (key === 'bet' && !/^\d{4}$/.test(pin)) throw err('請幫你們組設一個 4 位數密碼');
    }
    // 一支手機只能有一個身分：先清掉這支手機原本的位置
    GROUPS.forEach(function (x) {
      var s = st.slots[x];
      if (s.perf === token && !(x === g && key === 'perf')) s.perf = null;
      if (s.bet === token && !(x === g && key === 'bet')) { s.bet = null; s.name = ''; s.draft = []; }
    });
    if (st.auds && key !== 'aud') delete st.auds[token];
    if (key === 'aud') {
      if (!st.auds) st.auds = {};
      st.auds[token] = g;
      return;
    }
    if (key === 'bet') {
      if (slot.pin && slot.pin !== pin) removeAuds(st, g);
      slot.pin = pin;
      if (p.name) slot.name = String(p.name).slice(0, 12);
    }
    slot[key] = token;
  }

  // 手機按「離開」：把位置空出來，主持人畫面會跟著更新
  function leave(st, p) {
    var g = p.group, t = p.token, ch = false;
    if (GROUPS.indexOf(g) < 0 || !t) return false;
    var s = st.slots[g];
    if (s.perf === t) { s.perf = null; ch = true; }
    if (s.bet === t) { s.bet = null; s.name = ''; s.draft = []; ch = true; }
    if (st.auds && st.auds[t] === g) { delete st.auds[t]; ch = true; }
    return ch;
  }

  function placeBets(st, p) {
    var r = roundOf(st.phase);
    if (st.phase.indexOf('bet') !== 0) throw err('現在不是下注時間');
    var g = p.group;
    if (GROUPS.indexOf(g) < 0 || st.slots[g].bet !== p.token) throw err('這支手機不是 ' + g + ' 組的下注手機');
    if (st.sub[r][g]) throw err('這一輪已經送出過了');
    var list = parseJSON(p.bets, []);
    if (!(list instanceof Array)) throw err('下注資料格式錯誤');
    var left = chipsLeft(st, g), total = 0, claim = {};
    var clean = [];
    list.forEach(function (b) {
      var t = String(b.t), pos = Number(b.pos), c = Number(b.c);
      if (GROUPS.indexOf(t) < 0) throw err('組別錯誤');
      if (t === g) throw err('不能押自己組的表演者');
      if (!(pos >= 1 && pos <= 5 && pos % 1 === 0)) throw err('名次要是 1 到 5');
      if (!(c >= 1 && c % 1 === 0)) throw err('籌碼要是正整數');
      var k = t + pos;
      claim[k] = (claim[k] || 0) + c;
      if (claim[k] > MAX_CLAIM) throw err('同一個答案每輪最多押 ' + MAX_CLAIM + ' 枚');
      total += c;
      clean.push({ g: g, r: r, t: t, pos: pos, c: c });
    });
    if (total > left) throw err('籌碼不夠，剩 ' + left + ' 枚');
    var need = Math.min(MIN_BET, left);
    if (total < need) throw err('這一輪至少要押 ' + need + ' 枚');
    st.bets = st.bets.concat(clean);
    st.sub[r][g] = true;
    st.slots[g].draft = [];
  }

  function groupOfToken(st, token) {
    var g = null;
    GROUPS.forEach(function (x) { if (st.slots[x].perf === token || st.slots[x].bet === token) g = x; });
    if (!g && st.auds && st.auds[token]) g = st.auds[token];
    return g;
  }
  function vote(st, p) {
    if (st.phase !== 'vote') throw err('現在不是投票時間');
    if (GROUPS.indexOf(p.target) < 0) throw err('請選一位表演者');
    if (!p.token) throw err('缺少裝置代碼');
    var mine = groupOfToken(st, p.token);
    if (mine && mine === p.target) throw err('不能投自己組的表演者喔');
    st.votes[p.token] = p.target;
  }

  // 下注手機投票選題：0＝左、1＝右
  function topicVote(st, p) {
    var g = p.group;
    if (GROUPS.indexOf(g) < 0 || st.slots[g].bet !== p.token) throw err('只有下注手機可以選題目');
    if (st.phase !== 'topic' || st.cards) throw err('現在不能選題目');
    var c = Number(p.choice);
    if (c !== 0 && c !== 1) throw err('請選左邊或右邊');
    if (!st.tvotes) st.tvotes = {};
    st.tvotes[g] = c;
  }
  function tally(st) {
    var n = [0, 0];
    Object.keys(st.tvotes || {}).forEach(function (g) { n[st.tvotes[g]]++; });
    return n;
  }

  /* ---------- 主持人動作 ---------- */
  function applyForfeit(st, r) {
    if (!r || st.forfeitDone[r]) return;
    GROUPS.forEach(function (g) {
      if (!st.sub[r][g]) {
        var x = Math.min(MIN_BET, chipsLeft(st, g));
        if (x > 0) st.forfeit[g] = (st.forfeit[g] || 0) + x;
      }
    });
    st.forfeitDone[r] = true;
  }

  function hostOp(st, p) {
    var op = p.op, i = phaseIdx(st.phase);
    if (op === 'next') {
      if (st.phase === 'topic' && !st.cards) throw err('請先公布題目並發牌');
      if (st.phase === 'result') throw err('已經是最後一步');
      if (st.phase.indexOf('bet') === 0) applyForfeit(st, roundOf(st.phase));
      st.phase = PHASES[i + 1]; clearDrafts(st);
    } else if (op === 'back') {
      if (i <= 0) throw err('已經是第一步');
      st.phase = PHASES[i - 1]; clearDrafts(st);
      if (st.phase === 'topic') { st.cards = null; st.topic = null; st.topicIdx = -1; st.order = null; }
    } else if (op === 'deal') {
      if (st.phase !== 'topic') throw err('現在不能發牌');
      if (st.cards) throw err('已經發牌了');
      var n = tally(st);
      var idx = n[0] > n[1] ? 0 : n[1] > n[0] ? 1 : Math.floor(Math.random() * 2);
      st.topicIdx = idx; st.topic = TOPICS[idx];
      var deck = [];
      for (var k = 1; k <= MAX_CARD; k++) deck.push(k);
      deck = shuffle(deck);
      st.cards = {};
      GROUPS.forEach(function (g, j) { st.cards[g] = deck[j]; });
      st.order = GROUPS.slice();
    } else if (op === 'resetSlot') {
      if (GROUPS.indexOf(p.group) < 0) throw err('組別錯誤');
      var key = p.role === 'perf' ? 'perf' : 'bet';
      st.slots[p.group][key] = null;
      if (key === 'bet') { st.slots[p.group].pin = ''; st.slots[p.group].draft = []; removeAuds(st, p.group); }
    } else if (op === 'newGame') {
      resetGame(st);
    } else {
      throw err('未知的主持人動作');
    }
  }

  /* ---------- 結算 ---------- */
  function settle(st) {
    if (!st.cards) return null;
    var sorted = GROUPS.slice().sort(function (a, b) { return st.cards[a] - st.cards[b]; });
    var posOf = {};
    sorted.forEach(function (g, k) { posOf[g] = k + 1; });

    var crowd = {};
    st.bets.forEach(function (b) {
      var k = b.r + '|' + b.t + '|' + b.pos;
      crowd[k] = crowd[k] || {};
      crowd[k][b.g] = true;
    });

    var res = {};
    GROUPS.forEach(function (g) {
      res[g] = { spent: 0, forfeit: st.forfeit[g] || 0, wins: 0, div: 0, bonus: 0, total: 0,
        hits: { 1: [0, 0], 2: [0, 0], 3: [0, 0] } };
    });
    var winsOn = { 1: {}, 2: {}, 3: {} }; // winsOn[r][target] = 別組押對這位表演者贏了多少
    var detail = st.bets.map(function (b) {
      var n = Object.keys(crowd[b.r + '|' + b.t + '|' + b.pos]).length;
      var base = BASE_MULT[b.r];
      var mult = n >= 3 ? Math.max(1, base - 1) : base;
      var ok = posOf[b.t] === b.pos;
      var win = ok ? b.c * mult : 0;
      res[b.g].spent += b.c;
      res[b.g].wins += win;
      res[b.g].hits[b.r][1]++;
      if (ok) res[b.g].hits[b.r][0]++;
      winsOn[b.r][b.t] = (winsOn[b.r][b.t] || 0) + win;
      return { g: b.g, r: b.r, t: b.t, pos: b.pos, c: b.c, crowd: n, mult: mult, ok: ok, win: win };
    });
    [1, 2, 3].forEach(function (r) {
      GROUPS.forEach(function (g) {
        res[g].div += Math.min(DIV_CAP, Math.floor((winsOn[r][g] || 0) / 3));
      });
    });

    var counts = {};
    GROUPS.forEach(function (g) { counts[g] = 0; });
    Object.keys(st.votes).forEach(function (k) { counts[st.votes[k]]++; });
    var top = 0;
    GROUPS.forEach(function (g) { top = Math.max(top, counts[g]); });
    var bravest = [];
    if (top > 0) GROUPS.forEach(function (g) { if (counts[g] === top) bravest.push(g); });
    var final = st.phase === 'result';
    if (final) bravest.forEach(function (g) { res[g].bonus = VOTE_BONUS; });

    GROUPS.forEach(function (g) {
      var x = res[g];
      x.total = START - x.spent - x.forfeit + x.wins + x.div + x.bonus;
    });
    var rank = GROUPS.slice().sort(function (a, b) { return res[b].total - res[a].total; });
    return { posOf: posOf, sorted: sorted, res: res, detail: detail, votes: counts, bravest: bravest, rank: rank, final: final };
  }

  /* ---------- 給前端看的狀態（隱藏祕密） ---------- */
  function view(st, p, isHost) {
    var revealed = phaseIdx(st.phase) >= phaseIdx('reveal');
    var slots = {};
    GROUPS.forEach(function (g) {
      slots[g] = { perf: !!st.slots[g].perf, bet: !!st.slots[g].bet, name: st.slots[g].name, aud: audCount(st, g) };
    });
    var out = {
      code: st.code, v: st.v, phase: st.phase, round: roundOf(st.phase),
      topic: st.topic, topicIdx: st.topicIdx, topics: TOPICS, tvoteN: tally(st), tvoted: Object.keys(st.tvotes || {}),
      dealt: !!st.cards, order: st.order, maxCard: MAX_CARD,
      slots: slots, sub: st.sub, voteCount: Object.keys(st.votes).length,
      rules: { START: START, MIN_BET: MIN_BET, MAX_CLAIM: MAX_CLAIM, DIV_CAP: DIV_CAP, VOTE_BONUS: VOTE_BONUS }
    };
    var g = p.group;
    if (GROUPS.indexOf(g) >= 0 && p.token) {
      if (st.slots[g].perf === p.token && st.cards) out.myCard = st.cards[g];
      var isBet = st.slots[g].bet === p.token;
      var isAud = !!(st.auds && st.auds[p.token] === g);
      if (isBet || isAud) {
        out.myBets = st.bets.filter(function (b) { return b.g === g; });
        out.myChips = chipsLeft(st, g);
        out.myForfeit = st.forfeit[g] || 0;
      }
      if (isBet) { out.myPin = st.slots[g].pin; if (st.tvotes && st.tvotes[g] != null) out.myTvote = st.tvotes[g]; }
      if (isAud) { out.audOk = true; out.myDraft = st.slots[g].draft || []; }
    }
    if (p.token && st.votes[p.token]) out.myVote = st.votes[p.token];
    if (revealed) {
      out.cards = st.cards;
      out.settle = settle(st);
    }
    if (isHost) out.isHost = true;
    return out;
  }

  function handle(p, store) {
    p = p || {};
    var a = p.action;
    if (a === 'create') {
      var code, tries = 0;
      do { code = String(1000 + Math.floor(Math.random() * 9000)); tries++; } while (store.get(code) && tries < 50);
      var ns = newState(code);
      store.set(code, ns);
      return { ok: true, code: code, hostKey: ns.hostKey, state: view(ns, p, true) };
    }
    var st = store.get(String(p.code || ''));
    if (!st) throw err('找不到這個房號，請確認後再試');
    var isHost = !!p.hostKey && p.hostKey === st.hostKey;
    var changed = true;
    if (a === 'state') changed = false;
    else if (a === 'join') join(st, p);
    else if (a === 'leave') changed = leave(st, p);
    else if (a === 'draft') changed = saveDraft(st, p);
    else if (a === 'bet') placeBets(st, p);
    else if (a === 'vote') vote(st, p);
    else if (a === 'tvote') topicVote(st, p);
    else if (a === 'host') { if (!isHost) throw err('只有主持人可以操作'); hostOp(st, p); }
    else throw err('未知的動作');
    if (changed) { st.v++; store.set(st.code, st); }
    return { ok: true, state: view(st, p, isHost) };
  }

  return { handle: handle, TOPICS: TOPICS, GROUPS: GROUPS, PHASES: PHASES, settle: settle };
})();

if (typeof module !== 'undefined') module.exports = XJ;
