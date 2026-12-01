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
};
export const icon = (name, size = 20) =>
  '<svg aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
  (paths[name] || "") +
  "</svg>";
