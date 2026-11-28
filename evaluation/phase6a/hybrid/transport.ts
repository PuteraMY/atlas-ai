// Convert explicitly zoned wire timestamps to the frozen selector's UTC representation.
// Local times and impossible calendar dates cannot establish observation order.
export function canonicalInstant(time: string): string | null {
  const parsed = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(time);
  if (!parsed || parsed[6] === '-00:00') return null;
  const [, date, hour, minute, second = '00', fraction = '', zone] = parsed;
  const local = date + 'T' + hour + ':' + minute + ':' + second + fraction;
  const utc = Date.parse(local + 'Z');
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0,10) !== date) return null;
  const instant = Date.parse(local + zone);
  return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
}
