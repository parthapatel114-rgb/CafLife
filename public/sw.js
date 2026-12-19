// Each deployment keeps one complete, immutable offline shell.
const CACHE =
  "caffeine-shell-v27-" + (new URL(self.location.href).searchParams.get("build") || "local");
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const response = await fetch("/", { cache: "reload", credentials: "omit" });
      if (
        !response.ok ||
        response.redirected ||
        !response.headers.get("content-type")?.includes("text/html")
      )
        throw Error("Missing app shell");
      const html = await response.clone().text();
      const files = new Set([
        "/manifest.webmanifest",
        "/icon-192.png",
        "/icon-512.png",
        "/icon.svg",
        "/apple-touch-icon.png",
      ]);
      for (const [, path] of html.matchAll(
        /(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css|woff2)(?:\?[^"]*)?)"/g,
      )) {
        files.add(path.replaceAll("&amp;", "&"));
      }
      if (!Array.from(files).some((f) => f.includes(".js")))
        throw Error("Missing application scripts");
      await cache.addAll(Array.from(files));
      await cache.put("/", response);
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("caffeine-shell-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("message", (event) => {
  if (event.data === "ACTIVATE_UPDATE") self.skipWaiting();
});
self.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("rsc"))
    return;
  if (request.mode === "navigate" && url.pathname === "/" && !url.search) {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match("/")));
  } else if (
    url.pathname.startsWith("/_next/static/") ||
    /^\/(icon[^/]*|apple-touch-icon\.png|manifest\.webmanifest)$/.test(url.pathname)
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        return (await cache.match(request)) || fetch(request);
      })(),
    );
  }
});
