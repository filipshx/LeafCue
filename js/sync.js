// Synchronizacja przez prywatne repozytorium na GitHubie.
// leafcue.json trzyma rośliny, a folder zdjecia/ ich zdjęcia. Wygrywa nowsza wersja rośliny.
import { cleanPlant } from './backup.js';

const FILE = 'leafcue.json';
const PHOTO = /^zdjecia\/[0-9a-f]{64}\.(jpeg|png|webp)$/;

export class SyncError extends Error {
  constructor(message, kind = 'setup') { super(message); this.kind = kind; }
}
class Conflict extends Error {}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
const fromBase64 = (text) => Uint8Array.from(atob(text.replace(/\s/g, '')), (c) => c.charCodeAt(0));

function client({ repo, token }) {
  return async (path, { accept = 'application/vnd.github+json', ...options } = {}) => {
    let res;
    try {
      res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
        cache: 'no-store',
        ...options,
        headers: { Accept: accept, Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
      });
    } catch {
      throw new SyncError('Brak połączenia z internetem.', 'offline');
    }
    if (res.status === 401) throw new SyncError('Token wygasł albo jest nieprawidłowy. Połącz urządzenie ponownie.');
    if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) {
      throw new SyncError('GitHub chwilowo ogranicza liczbę połączeń.', 'offline');
    }
    if (res.status === 403) throw new SyncError('Token nie ma prawa zapisu. Ustaw mu uprawnienie Contents: Read and write.');
    if (res.status >= 500) throw new SyncError('GitHub chwilowo nie działa.', 'offline');
    return res;
  };
}
const put = (api, path, content, message, sha) =>
  api(`/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message, content, sha }) });

const notFound = () => new SyncError('Nie widzę tego repozytorium. Sprawdź nazwę i to, czy token ma do niego dostęp.');

export async function checkRepo(config) {
  const res = await client(config)('');
  if (!res.ok) throw notFound();
  if (!(await res.json()).private) throw new SyncError('To repozytorium jest publiczne. Użyj prywatnego, żeby nikt nie widział Twoich zdjęć.');
}

async function readRemote(api) {
  const res = await api(`/contents/${FILE}`);
  if (res.status === 404) return { records: [], sha: undefined };
  if (!res.ok) throw new SyncError(`GitHub odpowiedział błędem ${res.status}.`);
  const file = await res.json();
  let { content } = file;
  if (!content && file.size) content = (await (await api(`/git/blobs/${file.sha}`)).json()).content; // pliki ponad 1 MB
  try {
    const data = JSON.parse(new TextDecoder().decode(fromBase64(content)));
    if (data.app !== 'leafcue' || data.version !== 2) throw new Error('nieznany format');
    const records = data.records.map((r) => {
      if (typeof r.id !== 'string' || !Number.isFinite(r.updatedAt)) throw new Error('zły wpis');
      if (r.deleted) return { id: r.id, deleted: true, updatedAt: r.updatedAt };
      return { ...cleanPlant(r), photo: PHOTO.test(r.photo) ? r.photo : null };
    });
    return { records, sha: file.sha };
  } catch (err) {
    console.error(err);
    throw new SyncError('Plik z danymi na GitHubie jest uszkodzony. Niczego nie nadpisałem.');
  }
}

async function photoPath(photo) {
  if (!photo) return null;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(photo)));
  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
  return `zdjecia/${hex}.${photo.match(/^data:image\/(\w+)/)[1]}`;
}
async function downloadPhoto(api, path) {
  const res = await api(`/contents/${path}`, { accept: 'application/vnd.github.raw+json' });
  if (!res.ok) throw new SyncError('Nie udało się pobrać zdjęcia z GitHuba.', 'offline');
  return `data:image/${path.split('.').pop()};base64,${toBase64(new Uint8Array(await res.arrayBuffer()))}`;
}

async function attempt(api, loadLocal, saveNewer) {
  const { records, sha } = await readRemote(api);
  const remote = new Map(records.map((r) => [r.id, r]));
  const local = new Map((await loadLocal()).map((r) => [r.id, r]));
  const known = new Set(records.map((r) => r.photo).filter(Boolean));

  // Nowsze na GitHubie: pobierz.
  const incoming = [];
  for (const r of records) {
    const mine = local.get(r.id);
    if (mine && (mine.updatedAt ?? 0) >= r.updatedAt) continue;
    let photo = null;
    if (r.photo) photo = (await photoPath(mine?.photo)) === r.photo ? mine.photo : await downloadPhoto(api, r.photo);
    incoming.push(r.deleted ? r : { ...r, photo });
  }
  if (incoming.length) await saveNewer(incoming);

  // Nowsze tutaj: wyślij najpierw zdjęcia, potem listę, żeby lista nie wskazywała brakującego pliku.
  const outgoing = [...local.values()].filter((r) => !remote.has(r.id) || (r.updatedAt ?? 0) > remote.get(r.id).updatedAt);
  if (outgoing.length) {
    for (const r of outgoing) {
      if (r.deleted) { remote.set(r.id, r); continue; }
      const path = await photoPath(r.photo);
      if (path && !known.has(path)) {
        const res = await put(api, path, r.photo.split(',')[1], 'Zdjęcie');
        if (res.status === 404) throw notFound();
        if (res.status === 409) throw new Conflict();
        if (!res.ok && res.status !== 422) throw new SyncError(`Nie udało się wysłać zdjęcia (błąd ${res.status}).`); // 422: już tam jest
        known.add(path);
      }
      remote.set(r.id, { ...r, updatedAt: r.updatedAt ?? 0, photo: path });
    }
    const text = JSON.stringify({ app: 'leafcue', version: 2, records: [...remote.values()] }, null, 1);
    const res = await put(api, FILE, toBase64(new TextEncoder().encode(text)), 'Aktualizacja roślin', sha);
    if (res.status === 404) throw notFound();
    if (res.status === 409 || res.status === 422) throw new Conflict(); // drugie urządzenie zapisało w tej samej chwili
    if (!res.ok) throw new SyncError(`Nie udało się zapisać na GitHubie (błąd ${res.status}).`);
  }
  return incoming.length > 0;
}

// Zwraca true, gdy z GitHuba przyszły zmiany.
export async function syncOnce(config, loadLocal, saveNewer) {
  const api = client(config);
  let changed = false;
  for (let i = 0; i < 4; i++) {
    try {
      return (await attempt(api, loadLocal, async (list) => { await saveNewer(list); changed = true; })) || changed;
    } catch (err) {
      if (!(err instanceof Conflict)) throw err;
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw new SyncError('Drugie urządzenie właśnie zapisuje zmiany. Spróbuję ponownie za chwilę.', 'offline');
}
