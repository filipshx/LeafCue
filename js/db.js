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
export const loadPlants = () => run('readonly', (s) => s.getAll());
export const savePlant = (plant) => run('readwrite', (s) => s.put(plant));
export const removePlant = (id) => run('readwrite', (s) => s.delete(id));
// Jedna transakcja: albo wczyta się cała kopia, albo nic się nie zmieni.
export const replaceAll = (plants) => run('readwrite', (s) => {
  s.clear();
  for (const p of plants) s.put(p);
});
