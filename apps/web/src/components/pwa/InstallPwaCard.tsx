'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.10.23 - Card que incentiva instalar o app (base: nf-scan): prompt nativo (Android/Chrome) ou guia animado
 *   (iOS, sem prompt programático). "Agora não" esconde por 30 dias; em Configurações o botão continua disponível.
 * 2026.11.26 - Copiado do financeiro
 * 2026.12.11 - Copiado do passwords (texto: o app não funciona offline, transmitir precisa de internet)
 * 2026.12.14 - Copiado do webcast
 */
import { useState } from 'react';
import { MdInstallMobile, MdIosShare } from 'react-icons/md';
import { IosInstallGuideModal } from './IosInstallGuideModal';
import { promptInstall, useInstallPrompt } from './installPrompt';

const DISMISS_KEY = 'pwa:install-dismissed-until';
const DISMISS_MS = 30 * 24 * 3600_000;

const readDismissed = () => { try { return Number(localStorage.getItem(DISMISS_KEY) ?? 0) > Date.now(); } catch { return false; } };

/** Botão "Instalar" / "Como instalar" (null quando não há como instalar ou já está instalado) */
export function InstallButton({ className = 'btn' }: { className?: string }) {
    const st = useInstallPrompt();
    const [guide, setGuide] = useState(false);
    const [busy, setBusy] = useState(false);
    if (st.installed || (!st.canPrompt && !st.ios)) return null;
    return (
        <>
            {st.ios
                ? <button className={className} onClick={() => setGuide(true)}><MdIosShare /> Como instalar no iPhone</button>
                : <button className={className} disabled={busy} onClick={async () => { setBusy(true); await promptInstall(); setBusy(false); }}><MdInstallMobile /> {busy ? 'Instalando...' : 'Instalar o app'}</button>}
            {guide && <IosInstallGuideModal onClose={() => setGuide(false)} />}
        </>
    );
}

export function InstallPwaCard() {
    const st = useInstallPrompt();
    const [dismissed, setDismissed] = useState(readDismissed);
    const [guide, setGuide] = useState(false);
    const [busy, setBusy] = useState(false);

    if (dismissed || st.installed || (!st.canPrompt && !st.ios)) return null;

    const dispensar = () => {
        try { localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_MS)); } catch { /* privado: some só nesta visita */ }
        setDismissed(true);
    };

    return (
        <>
            <div className="panel flex items-center gap-3 p-3 bg-accent-soft border-accent/40">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-ink-inverse">
                    {st.ios ? <MdIosShare size={22} /> : <MdInstallMobile size={22} />}
                </div>
                <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold">Instale o app</div>
                    <div className="text-[12.5px] text-ink-muted">
                        {st.ios
                            ? <>Toque em <b>•••</b>, <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</>
                            : 'Abre direto da tela inicial, em tela cheia: as câmeras a um toque.'}
                    </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                    {st.ios
                        ? <button className="btn btn-primary" onClick={() => setGuide(true)}>Ver como</button>
                        : <button className="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); await promptInstall(); setBusy(false); }}>{busy ? 'Instalando...' : 'Instalar'}</button>}
                    <button className="text-[12px] text-ink-muted underline underline-offset-2" onClick={dispensar}>Agora não</button>
                </div>
            </div>
            {guide && <IosInstallGuideModal onClose={() => setGuide(false)} />}
        </>
    );
}
