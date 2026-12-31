// 簡易ピアノ音とメトロノーム
let ctx = null, master = null;
const live = new Set();
export function unlock() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain(); master.gain.value = 0.55;
    master.connect(comp); comp.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume();
}
export function play(pitch, dur = 0.6, vel = 0.7, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, f = 440 * 2 ** ((pitch - 69) / 12);
  const out = ctx.createGain(), lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(Math.min(9000, f * 8 + 900), t); lp.frequency.exponentialRampToValueAtTime(Math.min(4000, f * 2 + 400), t + 1);
  const body = Math.max(0.6, 3.2 - (pitch - 40) * 0.035), end = t + Math.max(0.12, dur);
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(vel * 0.4, t + 0.006);
  out.gain.setTargetAtTime(0.0001, t + 0.01, body / 3);
  const rel = ctx.createGain();
  rel.gain.setValueAtTime(1, end); rel.gain.linearRampToValueAtTime(0, end + 0.18);
  out.connect(rel); rel.connect(lp); lp.connect(master);
  const v = { rel, os: [] }; live.add(v);
  [[1, 1], [2, 0.45], [3, 0.18], [4, 0.09]].forEach(([k, a]) => {
    if (f * k > 12000) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f * k * (1 + 0.0002 * k * k); g.gain.value = a;
    o.connect(g); g.connect(out); o.start(t); o.stop(end + 0.2); v.os.push(o);
  });
  v.os[0].onended = () => { live.delete(v); lp.disconnect(); };
}
export function stopAll() {
  for (const v of live) { try { v.os.forEach(o => o.stop()); } catch {} }
  live.clear();
}
export function click(strong) {
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = strong ? 1760 : 1175; g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.06);
}
