/** Dates manipulées comme des chaînes AAAA-MM-JJ : aucun effet du changement d'heure. */
export const ZONE = 'Europe/Brussels';
export type ISODate = string;

export function brussels(now: Date = new Date()): { date: ISODate; time: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}`, hour: Number(get('hour')) };
}
export const today = (): ISODate => brussels().date;

const toUTC = (d: ISODate) => { const [y, m, day] = d.split('-').map(Number); return Date.UTC(y, m - 1, day); };
const fromUTC = (ms: number): ISODate => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: ISODate, n: number): ISODate => fromUTC(toUTC(d) + n * 86400000);
export const diffDays = (a: ISODate, b: ISODate): number => Math.round((toUTC(a) - toUTC(b)) / 86400000);
/** 0 = lundi … 6 = dimanche */
export const weekday = (d: ISODate): number => (new Date(toUTC(d)).getUTCDay() + 6) % 7;
export const mondayOf = (d: ISODate): ISODate => addDays(d, -weekday(d));
export const range = (from: ISODate, to: ISODate): ISODate[] => {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
export const monthKey = (d: ISODate) => d.slice(0, 7);
export const startOfMonth = (d: ISODate): ISODate => `${d.slice(0, 7)}-01`;
export const endOfMonth = (d: ISODate): ISODate => {
  const [y, m] = d.split('-').map(Number);
  return fromUTC(Date.UTC(y, m, 0));
};
export const addMonths = (d: ISODate, n: number): ISODate => {
  const [y, m] = d.split('-').map(Number);
  return fromUTC(Date.UTC(y, m - 1 + n, 1));
};
export const format = (d: ISODate, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('fr-BE', { ...options, timeZone: 'UTC' }).format(new Date(toUTC(d)));
export const longDate = (d: ISODate) => {
  const s = format(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const shortDate = (d: ISODate) => format(d, { weekday: 'short', day: 'numeric', month: 'short' });
export const monthLabel = (d: ISODate) => {
  const s = format(d, { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Même jour, n mois plus tard : le 1er janvier plus six mois donne le 1er juillet (fin de mois ramenée au dernier jour). */
export const monthsLater = (date: ISODate, months: number): ISODate => {
  const [y, m, d] = date.split('-').map(Number);
  return fromUTC(Math.min(Date.UTC(y, m - 1 + months, d), Date.UTC(y, m + months, 0)));
};
