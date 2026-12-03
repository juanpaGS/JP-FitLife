const paths = {
  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  training: '<path d="m6 5 13 13M3 9l6-6m6 18 6-6M3 6l3-3m12 18 3-3"/>',
  nutrition: '<path d="M5 3v6a3 3 0 0 0 6 0V3M8 3v18m11 0V3c-3 2-4 6-4 10h4"/>',
  progress: '<path d="M3 4v16h18M6 14l4-4 4 2 6-7"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  up: '<path d="M6 18 18 6M6 6h12v12"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="m12 8 4 3-2 5h-5l-1-5zm0 0V3m4 8 5-2m-7 7 3 4m-8-4-3 3m2-8L3 9"/>',
  bolt: '<path d="m14 2-10 12h7l-1 8L21 9h-8z"/>',
  flame:
    '<path d="M13 2c1 6 7 8 7 13a8 8 0 1 1-16 0c0-3 2-5 4-7 0 3 1 4 2 4 2-3 3-6 3-10z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  leaf: '<path d="M20 3C10 2 2 8 5 16s16 4 15-13zM4 21l11-12"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  download: '<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
  trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-9.5v.5"/>',
  text: '<path d="M4 7V5h11v2M9.5 5v14M7 19h5M14 12v-1h7v1M17.5 11v8M16 19h3"/>',
  contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor"/>',
  motion: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  sparkle: '<path d="M12 3c.8 4.5 2.5 6.2 7 7-4.5.8-6.2 2.5-7 7-.8-4.5-2.5-6.2-7-7 4.5-.8 6.2-2.5 7-7z"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  warn: '<path d="M12 4 2.5 20h19zM12 10v4.5m0 2.5v.5"/>',
};
export const icon = (name, size = 20) =>
  '<svg aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
  (paths[name] || "") +
  "</svg>";

/** Icono de check que se dibuja (acción completada). Usa .fx-check de theme.css; añade .on para animarlo. */
export const checkMark = (size = 20, on = true) =>
  `<svg class="fx-check${on ? " on" : ""}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="m4.5 12.5 5 5L19.5 7"/></svg>`;

let logoCount = 0;
/** Logotipo de FitLife (mismo dibujo que assets/logo.svg) en línea, con ids únicos. */
export function logo(size = 40, className = "logo-mark") {
  const n = ++logoCount;
  const id = (k) => `fl-${k}-${n}`;
  return (
    `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 512 512" aria-hidden="true" focusable="false">` +
    `<defs><linearGradient id="${id("bg")}" x1=".1" y1="0" x2=".9" y2="1"><stop offset="0" stop-color="#6F1BC5"/><stop offset=".55" stop-color="#4A0A7A"/><stop offset="1" stop-color="#24003D"/></linearGradient>` +
    `<linearGradient id="${id("gold")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F2E2A6"/><stop offset=".55" stop-color="#D2B55B"/><stop offset="1" stop-color="#A88A32"/></linearGradient>` +
    `<linearGradient id="${id("rim")}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFF4D6" stop-opacity=".95"/><stop offset=".45" stop-color="#D2B55B" stop-opacity=".15"/><stop offset="1" stop-color="#E07CFF" stop-opacity=".55"/></linearGradient></defs>` +
    `<rect width="512" height="512" rx="118" fill="url(#${id("bg")})"/>` +
    `<rect x="5" y="5" width="502" height="502" rx="113" fill="none" stroke="url(#${id("rim")})" stroke-width="6"/>` +
    `<g fill="none" stroke="#FFF4D6" stroke-width="64" stroke-linecap="round" stroke-linejoin="round"><path d="M178 372V154H302"/><path d="M178 262H288"/></g>` +
    `<circle cx="372" cy="154" r="40" fill="url(#${id("gold")})"/></svg>`
  );
}

/* Ilustraciones ligeras para estados vacíos (120×88, solo trazos; colores en theme.css: .ill-*).
   Decorativas: aria-hidden. Nombres: chart, plate, training, calendar, trophy, ball. */
const SOFT = '<ellipse class="ill-soft" cx="60" cy="46" rx="54" ry="36"/>';
const scenes = {
  chart:
    '<path class="ill-faint" d="M24 50h78M24 32h78"/><path class="ill-line" d="M22 14v56h82"/>' +
    '<path class="ill-gold" d="M30 62l16-14 14 8 22-24 14-8"/>' +
    '<circle class="ill-dot" cx="46" cy="48" r="3"/><circle class="ill-dot" cx="82" cy="32" r="3"/><circle class="ill-dot" cx="96" cy="24" r="4.5"/>',
  plate:
    '<circle class="ill-line" cx="60" cy="46" r="24"/><circle class="ill-faint" cx="60" cy="46" r="15"/>' +
    '<path class="ill-gold" d="M52 52c1-9 9-14 18-12-1 9-9 14-18 12zM53 51l12-8"/>' +
    '<path class="ill-line" d="M24 22v14M29 22v14M34 22v14M24 36a5 5 0 0 0 10 0M29 41v29"/>' +
    '<path class="ill-line" d="M94 70V22c6 4 8 13 8 22h-8"/>',
  training:
    '<path class="ill-faint" d="M14 70h92"/><path class="ill-line" d="M38 44h44"/>' +
    '<rect class="ill-line" x="27" y="30" width="10" height="28" rx="3"/><rect class="ill-line" x="83" y="30" width="10" height="28" rx="3"/>' +
    '<rect class="ill-line" x="19" y="36" width="8" height="16" rx="2.5"/><rect class="ill-line" x="93" y="36" width="8" height="16" rx="2.5"/>' +
    '<path class="ill-gold" d="M60 12v10M55 17h10"/>',
  calendar:
    '<rect class="ill-line" x="30" y="20" width="60" height="52" rx="8"/><path class="ill-line" d="M30 34h60M44 14v12M76 14v12"/>' +
    '<path class="ill-gold" d="M48 52l8 8 16-16"/>',
  trophy:
    '<path class="ill-line" d="M44 18h32v14a16 16 0 0 1-32 0zM44 22h-7v3a9 9 0 0 0 9 9M76 22h7v3a9 9 0 0 1-9 9M60 48v10M50 68h20v-4a6 6 0 0 0-6-6h-8a6 6 0 0 0-6 6z"/>' +
    '<path class="ill-gold" d="M60 24.5l1.5 4.4 4.7.1-3.7 2.8 1.3 4.5-3.8-2.7-3.8 2.7 1.3-4.5-3.7-2.8 4.7-.1z"/>',
  ball:
    '<ellipse class="ill-faint" cx="60" cy="77" rx="18" ry="3"/><circle class="ill-line" cx="60" cy="44" r="24"/>' +
    '<path class="ill-faint" d="M60 34V20M69.5 40.9l13.3-4.3M65.9 52.1l8.2 11.3M54.1 52.1l-8.2 11.3M50.5 40.9l-13.3-4.3"/>' +
    '<path class="ill-gold" d="M60 34l9.5 6.9-3.6 11.2H54.1l-3.6-11.2z"/>',
};
export const ILLUSTRATIONS = Object.freeze(Object.keys(scenes));
/** SVG de la ilustración `name` (cadena vacía si no existe). */
export const illustration = (name) =>
  Object.hasOwn(scenes, name)
    ? `<svg class="ill ill-${name}" width="120" height="88" viewBox="0 0 120 88" aria-hidden="true" focusable="false">${SOFT}${scenes[name]}</svg>`
    : "";
