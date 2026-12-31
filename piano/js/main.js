import { SONGS } from './songs.js';
import { buildMusicXML } from './builder.js';
import { parseScore, scoreToXML, readScoreFile } from './score.js';
import { computeFingering } from './fingering.js';
import { connectMidi } from './midi.js';
import * as audio from './audio.js';
import { listSongs, getSong, putSong, removeSong } from './mysongs.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('piano.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('piano.' + k, JSON.stringify(v)); } catch {} },
};
const set = { fingers: true, guide: true, names: true, echo: true, accomp: true, click: true, zoom: 55, mode: 'wait', hand: 'B', speed: 70, ...store.get('settings', {}) };
const saveSet = () => store.set('settings', set);
const DOREMI = ['ド', 'ド♯', 'レ', 'ミ♭', 'ミ', 'ファ', 'ファ♯', 'ソ', 'ソ♯', 'ラ', 'シ♭', 'シ'];
const isBlack = p => [1, 3, 6, 8, 10].includes(p % 12);

let tk = null, song = null, score = null, overrides = {};
let boxes = [], pos = new Map();         // 小節の位置 / 音符の位置
let steps = [], startMeasure = 0, loop = null, loopPick = null;
let run = null;                          // 演奏中の状態
const down = new Set();

/* ---------- 曲一覧 ---------- */
let library = [];
async function loadLibrary() {
  library = SONGS.map(s => ({ id: s.id, title: s.title, sub: `${s.composer}・${s.level}`, load: async () => buildMusicXML(s) }));
  try {
    for (const f of await listSongs()) library.push({
      id: 'my:' + f, title: f.replace(/\.(musicxml|xml|mxl)$/i, ''), sub: '追加した楽譜', load: () => getSong(f),
      remove: async () => { if (confirm(`「${f}」を削除しますか？`)) { await removeSong(f); loadLibrary(); } },
    });
  } catch {}
  if (!/\.github\.io$/.test(location.hostname)) try {     // PCのsongsフォルダ (start.batで開いたときだけ)
    const list = await (await fetch('api/songs')).json();
    for (const f of list) library.push({
      id: 'file:' + f, title: f.replace(/\.(musicxml|xml|mxl)$/i, ''), sub: 'PCのsongsフォルダの楽譜', load: async () => {
        const r = await fetch('api/songs/' + encodeURIComponent(f));
        if (!r.ok) throw new Error('ファイルを読めませんでした');
        return readScoreFile(await r.arrayBuffer());
      },
    });
  } catch {}
  const best = store.get('best', {});
  $('#songs').replaceChildren(...library.map(s => {
    const li = document.createElement('li'), b = document.createElement('button');
    const t = document.createElement('b'), sub = document.createElement('small'), e = document.createElement('em');
    t.textContent = s.title; sub.textContent = s.sub; e.textContent = best[s.id] ? `最高 ${best[s.id]}%` : '';
    b.append(t, sub, e); b.onclick = () => openSong(s); li.append(b);
    if (s.remove) { const d = document.createElement('button'); d.className = 'del'; d.textContent = '削除'; d.onclick = s.remove; li.append(d); }
    return li;
  }));
}
$('#file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const xml = await readScoreFile(await f.arrayBuffer());
    parseScore(xml);                                             // 読めるか先に確認
    if ((await listSongs()).includes(f.name)) throw new Error('同じ名前の楽譜がすでにあります。');
    await putSong(f.name, xml); navigator.storage?.persist?.();
    await loadLibrary();
  } catch (err) { alert('この楽譜は追加できませんでした。\n' + err.message); }
};

async function openSong(s) {
  audio.unlock();
  try {
    score = parseScore(await s.load());
  } catch (err) { alert('楽譜を開けませんでした。\n' + err.message); return; }
  song = s; overrides = store.get('fingers.' + s.id, {});
  startMeasure = 0; loop = null; loopPick = null;
  $('#library').hidden = true; $('#practice').hidden = false;
  refinger(); buildKeyboard(); syncBar(); await render();
  hint(score.warnings[0] || defaultHint());
}
$('#back').onclick = () => { stop(); $('#practice').hidden = true; $('#library').hidden = false; loadLibrary(); };

/* ---------- 指番号 ---------- */
function refinger() {
  for (const h of ['R', 'L']) {
    const ns = score.notes.filter(n => n.hand === h);
    const m = computeFingering(ns.map(n => ({ id: n.id, pitch: n.pitch, onset: score.toSec(n.q), end: score.toSec(n.end), finger: overrides[n.id] || n.written })), h);
    ns.forEach(n => { n.finger = m.get(n.id) || 0; });
  }
}
function showFingerPop(n, el) {
  const pop = $('#fingerPop'), r = el.getBoundingClientRect();
  $$('#svg .sel').forEach(e => e.classList.remove('sel')); el.classList.add('sel');
  const change = async v => {
    if (v) overrides[n.id] = v; else delete overrides[n.id];
    store.set('fingers.' + song.id, overrides); hidePop(); refinger(); await render();
  };
  pop.replaceChildren(...[1, 2, 3, 4, 5, 0].map(v => {
    const b = document.createElement('button');
    b.textContent = v || '自動'; if (v === n.finger) b.className = 'on';
    b.onclick = () => change(v); return b;
  }));
  pop.hidden = false;
  pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.x + r.width / 2 - pop.offsetWidth / 2)) + 'px';
  pop.style.top = (n.hand === 'L' ? r.y - pop.offsetHeight - 12 : r.bottom + 12) + 'px';
}
function hidePop() { $('#fingerPop').hidden = true; $$('#svg .sel').forEach(e => e.classList.remove('sel')); }

/* ---------- 楽譜の表示 ---------- */
const ready = window.verovioReady.then(() => { tk = new verovio.toolkit(); });
async function render() {
  if (!tk) { hint('楽譜を準備しています…'); await ready; }
  const top = $('#scroll').scrollTop, w = $('#scroll').clientWidth - 20;
  tk.setOptions({
    scale: set.zoom, pageWidth: Math.max(600, w * 100 / set.zoom), pageHeight: 60000, adjustPageHeight: true, breaks: 'auto',
    header: 'none', footer: 'none', pageMarginLeft: 20, pageMarginRight: 20, pageMarginTop: 40, pageMarginBottom: 40,
    spacingSystem: 10, spacingStaff: 10, fingeringScale: 1, mnumInterval: 1,
  });
  if (!tk.loadData(scoreToXML(score, set.fingers))) throw new Error('楽譜を表示できませんでした');
  let h = '';
  for (let p = 1; p <= tk.getPageCount(); p++) h += tk.renderToSVG(p);
  $('#svg').innerHTML = h;
  for (const n of score.notes) {
    n.els = [n.id, ...n.tied].map(i => document.getElementById(i)).filter(Boolean);
    n.els.forEach(e => e.classList.add('n' + n.hand));
  }
  measureLayout(); drawLoop(); buildSteps(); $('#scroll').scrollTop = top;
  if (!run) showStart();
}
function measureLayout() {
  const o = $('#sheet').getBoundingClientRect(), rel = r => ({ x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height });
  boxes = $$('#svg g.measure').map(m => {
    const st = [...m.querySelectorAll('g.staff')].map(s => rel(s.getBoundingClientRect()));
    const x = Math.min(...st.map(s => s.x)), y = Math.min(...st.map(s => s.y));
    return { x, y, w: Math.max(...st.map(s => s.x + s.w)) - x, h: Math.max(...st.map(s => s.y + s.h)) - y };
  });
  // 同じ段の上下を揃える
  for (const b of boxes) {
    const row = boxes.filter(c => c.y < b.y + b.h && b.y < c.y + c.h);
    b.top = Math.min(...row.map(c => c.y)); b.bottom = Math.max(...row.map(c => c.y + c.h));
  }
  pos = new Map();
  for (const n of score.notes) {
    const e = n.els[0]?.querySelector('.notehead') || n.els[0];
    if (e) { const r = rel(e.getBoundingClientRect()); pos.set(n.id, { x: r.x + r.w / 2, m: n.measure }); }
  }
}
function drawLoop() {
  const box = $('#loopboxes'); box.replaceChildren();
  $('#loop').classList.toggle('on', !!loop || !!loopPick);
  $('#loop').textContent = loop ? `区間 ${label(loop[0])}–${label(loop[1])}` : '区間';
  if (!loop) return;
  for (let i = loop[0]; i <= loop[1]; i++) {
    const b = boxes[i], d = document.createElement('div'); if (!b) continue;
    Object.assign(d.style, { left: b.x + 'px', top: b.top - 8 + 'px', width: b.w + 'px', height: b.bottom - b.top + 16 + 'px' }); box.append(d);
  }
}
const label = i => score.measures[i]?.number ?? i + 1;
function setCursor(x, m, follow = true) {
  const b = boxes[m], c = $('#cursor'); if (!b) return;
  c.hidden = false;
  Object.assign(c.style, { left: x - 13 + 'px', top: b.top - 10 + 'px', width: '26px', height: b.bottom - b.top + 20 + 'px' });
  if (!follow) return;
  const s = $('#scroll'), want = Math.max(0, b.top - 40);
  if (setCursor.row !== b.top) {
    setCursor.row = b.top;
    if (b.top - 20 < s.scrollTop || b.bottom + 30 > s.scrollTop + s.clientHeight * 0.75) s.scrollTo({ top: want, behavior: 'smooth' });
  }
}
$('#sheet').addEventListener('click', e => {
  if (run) return;
  const el = e.target.closest('g.note'), o = $('#sheet').getBoundingClientRect(), x = e.clientX - o.x, y = e.clientY - o.y;
  const m = boxes.findIndex(b => x >= b.x && x <= b.x + b.w && y >= b.top - 12 && y <= b.bottom + 12);
  if (loopPick) {
    if (m < 0) return;
    if (loopPick.from === undefined) { loopPick.from = m; hint(`${label(m)}小節から。次に、終わりの小節をタップしてください。`); }
    else {
      loop = [Math.min(loopPick.from, m), Math.max(loopPick.from, m)]; loopPick = null; startMeasure = loop[0];
      drawLoop(); buildSteps(); showStart(); hint(`${label(loop[0])}〜${label(loop[1])}小節を繰り返します。`);
    }
    return;
  }
  if (el) {
    const n = score.notes.find(n => n.id === el.id || n.tied.includes(el.id));
    if (n) { audio.play(n.pitch); showFingerPop(n, el); return; }
  }
  hidePop();
  if (m >= 0 && !loop) { startMeasure = m; showStart(); hint(`${label(m)}小節から始めます。`); }
});
addEventListener('scroll', hidePop, true);

/* ---------- 弾く順番 ---------- */
const mine = n => set.mode !== 'demo' && (set.hand === 'B' || n.hand === set.hand);
const range = () => {
  const a = loop ? loop[0] : startMeasure, b = loop ? loop[1] : score.measures.length - 1;
  return { q0: score.measures[a].start, q1: score.measures[b].end };
};
function group(notes) {
  const out = [];
  for (const n of notes) {
    const g = out[out.length - 1];
    if (g && Math.abs(g.q - n.q) < 1e-3) g.notes.push(n); else out.push({ q: n.q, notes: [n], m: n.measure });
  }
  return out;
}
function buildSteps() {
  const { q0, q1 } = range();
  steps = group(score.notes.filter(n => mine(n) && n.q >= q0 - 1e-6 && n.q < q1 - 1e-6));
}
const stepX = s => { const xs = s.notes.map(n => pos.get(n.id)?.x).filter(x => x !== undefined); return xs.length ? Math.min(...xs) : null; };
function clearMarks() { $$('#svg .now,#svg .done,#svg .miss').forEach(e => e.classList.remove('now', 'done', 'miss')); }
const mark = (n, c) => n.els?.forEach(e => { e.classList.remove('now', 'done', 'miss'); if (c) e.classList.add(c); });
function showStart() {
  buildSteps(); clearMarks();
  const all = set.mode === 'demo' ? group(score.notes.filter(n => n.q >= range().q0 - 1e-6)) : steps;
  const s = all[0]; if (!s) { $('#cursor').hidden = true; guide([]); return; }
  const x = stepX(s); if (x !== null) setCursor(x, s.m, false);
  guide(s.notes);
}

/* ---------- 鍵盤 ---------- */
let keys = new Map();
function buildKeyboard() {
  let lo = Math.min(...score.notes.map(n => n.pitch)), hi = Math.max(...score.notes.map(n => n.pitch));
  lo = Math.floor(lo / 12) * 12; hi = Math.floor(hi / 12) * 12 + 12;
  while (hi - lo < 48) { if (lo > 36) lo -= 12; else hi += 12; }
  lo = Math.max(21, lo); hi = Math.min(108, hi);
  const whites = []; for (let p = lo; p <= hi; p++) if (!isBlack(p)) whites.push(p);
  const w = 100 / whites.length, box = $('#kbd'); box.replaceChildren(); keys = new Map();
  let i = 0;
  for (let p = lo; p <= hi; p++) {
    const d = document.createElement('div'); d.dataset.p = p;
    if (isBlack(p)) { d.className = 'k b'; d.style.left = i * w - w * 0.31 + '%'; d.style.width = w * 0.62 + '%'; }
    else { d.className = 'k w'; d.style.left = i * w + '%'; d.style.width = w + '%'; i++; }
    box.append(d); keys.set(p, d);
  }
  guide([]);
}
function guide(notes) {
  for (const [p, d] of keys) {
    d.classList.remove('tR', 'tL'); d.replaceChildren();
    if (set.names && !isBlack(p)) d.append(DOREMI[p % 12] + (p % 12 === 0 ? p / 12 - 1 : ''));
  }
  if (!set.guide) return;
  for (const n of notes) {
    const d = keys.get(n.pitch); if (!d) continue;
    d.classList.add('t' + n.hand);
    if (n.finger && set.fingers) { const f = document.createElement('i'); f.className = 'f' + n.hand; f.textContent = n.finger; d.prepend(f); }
  }
}
const touches = new Map();
const keyAt = e => { const d = document.elementFromPoint(e.clientX, e.clientY)?.closest('.k'); return d ? +d.dataset.p : null; };
$('#kbd').addEventListener('pointerdown', e => { audio.unlock(); const p = keyAt(e); if (p === null) return; touches.set(e.pointerId, p); input(p, 80, true, true); });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { const p = touches.get(e.pointerId); if (p !== undefined) { touches.delete(e.pointerId); input(p, 0, false, true); } });

/* ---------- 入力と判定 ---------- */
function input(p, vel, on, touch) {
  const k = keys.get(p);
  if (!on) { down.delete(p); k?.classList.remove('down', 'wrong'); return; }
  down.add(p);
  if (touch || set.echo) audio.play(p, 0.9, 0.35 + vel / 200);
  let ok = true;
  if (run && !run.counting && !run.done) ok = run.mode === 'wait' ? hitWait(p) : run.mode === 'tempo' ? hitTempo(p) : true;
  k?.classList.add(ok ? 'down' : 'wrong');
  if (!touch) $('#lastNote').textContent = `${DOREMI[p % 12]}${Math.floor(p / 12) - 1}（強さ ${vel}）`;
}

function start() {
  audio.unlock(); hidePop(); audio.stopAll(); buildSteps(); clearMarks(); loopPick = null;
  setCursor.row = null;
  if (set.mode !== 'demo' && !steps.length) { hint('この範囲には、選んだ手の音符がありません。', true); return; }
  run = { mode: set.mode, i: 0, hit: new Set(), wrong: 0, bad: new Map(), timers: [], dirty: false, clean: 0 };
  document.body.classList.add('running'); $('#play').textContent = '止める';
  if (set.mode === 'wait') { hint('光っている音を弾いてください。弾けるまで待ちます。'); accompany(range().q0, steps[0].q); showStep(); }
  else startClock();
}
function stop() {
  if (!run) return;
  cancelAnimationFrame(run.raf); run.timers.forEach(clearTimeout); audio.stopAll();
  run = null; document.body.classList.remove('running'); $('#play').textContent = 'はじめる'; showStart(); hint(defaultHint());
}
const addBad = m => run.bad.set(m, (run.bad.get(m) || 0) + 1);

/* 待つモード */
function showStep() {
  const s = steps[run.i]; s.notes.forEach(n => mark(n, run.hit.has(n.pitch) ? 'done' : 'now'));
  const x = stepX(s); if (x !== null) setCursor(x, s.m);
  guide(s.notes.filter(n => !run.hit.has(n.pitch)));
}
function hitWait(p) {
  const s = steps[run.i], next = steps[run.i + 1];
  if (s.notes.some(n => n.pitch === p)) {
    if (!run.hit.has(p)) { run.hit.add(p); s.notes.filter(n => n.pitch === p).forEach(n => mark(n, 'done')); }
    if (s.notes.every(n => run.hit.has(n.pitch))) advance(); else guide(s.notes.filter(n => !run.hit.has(n.pitch)));
    return true;
  }
  // 和音を弾き終える直前に次の音へ指が進んだ場合は、間違いにしない
  if (run.hit.size && next?.notes.some(n => n.pitch === p)) { (run.early ??= new Set()).add(p); return true; }
  run.wrong++; if (!run.dirty) { run.dirty = true; addBad(s.m); }
  hint(`弾いた音は${DOREMI[p % 12]}。正しくは${[...new Set(s.notes.filter(n => !run.hit.has(n.pitch)).map(n => DOREMI[n.pitch % 12]))].join('・')}です。`, true);
  return false;
}
function advance() {
  const s = steps[run.i]; if (!run.dirty) run.clean++;
  if (!run.dirty) hint(''); run.dirty = false;
  run.i++; const next = steps[run.i];
  accompany(s.q, next ? next.q : range().q1);
  if (!next) { finish(run.clean / steps.length); return; }
  run.hit = new Set([...(run.early || [])].filter(p => down.has(p) && next.notes.some(n => n.pitch === p))); run.early = null;
  if (next.notes.every(n => run.hit.has(n.pitch))) { next.notes.forEach(n => mark(n, 'done')); advance(); return; }
  showStep();
}
function accompany(q0, q1) {           // もう片方の手を伴奏として鳴らす
  run.timers.forEach(clearTimeout); run.timers = [];
  if (set.hand === 'B' || !set.accomp) return;
  const k = 100 / set.speed, t0 = score.toSec(q0);
  for (const n of score.notes) if (!mine(n) && n.q >= q0 - 1e-6 && n.q < q1 - 1e-6) {
    const at = (score.toSec(n.q) - t0) * k, d = (score.toSec(n.end) - score.toSec(n.q)) * k;
    run.timers.push(setTimeout(() => audio.play(n.pitch, d, 0.4), at * 1000));
  }
}

/* テンポ / お手本モード */
const WINDOW = 0.22;                     // 判定の幅 (秒)
function startClock() {
  const r = run, { q0, q1 } = range(), k = set.speed / 100;
  const m = score.measures.find(m => m.start >= q0 - 1e-6), beat = 4 / m.beatType;
  const pickup = m.beats * beat - (m.end - m.start);
  const lead = r.mode === 'tempo' ? m.beats * beat + (pickup > 0.01 && pickup < m.beats * beat ? pickup : 0) : 0;
  const spq = 60 / score.tempos.filter(t => t.q <= q0 + 1e-6).pop().bpm / k;
  r.t0 = performance.now() + 150 + lead * spq * 1000; r.s0 = score.toSec(q0); r.k = k;
  r.all = group(score.notes.filter(n => n.q >= q0 - 1e-6 && n.q < q1 - 1e-6)); r.a = 0;
  r.exp = steps.flatMap(s => s.notes).map(n => ({ n, at: (score.toSec(n.q) - r.s0) / k, st: 0 }));
  r.extra = 0; r.early = 0; r.late = 0; r.counting = lead > 0;
  // 拍の一覧 (前のカウント + 曲中)
  r.beats = [];
  for (let b = 0; b * beat < lead - 1e-6; b++) r.beats.push({ at: (b * beat - lead) * spq, strong: b % m.beats === 0, n: b % m.beats + 1 });
  if (set.click && r.mode === 'tempo') for (const x of score.measures) if (x.start >= q0 - 1e-6 && x.start < q1 - 1e-6)
    for (let q = x.start; q < x.end - 1e-6; q += 4 / x.beatType) r.beats.push({ at: (score.toSec(q) - r.s0) / k, strong: q === x.start });
  r.bi = 0; r.end = (score.toSec(q1) - r.s0) / k;
  hint(r.mode === 'tempo' ? 'カウントのあとに始まります。' : 'お手本を鳴らしています。');
  const tick = () => {
    if (run !== r) return;
    const now = (performance.now() - r.t0) / 1000;
    while (r.bi < r.beats.length && r.beats[r.bi].at <= now) {
      const b = r.beats[r.bi++]; if (now - b.at < 0.1) audio.click(b.strong);
      if (b.n) hint(`カウント ${b.n}`); else if (b.at < 0.01) hint('');
    }
    if (r.counting && now > -WINDOW) r.counting = false;
    while (r.a < r.all.length && (score.toSec(r.all[r.a].q) - r.s0) / k <= now) {
      const s = r.all[r.a++];
      for (const n of s.notes) {
        const d = (score.toSec(n.end) - score.toSec(n.q)) / k;
        if (r.mode === 'demo' || (!mine(n) && set.accomp)) audio.play(n.pitch, d, 0.55);
        if (r.mode === 'demo') { r.last?.forEach(x => { if (x.end <= s.q + 1e-6) mark(x, 'done'); }); mark(n, 'now'); }
      }
      if (r.mode === 'demo') { r.last = [...(r.last || []).filter(x => x.end > s.q + 1e-6), ...s.notes]; guide(r.last); }
    }
    moveCursor(r, now);
    if (r.mode === 'tempo') {
      for (const e of r.exp) if (!e.st && now > e.at + WINDOW) { e.st = -1; mark(e.n, 'miss'); addBad(e.n.measure); }
      const nx = r.exp.find(e => !e.st); const key = nx?.n.q;
      if (r.shown !== key) { r.shown = key; guide(nx ? r.exp.filter(e => e.n.q === key).map(e => e.n) : []); }
    }
    if (now > r.end + (r.mode === 'tempo' ? WINDOW : 0.1)) {
      if (r.mode === 'demo') { if (loop) start(); else stop(); return; }
      const ok = r.exp.filter(e => e.st === 1); finish(ok.length / (r.exp.length + r.extra)); return;
    }
    r.raf = requestAnimationFrame(tick);
  };
  tick();
}
function moveCursor(r, now) {
  const i = Math.max(0, r.a - 1), a = r.all[i], b = r.all[i + 1]; if (!a) return;
  let x = stepX(a); if (x === null) return;
  if (b && now > 0 && boxes[a.m]?.top === boxes[b.m]?.top) {
    const ta = (score.toSec(a.q) - r.s0) / r.k, tb = (score.toSec(b.q) - r.s0) / r.k, xb = stepX(b);
    if (xb !== null) x += (xb - x) * Math.max(0, Math.min(1, (now - ta) / (tb - ta)));
  }
  setCursor(x, a.m);
}
function hitTempo(p) {
  const r = run, now = (performance.now() - r.t0) / 1000;
  const c = r.exp.filter(e => !e.st && e.n.pitch === p && Math.abs(e.at - now) <= WINDOW).sort((a, b) => Math.abs(a.at - now) - Math.abs(b.at - now))[0];
  if (!c) { r.extra++; const i = r.exp.find(e => !e.st); if (i) addBad(i.n.measure); return false; }
  r.exp.filter(e => !e.st && e.n.pitch === p && e.n.q === c.n.q).forEach(e => { e.st = 1; mark(e.n, 'done'); });
  const d = now - c.at; if (d < -0.09) { r.early++; hint('少し早いです。'); } else if (d > 0.09) { r.late++; hint('少し遅いです。'); } else hint('ぴったりです。');
  return true;
}

/* 結果 */
function finish(rate) {
  const r = run, pct = Math.round(rate * 100);
  r.done = true; guide([]);
  cancelAnimationFrame(r.raf);
  if (loop) {
    r.timers.push(setTimeout(() => { if (run === r) { start(); hint(`前回 ${pct}%。もう一度。`); } }, 900));
    hint(`${pct}%`); return;
  }
  if (r.mode === 'tempo' && startMeasure === 0 && set.hand === 'B') { const b = store.get('best', {}); b[song.id] = Math.max(b[song.id] || 0, pct); store.set('best', b); }
  setTimeout(() => {
    if (run !== r) return;
    const bad = [...r.bad].sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => x[0]).sort((a, b) => a - b);
    stop();
    $('#resTitle').textContent = pct >= 95 ? 'とても良く弾けました' : pct >= 75 ? 'あと少しです' : '最後まで弾けました';
    $('#resPct').textContent = pct + '%';
    $('#resText').textContent = (r.mode === 'wait' ? `間違えずに弾けた割合です。弾き間違いは${r.wrong}回でした。` : `正しいタイミングで弾けた割合です。早め${r.early}回、遅め${r.late}回、余分な音${r.extra}回。`) + (bad.length ? ' つまずいた小節をタップすると、そこだけ繰り返せます。' : '');
    $('#resBad').replaceChildren(...bad.map(m => {
      const b = document.createElement('button'); b.textContent = `${label(m)}小節`;
      b.onclick = () => { $('#result').close(); loop = [m, Math.min(m + 1, score.measures.length - 1)]; startMeasure = m; drawLoop(); start(); }; return b;
    }));
    $('#result').showModal();
  }, 700);
}
$('#again').onclick = () => setTimeout(start, 50);

/* ---------- 操作 ---------- */
function hint(t, bad = false) { $('#hint').textContent = t; $('#hint').classList.toggle('bad', bad); }
const defaultHint = () => '音符をタップすると指番号を変えられます。小節の余白をタップすると、そこから始まります。';
function syncBar() {
  $$('#mode button').forEach(b => b.classList.toggle('on', b.dataset.v === set.mode));
  $$('#hand button').forEach(b => b.classList.toggle('on', b.dataset.v === set.hand));
  $('#speed').value = set.speed;
  $('#speedText').textContent = `${set.speed}%  ♩=${Math.round(score.tempos[0].bpm * set.speed / 100)}`;
  $$('[data-set]').forEach(i => { if (i.type === 'checkbox') i.checked = set[i.dataset.set]; else i.value = set[i.dataset.set]; });
}
for (const k of ['mode', 'hand']) $('#' + k).onclick = e => {
  const v = e.target.dataset.v; if (!v) return;
  stop(); set[k] = v; saveSet(); syncBar(); showStart();
};
$('#speed').oninput = e => { if (run && run.mode !== 'wait') stop(); set.speed = +e.target.value; saveSet(); syncBar(); };
$('#play').onclick = () => (run ? stop() : start());
$('#loop').onclick = () => {
  stop();
  if (loop || loopPick) { loop = null; loopPick = null; startMeasure = 0; drawLoop(); showStart(); hint('区間を解除しました。'); }
  else { loopPick = {}; drawLoop(); hint('繰り返したい最初の小節をタップしてください。'); }
};
$('#gear').onclick = () => { stop(); $('#settings').showModal(); };
$$('[data-set]').forEach(i => { i.onchange = async () => { set[i.dataset.set] = i.type === 'checkbox' ? i.checked : +i.value; saveSet(); await render(); }; });
$('#resetFingers').onclick = async () => { overrides = {}; store.set('fingers.' + song.id, overrides); refinger(); await render(); $('#settings').close(); };
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (score && !$('#practice').hidden) { stop(); render(); } }, 250); });
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

/* ---------- MIDI ---------- */
$$('[data-midi]').forEach(b => { b.textContent = '鍵盤を確認中'; b.onclick = () => $('#midiInfo').showModal(); });
connectMidi({
  onNote: (p, v, on) => input(p, v, on, false),
  onState: s => {
    $$('[data-midi]').forEach(b => { b.textContent = s.ok ? '鍵盤OK' : '鍵盤なし'; b.classList.toggle('on', s.ok); });
    $('#midiText').textContent = s.ok ? `${s.names.join('、')} とつながっています。鍵盤を弾いて、下に音名が出れば準備完了です。`
      : s.reason === 'unsupported' ? 'このブラウザはMIDI鍵盤に対応していません。iPadでは、App Storeの無料アプリ「MIDIWeb Browser」で、このページと同じアドレスを開いてください。'
      : s.reason === 'denied' ? `MIDI鍵盤の使用が許可されませんでした。ブラウザの設定を確認してください。（${s.detail}）`
      : '鍵盤が見つかりません。鍵盤の電源を入れて、USBケーブルをつなぎ直してください。数秒で自動的に認識します。';
  },
});
loadLibrary();
