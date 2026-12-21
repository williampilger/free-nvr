'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Com o app aberto: ALARME vira sirene + tela de alarme; aviso vira um toast; tocar na notificação abre
 *
 * O service worker recebe o push e manda para a página ('nvr-alarm' / 'nvr-alert' / 'nvr-open'). A sirene é gerada
 * no próprio navegador (WebAudio, sem arquivo de som) e toca até "Silenciar" ou 2 min. Navegador que bloqueia som
 * sem um toque antes (iPhone, Chrome): a tela de alarme aparece do mesmo jeito e o som começa no primeiro toque.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { MdNotificationsActive, MdVolumeOff } from 'react-icons/md';
import { useRouter } from 'next/navigation';
import { toast } from 'react-toastify';
import type { PushPayload } from '@nvr/shared';
import { BASE_PATH } from '@/lib/basePath';

const MAX_MS = 120_000;

/** sirene: duas notas alternando, como alarme de casa */
function startSiren(): () => void {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return () => { };
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    gain.gain.value = 0.25;
    osc.connect(gain).connect(ctx.destination);
    const t0 = ctx.currentTime;
    for (let i = 0; i < MAX_MS / 500; i++) osc.frequency.setValueAtTime(i % 2 ? 660 : 960, t0 + i * 0.5);
    osc.start();
    // som bloqueado até um toque: tenta de novo no primeiro
    const resume = () => { void ctx.resume(); };
    window.addEventListener('pointerdown', resume, { once: true });
    void ctx.resume();
    return () => {
        window.removeEventListener('pointerdown', resume);
        try { osc.stop(); } catch { /* já parou */ }
        void ctx.close();
    };
}

/** caminho de dentro do sistema ("/cameras/camera/1" -> "/camera/1") */
const innerPath = (url: string) => {
    const u = new URL(url, location.href);
    const p = BASE_PATH && u.pathname.startsWith(BASE_PATH) ? u.pathname.slice(BASE_PATH.length) || '/' : u.pathname;
    return p + u.search;
};

export default function AlarmListener() {
    const router = useRouter();
    const [alarm, setAlarm] = useState<PushPayload | null>(null);
    const stop = useRef<(() => void) | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const silence = useCallback(() => {
        stop.current?.();
        stop.current = null;
        if (timer.current) clearTimeout(timer.current);
        navigator.vibrate?.(0);
    }, []);

    useEffect(() => {
        if (!('serviceWorker' in navigator)) return;
        const onMsg = (e: MessageEvent) => {
            const d = e.data as { type?: string, payload?: PushPayload, url?: string } | null;
            if (!d?.type) return;
            if (d.type === 'nvr-open' && d.url) { router.push(innerPath(d.url)); return; }
            if (d.type === 'nvr-alert' && d.payload) {
                const p = d.payload;
                toast.info(`${p.title}: ${p.body}`, { onClick: () => router.push(p.url), autoClose: 8000 });
                return;
            }
            if (d.type === 'nvr-alarm' && d.payload) {
                setAlarm(d.payload);
                silence();
                stop.current = startSiren();
                navigator.vibrate?.([800, 300, 800, 300, 800, 300, 1500]);
                timer.current = setTimeout(silence, MAX_MS);
            }
        };
        navigator.serviceWorker.addEventListener('message', onMsg);
        return () => { navigator.serviceWorker.removeEventListener('message', onMsg); silence(); };
    }, [router, silence]);

    if (!alarm) return null;
    return (
        <div role="alertdialog" aria-label="Alarme" className="fixed inset-0 z-[100] flex items-center justify-center bg-danger/80 p-6 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl bg-surface p-5 text-center shadow-2xl">
                <MdNotificationsActive className="mx-auto mb-2 size-12 animate-pulse text-danger" />
                <div className="text-xl font-bold">{alarm.title}</div>
                <div className="mt-1 text-ink-muted">{alarm.body}</div>
                <div className="mt-4 flex flex-col gap-2">
                    <button className="btn btn-primary btn-lg justify-center" onClick={() => { silence(); setAlarm(null); router.push(alarm.url); }}>Ver a câmera</button>
                    <button className="btn btn-lg justify-center" onClick={() => { silence(); setAlarm(null); }}><MdVolumeOff /> Silenciar</button>
                </div>
            </div>
        </div>
    );
}
