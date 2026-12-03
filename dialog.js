/* dialog.js — diálogo modal accesible basado en <dialog> (sin window.confirm).
 *
 * openDialog({ title, body, actions, onOpen }) devuelve una promesa con el
 * `value` del botón pulsado ("cancel" si se cierra con Escape).
 * Cada acción: { value, label, kind: 'primary' | 'danger' | 'ghost', autofocus?,
 *                keepOpen?: true, onClick?(event, dialog) }.
 * Las acciones con keepOpen no cierran el diálogo (p. ej. "Exportar copia").
 */
import { esc } from "./format.js";

const KIND = {
  primary: "btn fx-btn fx-btn-gold dlg-primary",
  danger: "btn fx-btn dlg-danger",
  ghost: "btn ghost fx-btn dlg-ghost",
};

/** Hoja de vidrio: en móvil sube desde abajo (fx-sheet), en escritorio aparece centrada. */
export function openDialog({ title, body, actions, onOpen, className = "" }) {
  const dialog = document.querySelector("#dialog");
  const opener = document.activeElement;
  if (!dialog || typeof dialog.showModal !== "function")
    return Promise.resolve(globalThis.confirm?.(`${title}\n\n${body.replace(/<[^>]+>/g, " ")}`) ? "confirm" : "cancel");
  dialog.innerHTML =
    `<form method="dialog" class="dialog-card ${esc(className)}"><h2 id="dialog-title">${esc(title)}</h2>` +
    `<div class="dialog-body" id="dialog-body">${body}</div>` +
    `<div class="dialog-actions">${actions
      .map(
        (a) =>
          `<button type="${a.keepOpen ? "button" : "submit"}" class="${KIND[a.kind] || KIND.ghost}" value="${esc(a.value)}" data-action="${esc(a.value)}" ${a.autofocus ? "autofocus" : ""}>${esc(a.label)}</button>`,
      )
      .join("")}</div></form>`;
  dialog.setAttribute("aria-labelledby", "dialog-title");
  dialog.setAttribute("aria-describedby", "dialog-body");
  return new Promise((resolve) => {
    const finish = () => {
      dialog.removeEventListener("close", finish);
      dialog.removeEventListener("click", onClick);
      dialog.innerHTML = "";
      if (opener?.isConnected) opener.focus?.();
      resolve(dialog.returnValue || "cancel");
    };
    const onClick = (e) => {
      const button = e.target.closest("button[data-action]");
      if (!button) return;
      const action = actions.find((a) => a.value === button.dataset.action);
      if (action?.onClick) action.onClick(e, dialog);
    };
    dialog.returnValue = "";
    dialog.classList.add("fx-glass-strong");
    dialog.classList.remove("fx-sheet");
    void dialog.offsetWidth; // reinicia la animación de entrada
    dialog.classList.add("fx-sheet");
    dialog.addEventListener("close", finish);
    dialog.addEventListener("click", onClick);
    dialog.showModal();
    onOpen?.(dialog);
  });
}
