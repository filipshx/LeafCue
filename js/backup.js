import { SEASONS, TYPES } from './schedule.js';

export const makeBackup = (plants) => JSON.stringify({ app: 'leafcue', version: 1, plants });

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isInterval = (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 365);

// Sprawdza jedną roślinę z pliku. Rzuca błąd, gdy coś się nie zgadza.
export function cleanPlant(p) {
  const ok = typeof p?.id === 'string' && typeof p.name === 'string' && p.name.trim()
    && TYPES.every((t) => isDate(p.last?.[t]) && SEASONS.every((s) => isInterval(p.care?.[t]?.[s])));
  if (!ok) throw new Error('Kopia jest uszkodzona');
  const pick = (t) => Object.fromEntries(SEASONS.map((s) => [s, p.care[t][s]]));
  const snooze = {};
  for (const t of TYPES) if (isDate(p.snooze?.[t])) snooze[t] = p.snooze[t];
  return {
    id: p.id,
    name: p.name,
    place: String(p.place ?? ''),
    notes: String(p.notes ?? ''),
    photo: /^data:image\/(jpeg|png|webp);base64,/.test(p.photo) ? p.photo : null,
    care: { water: pick('water'), fert: pick('fert') },
    last: { water: p.last.water, fert: p.last.fert },
    snooze,
    history: Array.isArray(p.history) ? p.history.filter((h) => TYPES.includes(h?.type) && isDate(h.date)) : [],
    updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt : 0,
  };
}

// Sprawdza cały plik, zanim cokolwiek nadpiszemy.
export function readBackup(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'leafcue' || !Array.isArray(data.plants)) throw new Error('To nie jest kopia LeafCue');
  return data.plants.map(cleanPlant);
}
