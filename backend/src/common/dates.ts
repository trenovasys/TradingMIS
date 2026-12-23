const pad = (n: number) => String(n).padStart(2, '0');

/** Today in the business time zone (process.env.TZ, set in main.ts). */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local date-time without a zone, like Java's LocalDateTime. */
export function localDateTime(d: Date | null): string | null {
  if (!d) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
