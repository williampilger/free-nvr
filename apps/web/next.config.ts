/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configuração do Next.js (base: webcast)
 * 2026.12.21 - Microfone liberado para o próprio site (falar pela câmera)
 *  - `output: 'standalone'`: a imagem Docker leva só o necessário. Na frente dele fica o gateway.mjs (ao vivo).
 *  - Header `X-NVR-App` em toda resposta: o front reconhece o que veio mesmo do servidor (a página de erro de um
 *    túnel/proxy no caminho não tem o header e conta como "servidor fora do ar")
 *  - NVR_BASE_PATH (opcional, ex. `/cameras`): o sistema num caminho do domínio (proxy com vários apps). É lido no BUILD
 *    (o Next embute o caminho nas páginas): mudou, `docker compose up -d --build`. O gateway.mjs lê o mesmo valor do build.
 *  - Sem HSTS: cada casa acessa como quiser (IP da rede local em http, domínio com https...). Quem publica com
 *    HTTPS liga o HSTS no proxy (Cloudflare, nginx).
 */
import { loadEnvConfig } from '@next/env';
import type { NextConfig } from 'next';
import path from 'node:path';

const repoRoot = path.resolve(process.cwd(), '../..');
loadEnvConfig(repoRoot); // o .env fica na raiz do monorepo (no container, as variáveis vêm do docker-compose)

/** "/cameras", "cameras/" -> "/cameras"; vazio -> "" (raiz) */
function normalizeBasePath(v: string | undefined): string {
    const p = (v ?? '').trim().replace(/^\/+|\/+$/g, '');
    if (!p) return '';
    if (!/^[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(p)) throw new Error(`NVR_BASE_PATH inválido: "${v}" (use algo como /cameras)`);
    return `/${p}`;
}
const basePath = normalizeBasePath(process.env.NVR_BASE_PATH);

const SECURITY_HEADERS = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'same-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), fullscreen=(self), picture-in-picture=(self), screen-wake-lock=(self), geolocation=(), payment=(), usb=(), interest-cohort=()' },
];

const nextConfig: NextConfig = {
    output: 'standalone',
    basePath,
    // o mesmo valor para o código (front e back): lib/basePath.ts
    env: { NEXT_PUBLIC_BASE_PATH: basePath },
    poweredByHeader: false,
    agentRules: false, // não gerar AGENTS.md automaticamente
    reactStrictMode: true,
    productionBrowserSourceMaps: false,
    transpilePackages: ['@nvr/db', '@nvr/shared'],
    // libs nativas / node-only: não empacotar
    serverExternalPackages: ['better-sqlite3', '@prisma/adapter-better-sqlite3', 'pino', 'pino-pretty', '@node-rs/argon2'],
    outputFileTracingRoot: repoRoot,
    turbopack: { root: repoRoot },
    allowedDevOrigins: ['sony', '*.local'],
    async headers() {
        return [
            // ⚠️ o `serverDown` (src/api) e o sw.js dependem deste header: não remover nem renomear
            { source: '/:path*', headers: [{ key: 'X-NVR-App', value: '1' }, ...SECURITY_HEADERS] },
            { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Service-Worker-Allowed', value: basePath || '/' }] },
        ];
    },
};

export default nextConfig;
