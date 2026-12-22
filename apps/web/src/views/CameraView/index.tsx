'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Uma câmera: ao vivo + linha do tempo do dia + reprodução das gravações
 *
 * A linha do tempo é a navegação: tocar no passado toca a gravação daquele ponto; a ponta direita (hoje) é o ao vivo.
 * Os arquivos são de 1 minuto: no fim de um, o próximo entra sozinho (e se houver um buraco, pula para o próximo
 * trecho gravado). Velocidade, ±10 s e "evento anterior/próximo" para achar o que interessa rápido.
 * O horário tocando vai para a URL (?t=), então recarregar ou mandar o link abre no mesmo ponto.
 *
 * 2026.12.16 - Nunca uma tela preta muda:
 *  - ao vivo: a imagem secundária (já conectada no servidor) aparece primeiro, com "Aguardando alta definição", e dá
 *    lugar à principal quando ela começar a tocar (ou fica, com "Alta definição indisponível", se a principal falhar);
 *  - gravação: horário sem gravação mostra "Sem gravação neste horário" (e a próxima), o arquivo carregando ou
 *    esperando quadros mostra "Aguardando imagem", e arquivo que não toca diz o motivo (apagado, corrompido, formato
 *    que o navegador não decodifica, só áudio). Os arquivos são cópia da câmera (sem recodificar): o aviso é na tela.
 *
 * 2026.12.20 - Registro do movimento (quando a câmera tem): desenhado por cima da gravação (MotionOverlay), com botão
 *   para mostrar/esconder (lembrado no aparelho).
 * 2026.12.21 - Quedas: a linha do tempo mostra listrado quando a câmera ficou sem imagem ou o gravador parou, e o
 *   horário sem gravação dentro de uma queda diz isso (em vez de só "Sem gravação neste horário").
 * 2026.12.21 - PTZ: no ao vivo, joystick sobre o vídeo (PtzPad) para quem pode mover; botão para mostrar/esconder.
 * 2026.12.21 - Ao vivo: Falar (microfone para a câmera), Luz e Sirene (ONVIF), quando a câmera tem.
 * 2026.12.21 - Botão direito / toque longo na linha do tempo e nos movimentos do dia: opções (RecordingActions).
 * 2026.12.22 - Tags: no vídeo enquanto o evento toca, nos movimentos do dia e na linha do tempo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MdChevronLeft, MdChevronRight, MdDownload, MdFiberManualRecord, MdFullscreen, MdGridOn, MdPause, MdPlayArrow, MdReplay10, MdCampaign, MdForward10, MdLightbulb, MdLock, MdLightbulbOutline, MdMic, MdMicOff, MdOpenWith, MdSkipNext, MdSkipPrevious, MdStop, MdVideocamOff, MdVolumeOff, MdVolumeUp } from 'react-icons/md';
import { toast } from 'react-toastify';
import { formatDate, formatTime, streamName, toDateKey, type EventInfo, type OutageInfo, type PtzInfo, type SegmentInfo } from '@nvr/shared';
import API, { notifyExports, urls } from '@/api';
import LivePlayer, { toggleFullscreen, type LiveState } from '@/components/LivePlayer';
import MotionOverlay, { useMotionOverlayPref } from '@/components/MotionOverlay';
import { LabelChip } from '@/components/ObjectLabel';
import PtzPad from '@/components/PtzPad';
import SegmentVideo, { type PlayerHandle } from '@/components/SegmentVideo';
import Timeline from '@/components/Timeline';
import { useLongPress } from '@/components/ContextMenu';
import { useRecordingActions } from '@/components/RecordingActions';
import { TagChips, tagsAt } from '@/components/Tags';
import { useDesktop } from '@/components/useMediaQuery';
import { outageAt, outageNotice, segmentIndexAt } from '@/lib/segments';
import { Segmented } from '@/components/ui';

const RATES = [1, 2, 4, 8] as const;

const dayOf = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };

type Props = {
    cameraId: number;
    cameraName?: string;
    allowLive: boolean;
    initialTime?: number | null;
    /** a câmera tem imagem secundária própria (mostrada enquanto a principal conecta) */
    hasSub?: boolean;
    /** gravação manual em andamento desde (ISO) */
    manualSince?: string | null;
    /** começou/parou a gravação manual: quem usa recarrega a câmera */
    onManualChange?: () => void;
    /** câmera que gira (null = sem PTZ) */
    ptz?: PtzInfo | null;
    admin?: boolean;
    /** mudou o PTZ (posição padrão, limites, seguir): quem usa recarrega a câmera */
    onPtzChange?: () => void;
    /** botões de luz, sirene e falar */
    extras?: { light: boolean, siren: boolean, talk: boolean };
};

/** situação do <video> da gravação */
type PlayState = 'loading' | 'waiting' | 'playing' | 'novideo' | 'error';
/** horário sem gravação: onde parou e o próximo trecho (auto = chegou tocando, pula sozinho) */
type Gap = { at: number, next: SegmentInfo | null, auto: boolean };

/** gravações vizinhas com folga menor que isso tocam em sequência, sem aviso */
const GAP_MS = 3000;

const MEDIA_ERROR: Record<number, string> = {
    1: 'A reprodução foi interrompida.',
    2: 'A conexão caiu enquanto o trecho carregava.',
    3: 'O arquivo está corrompido (a gravação foi interrompida no meio?).',
    4: 'O navegador não consegue tocar este arquivo (formato não suportado).',
};

export default function CameraView({ cameraId, cameraName = 'Câmera', allowLive, initialTime, hasSub = false, manualSince = null, onManualChange, ptz = null, admin = false, onPtzChange, extras }: Props) {
    const [showPtz, setShowPtz] = useState(true);
    const [talking, setTalking] = useState(false);
    const [lightOn, setLightOn] = useState(false);
    const [sirenOn, setSirenOn] = useState(false);
    const output = async (which: 'light' | 'siren', on: boolean) => {
        const r = await API.output(cameraId, which, on);
        if (r.success) (which === 'light' ? setLightOn : setSirenOn)(on);
    };
    const desktop = useDesktop();
    const [manualBusy, setManualBusy] = useState(false);
    /** botão Gravar/Parar: parar já pede o arquivo do trecho para baixar (bandeja Exportações) */
    const toggleManual = async () => {
        setManualBusy(true);
        const r = await API.cameras.manual(cameraId, manualSince ? 'stop' : 'start');
        setManualBusy(false);
        if (!r.success) return;
        onManualChange?.();
        if (r.data.exportId) {
            notifyExports();
            toast.success('Gravação salva e protegida da limpeza. O arquivo para baixar fica pronto em até 1 minuto (Exportações).');
        } else if (r.data.manualSince) toast.info('Gravando. Os trechos ficam protegidos da limpeza.', { autoClose: 2500 });
    };
    const [dayKey, setDayKey] = useState(() => toDateKey(initialTime ?? Date.now()));
    const day = useMemo(() => dayOf(dayKey), [dayKey]);
    const isToday = dayKey === toDateKey(Date.now());
    const [data, setData] = useState<{ segments: SegmentInfo[], events: EventInfo[], outages?: OutageInfo[], motionLog?: boolean }>({ segments: [], events: [] });
    const [showMotion, setShowMotion] = useMotionOverlayPref();
    const [loading, setLoading] = useState(true);
    const [live, setLive] = useState(allowLive && !initialTime);
    const [cur, setCur] = useState<{ id: number, offset: number, n: number } | null>(null);
    const [position, setPosition] = useState<number | null>(initialTime ?? null);
    const [paused, setPaused] = useState(false);
    const [rate, setRate] = useState<number>(1);
    const [muted, setMuted] = useState(true);
    const box = useRef<HTMLDivElement>(null);
    const video = useRef<PlayerHandle | null>(null);
    /** tocando pelo decodificador do app (H.265 que o navegador não mostra) */
    const [soft, setSoft] = useState(false);
    const liveVideo = useRef<HTMLVideoElement | null>(null);
    const pendingSeek = useRef<number | null>(initialTime ?? null);
    const [gap, setGap] = useState<Gap | null>(null);
    const [play, setPlay] = useState<PlayState>('loading');
    const [playError, setPlayError] = useState<string | null>(null);
    /** avisos de "carregando/aguardando" só depois de um instante (sem piscar a cada troca de arquivo) */
    const [slow, setSlow] = useState(false);

    const segs = data.segments;
    /** horário sem gravação que caiu numa queda (câmera sem imagem / gravador parado) */
    const gapOutage = gap ? outageAt(data.outages, gap.at) : undefined;

    // ─── dados do dia ───────────────────────────────────────────────────────
    const load = useCallback(async (signal?: AbortSignal) => {
        const r = await API.cameras.segments(cameraId, day, new Date(day.getTime() + 86_400_000), signal);
        if (signal?.aborted) return; // cancelada (trocou de dia/câmera): não é "carregou vazio"
        if (r.success) setData(r.data);
        setLoading(false);
    }, [cameraId, day]);

    useEffect(() => {
        const ac = new AbortController();
        setLoading(true);
        void load(ac.signal);
        // hoje: novos trechos entram na linha do tempo a cada 30 s
        const iv = isToday ? setInterval(() => void load(), 30_000) : undefined;
        return () => { ac.abort(); clearInterval(iv); };
    }, [load, isToday]);

    // ─── ir para um horário ─────────────────────────────────────────────────
    const actions = useRecordingActions({ onPlay: (_id, t) => seekRef.current(t), onChanged: () => void load() });
    const seekRef = useRef<(t: number) => void>(() => { /* definido abaixo */ });
    const goLive = useCallback(() => { setLive(true); setCur(null); setGap(null); setPosition(null); }, []);
    const seek = useCallback((t: number) => {
        if (allowLive && t >= Date.now() - 20_000) { goLive(); return; }
        const idx = segmentIndexAt(segs, t);
        setLive(false);
        setPosition(t);
        if (idx < 0) {
            // sem gravação aqui: diz isso na tela (com a próxima), em vez de pular sem avisar ou ficar preto
            setCur(null);
            setGap({ at: t, next: segs.find(s => new Date(s.startAt).getTime() > t) ?? null, auto: false });
            return;
        }
        const offset = (t - new Date(segs[idx].startAt).getTime()) / 1000;
        setGap(null);
        setPaused(false);
        setCur(c => ({ id: segs[idx].id, offset, n: (c?.n ?? 0) + 1 }));
    }, [segs, allowLive, goLive]);
    seekRef.current = seek;

    // ?t= da URL / do evento: espera os dados chegarem
    useEffect(() => {
        if (loading || pendingSeek.current === null) return;
        const t = pendingSeek.current;
        pendingSeek.current = null;
        seek(t);
    }, [loading, seek]);

    // horário tocando -> URL
    useEffect(() => {
        const u = new URL(location.href);
        if (live || position === null) u.searchParams.delete('t'); else u.searchParams.set('t', new Date(Math.floor(position / 1000) * 1000).toISOString());
        history.replaceState(history.state, '', u);
    }, [live, position === null ? null : Math.floor(position / 5000)]); // eslint-disable-line react-hooks/exhaustive-deps

    const curIdx = cur ? segs.findIndex(s => s.id === cur.id) : -1;
    const seg = curIdx >= 0 ? segs[curIdx] : null;
    const goIdx = (i: number) => { setGap(null); setCur(c => ({ id: segs[i].id, offset: 0, n: (c?.n ?? 0) + 1 })); };

    // trocou de arquivo: começa como "carregando"
    useEffect(() => { setPlay('loading'); setPlayError(null); }, [seg?.id]);
    useEffect(() => {
        setSlow(false);
        if (play === 'playing') return;
        const t = setTimeout(() => setSlow(true), 700);
        return () => clearTimeout(t);
    }, [play, seg?.id]);
    // chegou tocando num buraco: mostra o aviso e segue para a próxima gravação
    useEffect(() => {
        if (!gap?.auto || !gap.next) return;
        const next = gap.next;
        const t = setTimeout(() => seek(new Date(next.startAt).getTime()), 2500);
        return () => clearTimeout(t);
    }, [gap, seek]);

    // pulo dentro do mesmo arquivo (o <video> não recarrega, então onLoadedMetadata não roda de novo)
    useEffect(() => {
        const v = video.current;
        if (!v || !cur || v.readyState < 1) return;
        v.currentTime = cur.offset;
        if (!paused) void v.play().catch(() => setPaused(true));
    }, [cur?.n]); // eslint-disable-line react-hooks/exhaustive-deps

    const onLoaded = () => {
        const v = video.current;
        if (!v || !cur) return;
        // tem só áudio, ou o vídeo está num formato que o navegador não decodifica (ele toca o som e a tela fica preta)
        if (!v.videoWidth) setPlay('novideo');
        if (cur.offset > 0 && cur.offset < v.duration) v.currentTime = cur.offset;
        v.playbackRate = rate;
        if (!paused) void v.play().catch(() => setPaused(true));
    };
    const onTime = () => {
        const v = video.current;
        if (!v || !seg) return;
        const t = new Date(seg.startAt).getTime() + v.currentTime * 1000;
        setPosition(t);
        // tocando a secundária e a principal voltou neste ponto: passa para a principal
        if (seg.quality === 'sub') {
            const i = segmentIndexAt(segs, t);
            if (i >= 0 && segs[i].quality !== 'sub') seek(t);
        }
    };
    const onEnded = async () => {
        if (!cur || !seg) return;
        const end = new Date(seg.endAt).getTime();
        // continua no que cobre o instante seguinte (principal de preferência), se houver
        if (segmentIndexAt(segs, end + 100) >= 0) { seek(end + 100); return; }
        const next = segs.find(s => new Date(s.startAt).getTime() > end);
        if (next && new Date(next.startAt).getTime() - end <= GAP_MS) { seek(new Date(next.startAt).getTime()); return; }
        if (!next && allowLive && isToday) { goLive(); return; }
        setCur(null);
        setPosition(end);
        setGap({ at: end, next: next ?? null, auto: true });
    };
    const onError = async () => {
        const v = video.current;
        if (!cur || !seg) return;
        let msg = MEDIA_ERROR[v?.error?.code ?? 0] ?? 'Não foi possível tocar este trecho.';
        // 404 = o arquivo foi apagado (limpeza) depois que a linha do tempo carregou
        try {
            const r = await fetch(urls.segment(seg.id), { method: 'HEAD', cache: 'no-store' });
            if (r.status === 404) msg = 'O arquivo deste trecho não existe mais (apagado pela limpeza?).';
            else if (!r.ok) msg = `O servidor não entregou o arquivo (erro ${r.status}).`;
        } catch { /* sem rede: fica a mensagem do navegador */ }
        setPlay('error');
        setPlayError(msg);
    };
    const nextSeg = curIdx >= 0 ? segs[curIdx + 1] : undefined;

    useEffect(() => { if (video.current) video.current.playbackRate = rate; }, [rate]);
    useEffect(() => { if (video.current) video.current.muted = muted; }, [muted, cur]);

    const togglePlay = () => {
        const v = video.current;
        if (!v) return;
        if (v.paused) { void v.play(); setPaused(false); } else { v.pause(); setPaused(true); }
    };
    const jump = (s: number) => { if (position !== null) seek(position + s * 1000); };
    const sortedEvents = data.events;
    const ref = position ?? Date.now();
    const prevEvent = [...sortedEvents].reverse().find(e => new Date(e.startAt).getTime() < ref - 3000);
    const nextEvent = sortedEvents.find(e => new Date(e.startAt).getTime() > ref + 1000);
    const goEvent = (e: EventInfo | undefined) => { if (e) seek(new Date(e.startAt).getTime() - 3000); };
    /** movimento identificado no ponto que está tocando (selo no vídeo) */
    const atEvent = !live && position !== null
        ? sortedEvents.find(e => e.type === 'motion' && e.label && new Date(e.startAt).getTime() - 1000 <= position && position <= (e.endAt ? new Date(e.endAt).getTime() : Date.now()) + 1000)
        : undefined;
    const shiftDay = (d: number) => {
        const nd = new Date(day.getTime() + d * 86_400_000 + 3600_000);
        if (nd.getTime() > Date.now()) return;
        setDayKey(toDateKey(nd));
        setLive(false);
        setCur(null);
        setGap(null);
        setPosition(null);
    };

    // teclado (PC): espaço, setas
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.target as HTMLElement)?.closest('input,select,textarea')) return;
            if (e.key === ' ' && !live) { e.preventDefault(); togglePlay(); }
            if (e.key === 'ArrowLeft') jump(-10);
            if (e.key === 'ArrowRight') jump(10);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    return (
        <div className="flex flex-col gap-3">
            {actions.node}
            {/* vídeo */}
            <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-xl bg-stage md:max-h-[72vh]">
                {live
                    ? <LiveDual cameraId={cameraId} hasSub={hasSub} muted={muted} talk={talking} onVideo={v => { liveVideo.current = v; }} />
                    : seg
                        ? <SegmentVideo key={seg.id} ref={video} src={urls.segment(seg.id)} softKey={`${cameraId}:${seg.quality}`} className="h-full w-full object-contain" muted={muted}
                            onSoft={setSoft}
                            onLoadedData={() => setPlay(p => (p === 'loading' ? 'playing' : p))}
                            onLoadStart={() => setPlay('loading')} onLoadedMetadata={onLoaded} onTimeUpdate={onTime} onEnded={() => void onEnded()} onError={() => void onError()}
                            onWaiting={() => setPlay(p => (p === 'novideo' || p === 'error' ? p : 'waiting'))}
                            onPlaying={() => setPlay(p => (p === 'novideo' ? p : 'playing'))}
                            onPlay={() => setPaused(false)} onPause={() => setPaused(true)} onClick={togglePlay} />
                        : !gap && <div className="flex h-full items-center justify-center text-ink-muted">{loading ? 'Carregando...' : segs.length ? 'Toque na linha do tempo para assistir' : 'Nada gravado neste dia'}</div>}
                {!live && seg && data.motionLog && showMotion && (
                    <MotionOverlay cameraId={cameraId} range={{ from: new Date(seg.startAt).getTime(), to: new Date(seg.endAt).getTime() }}
                        getTime={() => { const v = video.current; return v && v.readyState >= 1 ? new Date(seg.startAt).getTime() + v.currentTime * 1000 : null; }}
                        getVideoSize={() => { const v = video.current; return v && v.videoWidth ? [v.videoWidth, v.videoHeight] : null; }} />
                )}
                {!live && gap && (
                    <Overlay title={gapOutage ? outageNotice(gapOutage).title : 'Sem gravação neste horário'} icon
                        detail={(gapOutage ? `${outageNotice(gapOutage).detail} ` : '') + (gap.next
                            ? (gap.auto ? `Pulando para a próxima gravação, às ${formatTime(gap.next.startAt)}...` : `A próxima gravação começa às ${formatTime(gap.next.startAt)}.`)
                            : 'Não há gravação depois deste horário neste dia.')}>
                        {gap.next && !gap.auto && <button className="btn btn-xs" onClick={() => seek(new Date(gap.next!.startAt).getTime())}>Ir para {formatTime(gap.next.startAt)}</button>}
                        {allowLive && isToday && <button className="btn btn-live btn-xs" onClick={goLive}>Ao vivo</button>}
                    </Overlay>
                )}
                {!live && seg && play === 'novideo' && (
                    <Overlay title="Este trecho não tem imagem" icon
                        detail="O arquivo tem só áudio, ou este navegador não tem como decodificar o vídeo (sem WebGL/WebAssembly).">
                        {nextSeg && <button className="btn btn-xs" onClick={() => goIdx(curIdx + 1)}>Próximo trecho</button>}
                    </Overlay>
                )}
                {!live && seg && play === 'error' && (
                    <Overlay title="Não foi possível tocar este trecho" icon detail={playError ?? undefined}>
                        {nextSeg && <button className="btn btn-xs" onClick={() => goIdx(curIdx + 1)}>Próximo trecho</button>}
                    </Overlay>
                )}
                {!live && seg && slow && (play === 'loading' || play === 'waiting') && (
                    <Overlay title={play === 'loading' ? 'Carregando o trecho...' : 'Aguardando imagem...'} />
                )}
                <div className="pointer-events-none absolute left-2 top-2 flex gap-1">
                    {manualSince && <span className="chip bg-live text-ink-inverse"><span className="size-2 animate-pulse rounded-full bg-ink-inverse" /> GRAVANDO <Elapsed since={manualSince} /></span>}
                    {live
                        ? <span className="chip bg-live text-ink-inverse"><span className="size-2 rounded-full bg-ink-inverse" /> AO VIVO</span>
                        : position !== null && <span className="chip bg-overlay-strong text-ink tabular-nums">{formatDate(position)} {formatTime(position)}</span>}
                    {!live && seg && soft && <span className="chip bg-overlay text-ink-muted" title="O navegador não decodifica este vídeo (H.265): o app decodifica por conta própria, sem som">H.265 no app</span>}
                    {!live && seg?.quality === 'sub' && <span className="chip bg-warn text-ink-inverse" title="A imagem principal não estava disponível neste trecho">Baixa definição</span>}
                    {!live && rate !== 1 && <span className="chip bg-overlay-strong text-ink">{rate}x</span>}
                    {atEvent?.label && <LabelChip label={atEvent.label} />}
                    {!live && <TagChips tags={tagsAt(data.events, position)} />}
                </div>
                {live && ptz?.canMove && showPtz && <PtzPad cameraId={cameraId} ptz={ptz} admin={admin} onChanged={onPtzChange} />}
            </div>

            {/* controles */}
            <div className="flex flex-wrap items-center gap-2">
                {!live && (
                    <>
                        <button className="ctl" onClick={togglePlay} disabled={!seg} aria-label={paused ? 'Tocar' : 'Pausar'}>{paused ? <MdPlayArrow /> : <MdPause />}</button>
                        <button className="ctl" onClick={() => jump(-10)} disabled={!seg} aria-label="Voltar 10 s"><MdReplay10 /></button>
                        <button className="ctl" onClick={() => jump(10)} disabled={!seg} aria-label="Avançar 10 s"><MdForward10 /></button>
                    </>
                )}
                <button className="ctl" onClick={() => goEvent(prevEvent)} disabled={!prevEvent} title="Movimento anterior"><MdSkipPrevious /></button>
                <button className="ctl" onClick={() => goEvent(nextEvent)} disabled={!nextEvent} title="Próximo movimento"><MdSkipNext /></button>
                <button className={`ctl ${muted ? '' : 'ctl-on'}`} onClick={() => setMuted(m => !m)} title={muted ? 'Ligar o som' : 'Tirar o som'}>{muted ? <MdVolumeOff /> : <MdVolumeUp />}</button>
                <button className="ctl" onClick={() => toggleFullscreen(box.current, live ? liveVideo.current : video.current instanceof HTMLVideoElement ? video.current : null)} title="Tela cheia"><MdFullscreen /></button>
                {!live && seg && <a className="ctl" href={urls.segmentDownload(seg.id)} title="Baixar este trecho" download><MdDownload /></a>}
                {!live && data.motionLog && (
                    <button className={`ctl ${showMotion ? 'ctl-on' : ''}`} onClick={() => setShowMotion(!showMotion)} aria-pressed={showMotion}
                        title={showMotion ? 'Esconder onde o detector viu movimento' : 'Mostrar onde o detector viu movimento (registro do movimento)'}><MdGridOn /></button>
                )}
                {!live && <Segmented value={rate} onChange={setRate} options={RATES.map(r => ({ value: r, label: `${r}x` }))} />}
                {live && ptz?.canMove && (
                    <button className={`ctl ${showPtz ? 'ctl-on' : ''}`} onClick={() => setShowPtz(v => !v)} aria-pressed={showPtz}
                        title={showPtz ? 'Esconder o joystick' : 'Mostrar o joystick (girar a câmera)'}><MdOpenWith /></button>
                )}
                {live && extras?.talk && (
                    <button className={`ctl ${talking ? 'ctl-on' : ''}`} onClick={() => setTalking(t => !t)} aria-pressed={talking}
                        title={talking ? 'Parar de falar' : 'Falar pela câmera (rede de casa ou VPN)'}>{talking ? <MdMic /> : <MdMicOff />}</button>
                )}
                {live && extras?.light && (
                    <button className={`ctl ${lightOn ? 'ctl-on' : ''}`} onClick={() => void output('light', !lightOn)} aria-pressed={lightOn}
                        title={lightOn ? 'Apagar a luz da câmera' : 'Acender a luz da câmera'}>{lightOn ? <MdLightbulb /> : <MdLightbulbOutline />}</button>
                )}
                {live && extras?.siren && (
                    <button className={`ctl ${sirenOn ? 'ctl-on' : ''}`} onClick={() => void output('siren', !sirenOn)} aria-pressed={sirenOn}
                        title={sirenOn ? 'Parar a sirene' : 'Tocar a sirene da câmera (até 1 min)'}><MdCampaign /></button>
                )}
                {allowLive && (
                    <button className={`btn ${manualSince ? 'btn-live' : ''}`} onClick={() => void toggleManual()} disabled={manualBusy}
                        title={manualSince ? 'Parar e preparar o arquivo para baixar' : 'Gravar agora (protegido da limpeza)'}>
                        {manualSince ? <><MdStop /> Parar</> : <><MdFiberManualRecord className="text-live" /> Gravar</>}
                    </button>
                )}
                {allowLive && isToday && !live && <button className="btn btn-live ml-auto" onClick={goLive}><span className="size-2 rounded-full bg-ink-inverse" /> Ao vivo</button>}
            </div>

            {/* dia + linha do tempo */}
            <div className="panel p-3">
                <div className="mb-2 flex items-center gap-2">
                    <button className="btn btn-ghost btn-xs" onClick={() => shiftDay(-1)} aria-label="Dia anterior"><MdChevronLeft className="text-lg" /></button>
                    <input type="date" className="inp w-auto" value={dayKey} max={toDateKey(Date.now())} onChange={e => { if (e.target.value) { setDayKey(e.target.value); setLive(false); setCur(null); setGap(null); setPosition(null); } }} />
                    <button className="btn btn-ghost btn-xs" onClick={() => shiftDay(1)} disabled={isToday} aria-label="Próximo dia"><MdChevronRight className="text-lg" /></button>
                    <span className="ml-auto text-[12px] text-ink-muted">{data.events.length} movimento(s)</span>
                </div>
                <Timeline day={day} rows={[{ id: cameraId, segments: segs, events: data.events, outages: data.outages }]} position={live ? null : position} live={live && isToday} onSeek={seek} mode={desktop ? 'nvr' : 'app'}
                    onContext={(t, _id, x, y) => actions.atTime({ cameraId, cameraName, t, segments: segs, events: data.events, x, y })} />
            </div>

            {/* movimentos do dia */}
            {data.events.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                    {[...data.events].reverse().map(e => (
                        <EventThumb key={e.id} ev={e} onClick={() => seek(new Date(e.startAt).getTime() - 3000)} onMenu={(x, y) => actions.event({ ...e, cameraName }, x, y)} />
                    ))}
                </div>
            )}
        </div>
    );
}

/** movimento do dia (faixa embaixo da linha do tempo): toque vai para ele; botão direito / toque longo, opções */
function EventThumb({ ev, onClick, onMenu }: { ev: EventInfo, onClick: () => void, onMenu: (x: number, y: number) => void }) {
    const lp = useLongPress(onMenu);
    return (
        <button className="panel relative w-36 shrink-0 select-none overflow-hidden text-left hover:border-accent" onClick={onClick} {...lp}>
            {ev.protectedBy !== null && <span className="chip absolute right-1 top-1 bg-overlay-strong px-1 text-ink" title="Protegido: a limpeza automática não apaga"><MdLock className="text-tl-manual" /></span>}
            {ev.hasSnapshot
                ? <img src={urls.eventSnapshot(ev.id)} alt="" loading="lazy" draggable={false} className="pointer-events-none aspect-video w-full bg-stage object-cover" />
                : <div className="aspect-video w-full bg-stage" />}
            {/* em cima do pé da foto (w-36 = 144 px: foto 16:9 de 81 px) */}
            {ev.tags.length > 0 && <TagChips tags={ev.tags} small max={2} className="pointer-events-none absolute inset-x-1 top-[61px]" />}
            <div className="px-2 py-1 text-[12px] tabular-nums text-ink-muted">{formatTime(ev.startAt)}</div>
        </button>
    );
}

/** aviso sobre o vídeo (centralizado), com botões opcionais */
function Overlay({ title, detail, icon, children }: { title: string, detail?: string, icon?: boolean, children?: ReactNode }) {
    return (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div className="pointer-events-auto max-w-md rounded-lg bg-overlay-strong px-4 py-3 text-center text-ink">
                <div className="flex items-center justify-center gap-2 font-semibold">{icon && <MdVideocamOff className="shrink-0 text-lg" />} {title}</div>
                {detail && <div className="mt-1 text-[13px] text-ink-muted">{detail}</div>}
                {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
            </div>
        </div>
    );
}

/**
 * Ao vivo da tela da câmera: a imagem secundária (já conectada no servidor, aparece rápido) por baixo e a principal
 * por cima, invisível até começar a tocar. Quando a principal toca, a secundária é desligada (menos dados).
 */
function LiveDual({ cameraId, hasSub, muted, talk, onVideo }: { cameraId: number, hasSub: boolean, muted: boolean, talk: boolean, onVideo: (v: HTMLVideoElement | null) => void }) {
    const [hd, setHd] = useState<LiveState>('connecting');
    const waitingHd = hasSub && hd !== 'playing';
    return (
        <div className="relative h-full w-full">
            {waitingHd && <LivePlayer stream={streamName(cameraId, true)} poster={urls.snapshot(cameraId, true)} className="absolute inset-0 h-full w-full" />}
            <LivePlayer stream={streamName(cameraId)} audio muted={muted} talk={talk} poster={hasSub ? undefined : urls.snapshot(cameraId)} quiet={hasSub}
                className={`absolute inset-0 h-full w-full ${waitingHd ? 'opacity-0' : ''}`} onState={setHd} onVideo={onVideo} />
            {waitingHd && (
                <span className="chip pointer-events-none absolute bottom-2 right-2 bg-overlay-strong text-[11px] text-ink-muted">
                    {hd === 'failed' ? 'Alta definição indisponível' : 'Aguardando alta definição'}
                </span>
            )}
        </div>
    );
}

/** tempo desde (mm:ss ou h:mm:ss), atualizado a cada segundo */
function Elapsed({ since }: { since: string }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(iv); }, []);
    const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
    const h = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return <span className="tabular-nums">{h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`}</span>;
}
