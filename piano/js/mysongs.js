// 自分で追加した楽譜を、この端末のブラウザの中 (IndexedDB) に保存する。外部には送らない。
const open = () => new Promise((ok, ng) => {
  const r = indexedDB.open('piano-songs', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('songs');
  r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
});
async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((ok, ng) => {
      const t = db.transaction('songs', mode), q = fn(t.objectStore('songs'));
      t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => ng(t.error || new Error('保存できませんでした'));
    });
  } finally { db.close(); }
}
export const listSongs = () => tx('readonly', s => s.getAllKeys());
export const getSong = name => tx('readonly', s => s.get(name));
export const putSong = (name, xml) => tx('readwrite', s => s.add(xml, name));
export const removeSong = name => tx('readwrite', s => s.delete(name));
