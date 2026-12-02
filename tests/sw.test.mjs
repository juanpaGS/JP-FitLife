import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

test("sw.js está generado a partir de los archivos reales (node tools/update-sw.mjs)", () => {
  execFileSync(process.execPath, ["tools/update-sw.mjs", "--check"], { cwd: new URL("..", import.meta.url) });
});

test("todos los módulos JS y CSS de la raíz se precachean (si no, la app rompe sin conexión)", () => {
  const files = readdirSync(new URL("..", import.meta.url)).filter((n) => /\.(js|css)$/.test(n) && n !== "sw.js");
  for (const f of files) assert.ok(sw.includes(`'${f}'`), `${f} falta en CORE`);
});
