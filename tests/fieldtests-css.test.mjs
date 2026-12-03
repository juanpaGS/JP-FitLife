// Pruebas de campo y «Tu semana» (estilos): tokens del tema, tamaños legibles,
// zonas táctiles y movimiento reducido. Revisa fieldtests.css sin navegador.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const css = read("fieldtests.css").replace(/\/\*[\s\S]*?\*\//g, "");

function rules(source = css) {
  const out = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = pattern.exec(source))) out.push({ selector: match[1].trim(), body: match[2] });
  return out;
}
const declarations = (body) =>
  body
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const at = d.indexOf(":");
      return { prop: d.slice(0, at).trim(), value: d.slice(at + 1).trim() };
    });
const block = (start) => {
  const at = css.indexOf(start);
  assert.ok(at >= 0, `falta ${start}`);
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(at, i + 1);
  }
  return "";
};

test("sin colores literales: todo sale de los tokens del tema", () => {
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), "colores hexadecimales");
  assert.ok(!/\b(rgba?|hsla?|hwb|lab|lch)\(/i.test(css), "colores rgb/hsl");
  assert.ok(!/:\s*(white|black|red|green|blue|gray|grey|orange|yellow)\s*;/i.test(css), "colores con nombre");
});

test("el color del texto solo usa tokens legibles", () => {
  const allowed = /^var\(--(ink|muted|gold-text|violet-text|ok|warn|danger|on-gold)\)$|^currentColor$|^inherit$/;
  for (const rule of rules())
    for (const { prop, value } of declarations(rule.body)) if (prop === "color") assert.match(value, allowed, `${rule.selector} { color: ${value} }`);
});

test("letra: en rem (escala con «Tamaño del texto») y nunca por debajo de 13 px", () => {
  for (const rule of rules()) {
    for (const { prop, value } of declarations(rule.body)) {
      if (prop !== "font-size" && prop !== "font") continue;
      assert.doesNotMatch(value, /\d(\.\d+)?px/, `${rule.selector}: ${value} (usa rem)`);
      for (const m of value.matchAll(/(\d*\.?\d+)rem/g)) assert.ok(Number(m[1]) >= 0.8125, `${rule.selector}: ${value}`);
    }
  }
});

test("zonas táctiles de al menos 44 px en los controles", () => {
  const minHeight = (selector) => {
    const rule = rules().find((r) => r.selector === selector);
    assert.ok(rule, `falta ${selector}`);
    const d = declarations(rule.body).find((x) => x.prop === "min-height" || x.prop === "height");
    assert.ok(d, `${selector} sin altura mínima`);
    return parseFloat(d.value);
  };
  for (const sel of [".ft-close", ".ft-check", ".ft-seg label", ".ft-controls .btn", ".ft-actions .btn", ".ft-go"]) assert.ok(minHeight(sel) >= 44, sel);
  assert.ok(minHeight(".ft-warn,\n.ft-stop") >= 88, "Aviso y Terminar son grandes");
});

test("el primer aviso pone el botón en amarillo con texto oscuro", () => {
  const rule = rules().find((r) => r.selector === '.ft-warn[data-count="1"]');
  assert.ok(rule);
  assert.match(rule.body, /background:\s*var\(--warn\)/);
  assert.match(rule.body, /color:\s*var\(--on-gold\)/);
  assert.match(css, /\.ft-ring-arc\s*\{[^}]*stroke-dashoffset:\s*calc\(1 - var\(--left/);
});

test("movimiento reducido: sin destellos ni pulsos (preferencia del sistema y de la app)", () => {
  const media = block("@media (prefers-reduced-motion: reduce)");
  for (const sel of [".ft-flash", ".ft-ring::before", ".ft-count b.beat", ".ft-level b.ft-levelup", ".share-img.in", "dialog.ft-stage[open]"])
    assert.ok(media.includes(sel), `@media sin ${sel}`);
  const app = rules()
    .flatMap((r) => r.selector.split(","))
    .map((x) => x.trim())
    .filter((x) => x.startsWith('html[data-motion="reduced"]'));
  for (const sel of [".ft-flash", ".ft-ring::before", ".ft-count b.beat", ".ft-level b.ft-levelup", ".share-img.in", "dialog.ft-stage[open]"])
    assert.ok(app.some((x) => x.endsWith(sel)), `data-motion sin ${sel}`);
  assert.match(css, /html\[data-contrast="high"\] dialog\.ft-stage/);
});

test("la hoja está enlazada antes de theme.css y precacheada por el service worker", () => {
  const html = read("index.html");
  const at = html.indexOf('href="./fieldtests.css"');
  assert.ok(at > 0 && at < html.indexOf('href="./theme.css"'));
  const sw = read("sw.js");
  for (const file of ["fieldtests.css", "fieldtests.js", "share.js"]) assert.match(sw, new RegExp(`'${file.replace(".", "\\.")}'`), file);
});
