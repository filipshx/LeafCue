// Rośliny (razem ze zdjęciami) leżą w IndexedDB, czyli w pamięci tej przeglądarki.
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('leafcue', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('plants', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}
async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('plants', mode);
    const req = action(tx.objectStore('plants'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
// Po usuniętej roślinie zostaje znacznik { id, deleted, updatedAt }, żeby synchronizacja
// usunęła ją też na drugim urządzeniu, zamiast ją przywrócić.
export const loadRecords = () => run('readonly', (s) => s.getAll());
export const loadPlants = async () => (await loadRecords()).filter((r) => !r.deleted);
export const saveRecord = (record) => run('readwrite', (s) => s.put(record));
// Jedna transakcja: albo zapisze się wszystko, albo nic się nie zmieni.
export const saveRecords = (records) => run('readwrite', (s) => { for (const r of records) s.put(r); });
// Zapisuje tylko to, co jest nowsze od wersji na tym urządzeniu.
export const saveNewer = (records) => run('readwrite', (s) => {
  for (const r of records) {
    const req = s.get(r.id);
    req.onsuccess = () => { if (!req.result || (req.result.updatedAt ?? 0) < r.updatedAt) s.put(r); };
  }
});
