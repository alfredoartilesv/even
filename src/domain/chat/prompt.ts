/** The date line the health connector puts at the top of get_context, in the owner's own time zone. */
export function dateContext(nowMs: number, timeZone: string): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(new Date(nowMs));
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(nowMs));
  return `Now: ${weekday} ${today}, ${time} (time zone ${timeZone}).`;
}
