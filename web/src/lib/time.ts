// datetime-local value ("YYYY-MM-DDTHH:mm") <-> ISO 8601 with browser-local offset

const pad = (n: number) => String(Math.abs(Math.trunc(n))).padStart(2, '0');

export function localToIso(local: string): string {
  const d = new Date(local);
  if (!local || Number.isNaN(d.getTime())) return '';
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return `${local.length === 16 ? `${local}:00` : local}${sign}${pad(off / 60)}:${pad(off % 60)}`;
}

export function isoToLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const addHoursLocal = (local: string, h: number) => {
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? '' : isoToLocal(new Date(d.getTime() + h * 3600e3).toISOString());
};

export const clockAt = (t0: string, h: number) =>
  new Date(new Date(t0).getTime() + h * 3600e3).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
