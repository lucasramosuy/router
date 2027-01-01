// Router for lucasramos.uy: /<proyecto>/* -> upstream. Everything else goes to Cloudflare Pages (repo www).
const ROOT_ORIGIN = 'https://www-7r1.pages.dev';

const ROUTES = {
  '/tinta': 'https://tinta-69x.pages.dev',
  '/poster': 'https://poster-6da.pages.dev',
  '/intemperie': 'https://lucasramosuy.github.io/intemperie',
      '/2048': 'https://2048-5iz.pages.dev',
      '/normativa/leydle': 'https://leydle.pages.dev',
          '/snake': 'https://snake-czg.pages.dev',
          '/normativa': 'https://lucasramosuy.github.io/normativa',
  '/profe': 'https://lucasramosuy.github.io/profe',
  '/amargometro': 'https://lucasramosuy.github.io/amargometro',
'/edicion': 'https://lucasramosuy.github.io/edicion',
'/rebote': 'https://rebote-a9c.pages.dev',
};

// First-party ingest for Normativa, so adblockers don't drop errors and analytics.
// Sentry tunnel: https://docs.sentry.io/platforms/javascript/troubleshooting/#using-the-tunnel-option
// PostHog reverse proxy: https://posthog.com/docs/advanced/proxy/cloudflare
const INGEST = '/normativa/_i';
const SENTRY_HOST = 'o4510988275482624.ingest.us.sentry.io';
const SENTRY_PROJECTS = ['4512132646371328'];
const POSTHOG_API = 'us.i.posthog.com';
const POSTHOG_ASSETS = 'us-assets.i.posthog.com';

async function sentryTunnel(request) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const body = await request.arrayBuffer();
  const firstLine = new TextDecoder().decode(body.slice(0, 4096)).split('\n')[0];
  let dsn;
  try { dsn = new URL(JSON.parse(firstLine).dsn); } catch { return new Response('Bad envelope', { status: 400 }); }
  const project = dsn.pathname.replace(/^\//, '');
  if (dsn.hostname !== SENTRY_HOST || !SENTRY_PROJECTS.includes(project)) return new Response('Unknown DSN', { status: 400 });
  return fetch(`https://${SENTRY_HOST}/api/${project}/envelope/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-sentry-envelope' },
    body,
  });
}

async function posthogProxy(request, path, ctx) {
  const url = new URL(request.url);
  if (path.startsWith('/static/') || path.startsWith('/array/')) {
    let res = await caches.default.match(request);
    if (!res) {
      res = await fetch(`https://${POSTHOG_ASSETS}${path}${url.search}`);
      ctx.waitUntil(caches.default.put(request, res.clone()));
    }
    return res;
  }
  const headers = new Headers(request.headers);
  headers.delete('cookie');
  headers.delete('authorization');
  headers.set('X-Forwarded-For', request.headers.get('CF-Connecting-IP') || '');
  return fetch(`https://${POSTHOG_API}${path}${url.search}`, {
    method: request.method,
    headers,
    body: request.method !== 'GET' && request.method !== 'HEAD' ? await request.arrayBuffer() : null,
    redirect: request.redirect,
  });
}

// Public document navigation only. Never turn private routes, API or missing assets into HTML.
const PUBLIC_404_PATHS = new Set(['links', 'intemperie', '2048', 'snake',
  'normativa', 'profe', 'amargometro', 'edicion', 'rebote', 'poster']);
function isPublicNavigation(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const path = new URL(request.url).pathname;
  const parts = path.split('/').filter(Boolean);
  if (!PUBLIC_404_PATHS.has(parts[0])) return false;
  if (parts.some(part => /^(api|_i|_astro|assets|fonts|admin|cms|panel|login|auth|oauth|callback)$/i.test(part))) return false;
  if (parts.some(part => /[.%]/.test(part))) return false;
  const dest = request.headers.get('Sec-Fetch-Dest');
  if (dest && dest !== 'document' && dest !== 'iframe') return false;
  return /text\/html/i.test(request.headers.get('Accept') || '');
}
async function hasEmptyErrorPage(response) {
  const type = response.headers.get('Content-Type') || '';
  if (type && !/^text\/html(?:;|$)/i.test(type)) return false;
  if (!response.body) return true;
  if (response.headers.get('Content-Length') === '0') return true;
  // Bounded inspection of a clone; the original stream is never consumed.
  const reader = response.clone().body.getReader();
  let size = 0, empty = true;
  try {
    while (size < 4096) {
      let timer;
      const result = await Promise.race([reader.read(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('404 inspection timeout')), 500); })]).finally(() => clearTimeout(timer));
      const { value, done } = result;
      if (done) return empty;
      size += value.byteLength;
      if (/\S/.test(new TextDecoder().decode(value))) { empty = false; break; }
    }
    return false;
  } catch {
    return false;
  } finally {
    // Do not await tee cancellation: it can wait for the untouched original stream.
    void reader.cancel().catch(() => {});
  }
}
async function public404Fallback(request, response) {
  if (response.status !== 404 || !isPublicNavigation(request)) return response;
  // HEAD cannot prove emptiness from its null body. Require explicit zero length.
  if (request.method === 'HEAD' && response.headers.get('Content-Length') !== '0') return response;
  if (!(await hasEmptyErrorPage(response))) return response;
  try {
    const page = await fetch(new Request(ROOT_ORIGIN + '/404.html', {
      method: 'GET', headers: { Accept: 'text/html' }, redirect: 'follow'
    }));
    if (page.status !== 200 && page.status !== 404) return response;
    if (!/^text\/html(?:;|$)/i.test(page.headers.get('Content-Type') || '')) return response;
    const html = await page.text();
    if (!html.trim()) return response;
    // Fresh HTML headers, never carry asset cache/CORS/redirect or upstream metadata.
    const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin' });
    return new Response(request.method === 'HEAD' ? null : html, { status: 404, headers });
  } catch {
    return response; // Failed fallback preserves the upstream result.
  }
}

// Proyectos nuevos: si el root (Pages "www") no tiene la ruta (404), se prueba https://p-<nombre>.pages.dev.
// Solo el primer segmento ([a-z0-9-], hasta 39), solo GET/HEAD. Si ese proyecto no existe o responde 404, vale el 404 del root.
async function fetchWithFallback(rootReq) {
  const rootRes = await fetch(rootReq);
  const url = new URL(rootReq.url);
  const m = url.pathname.match(/^\/([a-z0-9][a-z0-9-]{0,38})(\/.*)?$/);
  if (rootRes.status !== 404 || !m || (rootReq.method !== 'GET' && rootReq.method !== 'HEAD')) return rootRes;
  const upstream = 'https://p-' + m[1] + '.pages.dev';
  let res;
  try {
    res = await fetch(new Request(upstream + (m[2] || '/') + url.search, rootReq), { redirect: 'manual' });
  } catch (e) {
    return rootRes;
  }
  if (res.status === 404 || res.status === 530) return rootRes;
  if (!m[2]) return new Response(null, { status: 301, headers: { location: '/' + m[1] + '/' + url.search } });
  const out = new Response(res.body, res);
  const loc = out.headers.get('location');
  if (loc) {
    const l = new URL(loc, upstream);
    if (l.origin === upstream) out.headers.set('location', l.pathname + l.search);
  }
  return out;
}

// Cache en el edge de Cloudflare para /profe (GitHub Pages no manda nada que Cloudflare cachee solo, por eso el HTML salía DYNAMIC).
// TTL corto en HTML/JSON porque el sitio se republica en ~1 minuto; más largo en archivos que casi no cambian.
// Solo GET/HEAD y solo respuestas 2xx: errores y redirecciones no se guardan.
function edgeCache(prefix, pathname, method) {
  if (prefix !== '/profe' || (method !== 'GET' && method !== 'HEAD')) return {};
  if (pathname.startsWith('/profe/fotos/api/')) return {};
  const largo = /^\/profe\/(fonts|archivos|videos)\//.test(pathname);
  const ttl = largo ? 3600 : 60;
  return { cf: { cacheEverything: true, cacheTtl: ttl, cacheTtlByStatus: { '200-299': ttl, '300-599': -1 } } };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Simuladores has its own route. Fail closed on the proxy's alternate hostname.
    if (url.pathname === '/simuladores' || url.pathname.startsWith('/simuladores/')) return new Response('Not found', {status:404, headers:{'Cache-Control':'no-store'}});
    if (url.pathname === `${INGEST}/s`) return sentryTunnel(request);
    if (url.pathname.startsWith(`${INGEST}/p/`)) return posthogProxy(request, url.pathname.slice(`${INGEST}/p`.length), ctx);

    for (const [prefix, upstream] of Object.entries(ROUTES)) {
      if (url.pathname === prefix) {
        return Response.redirect(`${url.origin}${prefix}/${url.search}`, 301);
      }
      if (url.pathname.startsWith(prefix + '/')) {
        const target = new URL(upstream + url.pathname.slice(prefix.length) + url.search);
        const upstreamReq = new Request(target, request);
        upstreamReq.headers.delete('cookie');
        const edge = edgeCache(prefix, url.pathname, request.method);
        const res = await fetch(upstreamReq, { redirect: 'manual', ...edge });
        const out = new Response(res.body, res);
        // cacheEverything hace que Cloudflare le diga al navegador max-age=14400 (4 h): se fija el mismo TTL corto para el navegador.
        if (edge.cf && res.ok) out.headers.set('Cache-Control', `public, max-age=${edge.cf.cacheTtl}`);
        // Archivos con hash en el nombre (/normativa/_astro/*): nunca cambian, el navegador los guarda un año.
        if (res.ok && url.pathname.startsWith(prefix + '/_astro/')) {
          out.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        }
        // Fuentes de Profe (nombre fijo): un mes.
        if (res.ok && url.pathname.startsWith('/profe/fonts/')) {
          out.headers.set('Cache-Control', 'public, max-age=2592000');
        }
        const loc = out.headers.get('location');
        if (loc) {
          const up = new URL(upstream);
          const l = new URL(loc, target);
          if (l.host === up.host && l.pathname.startsWith(up.pathname)) {
            out.headers.set('location', url.origin + prefix + l.pathname.slice(up.pathname.length) + l.search);
          }
        }
        return public404Fallback(request, out);
      }
    }
    // Root and everything else: Cloudflare Pages (repo www, project 'www').
    const target = new URL(url.pathname + url.search, ROOT_ORIGIN);
    const upstreamReq = new Request(target, request);
    upstreamReq.headers.delete('cookie');
    return public404Fallback(request, await fetchWithFallback(upstreamReq));
  },
};
