/* meta.js — primeros pasos y recordatorio de copia de seguridad (lógica pura).
 *
 * Estado: state.meta = { lastExport?: ISO, snoozeBackup?: 'YYYY-MM-DD',
 *                        setup?: { profile?, week?, dismissed? } }
 */
import { dateKey } from "./planner.js";
import { isDateKey } from "./state.js";

export const BACKUP_AFTER_DAYS = 14;
export const SNOOZE_DAYS = 7;
const dayDiff = (from, to) =>
  Math.round((new Date(to + "T12:00:00") - new Date(from + "T12:00:00")) / 86400000);

/** Primera y última fecha con datos propios (entrenos, comidas, peso, check-ins, marcas). */
export function activityRange(state) {
  const dates = [];
  const keys = (obj) => (obj && typeof obj === "object" ? Object.keys(obj).filter(isDateKey) : []);
  dates.push(...keys(state?.training?.logs));
  const log = state?.nutrition?.log;
  if (log && typeof log === "object")
    for (const [d, entries] of Object.entries(log))
      if (isDateKey(d) && Array.isArray(entries) && entries.length) dates.push(d);
  dates.push(...keys(state?.body?.weights), ...keys(state?.checkins), ...keys(state?.fieldTests));
  if (!dates.length) return { first: "", last: "" };
  dates.sort();
  return { first: dates[0], last: dates.at(-1) };
}

export function markExported(state, now = new Date()) {
  (state.meta ||= {}).lastExport = now.toISOString();
  delete state.meta.snoozeBackup;
}
export function snoozeBackup(state, today) {
  const d = new Date(today + "T12:00:00");
  d.setDate(d.getDate() + SNOOZE_DAYS);
  (state.meta ||= {}).snoozeBackup = dateKey(d);
}

/**
 * ¿Toca recordar la copia? Solo si hay datos propios, han pasado más de
 * BACKUP_AFTER_DAYS desde la última exportación (o desde el primer dato si
 * nunca se exportó) y hay datos posteriores a esa exportación.
 */
export function backupReminder(state, today) {
  const { first, last } = activityRange(state);
  const none = { due: false, days: 0, never: false, lastExport: "" };
  if (!last) return none;
  const snooze = state.meta?.snoozeBackup;
  if (snooze && today < snooze) return none;
  const exported = state.meta?.lastExport;
  const exportedOn = exported && Number.isFinite(Date.parse(exported)) ? dateKey(new Date(exported)) : "";
  if (!exportedOn) {
    const days = dayDiff(first, today);
    return { due: days > BACKUP_AFTER_DAYS, days, never: true, lastExport: "" };
  }
  const days = dayDiff(exportedOn, today);
  return { due: days > BACKUP_AFTER_DAYS && last > exportedOn, days, never: false, lastExport: exportedOn };
}

/** Pasos del primer uso: perfil, semana y cuestionario de alimentación. */
export function setupSteps(state) {
  const setup = state.meta?.setup || {};
  const steps = [
    {
      id: "profile",
      page: "profile",
      title: "Completa tu perfil",
      text: "Tu nombre, peso, altura y los días que puedes entrenar.",
      done: Boolean(setup.profile || state.profile?.name),
    },
    {
      id: "week",
      page: "dashboard",
      title: "Revisa tu semana",
      text: "Indica el día del partido para que el plan se ajuste.",
      done: Boolean(setup.week || Object.keys(state.matches || {}).length),
    },
    {
      id: "nutrition",
      page: "nutrition",
      title: "Responde el cuestionario de alimentación",
      text: "Así los objetivos y las propuestas se adaptan a ti.",
      done: state.nutrition?.onboarded === true,
    },
  ];
  const pending = steps.filter((s) => !s.done);
  return { steps, pending, complete: !pending.length, hidden: Boolean(setup.dismissed) };
}
export const showSetup = (state) => {
  const s = setupSteps(state);
  return !s.complete && !s.hidden;
};
export function markSetup(state, key) {
  ((state.meta ||= {}).setup ||= {})[key] = true;
}
