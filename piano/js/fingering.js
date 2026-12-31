// 指番号の自動計算。
// 「指の組み合わせごとの弾きやすい幅」と「手の位置の移動」をコストにして、
// 曲全体でコストが最小になる指番号を動的計画法で求める。
// 左手は音の高さを反転して、右手と同じ計算をする。

// [弾ける最小, 楽な最小, 自然な最小, 自然な最大, 楽な最大, 弾ける最大] (半音)
const SPAN = {
  12: [-5, -3, 1, 5, 8, 10], 13: [-4, -2, 3, 7, 10, 12], 14: [-3, -1, 5, 9, 12, 14], 15: [-1, 1, 7, 10, 13, 15],
  23: [1, 1, 1, 2, 3, 5], 24: [1, 1, 3, 4, 5, 7], 25: [2, 2, 5, 6, 8, 10],
  34: [1, 1, 1, 2, 2, 4], 35: [1, 1, 3, 4, 5, 7], 45: [1, 1, 1, 2, 3, 5],
};
const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = p => BLACK.has(((p % 12) + 12) % 12);
const DIATONIC = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6];
const whiteIndex = p => Math.floor(p / 12) * 7 + DIATONIC[((p % 12) + 12) % 12];

function spanCost(f1, f2, d, chord) {
  // f1 < f2 に揃えたときの音程 d (右手基準)
  const s = SPAN[f1 * 10 + f2];
  let c = 0;
  if (d < s[0]) c += 12 + 3 * (s[0] - d);
  if (d > s[5]) c += 12 + 3 * (d - s[5]);
  if (d < s[1]) c += 2 * (s[1] - d);
  if (d > s[4]) c += 2 * (d - s[4]);
  const k = f1 === 1 ? 1 : 2;
  if (d < s[2]) c += k * (s[2] - d) * (chord ? 0.6 : 1);
  if (d > s[3]) c += k * (d - s[3]) * (chord ? 0.6 : 1);
  // 続けて弾く音が遠いときは、指を広げず手ごと移動すればよいので上限を付ける
  return !chord && d > s[4] ? Math.min(c, 8 + d * 0.1) : c;
}

function combos(n) {
  const out = [];
  const rec = (start, acc) => {
    if (acc.length === n) { out.push(acc); return; }
    for (let f = start; f <= 5; f++) rec(f + 1, [...acc, f]);
  };
  rec(1, []);
  return out;
}

function ownCost(step, fs) {
  let c = 0;
  step.notes.forEach((n, i) => {
    if (fs[i] === 4) c += 0.4;
    if (fs[i] === 5) c += 0.3;
    if (n.black && fs[i] === 1) c += step.notes.length === 1 ? 3 : 1;
    if (n.black && fs[i] === 5 && step.notes.length === 1) c += 0.5;
  });
  if (fs.length === 2) c += 0.9 * Math.abs(Math.min(4, Math.round((step.notes[1].p - step.notes[0].p) / 1.9)) - (fs[1] - fs[0]));
  if (fs.length === 3) c += fs.join('') === '135' ? 0 : fs.join('') === '125' ? 0.3 : 0.9;
  for (let i = 0; i < fs.length; i++)
    for (let j = i + 1; j < fs.length; j++)
      c += spanCost(fs[i], fs[j], step.notes[j].p - step.notes[i].p, true) * (j === i + 1 ? 1 : 0.5);
  return c;
}

const anchorOf = (step, fs) => {
  let s = 0;
  step.notes.forEach((n, i) => { s += n.w - (fs[i] - 1); });
  return s / fs.length;
};

function moveCost(a, fa, b, fb) {
  const gap = b.t - a.end;                      // 休符の長さ(秒)
  const ease = gap > 0.6 ? 0.15 : gap > 0.25 ? 0.5 : 1;
  let c = 0, pairs = 0, held = 0;
  const chords = fa.length > 1 && fb.length > 1; // 和音の連続は同じ形のまま動かすのが自然
  for (let i = 0; i < fa.length; i++) {
    for (let j = 0; j < fb.length; j++) {
      const n = a.notes[i], m = b.notes[j], f = fa[i], g = fb[j], d = m.p - n.p;
      if (chords && f !== g && d !== 0 && n.end <= b.t + 0.03) continue; // 和音同士は同じ指・同じ音だけ比べる
      let k = 0;
      if (f === g) k = d === 0 ? 0 : chords ? 0 : 10 + Math.min(Math.abs(d), 12) * 0.3;
      else if (d === 0) k = 2.5;
      else if (f < g) k = spanCost(f, g, d, false);
      else k = spanCost(g, f, -d, false);
      // 親指くぐり / 指またぎ
      if (d !== 0 && f !== g && (d > 0) !== (g > f)) {
        const thumb = f === 1 ? n : g === 1 ? m : null;
        if (!thumb) k += 10;
        else {
          const other = f === 1 ? m : n;
          // 親指が絡む交差は「自然な幅」ではなく、届くかどうかで評価する
          const s = SPAN[Math.min(f, g) * 10 + Math.max(f, g)], x = -Math.abs(d);
          k = 5 + (x < s[0] ? 12 + 3 * (s[0] - x) : 0) + (x < s[1] ? 1.5 * (s[1] - x) : 0);
          k += (thumb.black && !other.black ? 3 : 0) + (Math.max(f, g) === 5 ? 6 : 0) + (Math.max(f, g) === 4 ? 0.5 : 0);
        }
      }
      if ((f === 3 && g === 4) || (f === 4 && g === 3)) {
        k += 0.3;
        if ((f === 4 ? n : m).black && !(f === 3 ? n : m).black) k += 0.3;
      }
      // まだ押さえている音の指は使えない
      if (n.end > b.t + 0.03 && d !== 0) {
        if (f === g) held += 60;
        else if ((d > 0) !== (g > f)) held += 40;
        else if (Math.abs(d) > SPAN[Math.min(f, g) * 10 + Math.max(f, g)][5]) held += 30;
      }
      c += k; pairs++;
    }
  }
  // 和音同士は全ペアの合計だと過大になるので平均に近づける
  c = c / Math.sqrt(Math.max(1, pairs)) * ease + held;
  if (chords && fa.length === fb.length) fa.forEach((f, i) => { if (f !== fb[i]) c += 0.5; });
  // 手の位置の移動 (初心者向けに、なるべく動かさない)
  const shift = Math.abs(anchorOf(b, fb) - anchorOf(a, fa));
  if (shift > 0.6) c += (0.8 + Math.min(shift, 7) * 0.25) * ease;
  return c;
}

function triCost(a, fa, b, fb, c, fc) {
  if (fa.length > 1 || fb.length > 1 || fc.length > 1) return 0;
  const [p, q, r] = [a.notes[0].p, b.notes[0].p, c.notes[0].p];
  let k = 0;
  if (p === r && fa[0] !== fc[0]) k += 4;          // 同じ音に戻るなら同じ指
  if (p !== r && fa[0] === fc[0] && (q - p) * (r - q) > 0) k += 1;
  const set = new Set([fa[0], fb[0], fc[0]]);
  if (set.has(3) && set.has(4) && set.has(5)) k += 0.5;
  return k;
}

/**
 * notes: [{id, pitch, onset, end, finger?(固定)}]  onset/end は秒
 * 戻り値: Map(id -> finger)
 */
export function computeFingering(notes, hand) {
  const result = new Map();
  if (!notes.length) return result;
  const sign = hand === 'L' ? -1 : 1;
  const groups = new Map();
  for (const n of notes) {
    const k = Math.round(n.onset * 1000);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(n);
  }
  const steps = [...groups.keys()].sort((a, b) => a - b).map(k => {
    const byPitch = new Map();
    for (const n of groups.get(k)) {
      if (byPitch.has(n.pitch)) byPitch.get(n.pitch).push(n); else byPitch.set(n.pitch, [n]);
    }
    let ns = [...byPitch.values()].map(g => ({
      ids: g.map(x => x.id), p: g[0].pitch * sign, black: isBlack(g[0].pitch),
      w: whiteIndex(g[0].pitch) * sign, end: Math.max(...g.map(x => x.end)),
      pin: g.map(x => x.finger).find(Boolean) || 0,
    })).sort((x, y) => x.p - y.p);
    ns = ns.slice(0, 5);
    const st = { t: k / 1000, notes: ns, end: Math.max(...ns.map(n => n.end)) };
    const all = combos(ns.length);
    const ok = all.filter(fs => fs.every((f, i) => !ns[i].pin || ns[i].pin === f));
    st.options = ok.length ? ok : all;
    st.own = st.options.map(fs => ownCost(st, fs));
    return st;
  });

  // 状態 = (1つ前の指, 今の指)
  const N = steps.length;
  let cost = steps[0].options.map((_, j) => [steps[0].own[j]]);   // cost[今][前]
  const back = [null];
  for (let i = 1; i < N; i++) {
    const A = steps[i - 1], B = steps[i], Z = steps[i - 2];
    const next = [], bk = [];
    for (let j = 0; j < B.options.length; j++) {
      next[j] = []; bk[j] = [];
      for (let a = 0; a < A.options.length; a++) {
        const mv = moveCost(A, A.options[a], B, B.options[j]) + B.own[j];
        let best = Infinity, arg = 0;
        for (let z = 0; z < cost[a].length; z++) {
          const c = cost[a][z] + (Z ? triCost(Z, Z.options[z], A, A.options[a], B, B.options[j]) : 0);
          if (c < best) { best = c; arg = z; }
        }
        next[j][a] = best + mv; bk[j][a] = arg;
      }
    }
    cost = next; back.push(bk);
  }
  let bj = 0, ba = 0, best = Infinity;
  cost.forEach((row, j) => row.forEach((c, a) => { if (c < best) { best = c; bj = j; ba = a; } }));
  for (let i = N - 1; i >= 0; i--) {
    const fs = steps[i].options[bj];
    steps[i].notes.forEach((n, k) => n.ids.forEach(id => result.set(id, fs[k])));
    if (i > 0) { const z = back[i][bj][ba]; bj = ba; ba = z; }
  }
  return result;
}
