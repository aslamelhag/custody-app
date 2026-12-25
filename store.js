// كل البيانات في جوال المستخدم وحده.
let db;

function open() {
  return (db ??= new Promise((done, fail) => {
    const r = indexedDB.open("custody", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("photos"); };
    r.onsuccess = () => {
      // الآيفون يقطع الاتصال بالتخزين أحيانًا وهو في الخلفية. فيُفتح من جديد عند الحاجة.
      r.result.onclose = () => { db = null; };
      r.result.onversionchange = () => { r.result.close(); db = null; };
      done(r.result);
    };
    r.onerror = () => { db = null; fail(r.error); };
  }));
}

async function run(...args) {
  try { return await attempt(...args); } catch (e) {
    if (e?.name === "Stale" || e?.name === "QuotaExceededError") throw e;
    db = null;
    return attempt(...args);
  }
}

async function attempt(store, mode, work) {
  const tx = (await open()).transaction(store, mode);
  const req = work(tx.objectStore(store));
  return new Promise((done, fail) => {
    tx.oncomplete = () => done(req.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

const EMPTY = { custodies: [], entries: [], removed: [], left: [], drops: [], sheet: null, form: null, telegram: null };

export const load = async () => ({ ...structuredClone(EMPTY), ...(await run("kv", "readonly", (s) => s.get("state"))) });
/** نسخة مفتوحة قديمة من التطبيق لا تكتب فوق ما حفظته نسخة أحدث، وإلا ضاع الربط والعمليات. */
export async function save(state) {
  const seen = state.rev ?? 0;
  const next = { ...structuredClone(state), rev: seen + 1 };
  let stale = false;
  await run("kv", "readwrite", (s) => {
    const now = s.get("state");
    now.onsuccess = () => { if ((now.result?.rev ?? 0) === seen) s.put(next, "state"); else stale = true; };
    return now;
  });
  if (stale) throw Object.assign(new Error("حُدّث التطبيق في صفحة أخرى."), { name: "Stale" });
  state.rev = seen + 1;
}
export const isStale = async (state) => ((await run("kv", "readonly", (s) => s.get("state")))?.rev ?? 0) !== (state.rev ?? 0);
// البايتات لا الـBlob: سفاري يفقد الـBlob المحفوظ أحيانًا.
export const putPhoto = async (id, blob) => { const b = await blob.arrayBuffer(); return run("photos", "readwrite", (s) => s.put(b, id)); };
export const getPhoto = async (id) => { const b = await run("photos", "readonly", (s) => s.get(id)); return b ? new Blob([b], { type: "image/jpeg" }) : null; };
export const dropPhoto = (id) => run("photos", "readwrite", (s) => s.delete(id));
