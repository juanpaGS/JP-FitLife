/* FitLife — Service Worker (PWA estática, offline-first).
 *
 * - Todas las URLs se resuelven contra el scope del SW, así funciona igual en
 *   http://localhost:8080/ que en https://usuario.github.io/repo/ (subruta).
 * - CACHE_VERSION, CORE y OPTIONAL los genera `node tools/update-sw.mjs`
 *   (versión = hash del contenido): no se editan a mano.
 */
'use strict';

const CACHE_VERSION = 'v571ae0dd8a'; // generado por tools/update-sw.mjs
const CACHE_PREFIX = 'fitlife-' + self.registration.scope + '-';
const PRECACHE = `${CACHE_PREFIX}precache-${CACHE_VERSION}`;
const RUNTIME = `${CACHE_PREFIX}runtime-${CACHE_VERSION}`;

// Imprescindibles: si alguno falla, la instalación se aborta y se reintenta
// en la siguiente visita (nunca queda una caché a medias activa).
// <generated:core>
const CORE = [
  './',
  'index.html',
  'app.js',
  'body.js',
  'charts.js',
  'checkin.js',
  'dialog.js',
  'fieldtests.css',
  'fieldtests.js',
  'foodtext.js',
  'football-ui.js',
  'football.css',
  'football.js',
  'format.js',
  'forms.js',
  'icons.js',
  'insights.js',
  'merge.js',
  'meta.js',
  'motion.js',
  'nutrition.css',
  'nutrition.js',
  'panel.js',
  'planner.js',
  'profile.js',
  'progress.js',
  'reminder.js',
  'scanner.js',
  'share.js',
  'shell.js',
  'shopping.js',
  'state.js',
  'storage.js',
  'style.css',
  'theme.css',
  'tour.js',
  'training.css',
  'training.js',
  'ui.js',
  'update.js',
  'manifest.webmanifest',
  'assets/display.ttf',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];
// </generated:core>

// Opcionales: se cachean solo si existen (un 404 se ignora sin romper nada).
// <generated:optional>
const OPTIONAL = [
  'assets/hero.webp',
  'assets/logo.svg',
  'assets/meal.webp',
  'assets/exercises/Band_Assisted_Pull-Up-0.jpg',
  'assets/exercises/Band_Assisted_Pull-Up-1.jpg',
  'assets/exercises/Band_Hip_Adductions-0.jpg',
  'assets/exercises/Band_Hip_Adductions-1.jpg',
  'assets/exercises/Barbell_Ab_Rollout-0.jpg',
  'assets/exercises/Barbell_Ab_Rollout-1.jpg',
  'assets/exercises/Barbell_Bench_Press_-_Medium_Grip-0.jpg',
  'assets/exercises/Barbell_Bench_Press_-_Medium_Grip-1.jpg',
  'assets/exercises/Barbell_Hip_Thrust-0.jpg',
  'assets/exercises/Barbell_Hip_Thrust-1.jpg',
  'assets/exercises/Barbell_Shoulder_Press-0.jpg',
  'assets/exercises/Barbell_Shoulder_Press-1.jpg',
  'assets/exercises/Barbell_Squat-0.jpg',
  'assets/exercises/Barbell_Squat-1.jpg',
  'assets/exercises/Barbell_Walking_Lunge-0.jpg',
  'assets/exercises/Barbell_Walking_Lunge-1.jpg',
  'assets/exercises/Bent_Over_Barbell_Row-0.jpg',
  'assets/exercises/Bent_Over_Barbell_Row-1.jpg',
  'assets/exercises/Butt_Lift_Bridge-0.jpg',
  'assets/exercises/Butt_Lift_Bridge-1.jpg',
  'assets/exercises/Calf_Press_On_The_Leg_Press_Machine-0.jpg',
  'assets/exercises/Calf_Press_On_The_Leg_Press_Machine-1.jpg',
  'assets/exercises/Dead_Bug-0.jpg',
  'assets/exercises/Dead_Bug-1.jpg',
  'assets/exercises/Dumbbell_Bench_Press-0.jpg',
  'assets/exercises/Dumbbell_Bench_Press-1.jpg',
  'assets/exercises/Dumbbell_Rear_Lunge-0.jpg',
  'assets/exercises/Dumbbell_Rear_Lunge-1.jpg',
  'assets/exercises/Dumbbell_Step_Ups-0.jpg',
  'assets/exercises/Dumbbell_Step_Ups-1.jpg',
  'assets/exercises/Face_Pull-0.jpg',
  'assets/exercises/Face_Pull-1.jpg',
  'assets/exercises/Farmers_Walk-0.jpg',
  'assets/exercises/Farmers_Walk-1.jpg',
  'assets/exercises/Floor_Glute-Ham_Raise-0.jpg',
  'assets/exercises/Floor_Glute-Ham_Raise-1.jpg',
  'assets/exercises/Front_Squat_Clean_Grip-0.jpg',
  'assets/exercises/Front_Squat_Clean_Grip-1.jpg',
  'assets/exercises/Goblet_Squat-0.jpg',
  'assets/exercises/Goblet_Squat-1.jpg',
  'assets/exercises/Inverted_Row-0.jpg',
  'assets/exercises/Inverted_Row-1.jpg',
  'assets/exercises/Kettlebell_One-Legged_Deadlift-0.jpg',
  'assets/exercises/Kettlebell_One-Legged_Deadlift-1.jpg',
  'assets/exercises/Leg_Press-0.jpg',
  'assets/exercises/Leg_Press-1.jpg',
  'assets/exercises/Lying_Leg_Curls-0.jpg',
  'assets/exercises/Lying_Leg_Curls-1.jpg',
  'assets/exercises/Monster_Walk-0.jpg',
  'assets/exercises/Monster_Walk-1.jpg',
  'assets/exercises/One-Arm_Dumbbell_Row-0.jpg',
  'assets/exercises/One-Arm_Dumbbell_Row-1.jpg',
  'assets/exercises/One-Arm_Kettlebell_Swings-0.jpg',
  'assets/exercises/One-Arm_Kettlebell_Swings-1.jpg',
  'assets/exercises/Pallof_Press-0.jpg',
  'assets/exercises/Pallof_Press-1.jpg',
  'assets/exercises/Plank-0.jpg',
  'assets/exercises/Plank-1.jpg',
  'assets/exercises/Pushups-0.jpg',
  'assets/exercises/Pushups-1.jpg',
  'assets/exercises/Romanian_Deadlift-0.jpg',
  'assets/exercises/Romanian_Deadlift-1.jpg',
  'assets/exercises/Seated_Calf_Raise-0.jpg',
  'assets/exercises/Seated_Calf_Raise-1.jpg',
  'assets/exercises/Side_Bridge-0.jpg',
  'assets/exercises/Side_Bridge-1.jpg',
  'assets/exercises/Single_Leg_Glute_Bridge-0.jpg',
  'assets/exercises/Single_Leg_Glute_Bridge-1.jpg',
  'assets/exercises/Split_Squat_with_Dumbbells-0.jpg',
  'assets/exercises/Split_Squat_with_Dumbbells-1.jpg',
  'assets/exercises/Standing_Cable_Wood_Chop-0.jpg',
  'assets/exercises/Standing_Cable_Wood_Chop-1.jpg',
  'assets/exercises/Standing_Calf_Raises-0.jpg',
  'assets/exercises/Standing_Calf_Raises-1.jpg',
  'assets/exercises/Sumo_Deadlift-0.jpg',
  'assets/exercises/Sumo_Deadlift-1.jpg',
  'assets/exercises/Thigh_Adductor-0.jpg',
  'assets/exercises/Thigh_Adductor-1.jpg',
  'icons/favicon-32.png',
  'icons/icon-maskable-192.png',
  'vendor/zxing-wasm/es/reader/index.js',
  'vendor/zxing-wasm/es/share.js',
  'vendor/zxing-wasm/reader/zxing_reader.wasm',
];
// </generated:optional>

const scopeUrl = (path) => new URL(path, self.registration.scope).href;
const INDEX_URL = scopeUrl('index.html');

async function precache() {
  const cache = await caches.open(PRECACHE);
  // cache: 'reload' evita guardar copias viejas del caché HTTP del navegador.
  const fresh = (path) => new Request(scopeUrl(path), { cache: 'reload' });

  await cache.addAll(CORE.map(fresh));

  await Promise.all(
    OPTIONAL.map(async (path) => {
      try {
        const res = await fetch(fresh(path));
        if (res.ok) await cache.put(scopeUrl(path), res);
      } catch (_) {
        /* ausente u offline: se cacheará en runtime si alguna vez se pide */
      }
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PRECACHE, RUNTIME]);
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && !keep.has(k))
          .map((k) => caches.delete(k))
      );
      // Controla la página que registró el SW sin exigir una segunda carga.
      await self.clients.claim();
    })()
  );
});

// Permite a la app forzar la activación: registration.waiting.postMessage('SKIP_WAITING')
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING' || (event.data && event.data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});

// Cache-first también para el HTML: así index.html y sus scripts son siempre
// del mismo release. Las actualizaciones llegan al subir CACHE_VERSION.
async function handleNavigation(request) {
  const cache = await caches.open(PRECACHE);
  const cached =
    (await cache.match(request, { ignoreSearch: true })) || (await cache.match(INDEX_URL));
  if (cached) return cached;
  try {
    return await fetch(request);
  } catch (_) {
    return new Response('Sin conexión', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function handleAsset(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  if (cached) return cached; // offline-first: sirve la caché de inmediato

  try {
    const res = await fetch(request);
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(RUNTIME).then((c) => c.put(request, copy)).catch(() => {});
    }
    return res;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // no tocar terceros
  if (!url.href.startsWith(self.registration.scope)) return; // fuera de scope
  if (request.headers.has('range')) return; // deja pasar streaming parcial

  event.respondWith(
    request.mode === 'navigate' ? handleNavigation(request) : handleAsset(request)
  );
});
