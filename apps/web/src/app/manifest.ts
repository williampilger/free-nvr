/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Manifesto do PWA (instalável no celular e no PC). O nome é o "Nome do sistema" das Configurações.
 * ⚠️ Instalar exige HTTPS (domínio próprio, túnel) ou localhost: pelo IP da rede local em http não aparece.
 */
import type { MetadataRoute } from 'next';
import { getSettings } from '@nvr/db';
import { BASE_PATH, withBase } from '@/lib/basePath';

export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
    let name = 'Free NVR';
    try { name = (await getSettings()).values.systemName; } catch { /* banco indisponível: nome padrão */ }
    return {
        name,
        short_name: name.length > 12 ? 'Câmeras' : name,
        description: 'Câmeras ao vivo, gravações e movimento.',
        // com NVR_BASE_PATH: "/cameras" (sem a barra no fim, que o Next redireciona; o escopo cobre /cameras e /cameras/...)
        id: BASE_PATH || '/',
        start_url: BASE_PATH || '/',
        scope: BASE_PATH || '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0e1014', // = --color-app
        theme_color: '#0e1014',
        lang: 'pt-BR',
        categories: ['utilities', 'security'],
        icons: [
            { src: withBase('/icons/icon-192.png'), sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: withBase('/icons/icon-512.png'), sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: withBase('/icons/maskable-192.png'), sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: withBase('/icons/maskable-512.png'), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
            { name: 'Gravações', url: withBase('/gravacoes') },
            { name: 'Eventos', url: withBase('/eventos') },
        ],
    };
}
