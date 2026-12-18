/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Content Security Policy com nonce (um por resposta) - base: webcast. Ver docs/seguranca.md
 *
 *  - script-src: só scripts do próprio app com o nonce desta resposta ('strict-dynamic' propaga para os chunks).
 *  - connect-src: o próprio site, inclusive o WebSocket do ao vivo (ws/wss do mesmo host: Safari antigo não
 *    considera ws como 'self', então vai explícito).
 *  - media-src: vídeo gravado (self), MSE (blob:), WebRTC (mediastream:) e a playlist HLS (data:)
 *  - img-src data: a foto do teste de câmera vem em data: URL
 *  - frame-ancestors 'none', base-uri 'none', object-src 'none', form-action 'self'
 * Sem upgrade-insecure-requests: o sistema também é aberto por http na rede local.
 * /hevc/* (worker do H.265 por software) fica FORA: o worker compila WebAssembly e herdaria a política da página.
 */
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
    const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
    const dev = process.env.NODE_ENV === 'development';
    const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '').split(',')[0].trim();
    const csp = [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob: mediastream: data:",
        "font-src 'self'",
        `connect-src 'self'${host ? ` ws://${host} wss://${host}` : ''}`,
        "frame-src 'none'",
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-nonce', nonce);
    requestHeaders.set('Content-Security-Policy', csp);
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set('Content-Security-Policy', csp);
    return res;
}

export const config = {
    matcher: [
        {
            // telas (não: API, ao vivo, arquivos estáticos, ícones)
            source: '/((?!api|live|_next/static|_next/image|favicon\\.ico|icon\\.svg|apple-icon\\.png|icons|hevc|sw\\.js|manifest\\.webmanifest).*)',
            missing: [
                { type: 'header', key: 'next-router-prefetch' },
                { type: 'header', key: 'purpose', value: 'prefetch' },
            ],
        },
        {
            // a tela inicial: com NVR_BASE_PATH ela é "/cameras" (sem barra), que o padrão acima não pega
            source: '/',
            missing: [
                { type: 'header', key: 'next-router-prefetch' },
                { type: 'header', key: 'purpose', value: 'prefetch' },
            ],
        },
    ],
};
