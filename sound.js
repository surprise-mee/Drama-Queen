/* SEL猜心演究室 — 主持人音效（Web Audio 即時合成；緊張倒數的心跳用 heartbeat.mp3） */
var Snd = (function () {
  var ctx = null, master, bgmGain, sfxGain, noiseBuf;
  var bgmOn = false, bgmTimer = null, step = 0, nextTime = 0;
  var vol = 0.7, BGM_LEVEL = 0.32;
  var TEMPO = 116;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    var C = window.AudioContext || window.webkitAudioContext;
    ctx = new C();
    master = ctx.createGain(); master.gain.value = vol; master.connect(ctx.destination);
    bgmGain = ctx.createGain(); bgmGain.gain.value = BGM_LEVEL; bgmGain.connect(master);
    sfxGain = ctx.createGain(); sfxGain.gain.value = 1; sfxGain.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function tone(freq, t, dur, type, out, v, attack) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + (attack || 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(t, dur, v, out, hp) {
    var s = ctx.createBufferSource(); s.buffer = noiseBuf;
    var f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp || 6000;
    var g = ctx.createGain();
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t); s.stop(t + dur + 0.02);
  }
  function kick(t, v, out) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.2);
  }

  /* ---------- 背景音樂：8 小節輕快循環 ---------- */
  var ROOTS = [48, 45, 41, 43, 48, 45, 50, 43]; // C Am F G C Am Dm G
  var MEL = [
    72, null, 69, 67, 64, null, 67, null,
    69, null, 72, 69, 67, null, 64, null,
    65, null, 69, 72, 69, null, 67, null,
    67, 69, 71, null, 74, null, 71, null,
    72, null, 74, 72, 69, null, 67, 64,
    69, null, 72, null, 76, null, 74, 72,
    74, null, 72, 69, 65, null, 69, null,
    67, null, 71, 74, 79, null, null, null
  ];
  function playStep(s, t, d) {
    var bar = Math.floor(s / 8), pos = s % 8, root = ROOTS[bar];
    if (pos === 0 || pos === 3 || pos === 4 || pos === 6) {
      tone(mtof(pos === 4 ? root + 12 : root), t, d * 1.6, 'triangle', bgmGain, 0.32);
    }
    if (pos === 0 || pos === 4) kick(t, 0.35, bgmGain);
    if (pos % 2 === 1) noise(t, 0.04, 0.08, bgmGain, 7000);
    if (pos === 2 || pos === 6) noise(t, 0.09, 0.12, bgmGain, 2500);
    var m = MEL[s];
    if (m) {
      tone(mtof(m), t, d * 1.8, 'triangle', bgmGain, 0.22);
      tone(mtof(m + 12), t, d * 0.9, 'square', bgmGain, 0.025);
    }
  }
  function schedule() {
    var d = 60 / TEMPO / 2;
    while (nextTime < ctx.currentTime + 0.25) {
      playStep(step, nextTime, d);
      nextTime += d; step = (step + 1) % 64;
    }
  }
  function startBgm() {
    init(); if (bgmOn) return;
    bgmOn = true; step = 0; nextTime = ctx.currentTime + 0.1;
    bgmTimer = setInterval(schedule, 60);
  }
  function stopBgm() { bgmOn = false; clearInterval(bgmTimer); }
  function duck(on) {
    if (!ctx) return;
    bgmGain.gain.cancelScheduledValues(ctx.currentTime);
    bgmGain.gain.linearRampToValueAtTime(on ? 0.06 : BGM_LEVEL, ctx.currentTime + 0.3);
  }

  /* ---------- 音效 ---------- */
  function tick(tense) {
    init(); var t = ctx.currentTime;
    if (!tense) { tone(1300, t, 0.05, 'square', sfxGain, 0.08); return; }
    // 緊張倒數：播放心跳音檔（heartbeat.mp3），循環直到響鈴或暫停
    heartStart();
  }
  var heart = null;
  function heartStart() {
    if (!heart) { heart = new Audio('heartbeat.mp3'); heart.loop = true; heart.preload = 'auto'; }
    heart.volume = Math.min(1, vol);
    if (heart.paused) { heart.currentTime = 0; var p = heart.play(); if (p && p.catch) p.catch(function () {}); }
  }
  function heartStop() { if (heart && !heart.paused) { heart.pause(); heart.currentTime = 0; } }
  function bell() {
    heartStop(); init(); var t = ctx.currentTime;
    [0, 0.32, 0.64].forEach(function (dt) {
      tone(1046, t + dt, 1.4, 'sine', sfxGain, 0.5, 0.005);
      tone(1046 * 2.76, t + dt, 0.6, 'sine', sfxGain, 0.12, 0.005);
      tone(1046 * 5.4, t + dt, 0.25, 'sine', sfxGain, 0.05, 0.005);
    });
  }
  function fanfare() {
    init(); var t = ctx.currentTime;
    [60, 64, 67, 72, 76, 79, 84].forEach(function (m, i) {
      tone(mtof(m), t + i * 0.09, 0.5, 'square', sfxGain, 0.08);
      tone(mtof(m), t + i * 0.09, 0.6, 'triangle', sfxGain, 0.2);
    });
    [60, 64, 67, 72].forEach(function (m) { tone(mtof(m), t + 0.7, 1.4, 'triangle', sfxGain, 0.15); });
  }
  function drumroll(dur) {
    init(); var t = ctx.currentTime, n = Math.floor(dur / 0.045);
    for (var i = 0; i < n; i++) noise(t + i * 0.045, 0.05, 0.05 + 0.25 * (i / n), sfxGain, 1500);
    kick(t + dur, 1, sfxGain); noise(t + dur, 0.5, 0.4, sfxGain, 3000);
  }
  function pop() {
    init(); var t = ctx.currentTime;
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(500, t); o.frequency.exponentialRampToValueAtTime(1200, t + 0.08);
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g); g.connect(sfxGain); o.start(t); o.stop(t + 0.15);
  }
  function setVolume(v) { vol = v; if (master) master.gain.value = v; if (heart) heart.volume = Math.min(1, v); }

  return {
    init: init, startBgm: startBgm, stopBgm: stopBgm, duck: duck, isBgmOn: function () { return bgmOn; },
    tick: tick, heartStop: heartStop, bell: bell, fanfare: fanfare, drumroll: drumroll, pop: pop, setVolume: setVolume
  };
})();
