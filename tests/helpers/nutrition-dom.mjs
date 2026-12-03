// Raíz simulada para probar mount() sin navegador. Con `innerHTML` como texto, mount() usa su
// ruta de «pintado de una pasada» (sin estructura persistente), así que se puede inspeccionar el
// HTML completo de cada vista y disparar eventos (clic, cambio, envío) con objetos mínimos.
export function fakeRoot() {
  const listeners = {};
  const root = {
    nodeType: 1,
    innerHTML: "",
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    contains() { return true; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    get firstElementChild() { return null; },
  };
  root.fire = function (type, event) { (listeners[type] || []).forEach((fn) => fn(event)); };
  // Elemento mínimo con atributos para disparar acciones delegadas.
  root.element = function (tagName, attrs, extra) {
    const el = Object.assign({
      tagName: tagName.toUpperCase(),
      disabled: false,
      value: "",
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs || {}, name) ? attrs[name] : null; },
      closest(selector) {
        if (selector === "[data-action]") return attrs && attrs["data-action"] !== undefined ? this : null;
        if (selector === ".nutri-nav") return null;
        if (selector === "form") return this.form || null;
        return null;
      },
    }, extra || {});
    return el;
  };
  root.click = function (attrs) {
    const el = root.element("button", attrs);
    root.fire("click", { target: el, preventDefault() {} });
    return el;
  };
  return root;
}

export function stubCtx(nutrition, extra) {
  return Object.assign({
    date: "2026-03-04",
    day: "strength",
    state: { profile: { weight: 78 }, nutrition: nutrition },
    saves: 0,
    save() { this.saves += 1; },
    refresh() {},
    esc: (s) => String(s),
  }, extra || {});
}
