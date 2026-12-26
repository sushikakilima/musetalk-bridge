/* Muse Talk service worker.
 * Strategi:
 * - App shell (HTML/CSS/JS/ikon/manifest): cache-first, supaya aplikasi
 *   tetap terbuka saat offline.
 * - Supabase (*.supabase.co): network-first, TANPA cache. Data chat harus
 *   selalu segar; saat offline kembalikan 503 JSON agar aplikasi
 *   menampilkan pesan error Bahasa Indonesia, bukan crash.
 * - Google Fonts: stale-while-revalidate, cache terpisah.
 * - Navigasi saat offline: index.html dari cache; bila cache kosong total,
 *   baru offline.html.
 * Versi cache HARUS dinaikkan tiap kali app shell berubah.
 */
const CACHE_NAME = "muse-talk-v11";
const FONT_CACHE = "muse-talk-fonts-v1";
// Avatar (avatars.js, ±3,6 MB) cache terpisah: TIDAK ikut terhapus saat versi
// app shell naik, supaya update aplikasi tidak mengunduh ulang GIF avatar.
// Naikkan versi ini hanya bila isi avatar berubah.
const AVATAR_CACHE = "muse-talk-avatars-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./offline.html"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== FONT_CACHE && key !== AVATAR_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function isSupabase(url) {
  // Termasuk Supabase self-hosted/proxy same-origin: data REST tidak
  // boleh masuk cache app shell, kalau tidak bacaan verifikasi basi.
  return url.hostname.endsWith(".supabase.co") || url.pathname.includes("/rest/v1/");
}

function isGoogleFont(url) {
  return (
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com"
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Supabase: network-first, tanpa cache. Offline -> 503 JSON.
  if (isSupabase(url)) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(JSON.stringify({ message: "offline" }), {
            status: 503,
            headers: { "Content-Type": "application/json" }
          })
      )
    );
    return;
  }

  // Google Fonts: stale-while-revalidate.
  if (isGoogleFont(url)) {
    event.respondWith(
      caches.open(FONT_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const network = fetch(request)
            .then((response) => {
              if (response.ok) cache.put(request, response.clone());
              return response;
            })
            .catch(() => cached);
          return cached || network;
        })
      )
    );
    return;
  }

  // Navigasi: cache-first index.html, fallback offline.html.
  if (request.mode === "navigate") {
    event.respondWith(
      caches
        .match("./index.html")
        .then((cached) => cached || fetch(request))
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("./offline.html"))
    );
    return;
  }

  // Aset same-origin (CSS/JS/ikon/manifest): cache-first.
  // avatars.js masuk AVATAR_CACHE agar selamat dari kenaikan versi app shell.
  if (url.origin === self.location.origin) {
    const targetCache = url.pathname.endsWith("/avatars.js") ? AVATAR_CACHE : CACHE_NAME;
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(targetCache).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // Cross-origin lain: langsung ke jaringan, tanpa cache.
});
