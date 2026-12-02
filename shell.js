/* shell.js — avisos (notice y banners persistentes), título de página y foco. */
import { esc } from "./format.js";

let noticeTimer;
/** Aviso temporal. El elemento #notice existe siempre (role="status") para que se anuncie. */
export function notice(message) {
  const el = document.querySelector("#notice");
  if (!el) return;
  clearTimeout(noticeTimer);
  el.textContent = "";
  el.classList.remove("visible");
  // Dos pasos para que los lectores de pantalla anuncien también mensajes repetidos.
  requestAnimationFrame(() => {
    el.textContent = message;
    el.classList.add("visible");
    noticeTimer = setTimeout(
      () => {
        el.classList.remove("visible");
        noticeTimer = setTimeout(() => (el.textContent = ""), 400);
      },
      Math.min(12000, 5000 + message.length * 40),
    );
  });
}

/**
 * Banner persistente bajo la cabecera.
 * kind: 'info' | 'warn'. Los avisos de pérdida de datos usan role="alert".
 * actions: [{ id, label, primary?, onClick }]
 */
export function showBanner({ id, kind = "info", role = "status", text, actions = [] }) {
  const host = document.querySelector("#banners");
  if (!host) return;
  hideBanner(id);
  const el = document.createElement("div");
  el.className = `banner banner-${kind}`;
  el.dataset.banner = id;
  el.setAttribute("role", role);
  el.innerHTML =
    `<p>${text}</p><div class="banner-actions">${actions
      .map((a) => `<button type="button" class="${a.primary ? "btn" : "textbtn"}" data-banner-action="${esc(a.id)}">${esc(a.label)}</button>`)
      .join("")}</div>`;
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-banner-action]");
    const action = actions.find((a) => a.id === b?.dataset.bannerAction);
    action?.onClick?.(b);
  });
  host.append(el);
}
export function hideBanner(id) {
  document.querySelector(`#banners [data-banner="${id}"]`)?.remove();
}
