// Alimentación (estilos): legibilidad y coherencia con el tema. Revisa nutrition.css sin navegador.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const css = read("nutrition.css").replace(/\/\*[\s\S]*?\*\//g, "");

// Reglas «selector { declaraciones }» más internas (los @media quedan aplanados).
function rules() {
  const out = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = pattern.exec(css))) out.push({ selector: match[1].trim(), body: match[2] });
  return out;
}

const declarations = (body) => body.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
  const at = d.indexOf(":");
  return { prop: d.slice(0, at).trim(), value: d.slice(at + 1).trim() };
});

test("no hay colores literales: todo sale de los tokens del tema", () => {
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), "colores hexadecimales");
  assert.ok(!/\b(rgba?|hsla?|hwb|lab|lch)\(/i.test(css), "colores rgb/hsl");
  assert.ok(!/\b(white|black|red|green|blue|gray|grey|orange|yellow)\b\s*[;,)]/i.test(css.replace(/@keyframes[^{]*/g, "")), "colores con nombre");
});

test("el color del texto solo usa los tokens permitidos", () => {
  const allowed = /^var\(--(nutri-ink|nutri-muted|nutri-gold|nutri-violet|nutri-ok|nutri-warn|nutri-danger|ink|muted|gold-text|violet-text|ok|warn|danger|on-gold)\)$|^currentColor$|^inherit$/;
  for (const rule of rules()) {
    for (const { prop, value } of declarations(rule.body)) {
      if (prop === "color") assert.match(value, allowed, `${rule.selector} { color: ${value} }`);
    }
  }
});

test("los tokens --nutri-* de texto apuntan a los del tema", () => {
  assert.match(css, /--nutri-ink:\s*var\(--ink\)/);
  assert.match(css, /--nutri-muted:\s*var\(--muted\)/);
  assert.match(css, /--nutri-gold:\s*var\(--gold-text\)/);
  assert.match(css, /--nutri-violet:\s*var\(--violet-text\)/);
});

test("tipografía: rem, mínimo 13 px y 12 px solo en etiquetas cortas en mayúsculas", () => {
  for (const rule of rules()) {
    const list = declarations(rule.body);
    const upper = list.some((d) => d.prop === "text-transform" && d.value === "uppercase");
    for (const { prop, value } of list) {
      if (prop !== "font-size") continue;
      if (/^max\(0\.8125rem,\s*13px\)$/.test(value)) continue;
      if (/^clamp\(/.test(value)) {
        const min = parseFloat((/clamp\(\s*([\d.]+)rem/.exec(value) || [])[1]);
        assert.ok(min >= 1.5, `${rule.selector}: ${value}`);
        continue;
      }
      const rem = /^([\d.]+)rem$/.exec(value);
      assert.ok(rem, `${rule.selector}: el tamaño debe ir en rem (${value})`);
      const size = parseFloat(rem[1]);
      assert.ok(size >= 0.75, `${rule.selector}: ${value} es demasiado pequeño`);
      if (size < 0.8125) assert.ok(upper, `${rule.selector}: 12 px solo para etiquetas en mayúsculas`);
    }
  }
});

test("los botones en mayúsculas no bajan de 13 px y llevan un espaciado moderado", () => {
  const rule = rules().find((r) => r.selector === ".nutrition .fx-btn");
  assert.ok(rule, "regla de los botones de Alimentación");
  const size = declarations(rule.body).find((d) => d.prop === "font-size");
  assert.ok(size && parseFloat(size.value) >= 0.8125);
  const spacing = declarations(rule.body).find((d) => d.prop === "letter-spacing");
  assert.ok(spacing && parseFloat(spacing.value) <= 0.12, "espaciado moderado");
  const small = rules().find((r) => r.selector === ".nutrition .fx-btn.nutri-btn-small");
  assert.ok(small);
  const smallSize = declarations(small.body).find((d) => d.prop === "font-size");
  assert.ok(!smallSize || parseFloat(smallSize.value) >= 0.8125);
});

test("el texto no se atenúa con opacidad (solo adornos sin texto)", () => {
  for (const rule of rules()) {
    for (const { prop, value } of declarations(rule.body)) {
      if (prop !== "opacity") continue;
      const n = Number(value);
      if (Number.isFinite(n) && n > 0 && n < 0.9) assert.match(rule.selector, /nutri-bar-water/, `${rule.selector}: opacity ${value}`);
    }
  }
});

test("todas las variables que se usan existen en el tema, en style.css o en nutrition.css", () => {
  const known = new Set();
  for (const file of ["theme.css", "style.css", "nutrition.css"]) {
    for (const m of read(file).matchAll(/(--[a-z0-9-]+)\s*:/gi)) known.add(m[1]);
  }
  const used = new Set();
  for (const m of css.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) used.add(m[1]);
  const missing = [...used].filter((name) => !known.has(name));
  assert.deepEqual(missing, []);
});

test("las superficies de vidrio no se anidan y el texto largo respeta el ancho de lectura", () => {
  const js = read("nutrition.js");
  // Ningún .fx-glass dentro de otro .fx-glass en las plantillas: solo la cabecera y las comidas del plan.
  const glass = (js.match(/fx-glass/g) || []).length;
  assert.ok(glass >= 1 && glass <= 4, `usos de fx-glass: ${glass}`);
  assert.match(css, /max-width:\s*(68ch|min\(68ch)/, "ancho de lectura limitado");
});

test("hay reglas de movimiento reducido y de contraste alto", () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /html\[data-motion="reduced"\]/);
  assert.match(css, /html\[data-contrast="high"\]/);
});

test("responsive: nada con anchura mínima fija mayor que la pantalla más estrecha (320 px)", () => {
  for (const rule of rules()) {
    for (const { prop, value } of declarations(rule.body)) {
      if (prop !== "min-width") continue;
      const px = /^([\d.]+)px$/.exec(value);
      const rem = /^([\d.]+)rem$/.exec(value);
      const width = px ? parseFloat(px[1]) : rem ? parseFloat(rem[1]) * 16 : 0;
      // Las tablas se desplazan dentro de su región; el resto debe caber en 320 px menos márgenes.
      if (/nutri-table|nutri-week-table/.test(rule.selector)) continue;
      assert.ok(width <= 280, `${rule.selector}: min-width ${value}`);
    }
  }
});
