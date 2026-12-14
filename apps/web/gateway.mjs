/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Gateway: a porta pública do sistema (PORT). Node puro, sem dependências.
 *
 * Por que existe: o vídeo ao vivo vem do go2rtc (WebSocket com MSE/WebRTC, HLS, fotos), e o go2rtc não tem login.
 * Ele escuta só em 127.0.0.1, e TUDO o que chega de fora passa por aqui:
 *  - /live/api/*  -> go2rtc, só para quem está logado E pode ver aquela câmera (pergunta ao Next em
 *                    /api/live/authorize; a resposta fica 20 s em cache). Só os caminhos de assistir são liberados.
 *  - resto        -> Next (que roda neste mesmo container em 127.0.0.1:NVR_INTERNAL_PORT)
 * O Next é iniciado por este processo (produção: server.js do standalone; dev: `next dev`). Se ele cair, o gateway
 * sai também, e o Docker reinicia o container.
 *
 * Variáveis: NVR_TRUSTED_PROXIES (proxies de outras máquinas), PORT (padrão 3080), NVR_BIND (endereço, padrão 0.0.0.0; não usa HOSTNAME, que o Docker preenche com o nome da máquina), NVR_INTERNAL_PORT (padrão PORT+1), GO2RTC_API_PORT (1984)
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const DEV = process.argv.includes('--dev');
const int = (v, def) => { const n = parseInt(v ?? '', 10); return Number.isFinite(n) ? n : def; };
const PORT = int(process.env.PORT, 3080);
const HOST = process.env.NVR_BIND || '0.0.0.0';
const NEXT_PORT = int(process.env.NVR_INTERNAL_PORT, PORT + 1);
const G2R_PORT = int(process.env.GO2RTC_API_PORT, 1984);

const log = (level, code, msg) => console.log(JSON.stringify({ level, time: Date.now(), app: 'nvr-gateway', code, msg }));

// ─── Next (processo filho) ──────────────────────────────────────────────────

const childEnv = { ...process.env, PORT: String(NEXT_PORT), HOSTNAME: '127.0.0.1' };
const child = DEV
    ? spawn('next', ['dev', '-p', String(NEXT_PORT), '-H', '127.0.0.1'], { stdio: 'inherit', env: childEnv })
    : spawn(process.execPath, [path.resolve(import.meta.dirname, process.env.NVR_NEXT_SERVER || 'apps/web/server.js')], { stdio: 'inherit', env: childEnv });
child.on('exit', code => {
    log(50, 261214160101, `o Next saiu (código ${code}): encerrando o gateway`);
    process.exit(code ?? 1);
});
for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
        child.kill(sig);
        server.close();
        setTimeout(() => process.exit(0), 8000).unref();
    });
}

// ─── Autorização do ao vivo ─────────────────────────────────────────────────

/** caminho -> exige `src` (câmera) ou só estar logado */
const LIVE_PATHS = new Map([
    ['/live/api/ws', 'src'],
    ['/live/api/frame.jpeg', 'src'],
    ['/live/api/stream.m3u8', 'src'],
    ['/live/api/stream.mp4', 'src'],
    ['/live/api/webrtc', 'src'],
]);
const STREAM_RE = /^cam\d{1,9}(_sub)?$/;

/** @type {Map<string, { ok: boolean, exp: number }>} */
const authCache = new Map();

async function authorize(req, src) {
    const cookie = req.headers.cookie ?? '';
    if (!cookie) return false;
    const key = createHash('sha256').update(`${cookie}|${src}`).digest('base64url');
    const hit = authCache.get(key);
    if (hit && hit.exp > Date.now()) return hit.ok;
    let ok = false;
    try {
        const r = await fetch(`http://127.0.0.1:${NEXT_PORT}/api/live/authorize?src=${encodeURIComponent(src)}`, { headers: { cookie }, signal: AbortSignal.timeout(5000) });
        ok = r.status === 204;
    } catch { ok = false; }
    if (authCache.size > 2000) authCache.clear();
    authCache.set(key, { ok, exp: Date.now() + (ok ? 20_000 : 3_000) });
    return ok;
}

/** confere o pedido de ao vivo. Retorna o caminho no go2rtc, ou o status do erro */
async function checkLive(req) {
    const url = new URL(req.url ?? '/', 'http://x');
    let need = LIVE_PATHS.get(url.pathname);
    if (!need && url.pathname.startsWith('/live/api/hls/') && !url.pathname.includes('..')) need = 'session';
    if (!need) return { status: 404 };
    let src = '';
    if (need === 'src') {
        const all = url.searchParams.getAll('src');
        if (all.length !== 1 || !STREAM_RE.test(all[0])) return { status: 400 };
        src = all[0];
    }
    if (!(await authorize(req, src))) return { status: 401 };
    return { target: url.pathname.slice('/live'.length) + url.search };
}

// ─── Proxy ──────────────────────────────────────────────────────────────────

/** Proxies cujos cabeçalhos X-Forwarded-* / CF-Connecting-IP valem: os da própria máquina (nginx, cloudflared...)
 *  e os de NVR_TRUSTED_PROXIES (IPs separados por vírgula). De qualquer outro, eles são trocados pelos reais:
 *  senão alguém na rede inventaria o IP (e passaria pelo limite de tentativas de login). */
const TRUSTED = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1', ...(process.env.NVR_TRUSTED_PROXIES ?? '').split(',').map(s => s.trim()).filter(Boolean)]);

function forwardedHeaders(req, toGo2rtc = false) {
    const h = { ...req.headers };
    const remote = req.socket.remoteAddress ?? '';
    if (!TRUSTED.has(remote)) {
        for (const k of ['x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'x-real-ip', 'cf-connecting-ip', 'forwarded']) delete h[k];
    }
    h['x-forwarded-for'] ??= remote;
    h['x-forwarded-proto'] ??= 'http';
    h['x-forwarded-host'] ??= req.headers.host ?? '';
    if (toGo2rtc) delete h.cookie; // o go2rtc não precisa do login de ninguém
    return h;
}

function proxyHttp(req, res, port, target) {
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: target, headers: forwardedHeaders(req, port === G2R_PORT) }, upRes => {
        res.writeHead(upRes.statusCode ?? 502, upRes.headers);
        upRes.pipe(res);
    });
    up.on('error', () => {
        if (res.headersSent) { res.destroy(); return; }
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '5' });
        res.end(port === NEXT_PORT ? 'Iniciando... tente de novo em instantes.' : 'Vídeo indisponível (go2rtc fora do ar).');
    });
    req.pipe(up);
}

function pipeUpgrade(req, socket, head, port, target) {
    const up = net.connect(port, '127.0.0.1', () => {
        let raw = `${req.method} ${target} HTTP/${req.httpVersion}\r\n`;
        for (const [k, v] of Object.entries(forwardedHeaders(req, port === G2R_PORT))) {
            for (const one of Array.isArray(v) ? v : [v]) if (one !== undefined) raw += `${k}: ${String(one).replace(/[\r\n]/g, '')}\r\n`;
        }
        up.write(`${raw}\r\n`);
        if (head?.length) up.write(head);
        socket.pipe(up).pipe(socket);
    });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
}

const deny = (res, status) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-NVR-App': '1' });
    res.end(status === 401 ? 'Entre no sistema para ver esta câmera.' : 'Não encontrado.');
};

const server = http.createServer(async (req, res) => {
    if ((req.url ?? '').startsWith('/live/')) {
        const r = await checkLive(req);
        if (r.target) proxyHttp(req, res, G2R_PORT, r.target);
        else deny(res, r.status);
        return;
    }
    proxyHttp(req, res, NEXT_PORT, req.url ?? '/');
});

server.on('upgrade', async (req, socket, head) => {
    if ((req.url ?? '').startsWith('/live/')) {
        const r = await checkLive(req);
        if (!r.target) {
            socket.end(`HTTP/1.1 ${r.status} ${r.status === 401 ? 'Unauthorized' : 'Not Found'}\r\nContent-Length: 0\r\n\r\n`);
            return;
        }
        pipeUpgrade(req, socket, head, G2R_PORT, r.target);
        return;
    }
    pipeUpgrade(req, socket, head, NEXT_PORT, req.url ?? '/'); // dev: hot reload do Next
});

// vídeo ao vivo fica aberto por horas: sem timeout de requisição
server.requestTimeout = 0;
server.headersTimeout = 30_000;
server.keepAliveTimeout = 65_000;
server.listen(PORT, HOST, () => log(30, 261214160102, `Free NVR em http://${HOST}:${PORT} (Next interno em 127.0.0.1:${NEXT_PORT}, go2rtc em 127.0.0.1:${G2R_PORT})${DEV ? ' [dev]' : ''}`));
