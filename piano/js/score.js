// MusicXML を読み、演奏判定に使う音符リストを作る。
// 各 <note> に id を振るので、画面上の音符と 1 対 1 で対応する。
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const num = (el, sel, d = 0) => { const x = el.querySelector(sel); return x ? parseFloat(x.textContent) : d; };

export function parseScore(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.querySelector('score-partwise')) throw new Error('MusicXML として読めませんでした');
  const parts = [...doc.querySelectorAll('part')].slice(0, 2);
  const notes = [], measures = [], tempos = [];
  let id = 0, beats = 4, beatType = 4;
  const warnings = [];
  if (doc.querySelector('repeat, ending')) warnings.push('繰り返し記号は無視して、最後まで1回通しで進みます。');

  parts.forEach((part, pi) => {
    let t0 = 0, div = 1, transpose = 0;
    const open = new Map();                       // タイで伸びている音
    [...part.children].filter(e => e.tagName === 'measure').forEach((m, mi) => {
      let t = t0, max = t0, last = t0;
      for (const el of m.children) {
        if (el.tagName === 'attributes') {
          div = num(el, 'divisions', div);
          beats = num(el, 'time > beats', beats); beatType = num(el, 'time > beat-type', beatType);
          transpose = num(el, 'transpose > chromatic', transpose);
        } else if (el.tagName === 'backup') t -= num(el, 'duration') / div;
        else if (el.tagName === 'forward') { t += num(el, 'duration') / div; max = Math.max(max, t); }
        else if (el.tagName === 'direction' || el.tagName === 'sound') {
          const s = el.tagName === 'sound' ? el : el.querySelector('sound[tempo]');
          if (pi === 0 && s?.getAttribute('tempo')) tempos.push({ q: t, bpm: +s.getAttribute('tempo') });
        } else if (el.tagName === 'note') {
          const nid = 'n' + (id++);
          el.setAttribute('id', nid);
          if (el.querySelector('grace') || el.querySelector('cue')) continue;
          const dur = num(el, 'duration') / div;
          const chord = !!el.querySelector('chord');
          const start = chord ? last : t;
          if (!chord) { last = t; t += dur; max = Math.max(max, t); }
          const p = el.querySelector('pitch');
          if (!p) continue;
          const pitch = STEP[p.querySelector('step').textContent] + Math.round(num(p, 'alter')) + 12 * (num(p, 'octave') + 1) + transpose;
          const staff = parts.length > 1 ? pi + 1 : num(el, 'staff', 1);
          const hand = staff === 1 ? 'R' : 'L';
          const ties = [...el.querySelectorAll('tie')].map(x => x.getAttribute('type'));
          const key = hand + pitch;
          if (ties.includes('stop') && open.has(key)) {
            const n = open.get(key);
            n.end = start + dur; n.tied.push(nid);
            if (!ties.includes('start')) open.delete(key);
            continue;
          }
          const fEl = el.querySelector('technical > fingering');
          const n = { id: nid, el, pitch, q: start, end: start + dur, hand, measure: mi, tied: [], written: fEl ? parseInt(fEl.textContent) || 0 : 0, finger: 0 };
          notes.push(n);
          if (ties.includes('start')) open.set(key, n);
        }
      }
      if (pi === 0) measures.push({ start: t0, end: max, beats, beatType, number: m.getAttribute('number') });
      t0 = pi === 0 ? max : measures[mi]?.end ?? max;
    });
  });
  if (!notes.length) throw new Error('音符が見つかりませんでした');
  if (!tempos.length || tempos[0].q > 0) tempos.unshift({ q: 0, bpm: tempos[0]?.bpm || 90 });
  notes.sort((a, b) => a.q - b.q || a.pitch - b.pitch);
  const text = s => doc.querySelector(s)?.textContent.trim() || '';
  const end = measures[measures.length - 1].end;

  const toSec = q => {
    let s = 0;
    for (let i = 0; i < tempos.length; i++) {
      const a = tempos[i].q, b = tempos[i + 1]?.q ?? Infinity;
      if (q <= a && i) break;
      s += (Math.min(q, b) - a) * 60 / tempos[i].bpm;
    }
    return s;
  };
  const toQ = sec => {
    let s = 0;
    for (let i = 0; ; i++) {
      const next = tempos[i + 1], len = next ? (next.q - tempos[i].q) * 60 / tempos[i].bpm : Infinity;
      if (sec < s + len) return tempos[i].q + (sec - s) * tempos[i].bpm / 60;
      s += len;
    }
  };
  return { doc, notes, measures, tempos, end, toSec, toQ, warnings, title: text('work > work-title') || text('movement-title'), composer: text('creator[type="composer"]') };
}

// 計算した指番号を楽譜に書き込んだ MusicXML を返す
export function scoreToXML(score, showFingers) {
  const { doc } = score;
  for (const n of score.notes) {
    n.el.querySelectorAll('technical > fingering').forEach(e => e.remove());
    if (!showFingers || !n.finger) continue;
    let no = [...n.el.children].find(e => e.tagName === 'notations');
    if (!no) {
      no = doc.createElement('notations');
      const before = [...n.el.children].find(e => e.tagName === 'lyric' || e.tagName === 'play');
      n.el.insertBefore(no, before || null);
    }
    let te = no.querySelector('technical');
    if (!te) { te = doc.createElement('technical'); no.appendChild(te); }
    const f = doc.createElement('fingering');
    f.setAttribute('placement', n.hand === 'R' ? 'above' : 'below');
    f.textContent = n.finger;
    te.appendChild(f);
  }
  return new XMLSerializer().serializeToString(doc);
}

// .mxl (zip) から MusicXML を取り出す
export async function readScoreFile(buf) {
  const b = new Uint8Array(buf);
  if (!(b[0] === 0x50 && b[1] === 0x4b)) {
    const enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
    return new TextDecoder(enc).decode(b);
  }
  const v = new DataView(buf);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('mxl ファイルが壊れています');
  let p = v.getUint32(e + 16, true);
  const files = {};
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const nl = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    files[name] = { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), off: v.getUint32(p + 42, true) };
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  const read = async f => {
    const s = f.off + 30 + v.getUint16(f.off + 26, true) + v.getUint16(f.off + 28, true);
    const d = b.subarray(s, s + f.size);
    if (f.method === 0) return new TextDecoder().decode(d);
    return new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
  let main = null;
  if (files['META-INF/container.xml']) main = (await read(files['META-INF/container.xml'])).match(/full-path="([^"]+)"/)?.[1];
  main = files[main] ? main : Object.keys(files).find(n => /\.(musicxml|xml)$/i.test(n) && !n.startsWith('META-INF'));
  if (!main) throw new Error('mxl の中に楽譜がありません');
  return read(files[main]);
}
