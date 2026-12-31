// 簡易記法 → MusicXML。
// 1小節 = 空白区切りの音符。例: "D5q G4e A4e C4+E4+G4h rq A4e~"
// 長さ: w h q e s (+ . で付点) / r = 休符 / ~ = 次の音へタイ
const LEN = { w: 16, h: 8, q: 4, e: 2, s: 1 };           // 16分音符単位
const TYPE = { w: 'whole', h: 'half', q: 'quarter', e: 'eighth', s: '16th' };
const ORDER = 'FCGDAEB';

function parseMeasure(str) {
  return str.trim().split(/\s+/).map(tok => {
    const m = tok.match(/^(r|(?:[A-G](?:##|#|bb|b|n)?\d\+?)+)([whqes])(\.?)(~?)$/);
    if (!m) throw new Error('音符の書き方が不正: ' + tok);
    const dur = LEN[m[2]] * (m[3] ? 1.5 : 1);
    const pitches = m[1] === 'r' ? [] : m[1].split('+').map(p => {
      const x = p.match(/([A-G])(##|#|bb|b|n)?(\d)/);
      return { step: x[1], alter: { '#': 1, '##': 2, b: -1, bb: -2 }[x[2]] || 0, oct: +x[3] };
    });
    return { pitches, dur, type: m[2], dot: !!m[3], tie: !!m[4] };
  });
}

function addBeams(notes, beatLen, offset) {
  let t = offset, group = [], key = null;
  const flush = () => {
    if (group.length > 1) {
      group.forEach((n, i) => {
        n.beams = [i === 0 ? 'begin' : i === group.length - 1 ? 'end' : 'continue'];
        if (n.type === 's') {
          const p = group[i - 1]?.type === 's', q = group[i + 1]?.type === 's';
          n.beams.push(p && q ? 'continue' : q ? 'begin' : p ? 'end' : i === 0 ? 'forward hook' : 'backward hook');
        }
      });
    }
    group = [];
  };
  for (const n of notes) {
    const k = Math.floor(t / beatLen);
    if (k !== key || !n.pitches.length || !'es'.includes(n.type)) flush();
    key = k;
    if (n.pitches.length && 'es'.includes(n.type)) group.push(n);
    t += n.dur;
  }
  flush();
}

const alterFor = (step, fifths) => {
  const i = ORDER.indexOf(step);
  return fifths > 0 ? (i < fifths ? 1 : 0) : (6 - i < -fifths ? -1 : 0);
};

export function buildMusicXML(song) {
  const [beats, beatType] = song.time;
  const full = beats * 16 / beatType;
  const beatLen = beatType === 8 ? 6 : beats === 4 || beats === 2 ? 8 / (song.beamHalf ? 1 : 2) : 4;
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  let x = `<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0"><work><work-title>${esc(song.title)}</work-title></work>` +
    `<identification><creator type="composer">${esc(song.composer || '')}</creator></identification>` +
    `<part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1">`;
  const openTies = { 1: new Set(), 2: new Set() };
  song.right.forEach((r, mi) => {
    const pickup = mi === 0 && song.pickup;
    x += `<measure number="${song.pickup ? mi : mi + 1}"${pickup ? ' implicit="yes"' : ''}>`;
    if (mi === 0) x += `<attributes><divisions>4</divisions><key><fifths>${song.key}</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${song.bpm}</per-minute></metronome></direction-type><staff>1</staff><sound tempo="${song.bpm}"/></direction>`;
    [r, song.left[mi]].forEach((str, si) => {
      const staff = si + 1, notes = parseMeasure(str);
      const total = notes.reduce((s, n) => s + n.dur, 0);
      if (!pickup && mi < song.right.length - 1 && total !== full) throw new Error(`${song.title} ${mi + 1}小節 ${si ? '左' : '右'}: 長さ ${total}/${full}`);
      addBeams(notes, beatLen, pickup ? full - total : 0);
      const acc = {};
      for (const n of notes) {
        const list = n.pitches.length ? n.pitches : [null];
        list.forEach((p, ci) => {
          x += '<note>';
          if (ci) x += '<chord/>';
          let accid = '', key = '';
          if (p) {
            key = p.step + p.oct;
            x += `<pitch><step>${p.step}</step>${p.alter ? `<alter>${p.alter}</alter>` : ''}<octave>${p.oct}</octave></pitch>`;
            const cur = key in acc ? acc[key] : alterFor(p.step, song.key);
            if (cur !== p.alter && !openTies[staff].has(key)) {
              accid = `<accidental>${{ 0: 'natural', 1: 'sharp', 2: 'double-sharp', '-1': 'flat', '-2': 'flat-flat' }[p.alter]}</accidental>`;
              acc[key] = p.alter;
            }
          } else x += total === full && notes.length === 1 ? '<rest measure="yes"/>' : '<rest/>';
          x += `<duration>${n.dur}</duration>`;
          const stop = p && openTies[staff].has(key);
          if (stop) x += '<tie type="stop"/>';
          if (p && n.tie) x += '<tie type="start"/>';
          x += `<voice>${si ? 5 : 1}</voice><type>${TYPE[n.type]}</type>${n.dot ? '<dot/>' : ''}${accid}<staff>${staff}</staff>`;
          if (!ci && n.beams) n.beams.forEach((b, i) => { x += `<beam number="${i + 1}">${b}</beam>`; });
          if (stop || (p && n.tie)) x += `<notations>${stop ? '<tied type="stop"/>' : ''}${n.tie ? '<tied type="start"/>' : ''}</notations>`;
          x += '</note>';
          if (p) n.tie ? openTies[staff].add(key) : openTies[staff].delete(key);
        });
      }
      if (!si) x += `<backup><duration>${total}</duration></backup>`;
    });
    if (mi === song.right.length - 1) x += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
    x += '</measure>';
  });
  return x + '</part></score-partwise>';
}
