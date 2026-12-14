/**
 * Builds an iCalendar (.ics) feed with the open tasks that have a deadline and the bills
 * to pay, so Google Agenda (or any calendar app) can subscribe to it.
 */
import { brand } from '../brand.ts';
import { addDays, dateKey, isDateKey, isTime } from './dates.ts';

export interface FeedTask {
  id: string;
  title: string;
  date: string;
  time?: string;
}

export interface FeedBill {
  id: string;
  title: string;
  dueDate: string;
  amount: number;
}

const escape = (text: string) =>
  text
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');

/** Lines longer than 75 octets are folded (RFC 5545 §3.1). */
function fold(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  for (const char of line) {
    if (Buffer.byteLength(current + char) > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = '';
    }
    current += char;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const day = (key: string) => key.replace(/-/g, '');
const stamp = (now: Date) =>
  now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);

function event(uid: string, title: string, date: string, time: string, now: Date, description = ''): string[] {
  const lines = ['BEGIN:VEVENT', `UID:${uid}@stepup`, `DTSTAMP:${stamp(now)}`, `SUMMARY:${escape(title)}`];
  if (time) {
    // Floating local time: the calendar shows it in the person's own time zone.
    const start = `${day(date)}T${time.replace(':', '')}00`;
    const [h, m] = time.split(':').map(Number) as [number, number];
    const endMinutes = Math.min(h * 60 + m + 30, 23 * 60 + 59);
    const end = `${day(date)}T${String(Math.floor(endMinutes / 60)).padStart(2, '0')}${String(endMinutes % 60).padStart(2, '0')}00`;
    lines.push(`DTSTART:${start}`, `DTEND:${end}`);
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(title)}`, 'TRIGGER:-PT10M', 'END:VALARM');
  } else {
    lines.push(`DTSTART;VALUE=DATE:${day(date)}`, `DTEND;VALUE=DATE:${day(addDays(date, 1))}`, 'TRANSP:TRANSPARENT');
  }
  if (description) lines.push(`DESCRIPTION:${escape(description)}`);
  lines.push('END:VEVENT');
  return lines;
}

/** The feed covers the last 30 days and the next year. */
export function buildCalendar(
  { tasks, bills }: { tasks: FeedTask[]; bills: FeedBill[] },
  now = new Date(),
  name = brand.name,
): string {
  const today = dateKey(now);
  const from = addDays(today, -30);
  const to = addDays(today, 366);
  const inRange = (date: string) => isDateKey(date) && date >= from && date <= to;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${brand.name}//Agenda//PT-BR`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escape(name)}`,
    'X-PUBLISHED-TTL:PT1H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  ];
  for (const t of tasks.slice(0, 5000))
    if (t.title && inRange(t.date))
      lines.push(...event(`task-${t.id}`, t.title.slice(0, 200), t.date, isTime(t.time) ? t.time! : '', now));
  for (const b of bills.slice(0, 500))
    if (b.title && inRange(b.dueDate))
      lines.push(
        ...event(
          `bill-${b.id}-${b.dueDate}`,
          `Vence: ${b.title.slice(0, 150)}`,
          b.dueDate,
          '',
          now,
          b.amount ? money(b.amount) : '',
        ),
      );
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
