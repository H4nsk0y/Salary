const CACHE_PREFIX = "alvisa-pwa";
const CACHE_VERSION = "v9";
const STATIC_CACHE = `${CACHE_PREFIX}-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}-runtime-${CACHE_VERSION}`;
const OFFLINE_URL = new URL("./offline.html", self.registration.scope).href;
const CORE_ASSETS = [
  OFFLINE_URL,
  new URL("./js/offline.js?v=20261203-1", self.registration.scope).href,
  new URL("./js/features/offlineTimesheets.js", self.registration.scope).href,
  new URL("./js/features/timesheetValues.js", self.registration.scope).href,
  new URL("./js/features/employeeProfileOptions.js", self.registration.scope).href,
  new URL("./js/features/festiveBootstrap.js", self.registration.scope).href,
  new URL("./js/config.js", self.registration.scope).href,
  new URL("./vendor/supabase/supabase-js-2.120.0.min.js", self.registration.scope).href,
  new URL("./manifest.webmanifest", self.registration.scope).href,
  new URL("./images/app-icon-192.png", self.registration.scope).href,
  new URL("./images/app-icon-512.png", self.registration.scope).href,
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(CORE_ASSETS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && ![STATIC_CACHE, RUNTIME_CACHE].includes(key))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function networkFirst(request, event) {
  // An explicitly opened saved copy must not wait on every cached JS dependency.
  const client = event?.clientId ? await self.clients.get(event.clientId) : null;
  const clientUrl = client ? new URL(client.url) : null;
  if (!self.navigator.onLine || clientUrl?.searchParams.has("cached-page") || clientUrl?.pathname.endsWith("/offline.html")) {
    const cached = await caches.match(request);
    if (cached) return cached;
  }
  const download = fetch(request, { cache: "no-cache" }).then(async (response) => {
    if (response?.ok) {
      try {
        const cache = await caches.open(RUNTIME_CACHE);
        await cache.put(request, response.clone());
      } catch { /* A cache failure must not discard a successful response. */ }
    }
    return response;
  });
  event?.waitUntil(download.catch(() => {}));
  let timer;
  try {
    return await Promise.race([download, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("ASSET_TIMEOUT")), 8000);
    })]);
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    // Without a cached asset, let the original request finish instead of breaking a slow first visit.
    return download;
  } finally {
    clearTimeout(timer);
  }
}

async function handleNavigation(request, event) {
  const key = new URL(request.url);
  const cachedOnly = key.searchParams.has("cached-page");
  key.search = "";
  if (cachedOnly) {
    const cached = await caches.match(key.href);
    if (cached) {
      const savedAt = cached.headers.get("X-Alvisa-Saved-At") || "";
      const html = (await cached.text()).replace(/<html\b/i, `<html data-cached-at="${savedAt}"`);
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
  }
  const download = fetch(request, { cache: "no-cache" }).then(async (response) => {
    if (response.ok && response.headers.get("Content-Type")?.includes("text/html")) {
      try {
        const headers = new Headers(response.headers);
        headers.set("X-Alvisa-Saved-At", new Date().toISOString());
        const stored = new Response(await response.clone().blob(), { status: 200, headers });
        await (await caches.open(RUNTIME_CACHE)).put(key.href, stored);
      } catch { /* Optional cache must not discard a successful navigation. */ }
    }
    return response;
  });
  event.waitUntil(download.catch(() => {}));
  let timer;
  try {
    const response = await Promise.race([download, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("PAGE_TIMEOUT")), 8000);
    })]);
    if (response.ok) return response;
    return (await caches.match(OFFLINE_URL)) || response;
  } catch {
    return caches.match(OFFLINE_URL);
  } finally {
    clearTimeout(timer);
  }
}

function isVersionedMedia(request, url) {
  return /\/images\/festive-ded-moroz-(72|144|216)\.webp$/.test(url.pathname) ||
    /\/images\/festive-loader-v1\.webp$/.test(url.pathname) ||
    /\/media\/(almost-here|festive-new-year)-160k\.mp3$/.test(url.pathname) ||
    /\/media\/festive-(perry-como|let-it-snow|rockin-around|jingle-bells|mariah-carey)-96k\.mp3$/.test(url.pathname) ||
    (["image", "font"].includes(request.destination) && /\/(images|fonts)\//.test(url.pathname) && url.searchParams.has("v"));
}

async function cachedMedia(request, event) {
  const cache = await caches.open(RUNTIME_CACHE);
  const headers = new Headers(request.headers);
  headers.delete("range");
  const fullRequest = new Request(request, { headers });
  const cached = (await cache.match(fullRequest)) || (await caches.match(fullRequest));
  if (cached) {
    const range = request.headers.get("range");
    if (!range) return cached;
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return fetch(request);
    const data = await cached.arrayBuffer();
    const size = data.byteLength;
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    const responseHeaders = new Headers(cached.headers);
    responseHeaders.delete("Content-Encoding");
    responseHeaders.set("Accept-Ranges", "bytes");
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) {
      responseHeaders.set("Content-Range", `bytes */${size}`);
      responseHeaders.set("Content-Length", "0");
      return new Response(null, { status: 416, headers: responseHeaders });
    }
    responseHeaders.set("Content-Range", `bytes ${start}-${end}/${size}`);
    responseHeaders.set("Content-Length", String(end - start + 1));
    return new Response(data.slice(start, end + 1), { status: 206, headers: responseHeaders });
  }
  // Stream the first full response immediately; cache a clone in the background.
  // Partial (206) responses must never replace a complete audio file in Cache Storage.
  const response = await fetch(fullRequest);
  if (response.status === 200) event.waitUntil(cache.put(fullRequest, response.clone()).catch(() => {}));
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request, event));
    return;
  }

  if (isVersionedMedia(request, url) || url.pathname.endsWith("/vendor/supabase/supabase-js-2.120.0.min.js")) {
    event.respondWith(cachedMedia(request, event).catch(() => fetch(request)));
    return;
  }

  if (["script", "style", "image", "font", "audio"].includes(request.destination)) {
    event.respondWith(networkFirst(request, event));
  }
});

self.addEventListener("push", (event) => {
  let payload = {};

  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data?.text() || "" };
  }

  const title = payload.title || "ALVISA SALARY";
  const options = {
    body: payload.body || "Появилось новое уведомление.",
    icon: payload.icon || "./images/app-icon-192.png",
    badge: payload.badge || "./images/favicon-48.png?v=4",
    tag: payload.tag || "alvisa-notification",
    renotify: false,
    data: {
      url: payload.url || "./profile.html",
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

function safeNotificationUrl(value) {
  const scopeUrl = new URL(self.registration.scope);
  const fallbackUrl = new URL("./profile.html", scopeUrl);

  try {
    const targetUrl = new URL(String(value || ""), scopeUrl);
    const allowedProtocol = targetUrl.protocol === "https:" || targetUrl.protocol === "http:";
    const insideScope = targetUrl.pathname.startsWith(scopeUrl.pathname);
    return allowedProtocol && targetUrl.origin === scopeUrl.origin && insideScope
      ? targetUrl.href
      : fallbackUrl.href;
  } catch {
    return fallbackUrl.href;
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl = safeNotificationUrl(event.notification?.data?.url);

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url === targetUrl && "focus" in client) {
          return client.focus();
        }
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }

      return null;
    })
  );
});
