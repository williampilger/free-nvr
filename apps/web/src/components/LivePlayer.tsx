'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Vídeo ao vivo de uma câmera (player do go2rtc, pelo gateway /live)
 *
 * O video-rtc.js tenta ao mesmo tempo:
 *  - WebRTC: menor atraso (< 1 s). Funciona na rede local e por VPN (Tailscale). Por túnel HTTP (Cloudflare) não passa.
 *  - MSE (vídeo pelo WebSocket): ~1 s de atraso, funciona em qualquer lugar (iPhone com iOS 17.1+).
 *  - HLS: o último recurso (iPhones antigos), alguns segundos de atraso.
 * e fica com o que conectar primeiro. Ele pausa sozinho quando a aba fica escondida (economiza dados no celular).
 * Enquanto o vídeo não começa, aparece a última foto da câmera (servida na hora: o recorder a mantém em disco).
 * O vídeo só começa no próximo quadro-chave da câmera (o go2rtc não guarda o anterior): em câmeras com quadro-chave
 * espaçado (Yoosee e outras baratas) isso leva segundos. Por isso a foto e, na tela da câmera, a imagem secundária.
 * 2026.12.21 - Falar (talk): só WebRTC, com o microfone do aparelho indo para a câmera (o go2rtc manda pelo áudio de
 *   volta do RTSP/ONVIF). Ligar/desligar reconecta o vídeo.
 */
import { useEffect, useRef, useState } from 'react';
import { MdVideocamOff } from 'react-icons/md';
import { urls } from '@/api';
import type { VideoRTC } from '@/live/video-rtc';

let defining: Promise<void> | null = null;

/** registra o <nvr-video> (uma vez, só no navegador) */
function ensureElement(): Promise<void> {
    defining ??= (async () => {
        if (customElements.get('nvr-video')) return;
        const mod = (await import('@/live/video-rtc.js')) as unknown as { VideoRTC: typeof VideoRTC };
        class NvrVideo extends mod.VideoRTC {
            oninit() {
                super.oninit();
                this.video.controls = false;
                this.video.muted = true;
                this.video.setAttribute('muted', '');
                this.video.setAttribute('playsinline', '');
            }
        }
        customElements.define('nvr-video', NvrVideo);
    })();
    return defining;
}

type Props = {
    stream: string;
    /** recebe o áudio (só na tela de uma câmera; na grade, só vídeo = menos dados) */
    audio?: boolean;
    muted?: boolean;
    /** foto enquanto carrega */
    poster?: string;
    /** preencher a caixa cortando as bordas (grade) em vez de mostrar a imagem inteira */
    cover?: boolean;
    className?: string;
    onVideo?: (v: HTMLVideoElement | null) => void;
    /** situação do vídeo: conectando, tocando ou sem imagem (20 s esperando) */
    onState?: (s: LiveState) => void;
    /** sem o aviso "Conectando..." / "Sem imagem agora" (quem usa mostra o seu) */
    quiet?: boolean;
    /** manda o microfone do aparelho para a câmera (só WebRTC) */
    talk?: boolean;
};

export type LiveState = 'connecting' | 'playing' | 'failed';

export default function LivePlayer({ stream, audio = false, muted = true, poster, cover, className = '', onVideo, onState, quiet, talk = false }: Props) {
    const host = useRef<HTMLDivElement>(null);
    const el = useRef<(VideoRTC & HTMLElement) | null>(null);
    const [playing, setPlaying] = useState(false);
    const [failed, setFailed] = useState(false);
    const onVideoRef = useRef(onVideo);
    onVideoRef.current = onVideo;
    const onStateRef = useRef(onState);
    onStateRef.current = onState;
    useEffect(() => { onStateRef.current?.(playing ? 'playing' : failed ? 'failed' : 'connecting'); }, [playing, failed]);

    useEffect(() => {
        let cancelled = false;
        let stall: ReturnType<typeof setTimeout> | undefined;
        setPlaying(false);
        setFailed(false);
        void ensureElement().then(() => {
            if (cancelled || !host.current) return;
            const v = document.createElement('nvr-video') as VideoRTC & HTMLElement;
            v.mode = talk ? 'webrtc' : 'webrtc,mse,hls';
            v.media = (audio ? 'video,audio' : 'video') + (talk ? ',microphone' : '');
            host.current.appendChild(v);
            v.src = new URL(urls.live(stream), location.href).toString();
            el.current = v;
            const video = v.video;
            const onPlaying = () => { setPlaying(true); setFailed(false); clearTimeout(stall); };
            // travou (ou nunca começou) por 20 s: "sem imagem" (e quem usa pode voltar à imagem secundária)
            const onWaiting = () => { clearTimeout(stall); stall = setTimeout(() => { setFailed(true); setPlaying(false); }, 20_000); };
            video?.addEventListener('playing', onPlaying);
            video?.addEventListener('waiting', onWaiting);
            onWaiting();
            onVideoRef.current?.(video ?? null);
        });
        return () => {
            cancelled = true;
            clearTimeout(stall);
            onVideoRef.current?.(null);
            el.current?.remove();
            el.current = null;
        };
    }, [stream, audio, talk]);

    useEffect(() => {
        const v = el.current?.video;
        if (v) v.muted = muted;
    }, [muted, playing]);

    return (
        <div className={`relative overflow-hidden bg-stage ${cover ? 'fit-cover' : ''} ${className}`}>
            {poster && !playing && <img src={poster} alt="" className={`absolute inset-0 h-full w-full ${cover ? 'object-cover' : 'object-contain'} opacity-70`} onError={e => { e.currentTarget.style.display = 'none'; }} />}
            <div ref={host} className="absolute inset-0" />
            {!playing && !quiet && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    {failed
                        ? <span className="chip bg-overlay-strong text-ink"><MdVideocamOff /> Sem imagem agora</span>
                        : <span className="chip bg-overlay-strong text-ink-muted">Conectando...</span>}
                </div>
            )}
        </div>
    );
}

/** tela cheia que funciona também no iPhone (lá, só o próprio <video> entra em tela cheia) */
export function toggleFullscreen(container: HTMLElement | null, video?: HTMLVideoElement | null) {
    const doc = document as Document & { webkitFullscreenElement?: Element, webkitExitFullscreen?: () => void };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        void (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
        return;
    }
    const c = container as (HTMLElement & { webkitRequestFullscreen?: () => void }) | null;
    if (c?.requestFullscreen) { void c.requestFullscreen().catch(() => { }); return; }
    if (c?.webkitRequestFullscreen) { c.webkitRequestFullscreen(); return; }
    const v = video as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null | undefined;
    v?.webkitEnterFullscreen?.();
}
