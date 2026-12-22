import { SEASONS, TYPES, today, addDays, diffDays, seasonOf, nextDue, tasksUntil } from './schedule.js';
import { loadPlants, loadRecords, saveRecord, saveRecords, saveNewer } from './db.js';
import { buildICS } from './calendar.js';
import { makeBackup, readBackup } from './backup.js';
import { checkRepo, syncOnce } from './sync.js';

const $ = (id) => document.getElementById(id);
const SEASON = { spring: 'Wiosna', summer: 'Lato', autumn: 'Jesień', winter: 'Zima' };
const SEASON_IN = { spring: 'wiosną', summer: 'latem', autumn: 'jesienią', winter: 'zimą' };
const TYPE = {
  water: { title: 'Podlewanie', last: 'Ostatnio podlana', todo: 'Podlej', done: 'Podlana' },
  fert: { title: 'Nawożenie', last: 'Ostatnio nawożona', todo: 'Nawieź', done: 'Nawieziona' },
};
let plants = [];

/* ---------- pomocnicze ---------- */

// Tworzy element. Teksty trafiają do textContent, więc nazwy roślin nigdy nie są traktowane jak HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k.includes('-')) node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}
function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10;
  const h = n % 100;
  return d >= 2 && d <= 4 && !(h >= 12 && h <= 14) ? few : many;
}
const days = (n) => `${n} ${plural(n, 'dzień', 'dni', 'dni')}`;
const formatDate = (iso, opts = { day: 'numeric', month: 'long' }) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('pl-PL', opts);
function relative(iso) {
  const n = diffDays(today(), iso);
  if (n < 0) return `${days(-n)} po terminie`;
  if (n === 0) return 'dziś';
  if (n === 1) return 'jutro';
  if (n < 7) return `za ${days(n)}`;
  return formatDate(iso);
}
// localStorage bywa zablokowany w przeglądarce; wtedy działają ustawienia domyślne.
function setting(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(`leafcue-${key}`);
    localStorage.setItem(`leafcue-${key}`, value);
  } catch { /* brak dostępu */ }
  return null;
}
function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
let toastTimer;
function toast(message, undo) {
  $('toast').replaceChildren(message);
  if (undo) {
    $('toast').append(el('button', { type: 'button', onclick: () => { $('toast').hidden = true; undo(); } }, 'Cofnij'));
  }
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}
function ask(text, yes) {
  const box = $('confirm');
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  box.returnValue = 'no';
  box.showModal();
  return new Promise((resolve) => {
    box.addEventListener('close', () => resolve(box.returnValue === 'yes'), { once: true });
  });
}

/* ---------- zapis ---------- */

// Znacznik czasu mówi synchronizacji, która wersja jest nowsza.
const stamp = (previous) => Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1);

async function store(data) {
  const plant = { ...data, updatedAt: stamp(plants.find((p) => p.id === data.id) ?? data) };
  try {
    await saveRecord(plant);
  } catch (err) {
    console.error(err);
    toast('Nie udało się zapisać. Sprawdź, czy na urządzeniu jest wolne miejsce.');
    return false;
  }
  const i = plants.findIndex((p) => p.id === plant.id);
  if (i < 0) plants.push(plant);
  else plants[i] = plant;
  render();
  syncSoon();
  return true;
}
async function complete(plant, type) {
  const date = today();
  const next = {
    ...plant,
    last: { ...plant.last, [type]: date },
    snooze: { ...plant.snooze, [type]: undefined },
    history: [{ type, date }, ...plant.history].slice(0, 200),
  };
  if (await store(next)) toast(`${TYPE[type].done}: ${plant.name}`, () => store(plant));
}
async function postpone(plant, type) {
  const next = { ...plant, snooze: { ...plant.snooze, [type]: addDays(today(), 1) } };
  if (await store(next)) toast(`Przypomnę jutro: ${plant.name}`, () => store(plant));
}

/* ---------- widoki ---------- */

const photo = (plant, cls) => (plant.photo
  ? el('img', { class: cls, src: plant.photo, alt: '' })
  : el('span', { class: `${cls} no-photo`, 'aria-hidden': 'true' }, [...plant.name][0].toUpperCase()));

function taskRow({ plant, type, due }) {
  const late = due < today();
  const every = plant.care[type][seasonOf(today())];
  const detail = [plant.place, every && `co ${days(every)}`, late && relative(due)].filter(Boolean).join(' · ');
  return el('li', { class: `task ${type}` },
    photo(plant, 'thumb'),
    el('div', { class: 'task-text' },
      el('button', { type: 'button', class: 'link', onclick: () => openEditor(plant) }, plant.name),
      el('span', { class: 'verb' }, TYPE[type].todo),
      el('span', { class: late ? 'detail late' : 'detail' }, detail)),
    el('div', { class: 'task-actions' },
      el('button', { type: 'button', class: 'btn quiet', 'aria-label': `Odłóż do jutra: ${plant.name}`, onclick: () => postpone(plant, type) }, 'Jutro'),
      el('button', { type: 'button', class: `btn ${type}`, 'aria-label': `Gotowe, ${TYPE[type].todo.toLowerCase()}: ${plant.name}`, onclick: () => complete(plant, type) }, 'Gotowe')));
}

const emptyState = () => el('section', { class: 'empty' },
  el('h1', {}, 'Dodaj pierwszą roślinę'),
  el('p', {}, 'Zrób zdjęcie, wpisz, co ile dni podlewać i nawozić o każdej porze roku, a LeafCue policzy terminy.'),
  el('button', { type: 'button', class: 'btn primary', onclick: () => openEditor() }, 'Dodaj roślinę'));

function todayView() {
  if (!plants.length) return [emptyState()];
  const now = today();
  const all = tasksUntil(plants, now, addDays(now, 14));
  const due = all.filter((t) => t.due <= now);
  const later = all.filter((t) => t.due > now);
  const count = new Set(due.map((t) => t.plant.id)).size;
  const heading = count
    ? `${count} ${plural(count, 'roślina czeka', 'rośliny czekają', 'roślin czeka')} na Ciebie`
    : 'Na dziś wszystko zrobione';
  return [
    el('p', { class: 'date' }, `${formatDate(now, { weekday: 'long', day: 'numeric', month: 'long' })}, ${SEASON[seasonOf(now)].toLowerCase()}`),
    el('h1', {}, heading),
    due.length > 0 && el('ul', { class: 'tasks' }, ...due.map(taskRow)),
    el('h2', {}, 'Najbliższe 14 dni'),
    later.length
      ? el('ul', { class: 'upcoming' }, ...later.map((t) => el('li', { class: t.type },
        el('span', { class: 'when' }, relative(t.due)),
        el('span', { class: 'what' }, `${TYPE[t.type].todo}: ${t.plant.name}`))))
      : el('p', { class: 'muted' }, 'Żadnych innych terminów.'),
  ];
}

// Pasek czterech pór roku: odstępy w dniach, bieżąca pora wyróżniona.
function seasonStrip(plant, type) {
  const now = seasonOf(today());
  return el('dl', { class: `strip ${type}` }, ...SEASONS.map((s) => {
    const n = plant.care[type][s];
    return el('div', { class: s === now ? 'now' : '' }, el('dt', {}, SEASON[s]), el('dd', {}, n ? `${n} dni`.replace(/^1 dni$/, '1 dzień') : 'przerwa'));
  }));
}

function plantCard(plant) {
  const care = TYPES.filter((t) => SEASONS.some((s) => plant.care[t][s])).map((type) => {
    const due = nextDue(plant, type, today());
    return el('div', { class: 'care-line' },
      el('div', { class: 'care-head' },
        el('span', {}, el('b', {}, TYPE[type].title), el('span', { class: due <= today() ? 'due hot' : 'due' }, relative(due))),
        el('button', { type: 'button', class: `btn small ${type}`, 'aria-label': `${TYPE[type].done} dziś: ${plant.name}`, onclick: () => complete(plant, type) }, `${TYPE[type].done} dziś`)),
      seasonStrip(plant, type));
  });
  return el('li', { class: 'card' },
    photo(plant, 'cover'),
    el('div', { class: 'card-body' },
      el('div', { class: 'card-title' },
        el('div', {}, el('h2', {}, plant.name), plant.place && el('p', { class: 'muted' }, plant.place)),
        el('button', { type: 'button', class: 'btn quiet small', 'aria-label': `Edytuj: ${plant.name}`, onclick: () => openEditor(plant) }, 'Edytuj')),
      ...care));
}
function plantsView() {
  if (!plants.length) return [emptyState()];
  const sorted = [...plants].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  return [el('h1', {}, 'Rośliny'), el('ul', { class: 'cards' }, ...sorted.map(plantCard))];
}

function settingsView() {
  const time = el('input', { type: 'time', value: setting('time') || '09:00', onchange: (e) => e.target.value && setting('time', e.target.value) });
  const range = el('select', {},
    el('option', { value: '30' }, '30 dni'), el('option', { value: '90', selected: true }, '3 miesiące'), el('option', { value: '180' }, '6 miesięcy'));
  const file = el('input', { type: 'file', accept: '.json,application/json', class: 'sr', onchange: importBackup });
  const on = notificationsOn();
  return [
    el('h1', {}, 'Ustawienia'),
    syncPanel(),
    el('section', { class: 'panel' },
      el('h2', {}, 'Przypomnienia w kalendarzu'),
      el('p', {}, 'Pobierz plik i zaimportuj go do kalendarza w telefonie lub na komputerze. Kalendarz przypomni nawet wtedy, gdy LeafCue jest zamknięte.'),
      el('div', { class: 'row' }, el('label', {}, 'Godzina', time), el('label', {}, 'Na jak długo', range),
        el('button', {
          type: 'button',
          class: 'btn primary',
          onclick: () => {
            const { text, count } = buildICS(plants, today(), Number(range.value), time.value || '09:00');
            if (!count) return toast('W tym okresie nie ma żadnych terminów.');
            download(text, 'leafcue.ics', 'text/calendar');
            toast(`Pobrano ${count} ${plural(count, 'przypomnienie', 'przypomnienia', 'przypomnień')}.`);
          },
        }, 'Pobierz przypomnienia')),
      el('p', { class: 'muted' }, 'Plik zakłada pielęgnację w terminie i sam się nie aktualizuje. Najwygodniej trzymać te wpisy w osobnym kalendarzu „LeafCue”: po zmianach usuń go i zaimportuj nowy plik.')),
    el('section', { class: 'panel' },
      el('h2', {}, 'Powiadomienia'),
      el('p', {}, 'Raz dziennie, od ustawionej wyżej godziny, ale tylko wtedy, gdy LeafCue jest otwarte. O zamkniętej aplikacji pamięta kalendarz.'),
      el('button', { type: 'button', class: 'btn', onclick: toggleNotifications }, on ? 'Wyłącz powiadomienia' : 'Włącz powiadomienia')),
    el('section', { class: 'panel' },
      el('h2', {}, 'Kopia zapasowa'),
      el('p', {}, 'Zapisuje wszystkie rośliny i zdjęcia do jednego pliku na tym urządzeniu.'),
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'btn', disabled: !plants.length,
          onclick: () => { download(makeBackup(plants), `leafcue-kopia-${today()}.json`, 'application/json'); toast('Pobrano kopię zapasową.'); },
        }, 'Pobierz kopię'),
        el('label', { class: 'btn' }, 'Wczytaj kopię', file))),
  ];
}
async function importBackup(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let next;
  try {
    next = readBackup(await file.text());
  } catch (err) {
    console.error(err);
    return toast('Tego pliku nie da się wczytać. Wybierz kopię pobraną z LeafCue.');
  }
  if (plants.length && !(await ask(`Wczytanie kopii zastąpi wszystkie obecne rośliny (${plants.length}). W kopii jest ich ${next.length}.`, 'Zastąp'))) return;
  try {
    const time = Math.max(Date.now(), ...plants.map((p) => stamp(p)));
    const kept = new Set(next.map((p) => p.id));
    next = next.map((p) => ({ ...p, updatedAt: time }));
    const gone = plants.filter((p) => !kept.has(p.id)).map((p) => ({ id: p.id, deleted: true, updatedAt: time }));
    await saveRecords([...next, ...gone]);
    plants = next;
    render();
    syncSoon();
    toast('Wczytano kopię.');
  } catch (err) {
    console.error(err);
    toast('Nie udało się zapisać kopii. Obecne rośliny zostały bez zmian.');
  }
}

const views = { dzis: todayView, rosliny: plantsView, ustawienia: settingsView };
let shownDay;
function render() {
  const key = location.hash.slice(1) in views ? location.hash.slice(1) : 'dzis';
  shownDay = today();
  $('view').className = key;
  $('view').replaceChildren(...views[key]().filter(Boolean));
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === `#${key}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const count = tasksUntil(plants, today(), today()).length;
  if (count) navigator.setAppBadge?.(count).catch(() => {});
  else navigator.clearAppBadge?.().catch(() => {});
}

/* ---------- edycja rośliny ---------- */

let editing = null;
let currentPhoto = null;
let photoJob = 0;

const intervalId = (type, season) => `${type}-${season}`;
$('care').append(...TYPES.map((type) => el('fieldset', { class: type },
  el('legend', {}, TYPE[type].title),
  el('p', { class: 'muted' }, 'Co ile dni? Puste pole oznacza przerwę w tej porze roku.'),
  el('div', { class: 'intervals' }, ...SEASONS.map((s) => el('label', {}, SEASON[s],
    el('input', { id: intervalId(type, s), type: 'number', min: '1', max: '365', step: '1', inputMode: 'numeric', placeholder: 'przerwa' })))),
  el('div', { class: 'row' },
    el('button', {
      type: 'button',
      class: 'btn quiet small',
      onclick: () => {
        const source = SEASONS.map((s) => $(intervalId(type, s)).value).find(Boolean);
        if (source) for (const s of SEASONS) $(intervalId(type, s)).value = source;
      },
    }, 'Tak samo przez cały rok'),
    el('label', { class: 'inline' }, TYPE[type].last, el('input', { id: `${type}-last`, type: 'date' }))))));

function showPhoto(src) {
  currentPhoto = src;
  $('photo-preview').hidden = !src;
  if (src) $('photo-preview').src = src;
  else $('photo-preview').removeAttribute('src');
  $('photo-hint').textContent = src ? 'Zmień zdjęcie' : 'Dodaj zdjęcie';
  $('photo-remove').hidden = !src;
}
function openEditor(plant = null) {
  editing = plant;
  photoJob++;
  $('form').reset();
  $('error').textContent = '';
  $('editor-title').textContent = plant ? plant.name : 'Nowa roślina';
  $('delete').hidden = !plant;
  $('name').value = plant?.name ?? '';
  $('place').value = plant?.place ?? '';
  $('notes').value = plant?.notes ?? '';
  showPhoto(plant?.photo ?? null);
  for (const type of TYPES) {
    for (const s of SEASONS) $(intervalId(type, s)).value = plant?.care[type][s] ?? '';
    $(`${type}-last`).max = today();
    $(`${type}-last`).value = plant?.last[type] ?? today();
  }
  $('history').replaceChildren(...(plant?.history.length ? [el('details', {},
    el('summary', {}, 'Historia'),
    el('ul', {}, ...plant.history.slice(0, 30).map((h) => el('li', {},
      `${formatDate(h.date, { day: 'numeric', month: 'long', year: 'numeric' })}: ${TYPE[h.type].done.toLowerCase()}`))))] : []));
  $('editor').showModal();
  $('editor').scrollTop = 0;
}
// Zdjęcia z telefonu mają po kilka MB, więc przed zapisem je zmniejszamy.
async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1000 / Math.max(img.width, img.height));
  const canvas = el('canvas', { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}
$('photo').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const job = ++photoJob;
  $('error').textContent = '';
  $('photo-hint').textContent = 'Wczytuję…';
  try {
    const src = await shrink(file);
    if (job === photoJob) showPhoto(src);
  } catch (err) {
    console.error(err);
    if (job !== photoJob) return;
    showPhoto(currentPhoto);
    $('error').textContent = 'Nie udało się odczytać zdjęcia. Spróbuj z plikiem JPG lub PNG.';
  }
});
$('photo-remove').addEventListener('click', () => { photoJob++; showPhoto(null); });
$('close').addEventListener('click', () => $('editor').close());
$('add').addEventListener('click', () => openEditor());

function fail(message, id) {
  $('error').textContent = message;
  $(id).focus();
}
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (!name) return fail('Wpisz nazwę rośliny.', 'name');
  const care = { water: {}, fert: {} };
  const last = {};
  for (const type of TYPES) {
    for (const s of SEASONS) {
      const input = $(intervalId(type, s));
      if (!input.validity.valid) return fail(`${TYPE[type].title} ${SEASON_IN[s]}: wpisz liczbę dni od 1 do 365.`, input.id);
      care[type][s] = input.value ? Number(input.value) : null;
    }
    last[type] = $(`${type}-last`).value || today();
    if (last[type] > today()) return fail('Data ostatniej pielęgnacji nie może być w przyszłości.', `${type}-last`);
  }
  if (!TYPES.some((t) => SEASONS.some((s) => care[t][s]))) {
    return fail('Wpisz przynajmniej jeden odstęp podlewania lub nawożenia.', intervalId('water', seasonOf(today())));
  }
  // Zmiana odstępów lub daty unieważnia wcześniejsze odłożenie.
  const snooze = { ...editing?.snooze };
  for (const t of TYPES) {
    if (editing && (last[t] !== editing.last[t] || SEASONS.some((s) => care[t][s] !== editing.care[t][s]))) delete snooze[t];
  }
  const id = editing?.id ?? Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  const saved = await store({
    id, name, care, last, snooze, photo: currentPhoto,
    place: $('place').value.trim(), notes: $('notes').value.trim(), history: editing?.history ?? [],
  });
  if (!saved) { $('error').textContent = 'Nie udało się zapisać. Sprawdź, czy na urządzeniu jest wolne miejsce.'; return; }
  $('editor').close();
  toast(`Zapisano: ${name}`);
  navigator.storage?.persist?.().catch(() => {}); // prośba, by przeglądarka nie czyściła danych
});
$('delete').addEventListener('click', async () => {
  const plant = plants.find((p) => p.id === editing.id) ?? editing;
  const gone = { id: plant.id, deleted: true, updatedAt: stamp(plant) };
  if (!(await ask(`Usunąć roślinę „${plant.name}” razem ze zdjęciem i historią?`, 'Usuń'))) return;
  try {
    await saveRecord(gone);
  } catch (err) {
    console.error(err);
    $('error').textContent = 'Nie udało się usunąć rośliny.';
    return;
  }
  plants = plants.filter((p) => p.id !== plant.id);
  $('editor').close();
  render();
  syncSoon();
  toast(`Usunięto: ${plant.name}`, () => store({ ...plant, updatedAt: gone.updatedAt }));
});

/* ---------- synchronizacja ---------- */

let syncTimer;
let syncing = null;
let syncAgain = false;
let syncStatus = '';

const syncConfig = () => {
  const token = setting('token');
  const repo = setting('repo');
  return token && repo ? { token, repo } : null;
};
function showSync(text, problem = false) {
  syncStatus = text;
  if ($('sync-status')) $('sync-status').textContent = text;
  $('sync-problem').hidden = !problem;
  $('sync-problem').textContent = problem ? `Synchronizacja nie działa. ${text}` : '';
}
function syncSoon() {
  if (!syncConfig()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, 1500);
}
// Jedna synchronizacja naraz; zmiana zrobiona w trakcie uruchamia kolejną.
function sync() {
  clearTimeout(syncTimer);
  syncTimer = null;
  const config = syncConfig();
  if (!config) return Promise.resolve();
  if (syncing) { syncAgain = true; return syncing; }
  showSync('Synchronizuję…');
  syncing = (async () => {
    try {
      if (await syncOnce(config, loadRecords, saveNewer)) {
        plants = await loadPlants();
        if (location.hash !== '#ustawienia') render();
      }
      showSync(`Zsynchronizowano o ${new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}.`);
    } catch (err) {
      console.error(err);
      if (err.kind === 'offline') showSync(`${err.message} Zmiany są zapisane tutaj i wyślą się później.`);
      else showSync(err.kind ? err.message : 'Nieoczekiwany błąd. Zmiany są zapisane na tym urządzeniu.', true);
    } finally {
      syncing = null;
      if (syncAgain) { syncAgain = false; syncSoon(); }
    }
  })();
  return syncing;
}

function syncPanel() {
  const config = syncConfig();
  const status = el('p', { id: 'sync-status', class: 'muted', role: 'status' }, syncStatus);
  if (config) {
    return el('section', { class: 'panel' },
      el('h2', {}, 'Telefon i komputer'),
      el('p', {}, `To urządzenie synchronizuje się przez prywatne repozytorium ${config.repo}.`),
      status,
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn', onclick: () => sync() }, 'Synchronizuj teraz'),
        el('button', {
          type: 'button',
          class: 'btn quiet',
          onclick: async () => {
            if (!(await ask('Odłączyć to urządzenie? Rośliny na nim zostaną, ale przestaną się synchronizować.', 'Odłącz'))) return;
            setting('token', '');
            showSync('');
            render();
          },
        }, 'Odłącz')));
  }
  const host = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const repo = el('input', { value: setting('repo') || (host && `${host}/leafcue-dane`), placeholder: 'nazwa/leafcue-dane', autocomplete: 'off', autocapitalize: 'none', spellcheck: false });
  const token = el('input', { type: 'password', autocomplete: 'off', placeholder: 'github_pat_…' });
  const button = el('button', { class: 'btn primary' }, 'Połącz');
  return el('section', { class: 'panel' },
    el('h2', {}, 'Telefon i komputer'),
    el('p', {}, 'Połącz oba urządzenia z tym samym prywatnym repozytorium na GitHubie, a rośliny i zdjęcia będą na nich takie same.'),
    el('form', {
      class: 'connect',
      onsubmit: async (e) => {
        e.preventDefault();
        const next = { repo: repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/*$/, ''), token: token.value.trim() };
        if (!/^[\w.-]+\/[\w.-]+$/.test(next.repo)) return showSync('Wpisz repozytorium w postaci nazwa/leafcue-dane.');
        if (!/^[\x21-\x7e]+$/.test(next.token)) return showSync('Wklej token skopiowany z GitHuba.');
        button.disabled = true;
        showSync('Łączę…');
        try {
          await checkRepo(next);
          setting('repo', next.repo);
          setting('token', next.token);
          if (!syncConfig()) return showSync('Przeglądarka nie pozwala zapamiętać tokenu. Wyłącz tryb prywatny.');
          render();
          await sync();
        } catch (err) {
          console.error(err);
          showSync(err.kind ? err.message : 'Nie udało się połączyć.');
        } finally {
          button.disabled = false;
        }
      },
    }, el('label', {}, 'Prywatne repozytorium', repo), el('label', {}, 'Token', token), button),
    status);
}

/* ---------- powiadomienia ---------- */

const notificationsOn = () => 'Notification' in window && Notification.permission === 'granted' && setting('notify') === '1';
async function toggleNotifications() {
  if (notificationsOn()) {
    setting('notify', '0');
  } else {
    if (!('Notification' in window)) return toast('Ta przeglądarka nie obsługuje powiadomień. Użyj przypomnień w kalendarzu.');
    if ((await Notification.requestPermission()) !== 'granted') {
      return toast('Powiadomienia są zablokowane. Możesz je odblokować w ustawieniach przeglądarki.');
    }
    setting('notify', '1');
    toast('Powiadomienia włączone.');
  }
  render();
  remind();
}
async function remind() {
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (!notificationsOn() || setting('notified') === today() || clock < (setting('time') || '09:00')) return;
  const tasks = tasksUntil(plants, today(), today());
  if (!tasks.length) return;
  setting('notified', today());
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification('Rośliny czekają', {
      body: tasks.map((t) => `${TYPE[t.type].todo}: ${t.plant.name}`).join('\n'), icon: 'icons/icon-192.png', tag: 'leafcue',
    });
  } catch (err) {
    console.error(err);
  }
}
function tick() {
  if (!document.hidden) sync();
  if (shownDay !== today()) render();
  remind();
}

/* ---------- start ---------- */

window.addEventListener('hashchange', () => { render(); $('view').focus({ preventScroll: true }); window.scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
  else if (syncTimer) sync();
});
window.addEventListener('online', () => sync());
try {
  plants = await loadPlants();
  render();
  tick();
  setInterval(tick, 60000);
} catch (err) {
  console.error(err);
  $('add').disabled = true;
  $('view').replaceChildren(el('h1', {}, 'Nie mogę otworzyć zapisanych roślin'),
    el('p', {}, 'Przeglądarka blokuje pamięć strony. Wyłącz tryb prywatny lub zezwól na dane witryn, a potem odśwież stronę.'));
}
navigator.serviceWorker?.register('sw.js').catch(console.error);
