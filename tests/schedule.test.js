import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, seasonOf, nextDue, tasksUntil, project } from '../js/schedule.js';
import { buildICS } from '../js/calendar.js';

const all = (n) => ({ spring: n, summer: n, autumn: n, winter: n });
const plant = (water, last, extra = {}) => ({
  name: 'Fikus', care: { water, fert: all(null) }, last: { water: last, fert: last }, snooze: {}, ...extra,
});

test('pory roku zmieniają się 1 marca, czerwca, września i grudnia', () => {
  assert.equal(seasonOf('2026-02-28'), 'winter');
  assert.equal(seasonOf('2026-03-01'), 'spring');
  assert.equal(seasonOf('2026-06-01'), 'summer');
  assert.equal(seasonOf('2026-09-01'), 'autumn');
  assert.equal(seasonOf('2026-12-01'), 'winter');
});
test('dodawanie dni działa przez zmianę czasu i rok przestępny', () => {
  assert.equal(addDays('2026-03-28', 2), '2026-03-30');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});
test('zwykły odstęp', () => assert.equal(nextDue(plant(all(7), '2026-07-01'), 'water', '2026-07-02'), '2026-07-08'));
test('zaległy termin zostaje w przeszłości', () =>
  assert.equal(nextDue(plant(all(7), '2026-07-01'), 'water', '2026-07-20'), '2026-07-08'));
test('zimą obowiązuje zimowy odstęp, także gdy podlano jesienią', () =>
  assert.equal(nextDue(plant({ ...all(7), winter: 14 }, '2026-11-28'), 'water', '2026-11-29'), '2026-12-12'));
test('przerwa zimowa kończy się pierwszego dnia wiosny', () =>
  assert.equal(nextDue(plant({ ...all(14), winter: null }, '2026-11-25'), 'water', '2026-12-22'), '2027-03-01'));
test('zaległość z jesieni znika, gdy zimą jest przerwa', () =>
  assert.equal(nextDue(plant({ ...all(7), winter: null }, '2026-11-01'), 'water', '2026-12-22'), '2027-03-01'));
test('zabieg wyłączony cały rok nie ma terminu', () =>
  assert.equal(nextDue(plant(all(null), '2026-07-01'), 'water', '2026-07-02'), null));
test('odłożenie przesuwa termin', () =>
  assert.equal(nextDue(plant(all(7), '2026-07-01', { snooze: { water: '2026-07-10' } }), 'water', '2026-07-09'), '2026-07-10'));
test('lista zadań jest posortowana i ograniczona datą', () => {
  const list = tasksUntil([plant(all(9), '2026-07-01'), plant(all(3), '2026-07-01'), plant(all(30), '2026-07-01')], '2026-07-02', '2026-07-12');
  assert.deepEqual(list.map((t) => t.due), ['2026-07-04', '2026-07-10']);
});
test('plan przenosi zaległości na dziś i liczy dalej od dziś', () => {
  const days = project([plant(all(7), '2026-07-01')], '2026-07-20', 14).map(([d]) => d);
  assert.deepEqual(days, ['2026-07-20', '2026-07-27', '2026-08-03']);
});
test('kalendarz ma alarmy, znaki specjalne i krótkie wiersze', () => {
  const { text, count } = buildICS([{ ...plant(all(7), '2026-07-01'), name: 'Żółta, duża; ' + 'ą'.repeat(80) }], '2026-07-01', 14, '09:00');
  assert.equal(count, 2);
  assert.match(text, /DTSTART:20260708T090000/);
  assert.match(text, /Żółta\\, duża\\;/);
  assert.equal(text.match(/BEGIN:VALARM/g).length, 2);
  for (const l of text.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
});
