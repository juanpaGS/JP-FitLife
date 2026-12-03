// Escáner de códigos de barras (scanner.js): validación de códigos, mensajes de error
// de cámara y lectura real con el zxing-wasm guardado en vendor/ (sin red).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  normalizeFormat, gtinCheckOk, expandUpcE, validRetailBarcode, platformOf, cameraErrorInfo,
  openScanner, closeScanner, isScannerOpen
} from "../scanner.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ZX_JS = ROOT + "vendor/zxing-wasm/es/reader/index.js";
const ZX_WASM = ROOT + "vendor/zxing-wasm/reader/zxing_reader.wasm";

// --- Formatos y dígito de control ---------------------------------------------------

test("normalizeFormat entiende los nombres de BarcodeDetector y de zxing", () => {
  assert.equal(normalizeFormat("ean_13"), "ean_13");
  assert.equal(normalizeFormat("EAN13"), "ean_13");
  assert.equal(normalizeFormat("EAN-13"), "ean_13");
  assert.equal(normalizeFormat("EAN8"), "ean_8");
  assert.equal(normalizeFormat("UPC-A"), "upc_a");
  assert.equal(normalizeFormat("upce"), "upc_e");
  assert.equal(normalizeFormat("qr_code"), "");
  assert.equal(normalizeFormat(undefined), "");
  assert.equal(normalizeFormat(null), "");
});

test("gtinCheckOk comprueba el dígito de control de EAN-13, EAN-8 y UPC-A", () => {
  assert.equal(gtinCheckOk("4006381333931"), true, "EAN-13");
  assert.equal(gtinCheckOk("8410076472960"), true, "EAN-13 español");
  assert.equal(gtinCheckOk("96385074"), true, "EAN-8");
  assert.equal(gtinCheckOk("036000291452"), true, "UPC-A");
  assert.equal(gtinCheckOk("4006381333932"), false, "control erróneo");
  assert.equal(gtinCheckOk("96385075"), false);
  assert.equal(gtinCheckOk("036000291453"), false);
  assert.equal(gtinCheckOk("1234567"), false, "longitud no válida");
  assert.equal(gtinCheckOk("400638133393a"), false, "letras");
  assert.equal(gtinCheckOk(""), false);
  assert.equal(gtinCheckOk(null), false);
});

test("expandUpcE pasa UPC-E a UPC-A según el último dígito", () => {
  assert.equal(expandUpcE("01234565"), "012345000065", "último dígito 5-9");
  assert.equal(expandUpcE("04252614"), "042100005264", "último dígito 0-2");
  assert.equal(gtinCheckOk(expandUpcE("01234565")), true);
  assert.equal(gtinCheckOk(expandUpcE("04252614")), true);
  assert.equal(expandUpcE("21234565"), "", "solo sistemas 0 y 1");
  assert.equal(expandUpcE("0123456"), "", "longitud");
  assert.equal(expandUpcE("0123456a"), "");
});

test("expandUpcE con último dígito 3 y 4", () => {
  // d = 123 45 3 → 123 00000 45 ; d = 1234 5 4 → 1234 00000 5
  assert.equal(expandUpcE("01234530").slice(1, 11), "1230000045");
  assert.equal(expandUpcE("01234540").slice(1, 11), "1234000005");
});

test("validRetailBarcode acepta solo códigos de producto con control correcto", () => {
  assert.equal(validRetailBarcode("4006381333931", "ean_13"), "4006381333931");
  assert.equal(validRetailBarcode("4006381333931", "EAN13"), "4006381333931");
  assert.equal(validRetailBarcode(" 4006381333931 ", ""), "4006381333931", "espacios");
  assert.equal(validRetailBarcode("4006-3813-33931"), "4006381333931", "guiones");
  assert.equal(validRetailBarcode("96385074", "ean_8"), "96385074");
  assert.equal(validRetailBarcode("96385074"), "96385074", "EAN-8 sin formato");
  assert.equal(validRetailBarcode("036000291452", "upc_a"), "036000291452");
  assert.equal(validRetailBarcode("0036000291452", "upc_a"), "036000291452", "UPC-A con 0 delante");
  assert.equal(validRetailBarcode("01234565", "upc_e"), "012345000065", "UPC-E se expande");
  assert.equal(validRetailBarcode("01234565", "UPCE"), "012345000065");
  assert.equal(validRetailBarcode("04252614"), "042100005264", "8 dígitos que no son EAN-8 se prueban como UPC-E");
  assert.equal(validRetailBarcode("01234565"), "01234565", "sin formato, un EAN-8 válido se queda como EAN-8");
});

test("validRetailBarcode rechaza códigos erróneos o de otro tipo", () => {
  assert.equal(validRetailBarcode("4006381333932", "ean_13"), "", "control erróneo");
  assert.equal(validRetailBarcode("4006381333931", "ean_8"), "", "longitud distinta al formato");
  assert.equal(validRetailBarcode("1036000291452", "upc_a"), "", "13 dígitos sin 0 delante");
  assert.equal(validRetailBarcode("01234566", "upc_e"), "", "UPC-E con control erróneo");
  assert.equal(validRetailBarcode("https://example.com", "qr_code"), "");
  assert.equal(validRetailBarcode("ABC123", ""), "");
  assert.equal(validRetailBarcode("12345", ""), "", "longitud");
  assert.equal(validRetailBarcode("400638133393100", ""), "", "demasiado largo");
  assert.equal(validRetailBarcode("", "ean_13"), "");
  assert.equal(validRetailBarcode(null), "");
  assert.equal(validRetailBarcode(undefined), "");
  assert.equal(validRetailBarcode({ text: "4006381333931" }), "", "objetos no");
});

// --- Plataforma y errores de cámara -------------------------------------------------

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36";

test("platformOf distingue iPhone/iPad, Mac y otros", () => {
  assert.equal(platformOf({ userAgent: IPHONE, maxTouchPoints: 5 }), "ios");
  assert.equal(platformOf({ userAgent: MAC, maxTouchPoints: 5 }), "ios", "iPad en modo escritorio");
  assert.equal(platformOf({ userAgent: MAC, maxTouchPoints: 0 }), "mac");
  assert.equal(platformOf({ userAgent: ANDROID, maxTouchPoints: 5 }), "other");
  assert.equal(platformOf(undefined), "other");
  assert.equal(platformOf({}), "other");
});

const err = (name) => Object.assign(new Error(name), { name });

test("cameraErrorInfo: contexto inseguro y sin soporte", () => {
  const insecure = cameraErrorInfo(null, { secure: false, mediaDevices: true });
  assert.equal(insecure.code, "insecure");
  assert.match(insecure.message, /https/);
  assert.equal(cameraErrorInfo("insecure", {}).code, "insecure");
  // La falta de https manda aunque también falte mediaDevices (en http no existe).
  assert.equal(cameraErrorInfo(null, { secure: false, mediaDevices: false }).code, "insecure");
  assert.equal(cameraErrorInfo(null, { secure: true, mediaDevices: false }).code, "unsupported");
  assert.equal(cameraErrorInfo("unsupported", {}).code, "unsupported");
});

test("cameraErrorInfo: permiso denegado explica cómo activarlo en cada plataforma", () => {
  const ios = cameraErrorInfo(err("NotAllowedError"), { secure: true, mediaDevices: true, platform: "ios" });
  assert.equal(ios.code, "denied");
  assert.match(ios.help, /iPhone/);
  assert.match(ios.help, /Ajustes/);
  assert.match(ios.help, /Cámara/);
  assert.match(ios.help, /pantalla de inicio/);
  const mac = cameraErrorInfo(err("NotAllowedError"), { secure: true, mediaDevices: true, platform: "mac" });
  assert.match(mac.help, /Mac/);
  assert.match(mac.help, /Privacidad/);
  const other = cameraErrorInfo(err("NotAllowedError"), { platform: "other" });
  assert.match(other.help, /ajustes del sitio/);
  assert.equal(cameraErrorInfo(err("NotAllowedError"), {}).help, other.help, "plataforma desconocida");
  assert.equal(cameraErrorInfo(err("SecurityError"), {}).code, "denied");
  assert.equal(cameraErrorInfo(err("PermissionDeniedError"), {}).code, "denied");
  assert.equal(ios.retry, false, "reintentar no sirve hasta cambiar el permiso");
});

test("cameraErrorInfo: sin cámara, ocupada, lector y desconocido", () => {
  assert.equal(cameraErrorInfo(err("NotFoundError"), {}).code, "nocamera");
  assert.equal(cameraErrorInfo(err("DevicesNotFoundError"), {}).code, "nocamera");
  assert.equal(cameraErrorInfo(err("OverconstrainedError"), {}).code, "nocamera");
  const busy = cameraErrorInfo(err("NotReadableError"), {});
  assert.equal(busy.code, "busy");
  assert.equal(busy.retry, true);
  assert.equal(cameraErrorInfo(err("AbortError"), {}).code, "busy");
  const lib = cameraErrorInfo("library", {});
  assert.equal(lib.code, "library");
  assert.equal(lib.retry, true);
  assert.match(lib.message, /conexión/);
  assert.equal(cameraErrorInfo(new Error("raro"), {}).code, "unknown");
  assert.equal(cameraErrorInfo(undefined, undefined).code, "unknown");
  assert.equal(cameraErrorInfo(42, {}).code, "unknown");
});

test("cameraErrorInfo: todos los mensajes ofrecen escribir el código a mano", () => {
  const cases = [
    cameraErrorInfo(null, { secure: false }),
    cameraErrorInfo(null, { mediaDevices: false }),
    cameraErrorInfo(err("NotAllowedError"), { platform: "ios" }),
    cameraErrorInfo(err("NotFoundError"), {}),
    cameraErrorInfo(err("NotReadableError"), {}),
    cameraErrorInfo("library", {}),
    cameraErrorInfo(new Error("x"), {})
  ];
  const codes = new Set();
  for (const info of cases) {
    codes.add(info.code);
    assert.equal(typeof info.title, "string");
    assert.ok(info.title.length > 5 && info.message.length > 10, info.code);
    assert.match(info.manual, /escribe/i, info.code);
    assert.match(info.manual, /Código de barras/, info.code);
    assert.equal(typeof info.retry, "boolean");
    assert.equal(typeof info.help, "string");
    assert.ok(!/undefined|null/.test(info.title + info.message + info.help + info.manual), info.code);
  }
  assert.equal(codes.size, cases.length, "cada caso tiene su propio código");
});

test("sin DOM, openScanner no hace nada y closeScanner es seguro", () => {
  assert.equal(openScanner({ onDetect() {} }), null);
  assert.equal(isScannerOpen(), false);
  assert.doesNotThrow(() => closeScanner("navigation"));
});

// --- Lectura real con zxing-wasm (vendor/) --------------------------------------------

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((p) => p.replace(/./g, (c) => (c === "0" ? "1" : "0")));
const G = R.map((p) => p.split("").reverse().join(""));
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function ean13Bits(code) {
  const d = code.split("").map(Number);
  let bits = "101";
  for (let i = 1; i <= 6; i++) bits += (PARITY[d[0]][i - 1] === "L" ? L : G)[d[i]];
  bits += "01010";
  for (let i = 7; i <= 12; i++) bits += R[d[i]];
  return bits + "101";
}
function ean8Bits(code) {
  const d = code.split("").map(Number);
  let bits = "101";
  for (let i = 0; i < 4; i++) bits += L[d[i]];
  bits += "01010";
  for (let i = 4; i < 8; i++) bits += R[d[i]];
  return bits + "101";
}
// Imagen RGBA (como ImageData) con las barras negras sobre blanco.
function barcodeImage(bits, scale = 3, height = 80, quiet = 12) {
  const width = (bits.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] !== "1") continue;
    for (let x = (quiet + i) * scale; x < (quiet + i + 1) * scale; x++) {
      for (let y = 10; y < height - 10; y++) {
        const o = (y * width + x) * 4;
        data[o] = data[o + 1] = data[o + 2] = 0;
      }
    }
  }
  return { width, height, data };
}

const hasVendor = existsSync(ZX_JS) && existsSync(ZX_WASM);

test("zxing-wasm de vendor/ lee EAN-13 y EAN-8 sin red", { skip: !hasVendor && "falta vendor/zxing-wasm" }, async () => {
  const zx = await import(pathToFileURL(ZX_JS).href);
  // En Node se le pasa el .wasm local; en el navegador lo pide al propio sitio (locateFile).
  await zx.prepareZXingModule({ overrides: { wasmBinary: readFileSync(ZX_WASM) }, fireImmediately: true });
  const options = { formats: ["EAN13", "EAN8", "UPCA", "UPCE"], tryHarder: true, maxNumberOfSymbols: 1 };

  const r13 = await zx.readBarcodes(barcodeImage(ean13Bits("8410076472960")), options);
  assert.equal(r13.length, 1);
  assert.equal(validRetailBarcode(r13[0].text, r13[0].format), "8410076472960");

  const r8 = await zx.readBarcodes(barcodeImage(ean8Bits("96385074")), options);
  assert.equal(r8.length, 1);
  assert.equal(validRetailBarcode(r8[0].text, r8[0].format), "96385074");

  const blank = barcodeImage("");
  assert.deepEqual(await zx.readBarcodes(blank, options), [], "imagen vacía: nada");
});

test("la licencia de zxing-wasm acompaña a la librería", { skip: !hasVendor && "falta vendor/zxing-wasm" }, () => {
  const license = readFileSync(ROOT + "vendor/zxing-wasm/LICENSE", "utf8");
  assert.match(license, /MIT License/);
  // El .wasm se compila de zxing-cpp (Apache-2.0): su licencia también viaja con él.
  const cpp = readFileSync(ROOT + "vendor/zxing-wasm/LICENSE-zxing-cpp", "utf8");
  assert.match(cpp, /Apache License\s+Version 2\.0/);
});
