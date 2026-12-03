#!/usr/bin/env node
/* Regenera en sw.js la lista de archivos a precachear y CACHE_VERSION.
 *   node tools/update-sw.mjs          reescribe sw.js
 *   node tools/update-sw.mjs --check  falla (exit 1) si sw.js está desactualizado
 * La versión es un hash del contenido: cualquier cambio en un archivo cacheado
 * produce una caché nueva y el aviso de «nueva versión» de la app. */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const list = (dir, test) =>
  readdirSync(join(root, dir), { withFileTypes: true })
    .filter((e) => e.isFile() && test(e.name))
    .map((e) => (dir ? `${dir}/${e.name}` : e.name))
    .sort();
// Recorre subcarpetas (vendor/ guarda librerías con su estructura de imports relativa).
const listDeep = (dir, test) =>
  statSync(join(root, dir), { throwIfNoEntry: false })?.isDirectory()
    ? readdirSync(join(root, dir), { withFileTypes: true })
        .flatMap((e) => (e.isDirectory() ? listDeep(`${dir}/${e.name}`, test) : e.isFile() && test(e.name) ? [`${dir}/${e.name}`] : []))
        .sort()
    : [];

// Imprescindible: HTML, código, estilos y fuente. Si falla uno, la instalación se aborta.
const core = [
  "./",
  "index.html",
  ...list("", (n) => /\.(js|css)$/.test(n) && n !== "sw.js"),
  "manifest.webmanifest",
  ...list("assets", (n) => /\.(ttf|woff2?)$/.test(n)),
  ...list("icons", (n) => /^(icon-192|icon-512|icon-maskable-512|apple-touch-icon)\.png$/.test(n)),
];
// Opcional: imágenes y librerías de vendor/ (lector de códigos de barras, que solo se
// carga al abrir el escáner). Si faltan, se ignoran sin romper la instalación.
const optional = [
  ...list("assets", (n) => /\.(jpe?g|png|webp|avif|svg)$/.test(n)),
  ...list("assets/exercises", (n) => /\.(jpe?g|png|webp)$/.test(n)),
  ...list("icons", (n) => /\.png$/.test(n) && !core.includes(`icons/${n}`)),
  ...listDeep("vendor", (n) => /\.(js|wasm)$/.test(n)),
];

const hash = createHash("sha1");
for (const p of [...core, ...optional]) {
  hash.update(p);
  if (p !== "./" && statSync(join(root, p), { throwIfNoEntry: false })) hash.update(readFileSync(join(root, p)));
}
const version = "v" + hash.digest("hex").slice(0, 10);

const fmt = (arr) => "[\n" + arr.map((p) => `  '${p}',`).join("\n") + "\n]";
const file = join(root, "sw.js");
const before = readFileSync(file, "utf8");
const after = before
  .replace(/const CACHE_VERSION = '[^']*';/, `const CACHE_VERSION = '${version}';`)
  .replace(/(\/\/ <generated:core>\n)const CORE = [\s\S]*?;(\n\/\/ <\/generated:core>)/, `$1const CORE = ${fmt(core)};$2`)
  .replace(/(\/\/ <generated:optional>\n)const OPTIONAL = [\s\S]*?;(\n\/\/ <\/generated:optional>)/, `$1const OPTIONAL = ${fmt(optional)};$2`);

if (process.argv.includes("--check")) {
  if (before !== after) {
    console.error("sw.js está desactualizado: ejecuta `node tools/update-sw.mjs`.");
    process.exit(1);
  }
  console.log("sw.js al día (" + version + ")");
} else {
  writeFileSync(file, after);
  console.log(`sw.js actualizado: ${version} · ${core.length} imprescindibles, ${optional.length} opcionales`);
}
