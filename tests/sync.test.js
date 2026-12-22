import test from 'node:test';
import assert from 'node:assert/strict';
import { syncOnce, checkRepo } from '../js/sync.js';

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQ';
const every = { spring: 7, summer: 7, autumn: 7, winter: null };
const plant = (id, updatedAt, extra = {}) => ({
  id, name: `Żółty ${id}`, place: '', notes: '', photo: null, care: { water: every, fert: every },
  last: { water: '2026-12-01', fert: '2026-12-01' }, snooze: {}, history: [], updatedAt, ...extra,
});
function github({ isPrivate = true } = {}) {
  const files = new Map();
  const log = [];
  let n = 0;
  const state = { files, log, beforePut: null };
  globalThis.fetch = async (url, { method = 'GET', body, headers }) => {
    const path = url.replace('https://api.github.com/repos/ja/dane', '').replace('/contents/', '');
    log.push(`${method} ${path}`);
    if (headers.Authorization !== 'Bearer t') return new Response('{}', { status: 401 });
    if (path === '') return Response.json({ private: isPrivate });
    if (method === 'PUT') {
      const hook = state.beforePut;
      if (hook && path === 'leafcue.json') { state.beforePut = null; hook(); }
      const { content, sha } = JSON.parse(body);
      const old = files.get(path);
      if (old && !sha) return new Response('{}', { status: 422 });
      if (old && sha !== old.sha) return new Response('{}', { status: 409 });
      files.set(path, { content, sha: `s${++n}` });
      return Response.json({});
    }
    const f = files.get(path);
    if (!f) return new Response('{}', { status: 404 });
    if (headers.Accept.includes('raw')) return new Response(Buffer.from(f.content, 'base64'));
    return Response.json({ ...f, size: 1 });
  };
  return state;
}
function device(...records) {
  const db = new Map(records.map((r) => [r.id, r]));
  const save = async (list) => { for (const r of list) if (!db.has(r.id) || db.get(r.id).updatedAt < r.updatedAt) db.set(r.id, r); };
  return { db, sync: (token = 't') => syncOnce({ repo: 'ja/dane', token }, async () => [...db.values()], save) };
}

test('drugie urządzenie dostaje roślinę ze zdjęciem i polskimi znakami', async () => {
  github();
  const pc = device(plant('a', 1, { photo: PHOTO }));
  const phone = device(plant('b', 1));
  await pc.sync();
  assert.equal(await phone.sync(), true);
  await pc.sync();
  assert.deepEqual(phone.db.get('a'), pc.db.get('a'));
  assert.equal(phone.db.get('a').photo, PHOTO);
  assert.ok(pc.db.has('b'));
});
test('bez zmian niczego nie wysyła', async () => {
  const gh = github();
  const pc = device(plant('a', 1, { photo: PHOTO }));
  await pc.sync();
  gh.log.length = 0;
  assert.equal(await pc.sync(), false);
  assert.deepEqual(gh.log, ['GET leafcue.json']);
});
test('nowsza zmiana wygrywa, a zdjęcie nie jest wysyłane drugi raz', async () => {
  const gh = github();
  const pc = device(plant('a', 1, { photo: PHOTO }));
  const phone = device();
  await pc.sync(); await phone.sync();
  phone.db.set('a', { ...phone.db.get('a'), name: 'Nowa', updatedAt: 5 });
  await phone.sync(); await pc.sync();
  assert.equal(pc.db.get('a').name, 'Nowa');
  assert.equal(gh.log.filter((l) => l.startsWith('PUT zdjecia')).length, 1);
});
test('usunięcie przechodzi na drugie urządzenie i nie wraca', async () => {
  github();
  const pc = device(plant('a', 1));
  const phone = device();
  await pc.sync(); await phone.sync();
  pc.db.set('a', { id: 'a', deleted: true, updatedAt: 2 });
  await pc.sync(); await phone.sync(); await pc.sync();
  assert.equal(phone.db.get('a').deleted, true);
  assert.equal(pc.db.get('a').deleted, true);
});
test('równoczesny zapis z dwóch urządzeń niczego nie gubi', async () => {
  const gh = github();
  const other = device(plant('b', 1));
  await other.sync();
  const rival = gh.files.get('leafcue.json');
  gh.files.clear();
  gh.beforePut = () => gh.files.set('leafcue.json', rival);
  const pc = device(plant('a', 1));
  await pc.sync(); await other.sync();
  assert.ok(pc.db.has('b') && other.db.has('a'));
});
test('uszkodzony plik nie jest nadpisywany', async () => {
  const gh = github();
  gh.files.set('leafcue.json', { content: btoa('śmieci'.normalize('NFD').replace(/[^a-z]/g, '')), sha: 'x' });
  await assert.rejects(device(plant('a', 1)).sync(), /uszkodzony/);
  assert.equal(gh.files.get('leafcue.json').sha, 'x');
});
test('zły token i publiczne repozytorium są odrzucane', async () => {
  github({ isPrivate: false });
  await assert.rejects(device().sync('zły'.replace('ł', 'l')), /Token/);
  await assert.rejects(checkRepo({ repo: 'ja/dane', token: 't' }), /publiczne/);
});
