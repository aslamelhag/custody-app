// كل البيانات في جوال المستخدم وحده.
let db;

function open() {
  return (db ??= new Promise((done, fail) => {
    const r = indexedDB.open("custody", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("photos"); };
    r.onsuccess = () => done(r.result);
    r.onerror = () => { db = null; fail(r.error); };
  }));
}

async function run(store, mode, work) {
  const tx = (await open()).transaction(store, mode);
  const req = work(tx.objectStore(store));
  return new Promise((done, fail) => {
    tx.oncomplete = () => done(req.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

const EMPTY = { custodies: [], entries: [], removed: [], left: [], drops: [], sheet: null, form: null, telegram: null };

export const load = async () => ({ ...structuredClone(EMPTY), ...(await run("kv", "readonly", (s) => s.get("state"))) });
export const save = (state) => run("kv", "readwrite", (s) => s.put(structuredClone(state), "state"));
// البايتات لا الـBlob: سفاري يفقد الـBlob المحفوظ أحيانًا.
export const putPhoto = async (id, blob) => { const b = await blob.arrayBuffer(); return run("photos", "readwrite", (s) => s.put(b, id)); };
export const getPhoto = async (id) => { const b = await run("photos", "readonly", (s) => s.get(id)); return b ? new Blob([b], { type: "image/jpeg" }) : null; };
export const dropPhoto = (id) => run("photos", "readwrite", (s) => s.delete(id));
