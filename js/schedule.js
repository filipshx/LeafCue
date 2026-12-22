// Cała logika terminów. Bez DOM i bez bazy, dzięki czemu łatwo ją testować.
// Daty to napisy "RRRR-MM-DD" (czas lokalny), więc można je porównywać znakami < i >.

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const TYPES = ['water', 'fert'];
const DAY = 86400000;
const LOOKAHEAD = 800; // ponad dwa lata: wystarczy, by minąć każdą sezonową przerwę

export function toISO(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}
export const today = () => toISO(new Date());
const ms = (iso) => Date.parse(`${iso}T00:00:00Z`);
export const addDays = (iso, n) => new Date(ms(iso) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (from, to) => Math.round((ms(to) - ms(from)) / DAY);

// Pory roku od pierwszego dnia miesiąca: wiosna = marzec–maj itd.
export function seasonOf(iso) {
  const month = Number(iso.slice(5, 7));
  return SEASONS[Math.floor(((month + 9) % 12) / 3)];
}

// Najbliższy termin zabiegu albo null, gdy zabieg jest wyłączony przez cały rok.
// Dzień jest terminem, gdy od ostatniego zabiegu minęło co najmniej tyle dni,
// ile wynosi odstęp dla pory roku TEGO dnia. Pusty odstęp oznacza przerwę.
export function nextDue(plant, type, now) {
  const intervals = plant.care[type];
  const last = plant.last[type];
  const isDue = (day) => {
    const every = intervals[seasonOf(day)];
    return Boolean(every) && diffDays(last, day) >= every;
  };
  const firstFrom = (start) => {
    for (let i = 0; i < LOOKAHEAD; i++) {
      const day = addDays(start, i);
      if (isDue(day)) return day;
    }
    return null;
  };

  let due = firstFrom(addDays(last, 1));
  // Termin minął, ale zmieniła się pora roku i dziś zabieg nie jest już potrzebny.
  if (due && due < now && !isDue(now)) due = firstFrom(now);
  const snoozed = plant.snooze?.[type];
  if (due && snoozed && snoozed > due) due = firstFrom(snoozed);
  return due;
}

// Zadania do dnia `until` włącznie, najstarsze najpierw.
export function tasksUntil(plants, now, until) {
  const out = [];
  for (const plant of plants) {
    for (const type of TYPES) {
      const due = nextDue(plant, type, now);
      if (due && due <= until) out.push({ plant, type, due });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.plant.name.localeCompare(b.plant.name, 'pl'));
}

// Plan na przyszłość przy założeniu, że każdy zabieg zostanie wykonany w terminie.
export function project(plants, now, days) {
  const end = addDays(now, days);
  const byDay = new Map();
  for (const plant of plants) {
    for (const type of TYPES) {
      let sim = plant;
      let due = nextDue(sim, type, now);
      while (due && due <= end) {
        const day = due < now ? now : due;
        if (!byDay.has(day)) byDay.set(day, { water: [], fert: [] });
        byDay.get(day)[type].push(plant.name);
        sim = { ...sim, last: { ...sim.last, [type]: day }, snooze: {} };
        due = nextDue(sim, type, day);
      }
    }
  }
  return [...byDay].sort(([a], [b]) => a.localeCompare(b));
}
