'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Vídeo de um trecho gravado: <video> do navegador, ou o player por software quando ele não mostra imagem
 *
 * Sempre tenta primeiro o <video> (decodificação do próprio navegador, com som e sem custo). Se ele carregar sem
 * imagem (videoWidth 0) ou recusar o formato, troca para o SoftVideo (H.265 por WebAssembly, sem som) e lembra disso
 * para a mesma câmera/imagem (`softKey`) até a página recarregar: os próximos trechos já abrem direto no software.
 * Se o arquivo não for H.265, volta ao <video> e esquece a escolha.
 *
 * Para quem usa, os dois são iguais: o `ref` aponta para um PlayerHandle (o <video> ou o SoftVideo) e os eventos são
 * os mesmos do <video>. Os eventos da tentativa que falhou não chegam ao pai (ele só vê "carregando").
 */
import { useEffect, useRef, useState, type Ref } from 'react';
import { SoftVideo, softVideoSupported } from '@/lib/hevc/SoftVideo';

/** o que o app usa de um <video> */
export type PlayerHandle = {
    currentTime: number;
    readonly duration: number;
    readonly paused: boolean;
    playbackRate: number;
    muted: boolean;
    readonly readyState: number;
    readonly videoWidth: number;
    readonly videoHeight: number;
    readonly error: { code: number } | null;
    play(): Promise<void>;
    pause(): void;
};

type Handler = () => void;
type Props = {
    src: string;
    /** câmera + imagem (ex. "3:main"): a escolha pelo software vale para os próximos trechos dela */
    softKey: string;
    className?: string;
    muted: boolean;
    ref?: Ref<PlayerHandle | null>;
    onLoadStart?: Handler;
    onLoadedMetadata?: Handler;
    /** primeira imagem pronta (também parado) */
    onLoadedData?: Handler;
    onTimeUpdate?: Handler;
    onWaiting?: Handler;
    onPlaying?: Handler;
    onPlay?: Handler;
    onPause?: Handler;
    onEnded?: Handler;
    onError?: Handler;
    onClick?: Handler;
    /** passou a tocar pelo software (true) ou pelo navegador (false) */
    onSoft?: (soft: boolean) => void;
};

const softKeys = new Set<string>();

function setRef<T>(ref: Ref<T> | undefined, v: T) {
    if (typeof ref === 'function') ref(v);
    else if (ref) (ref as { current: T }).current = v;
}

const EVENTS: [keyof Props, string][] = [
    ['onLoadStart', 'loadstart'], ['onLoadedMetadata', 'loadedmetadata'], ['onLoadedData', 'loadeddata'], ['onTimeUpdate', 'timeupdate'], ['onWaiting', 'waiting'],
    ['onPlaying', 'playing'], ['onPlay', 'play'], ['onPause', 'pause'], ['onEnded', 'ended'], ['onError', 'error'],
];

export default function SegmentVideo(props: Props) {
    const { src, softKey, className, muted, ref, onClick } = props;
    /** native: tenta o <video> | soft: software | final: <video> sem trocar mais (o software não serve para o arquivo) */
    const [stage, setStage] = useState<'native' | 'soft' | 'final'>(() => (softKeys.has(softKey) && softVideoSupported() ? 'soft' : 'native'));
    const soft = stage === 'soft';
    /** como o <video> falhou com este arquivo ('error' = recusou; 'novideo' = carregou sem imagem) */
    const nativeFailed = useRef<false | 'error' | 'novideo'>(false);
    const p = useRef(props);
    p.current = props;
    const canvas = useRef<HTMLCanvasElement>(null);

    useEffect(() => { p.current.onSoft?.(soft); }, [soft]);

    // modo software: cria o player, liga os eventos, entrega o handle
    useEffect(() => {
        if (!soft || !canvas.current) return;
        const sv = new SoftVideo(canvas.current, src);
        sv.muted = muted;
        const offs = EVENTS.map(([prop, type]) => {
            const fn = () => (p.current[prop] as Handler | undefined)?.();
            sv.addEventListener(type, fn);
            return () => sv.removeEventListener(type, fn);
        });
        const onNotHevc = () => {
            softKeys.delete(softKey);
            if (nativeFailed.current === 'error') {
                // nem um nem outro: o erro do <video> vale
                Object.assign(sv, { error: { code: 4, message: 'formato não suportado' } });
                p.current.onError?.();
            } else {
                // não é H.265 (ou é só áudio): o <video> resolve, e quem usa vê o resultado dele
                setStage('final');
            }
        };
        sv.addEventListener('nothevc', onNotHevc);
        setRef(ref, sv);
        return () => {
            offs.forEach(f => f());
            sv.removeEventListener('nothevc', onNotHevc);
            setRef(ref, null);
            sv.destroy();
        };
    }, [soft, src]); // eslint-disable-line react-hooks/exhaustive-deps

    if (soft) {
        return <canvas ref={canvas} className={className} onClick={onClick} />;
    }

    const toSoft = (why: 'error' | 'novideo') => {
        nativeFailed.current = why;
        softKeys.add(softKey);
        setStage('soft');
    };
    const canSwitch = stage === 'native' && softVideoSupported();
    return (
        <video ref={v => { setRef(ref, v); }} src={src} className={className} playsInline muted={muted} preload="auto"
            onLoadStart={() => p.current.onLoadStart?.()}
            onLoadedMetadata={e => {
                // carregou mas sem imagem: formato que o navegador não decodifica (ou só áudio, e aí o software avisa)
                if (!e.currentTarget.videoWidth && canSwitch) { toSoft('novideo'); return; }
                p.current.onLoadedMetadata?.();
            }}
            onLoadedData={e => { if (e.currentTarget.videoWidth || !canSwitch) p.current.onLoadedData?.(); }}
            onTimeUpdate={() => p.current.onTimeUpdate?.()}
            onWaiting={() => p.current.onWaiting?.()}
            onPlaying={() => p.current.onPlaying?.()}
            onPlay={() => p.current.onPlay?.()}
            onPause={() => p.current.onPause?.()}
            onEnded={() => p.current.onEnded?.()}
            onError={e => {
                // 4 = formato não suportado (também vem assim em 404: o software descobre e dá o erro certo)
                if (e.currentTarget.error?.code === 4 && canSwitch) { toSoft('error'); return; }
                p.current.onError?.();
            }}
            onClick={onClick} />
    );
}
