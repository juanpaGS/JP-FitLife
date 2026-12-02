/* update.js — aviso de nueva versión de la app (service worker en espera).
 *
 * Reglas:
 *  - Solo se avisa si ya había un service worker controlando la página (en la
 *    primera instalación no hay nada que actualizar).
 *  - "Actualizar" pide al SW en espera que se active (SKIP_WAITING) y la página
 *    se recarga UNA sola vez al recibir `controllerchange`.
 *  - Si el SW se activa por su cuenta (sin que la persona lo pida), no se
 *    recarga sola para no interrumpir lo que esté haciendo: se avisa y se
 *    espera a que pulse el botón.
 */
export function watchForUpdates({ container, registration, onAvailable, reload }) {
  const hadController = Boolean(container.controller);
  let announced = false;
  let requested = false;
  let reloaded = false;

  const doReload = () => {
    if (reloaded) return;
    reloaded = true;
    reload();
  };
  const apply = () => {
    requested = true;
    if (registration.waiting) registration.waiting.postMessage("SKIP_WAITING");
    else doReload(); // ya se activó: basta con recargar
  };
  const announce = () => {
    if (announced) return;
    announced = true;
    onAvailable(apply);
  };

  container.addEventListener("controllerchange", () => {
    if (!hadController || reloaded) return;
    if (requested) doReload();
    else announce();
  });
  const track = (worker) => {
    if (!worker) return;
    const check = () => {
      if (worker.state === "installed" && container.controller) announce();
    };
    worker.addEventListener("statechange", check);
    check();
  };
  registration.addEventListener("updatefound", () => track(registration.installing));
  if (registration.waiting && container.controller) announce();
  return { apply };
}

/** Comprueba si hay una versión nueva, como mucho una vez cada `every` ms. */
export function createUpdateChecker(registration, every = 30 * 60 * 1000, now = () => Date.now()) {
  let last = now();
  return () => {
    if (now() - last < every) return false;
    last = now();
    Promise.resolve()
      .then(() => registration.update())
      .catch(() => {});
    return true;
  };
}
