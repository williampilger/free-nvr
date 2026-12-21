/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Service worker do PWA (escrito à mão, sem dependências) - base: webcast (v2)
 *
 * Câmeras precisam do servidor: o SW não tenta funcionar offline. Ele deixa o app instalável e o abre mais rápido:
 *  - /_next/static/*, ícones, manifesto : cache-first (arquivos com hash = imutáveis)
 *  - navegação (HTML)                    : network-first (timeout 4s) -> cópia da mesma tela -> aviso "sem conexão".
 *                                          Resposta sem `X-NVR-App` (página de erro de túnel/proxy) ou 5xx conta
 *                                          como falha de rede.
 *  - requisições RSC                     : só rede
 *  - /api/* e /live/*                    : NUNCA passam pelo SW (dados, vídeo ao vivo e gravado)
 *
 * ⚠️ Sem skipWaiting automático: a página mostra "Nova versão disponível" e o usuário decide atualizar.
 * ⚠️ Mudou a LÓGICA deste arquivo ou a lista de telas? Incremente SW_VERSION.
 * 2026.12.21 - Push (v3): avisos de movimento e ALARME. Aviso: notificação normal. Alarme: fica na tela até tocar,
 *   vibração longa (Android) e, com o app aberto, a página toca a sirene (mensagem 'nvr-alarm'). Tocar abre a câmera.
 */
const SW_VERSION = 'v3';
const STATIC_CACHE = `nvr-static-${SW_VERSION}`;
const PAGES_CACHE = `nvr-pages-${SW_VERSION}`;
const APP_ROUTES = ['/', '/gravacoes', '/eventos', '/conta', '/entrar', '/config'];
/** caminho do sistema no domínio (NVR_BASE_PATH): sai do escopo com que a página registrou ("/cameras" ou "/") */
const BASE = new URL(self.registration.scope).pathname.replace(/\/+$/, '');
/** "/gravacoes" -> "/cameras/gravacoes"; "/" -> "/cameras" (o Next serve a raiz do caminho sem a barra) */
const at = p => (p === '/' ? BASE || '/' : BASE + p);
/** caminho dentro do sistema ("/cameras/api/x" -> "/api/x"), ou null se for de outro app no mesmo domínio */
const inner = pathname => (!BASE ? pathname : pathname === BASE ? '/' : pathname.startsWith(`${BASE}/`) ? pathname.slice(BASE.length) : null);
const STATIC_RE = new RegExp(`${BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/_next/static/[^"'\\s)\\\\]+`, 'g');
const MAX_STATIC = 300;

let lastWarm = 0;

/** A resposta veio mesmo do nosso servidor? Redirecionamento da navegação chega "opaco" (sem headers): deixa passar. */
const fromApp = res => res.type === 'opaqueredirect' || res.headers.has('X-NVR-App');

const OFFLINE_HTML = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sem conexão</title><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0e1014;color:#e9ecf3;font-family:system-ui,sans-serif;text-align:center;padding:24px">
<div><h2>Sem conexão</h2><p style="color:#a0a8b9">Não foi possível falar com o servidor das câmeras.</p>
<p><a href="" style="color:#3d7cff">Tentar de novo</a></p></div></body></html>`;

self.addEventListener('install', event => {
    event.waitUntil(warm().catch(() => { /* offline na instalação: aquece depois */ }));
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keep = new Set([STATIC_CACHE, PAGES_CACHE]);
        for (const k of await caches.keys()) if (k.startsWith('nvr-') && !keep.has(k)) await caches.delete(k);
        await self.clients.claim();
    })());
});

self.addEventListener('message', event => {
    if (event.data === 'SKIP_WAITING') self.skipWaiting();
    if (event.data === 'WARM' && Date.now() - lastWarm > 10 * 60_000) event.waitUntil(warm().catch(() => { }));
});

async function warm() {
    lastWarm = Date.now();
    const pages = await caches.open(PAGES_CACHE);
    const statics = await caches.open(STATIC_CACHE);
    const assets = new Set(['/manifest.webmanifest', '/icon.svg', '/icons/icon-192.png'].map(at));
    for (const route of APP_ROUTES) {
        // sem cookie: o casco da tela é o mesmo para todos (a conta é carregada depois, pela API)
        const res = await fetch(at(route), { credentials: 'omit', cache: 'no-store' });
        if (!res.ok || !fromApp(res) || !(res.headers.get('content-type') || '').includes('text/html')) continue;
        const html = await res.clone().text();
        await pages.put(at(route), res);
        for (const m of html.matchAll(STATIC_RE)) assets.add(m[0]);
    }
    await Promise.all([...assets].map(async a => {
        if (await statics.match(a)) return;
        const r = await fetch(a).catch(() => null);
        if (r && r.ok && fromApp(r)) await statics.put(a, r);
    }));
    await trim(statics);
}

async function trim(cache) {
    const keys = await cache.keys();
    if (keys.length > MAX_STATIC) await Promise.all(keys.slice(0, keys.length - MAX_STATIC).map(k => cache.delete(k)));
}

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    const p = inner(url.pathname);
    if (p === null) return; // outro app no mesmo domínio
    if (p.startsWith('/api/') || p.startsWith('/live/')) return;

    if (p.startsWith('/_next/static/') || p.startsWith('/icons/') || p === '/icon.svg' || p === '/apple-icon.png' || p === '/manifest.webmanifest') {
        event.respondWith(cacheFirst(req));
        return;
    }
    if (req.headers.get('RSC') || url.searchParams.has('_rsc')) return; // rede pura
    if (req.mode === 'navigate') event.respondWith(navigate(req, url));
});

async function cacheFirst(req) {
    const cache = await caches.open(STATIC_CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && fromApp(res)) cache.put(req, res.clone());
    return res;
}

async function navigate(req, url) {
    const pages = await caches.open(PAGES_CACHE);
    const offline = async () => (await pages.match(url.pathname)) || new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    try {
        const res = await Promise.race([
            fetch(req),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
        ]);
        if (!fromApp(res) || res.status >= 500) return offline();
        return res;
    } catch {
        return offline();
    }
}

// ─── Push (avisos e alarme) ─────────────────────────────────────────────────

const ICON = at('/icons/icon-192.png');

self.addEventListener('push', event => {
    let p = null;
    try { p = event.data ? event.data.json() : null; } catch { p = null; }
    if (!p || !p.title) return;
    const alarm = p.kind === 'alarm';
    event.waitUntil((async () => {
        // app aberto: a página toca a sirene / mostra o aviso por cima
        const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const w of wins) w.postMessage({ type: alarm ? 'nvr-alarm' : 'nvr-alert', payload: p });
        await self.registration.showNotification(p.title, {
            body: p.body,
            tag: p.tag,
            renotify: true,
            requireInteraction: alarm,
            silent: false,
            icon: ICON,
            badge: ICON,
            vibrate: alarm ? [800, 300, 800, 300, 800, 300, 1500] : [200, 100, 200],
            timestamp: Date.parse(p.at) || Date.now(),
            data: { url: at(p.url || '/') },
            ...(alarm ? { actions: [{ action: 'open', title: 'Ver câmera' }] } : {}),
        });
    })());
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    const url = new URL((event.notification.data && event.notification.data.url) || at('/'), self.location.origin).toString();
    event.waitUntil((async () => {
        const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const w of wins) {
            if (inner(new URL(w.url).pathname) === null) continue;
            await w.focus();
            w.postMessage({ type: 'nvr-open', url });
            return;
        }
        await self.clients.openWindow(url);
    })());
});

