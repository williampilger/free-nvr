'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.10.19 - Registro do service worker + aviso de nova versão (sem recarga automática)
 * Em desenvolvimento o SW fica desligado (atrapalha o hot reload). Para testar offline em dev:
 * localStorage.setItem('sw:dev', '1') e recarregue.
 * 2026.10.23 - Importa o store da instalação: o `beforeinstallprompt` dispara cedo e precisa ser capturado já aqui
 * 2026.11.26 - Copiado do financeiro
 * 2026.11.26 - Em dev, desregistra o SW que tenha ficado de uma execução de produção na mesma porta (recarga infinita)
 * 2026.12.11 - Copiado do passwords.
 * 2026.12.14 - Copiado do webcast. O aviso de nova versão não aparece na tela de uma câmera (fica por cima dos
 *   controles do vídeo): aparece na próxima tela.
 */
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import './installPrompt';
import { BASE_PATH, withBase } from '@/lib/basePath';

export default function ServiceWorker() {
    const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
    const path = usePathname();

    useEffect(() => {
        if (!('serviceWorker' in navigator)) return;
        let devOn = false;
        try { devOn = localStorage.getItem('sw:dev') === '1'; } catch { /* privado */ }
        if (process.env.NODE_ENV !== 'production' && !devOn) {
            // SW que ficou de um `next start` na mesma porta serviria chunks velhos do cache (no dev o nome do arquivo
            // não muda quando o conteúdo muda): o Fast Refresh recarrega a página para sempre. Tira ele e o cache.
            void navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))).catch(() => { });
            void caches?.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('nvr-')).map(k => caches.delete(k)))).catch(() => { });
            return;
        }

        let reg: ServiceWorkerRegistration | undefined;
        const onReg = (r: ServiceWorkerRegistration) => {
            reg = r;
            if (r.waiting && navigator.serviceWorker.controller) setWaiting(r.waiting);
            r.addEventListener('updatefound', () => {
                const nw = r.installing;
                nw?.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) setWaiting(nw); });
            });
            // aquece o cache das telas (o SW ignora se aqueceu há pouco)
            (r.active ?? navigator.serviceWorker.controller)?.postMessage('WARM');
        };
        navigator.serviceWorker.register(withBase('/sw.js'), { scope: BASE_PATH || '/' }).then(onReg).catch(() => { /* sem SW: só perde o offline */ });

        // ⚠️ só recarrega quando uma versão ANTERIOR controlava a página (atualização aceita pelo usuário).
        //    Na 1ª instalação o clients.claim() também dispara controllerchange: recarregar ali derrubava o login.
        const hadController = !!navigator.serviceWorker.controller;
        let reloading = false;
        const onCtrl = () => { if (hadController && !reloading) { reloading = true; window.location.reload(); } };
        navigator.serviceWorker.addEventListener('controllerchange', onCtrl);
        const iv = setInterval(() => reg?.update().catch(() => { }), 60 * 60_000);
        return () => { navigator.serviceWorker.removeEventListener('controllerchange', onCtrl); clearInterval(iv); };
    }, []);

    if (!waiting || path.startsWith('/camera')) return null;
    return (
        <div className="fixed z-[60] left-1/2 -translate-x-1/2 bottom-[calc(76px+env(safe-area-inset-bottom))] md:bottom-[calc(16px+env(safe-area-inset-bottom))] panel shadow-xl px-3 py-2 flex items-center gap-3 text-[13px]">
            Nova versão disponível.
            <button className="btn btn-primary btn-xs" onClick={() => waiting.postMessage('SKIP_WAITING')}>Atualizar</button>
            <button className="btn btn-ghost btn-xs" onClick={() => setWaiting(null)}>Depois</button>
        </div>
    );
}
