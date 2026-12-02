/* format.js — formato de números y fechas en español (sin DOM). */
import { asDate } from "./planner.js";

const nf = new Map();
function numberFormat(digits) {
  if (!nf.has(digits))
    nf.set(
      digits,
      new Intl.NumberFormat("es-ES", {
        minimumFractionDigits: 0,
        maximumFractionDigits: digits,
        useGrouping: false,
      }),
    );
  return nf.get(digits);
}
/** 71,5 · "—" si no es un número finito. */
export const num = (value, digits = 1) =>
  Number.isFinite(value) ? numberFormat(digits).format(value) : "—";
export const kg = (value) => num(value, 1) + " kg";
/** Con signo explícito: +0,4 · −1,2 (signo menos tipográfico). */
export const signed = (value, digits = 1) => {
  if (!Number.isFinite(value)) return "—";
  const text = num(Math.abs(value), digits);
  if (Number(text.replace(",", ".")) === 0) return text;
  return (value > 0 ? "+" : "−") + text;
};
export const shortDate = (key) =>
  asDate(key).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
export const fullDate = (key) =>
  asDate(key).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const longDate = (key) =>
  asDate(key).toLocaleDateString("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Plural simple: plural(3, "serie", "series") -> "3 series". */
export const plural = (n, one, many) => `${num(n, 0)} ${n === 1 ? one : many}`;
