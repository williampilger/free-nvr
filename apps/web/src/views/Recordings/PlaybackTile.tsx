'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Um quadro da reprodução sincronizada (tela Gravações)
 *
 * Todos os quadros seguem o mesmo relógio (`pos`, em ms). Um deles é o MESTRE: o primeiro que tem gravação no
 * horário; o relógio anda pelo vídeo dele (timeupdate). Os outros:
 *  - acham o próprio arquivo de 1 min daquele horário e pulam para o ponto certo;
 *  - se se afastarem mais de 1 s do relógio (rede, disco), corrigem;
 *  - param enquanto o mestre está carregando (senão disparam na frente e voltam aos trancos).
 * `seekN` muda a cada pulo pedido pela pessoa: aí TODOS vão para o ponto exato.
 * Sem gravação no horário: o quadro diz isso (nunca uma tela preta muda); arquivo com problema diz o motivo.
 * 2026.12.20 - `motionLog`: desenha o registro do movimento por cima (MotionOverlay).
 * 2026.12.21 - Horário sem gravação dentro de uma queda diz "Câmera sem imagem" / "Gravador parado" e o período.
 * 2026.12.22 - `tags`: as tags do evento que está tocando, num canto do quadro.
 */
import { useEffect, useRef, useState } from 'react';
import { MdFullscreen, MdFullscreenExit, MdVideocamOff } from 'react-icons/md';
import type { CameraInfo, OutageInfo, SegmentInfo, TagInfo } from '@nvr/shared';
import { urls } from '@/api';
import { outageAt, outageNotice, segmentAt } from '@/lib/segments';
import MotionOverlay from '@/components/MotionOverlay';
import SegmentVideo, { type PlayerHandle } from '@/components/SegmentVideo';
import { TagChips } from '@/components/Tags';

type PlayState = 'loading' | 'waiting' | 'playing' | 'novideo' | 'error';

const MEDIA_ERROR: Record<number, string> = {
    1: 'A reprodução foi interrompida.',
    2: 'A conexão caiu enquanto o trecho carregava.',
    3: 'O arquivo está corrompido (a gravação foi interrompida no meio?).',
    4: 'O navegador não consegue tocar este arquivo (formato não suportado).',
};
/** quanto um quadro pode se afastar do relógio antes de corrigir */
const DRIFT_S = 1;

type Props = {
    camera: Pick<CameraInfo, 'id' | 'name'>;
    segments: SegmentInfo[];
    pos: number | null;
    seekN: number;
    playing: boolean;
    rate: number;
    master: boolean;
    /** som deste quadro ligado */
    audio: boolean;
    /** o mestre está carregando: espera */
    hold: boolean;
    onTime?: (t: number) => void;
    onEnded?: (segEnd: number) => void;
    onBuffering?: (b: boolean) => void;
    maximized?: boolean;
    onToggleMax?: () => void;
    /** desenhar o registro do movimento (a câmera tem e a pessoa quer ver) */
    motionLog?: boolean;
    /** quedas do dia: horário sem gravação dentro de uma diz por quê */
    outages?: OutageInfo[];
    /** tags do evento no horário que está tocando */
    tags?: TagInfo[];
};

const startOf = (s: SegmentInfo) => new Date(s.startAt).getTime();
const endOf = (s: SegmentInfo) => new Date(s.endAt).getTime();

export default function PlaybackTile({ camera, segments, pos, seekN, playing, rate, master, audio, hold, onTime, onEnded, onBuffering, maximized, onToggleMax, motionLog, outages, tags }: Props) {
    const video = useRef<PlayerHandle | null>(null);
    /** tocando pelo decodificador do app (H.265 que o navegador não mostra) */
    const [soft, setSoft] = useState(false);
    const seg = pos === null ? null : segmentAt(segments, pos) ?? null;
    const [state, setState] = useState<PlayState>('loading');
    const [error, setError] = useState<string | null>(null);
    const [slow, setSlow] = useState(false);
    const posRef = useRef(pos);
    posRef.current = pos;
    const shouldPlay = playing && !(hold && !master);

    const expected = () => (seg && posRef.current !== null ? Math.max(0, (posRef.current - startOf(seg)) / 1000) : 0);
    const sync = (force: boolean) => {
        const v = video.current;
        if (!v || !seg || v.readyState < 1) return;
        const want = expected();
        if (force || Math.abs(v.currentTime - want) > DRIFT_S) v.currentTime = Math.min(want, Math.max(0, (v.duration || want) - 0.05));
    };
    const applyPlay = () => {
        const v = video.current;
        if (!v || v.readyState < 1) return;
        if (shouldPlay && v.paused) void v.play().catch(() => { });
        if (!shouldPlay && !v.paused) v.pause();
    };

    useEffect(() => { setState('loading'); setError(null); }, [seg?.id]);
    useEffect(() => { sync(true); applyPlay(); }, [seekN]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (!master) sync(false); }, [pos, master]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { applyPlay(); }, [shouldPlay]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (video.current) video.current.playbackRate = rate; }, [rate, seg?.id]);
    useEffect(() => { if (video.current) video.current.muted = !audio; }, [audio, seg?.id]);
    useEffect(() => {
        setSlow(false);
        if (state === 'playing' || !seg) return;
        const t = setTimeout(() => setSlow(true), 700);
        return () => clearTimeout(t);
    }, [state, seg?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const onLoaded = () => {
        const v = video.current;
        if (!v) return;
        if (!v.videoWidth) setState('novideo');
        v.playbackRate = rate;
        sync(true);
        applyPlay();
    };
    const onError = async () => {
        if (!seg) return;
        let msg = MEDIA_ERROR[video.current?.error?.code ?? 0] ?? 'Não foi possível tocar este trecho.';
        try {
            const r = await fetch(urls.segment(seg.id), { method: 'HEAD', cache: 'no-store' });
            if (r.status === 404) msg = 'O arquivo deste trecho não existe mais (apagado pela limpeza?).';
            else if (!r.ok) msg = `O servidor não entregou o arquivo (erro ${r.status}).`;
        } catch { /* sem rede: fica a mensagem do navegador */ }
        setState('error');
        setError(msg);
        if (master) {
            onBuffering?.(false);
            // o relógio anda pelo mestre: arquivo com problema não pode travar a reprodução de todos
            const end = endOf(seg);
            setTimeout(() => onEnded?.(end), 2500);
        }
    };

    return (
        <div className="group relative aspect-video w-full overflow-hidden rounded-lg bg-stage" onDoubleClick={onToggleMax}>
            {seg && (
                <SegmentVideo key={seg.id} ref={video} src={urls.segment(seg.id)} softKey={`${camera.id}:${seg.quality}`} className="h-full w-full object-contain" muted={!audio}
                    onSoft={setSoft}
                    onLoadedData={() => setState(s => (s === 'loading' ? 'playing' : s))}
                    onLoadStart={() => setState('loading')} onLoadedMetadata={onLoaded}
                    onTimeUpdate={() => { const v = video.current; if (master && v && seg && !v.paused) onTime?.(startOf(seg) + v.currentTime * 1000); }}
                    onWaiting={() => { setState(s => (s === 'novideo' || s === 'error' ? s : 'waiting')); if (master) onBuffering?.(true); }}
                    onPlaying={() => { setState(s => (s === 'novideo' ? s : 'playing')); if (master) onBuffering?.(false); }}
                    onEnded={() => { if (master && seg) onEnded?.(endOf(seg)); }}
                    onError={() => void onError()} />
            )}
            {seg && motionLog && (
                <MotionOverlay cameraId={camera.id} range={{ from: startOf(seg), to: endOf(seg) }}
                    getTime={() => { const v = video.current; return v && v.readyState >= 1 ? startOf(seg) + v.currentTime * 1000 : null; }}
                    getVideoSize={() => { const v = video.current; return v && v.videoWidth ? [v.videoWidth, v.videoHeight] : null; }} />
            )}
            {/* avisos: nunca uma tela preta muda */}
            {pos !== null && !seg && <Notice {...(outageAt(outages, pos) ? outageNotice(outageAt(outages, pos)!) : { title: 'Sem gravação neste horário' })} icon />}
            {pos === null && <Notice title="Escolha um horário na linha do tempo" />}
            {seg && state === 'novideo' && <Notice title="Este trecho não tem imagem" detail="O arquivo tem só áudio, ou este navegador não tem como decodificar o vídeo (sem WebGL/WebAssembly)." icon />}
            {seg && state === 'error' && <Notice title="Não foi possível tocar este trecho" detail={error ?? undefined} icon />}
            {seg && slow && (state === 'loading' || state === 'waiting') && <Notice title={state === 'loading' ? 'Carregando...' : 'Aguardando imagem...'} />}

            {!!tags?.length && seg && <TagChips tags={tags} small max={4} className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5" />}
            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-1 bg-gradient-to-b from-overlay-strong to-transparent px-2 py-1">
                <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold text-ink">{camera.name}</span>
                    {seg && soft && <span className="chip bg-overlay text-[11px] text-ink-muted" title="O navegador não decodifica este vídeo (H.265): o app decodifica por conta própria, sem som">H.265 no app</span>}
                    {seg?.quality === 'sub' && <span className="chip bg-warn text-[11px] text-ink-inverse" title="A imagem principal não estava disponível neste trecho">Baixa definição</span>}
                </span>
                {onToggleMax && (
                    <button className="pointer-events-auto rounded p-0.5 text-lg text-ink opacity-70 hover:opacity-100" onClick={onToggleMax} title={maximized ? 'Voltar à grade' : 'Ampliar'}>
                        {maximized ? <MdFullscreenExit /> : <MdFullscreen />}
                    </button>
                )}
            </div>
        </div>
    );
}

function Notice({ title, detail, icon }: { title: string, detail?: string, icon?: boolean }) {
    return (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3">
            <div className="max-w-xs rounded-lg bg-overlay-strong px-3 py-2 text-center text-ink">
                <div className="flex items-center justify-center gap-1.5 text-[13px] font-semibold">{icon && <MdVideocamOff className="shrink-0" />} {title}</div>
                {detail && <div className="mt-0.5 text-[12px] text-ink-muted">{detail}</div>}
            </div>
        </div>
    );
}
