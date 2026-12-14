/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Layout raiz. Renderização por requisição: o Next aplica o nonce da CSP (src/proxy.ts) aos scripts
 */
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import './globals.css';
import Providers from './providers';

export const metadata: Metadata = {
    title: { default: 'Free NVR', template: '%s · Free NVR' },
    description: 'Gravador de câmeras (NVR) que roda na sua casa: ao vivo, gravações e movimento, no PC e no celular.',
    robots: { index: false, follow: false },
    // PWA: manifesto em app/manifest.ts, ícone do iPhone em app/apple-icon.png
    appleWebApp: { capable: true, title: 'Câmeras', statusBarStyle: 'black' },
};

export const viewport: Viewport = {
    themeColor: '#0e1014',
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    colorScheme: 'dark',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
    // ler os cabeçalhos torna a renderização por requisição (nonce da CSP)
    await headers();
    return (
        <html lang="pt-BR">
            <body>
                <Providers>{children}</Providers>
            </body>
        </html>
    );
}
