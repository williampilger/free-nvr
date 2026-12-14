/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Manifesto do PWA (instalável no celular e no PC). O nome é o "Nome do sistema" das Configurações.
 * ⚠️ Instalar exige HTTPS (domínio próprio, túnel) ou localhost: pelo IP da rede local em http não aparece.
 */
import type { MetadataRoute } from 'next';
import { getSettings } from '@nvr/db';

export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
    let name = 'Free NVR';
    try { name = (await getSettings()).values.systemName; } catch { /* banco indisponível: nome padrão */ }
    return {
        name,
        short_name: name.length > 12 ? 'Câmeras' : name,
        description: 'Câmeras ao vivo, gravações e movimento.',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0e1014', // = --color-app
        theme_color: '#0e1014',
        lang: 'pt-BR',
        categories: ['utilities', 'security'],
        icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
            { name: 'Gravações', url: '/gravacoes' },
            { name: 'Eventos', url: '/eventos' },
        ],
    };
}
