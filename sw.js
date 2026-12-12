// Sourdough Bake Timer - offline support.
// After the app has been opened once with a connection, this keeps a copy of
// the page (and the Firebase scripts) on the device so it opens with no wifi.
// Online: always tries the network first, so new versions show up as soon as
// they are published. Offline (or a very slow connection): uses the saved copy.
const CACHE = "sourdough-timer-v2.36";
const NETWORK_WAIT_MS = 4000;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // Save a copy of the page right away, so offline works after the very first visit.
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(
    [self.registration.scope, self.registration.scope + "index.html", self.registration.scope + "Sourdough_Bread.html"]
      .map((u) => cache.add(new Request(u, { cache: "reload" })).catch(() => {}))
  )));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    fetch(request).then((res) => { clearTimeout(timer); resolve(res); }, (err) => { clearTimeout(timer); reject(err); });
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Firebase's live database traffic is not cached (the app keeps its own
  // data on the device and syncs again when a connection returns).
  if (url.hostname.endsWith("firebaseio.com") || url.hostname.endsWith("firebasedatabase.app")) return;

  const isPage = req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html");
  const sameOrigin = url.origin === self.location.origin;
  const isFirebaseLib = url.hostname === "www.gstatic.com" && url.pathname.includes("/firebasejs/");

  if (isPage && sameOrigin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetchWithTimeout(req, NETWORK_WAIT_MS);
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      } catch (e) {
        const hit = (await cache.match(req, { ignoreSearch: true })) ||
                    (await cache.match(self.registration.scope, { ignoreSearch: true })) ||
                    (await cache.match(self.registration.scope + "index.html", { ignoreSearch: true })) ||
                    (await cache.match(self.registration.scope + "Sourdough_Bread.html", { ignoreSearch: true }));
        if (hit) return hit;
        throw e;
      }
    })());
    return;
  }

  if (isFirebaseLib || sameOrigin) {
    // Scripts / icons: use the saved copy if there is one, and refresh it quietly.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      const refresh = fetch(req).then((res) => { if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone()); return res; }).catch(() => null);
      if (hit) return hit;
      const res = await refresh;
      if (res) return res;
      return Response.error();
    })());
  }
});
