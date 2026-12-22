// Tworzy plik .ics: jedno wydarzenie z alarmem na każdy dzień, w którym jest coś do zrobienia.
import { project } from './schedule.js';

const escape = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

// Format iCalendar dopuszcza najwyżej 75 bajtów w wierszu.
function fold(line) {
  const enc = new TextEncoder();
  let out = '';
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 74) { out += '\r\n '; size = 1; }
    out += ch;
    size += n;
  }
  return out;
}

export function buildICS(plants, now, days, time) {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const clock = time.replace(':', '') + '00';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LeafCue//PL', 'CALSCALE:GREGORIAN'];
  const plan = project(plants, now, days);
  for (const [day, { water, fert }] of plan) {
    const parts = [];
    if (water.length) parts.push(`Podlej: ${water.join(', ')}`);
    if (fert.length) parts.push(`Nawieź: ${fert.join(', ')}`);
    const text = escape(parts.join('. '));
    lines.push(
      'BEGIN:VEVENT', `UID:leafcue-${day}@leafcue`, `DTSTAMP:${stamp}`,
      `DTSTART:${day.replace(/-/g, '')}T${clock}`, 'DURATION:PT15M', `SUMMARY:${text}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', `DESCRIPTION:${text}`, 'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return { text: lines.map(fold).join('\r\n') + '\r\n', count: plan.length };
}
