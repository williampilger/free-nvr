/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configuração do Next.js (base: webcast)
 *  - `output: 'standalone'`: a imagem Docker leva só o necessário. Na frente dele fica o gateway.mjs (ao vivo).
 *  - Header `X-NVR-App` em toda resposta: o front reconhece o que veio mesmo do servidor (a página de erro de um
 *    túnel/proxy no caminho não tem o header e conta como "servidor fora do ar")
 *  - Sem HSTS: cada casa acessa como quiser (IP da rede local em http, domínio com https...). Quem publica com
 *    HTTPS liga o HSTS no proxy (Cloudflare, nginx).
 */
import { loadEnvConfig } from '@next/env';
import type { NextConfig } from 'next';
import path from 'node:path';

const repoRoot = path.resolve(process.cwd(), '../..');
loadEnvConfig(repoRoot); // o .env fica na raiz do monorepo (no container, as variáveis vêm do docker-compose)

const SECURITY_HEADERS = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'same-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), fullscreen=(self), picture-in-picture=(self), screen-wake-lock=(self), geolocation=(), payment=(), usb=(), interest-cohort=()' },
];

const nextConfig: NextConfig = {
    output: 'standalone',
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
            { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Service-Worker-Allowed', value: '/' }] },
        ];
    },
};

export default nextConfig;
