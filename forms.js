/* forms.js — validación de formularios (pura) y mensajes de error accesibles.
 *
 * Las funciones parse* no tocan el DOM y se prueban en Node. Los helpers de
 * errores (errorSlot, describedBy, showErrors, clearError) sí usan el DOM y
 * solo se llaman desde la interfaz.
 */
import { isDateKey } from "./state.js";
import { parseKg } from "./body.js";

const toInt = (v) => (/^\d{1,3}$/.test(String(v ?? "").trim()) ? Number(String(v).trim()) : null);
const dayList = (list) =>
  [...new Set((Array.isArray(list) ? list : []).map(Number))]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < 7)
    .sort((a, b) => a - b);

/** Perfil: nombre, nacimiento, peso, altura y días. `today` impide nacimientos futuros. */
export function parseProfileForm(raw, today) {
  const errors = {};
  const name = String(raw?.name ?? "").trim();
  if (name.length > 60) errors.name = "El nombre admite hasta 60 caracteres.";
  const birth = String(raw?.birth ?? "").trim();
  if (birth && (!isDateKey(birth) || (today && birth > today)))
    errors.birth = "Indica una fecha de nacimiento válida o déjala en blanco.";
  const weight = parseKg(raw?.weight);
  if (weight === null || weight < 30 || weight > 250)
    errors.weight = "Escribe tu peso en kilos, entre 30 y 250 (por ejemplo 71,5).";
  const height = toInt(raw?.height);
  if (height === null || height < 120 || height > 240)
    errors.height = "Escribe tu altura en centímetros, entre 120 y 240 (por ejemplo 178).";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      birth,
      weight,
      height,
      gymDays: dayList(raw?.gymDays),
      footballDays: dayList(raw?.footballDays),
    },
  };
}

export const FIELD_RANGES = {
  sprint: { min: 1, max: 10, unit: "s", label: "sprint de 10 m" },
  jump: { min: 50, max: 450, unit: "cm", label: "salto horizontal" },
};
/** Marca de campo: sprint (s) o salto (cm), con rangos realistas. */
export function parseFieldMark(raw) {
  const range = FIELD_RANGES[raw?.test];
  if (!range) return { ok: false, errors: { test: "Elige una prueba." } };
  const text = String(raw?.mark ?? "").trim().replace(",", ".");
  const value = /^\d{1,3}(\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(value) || value < range.min || value > range.max)
    return {
      ok: false,
      errors: {
        mark: `Escribe una marca entre ${String(range.min).replace(".", ",")} y ${range.max} ${range.unit} para el ${range.label}.`,
      },
    };
  return { ok: true, value: { test: raw.test, mark: value } };
}

/* ------------------------------ DOM ------------------------------------- */
/** Párrafo vacío donde se mostrará el error de un campo. */
export const errorSlot = (formId, name) =>
  `<p class="field-error" id="${formId}-${name}-error" data-error="${name}" hidden></p>`;
/** Atributo aria-describedby con el error (y, opcionalmente, una ayuda). */
export const describedBy = (formId, name, hintId = "") =>
  `aria-describedby="${hintId ? hintId + " " : ""}${formId}-${name}-error"`;

export function clearError(form, name) {
  const slot = form.querySelector(`[data-error="${name}"]`);
  if (slot) {
    slot.textContent = "";
    slot.hidden = true;
  }
  form.querySelectorAll(`[name="${name}"]`).forEach((c) => c.removeAttribute("aria-invalid"));
}

/** Muestra los errores junto a cada campo y enfoca el primero. */
export function showErrors(form, errors) {
  form.querySelectorAll("[data-error]").forEach((slot) => clearError(form, slot.dataset.error));
  let first = null;
  for (const [name, message] of Object.entries(errors)) {
    const slot = form.querySelector(`[data-error="${name}"]`);
    const control = form.querySelector(`[name="${name}"]`);
    if (slot) {
      slot.textContent = message;
      slot.hidden = false;
    }
    form.querySelectorAll(`[name="${name}"]`).forEach((c) => c.setAttribute("aria-invalid", "true"));
    first ||= control;
  }
  first?.focus();
}

/** Borra el error de un campo en cuanto la persona lo modifica. */
export function autoClear(form) {
  const handler = (e) => e.target?.name && clearError(form, e.target.name);
  form.addEventListener("input", handler);
  form.addEventListener("change", handler);
}
