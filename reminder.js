/* reminder.js — recordatorio diario en formato iCalendar (.ics). */

/** "HH:MM" -> true si es una hora válida. */
export const isTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value));

/**
 * Evento diario de 5 minutos con alarma. `today` es 'YYYY-MM-DD' y `now` la
 * fecha actual (para DTSTAMP). Devuelve null si la hora no es válida.
 */
export function buildReminder(time, today, now = new Date()) {
  if (!isTime(time) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const hhmm = time.replace(":", "");
  const stamp = now.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FitLife//Calendario//ES",
    "BEGIN:VEVENT",
    "UID:diario-" + hhmm + "@fitlife.local",
    "DTSTAMP:" + stamp,
    "DTSTART:" + today.replaceAll("-", "") + "T" + hhmm + "00",
    "DURATION:PT5M",
    "RRULE:FREQ=DAILY",
    "SUMMARY:FitLife · Registrar mi día",
    "DESCRIPTION:Revisar las comidas y las series registradas.",
    "BEGIN:VALARM",
    "TRIGGER:PT0S",
    "ACTION:DISPLAY",
    "DESCRIPTION:Revisar FitLife",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
