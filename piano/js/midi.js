// MIDI 鍵盤の入力
export async function connectMidi({ onNote, onState }) {
  if (!navigator.requestMIDIAccess) { onState({ ok: false, reason: 'unsupported' }); return; }
  let access;
  try { access = await navigator.requestMIDIAccess(); }
  catch (e) { onState({ ok: false, reason: 'denied', detail: String(e?.message || e) }); return; }
  const inputs = () => { const a = []; access.inputs.forEach(i => { if (i.state !== 'disconnected') a.push(i); }); return a; };
  const handle = e => {
    const [st, p, v] = e.data, cmd = st & 0xf0;
    if (cmd === 0x90 && v > 0) onNote(p, v, true);
    else if (cmd === 0x80 || (cmd === 0x90 && v === 0)) onNote(p, 0, false);
  };
  const refresh = () => {
    const list = inputs();
    list.forEach(i => { i.onmidimessage = handle; });
    onState({ ok: list.length > 0, reason: list.length ? '' : 'nodevice', names: list.map(i => i.name || 'MIDI鍵盤') });
  };
  access.onstatechange = refresh;
  refresh();
  setInterval(refresh, 3000);        // 抜き差しの通知が来ない環境への備え
}
