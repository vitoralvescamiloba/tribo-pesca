// Fila offline de capturas: tudo é salvo no aparelho (IndexedDB, com as fotos)
// antes de ir ao servidor. O envio usa client_id e caminhos fixos: reenviar nunca duplica.
import { compress, pushCatch } from './api.js';

const DB = 'tribo-pesca', STORE = 'pending';
let dbp = null;
function open() {
  return (dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'client_id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(STORE, mode); const s = t.objectStore(STORE);
    const res = fn(s);
    t.oncomplete = () => ok(res?.result ?? res);
    t.onerror = () => no(t.error);
  });
}
export const list = (uid) => tx('readonly', (s) => s.getAll()).then((all) => (all || []).filter((p) => p.user_id === uid));
const put = (item) => tx('readwrite', (s) => s.put(item));
const del = (id) => tx('readwrite', (s) => s.delete(id));

export async function enqueue(uid, input, extras, files, label) {
  const blobs = [];
  for (const f of files) blobs.push(await compress(f));
  await put({ client_id: input.client_id, user_id: uid, input, extras, blobs, label, status: 'pending', attempts: 0, created_at: new Date().toISOString() });
}
export const discard = (id) => del(id);

const offlineErr = (e) => !navigator.onLine || /fetch|network|Failed to fetch|Load failed|timeout/i.test(String(e?.message || e));
let running = null;
/** Envia o que estiver na fila. Retorna quantos foram enviados. */
export function sync(uid, friendly) {
  if (running) return running;
  running = (async () => {
    let sent = 0;
    for (const item of await list(uid)) {
      try {
        await pushCatch(uid, item.input, item.extras, item.blobs);
        await del(item.client_id); sent++;
      } catch (e) {
        const off = offlineErr(e);
        await put({ ...item, status: off ? 'pending' : 'error', error: off ? null : friendly(e), attempts: item.attempts + 1 });
        if (off) break;
      }
    }
    return sent;
  })().finally(() => { running = null; });
  return running;
}
