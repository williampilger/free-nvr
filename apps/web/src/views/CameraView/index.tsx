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
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MdChevronLeft, MdChevronRight, MdDownload, MdFullscreen, MdPause, MdPlayArrow, MdReplay10, MdForward10, MdSkipNext, MdSkipPrevious, MdVolumeOff, MdVolumeUp } from 'react-icons/md';
import { toast } from 'react-toastify';
import { formatDate, formatTime, streamName, toDateKey, type EventInfo, type SegmentInfo } from '@nvr/shared';
import API, { urls } from '@/api';
import LivePlayer, { toggleFullscreen } from '@/components/LivePlayer';
import Timeline from '@/components/Timeline';
import { Segmented } from '@/components/ui';

const RATES = [1, 2, 4, 8] as const;

const dayOf = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };

type Props = { cameraId: number, allowLive: boolean, initialTime?: number | null };

export default function CameraView({ cameraId, allowLive, initialTime }: Props) {
    const [dayKey, setDayKey] = useState(() => toDateKey(initialTime ?? Date.now()));
    const day = useMemo(() => dayOf(dayKey), [dayKey]);
    const isToday = dayKey === toDateKey(Date.now());
    const [data, setData] = useState<{ segments: SegmentInfo[], events: EventInfo[] }>({ segments: [], events: [] });
    const [loading, setLoading] = useState(true);
    const [live, setLive] = useState(allowLive && !initialTime);
    const [cur, setCur] = useState<{ id: number, offset: number, n: number } | null>(null);
    const [position, setPosition] = useState<number | null>(initialTime ?? null);
    const [paused, setPaused] = useState(false);
    const [rate, setRate] = useState<number>(1);
    const [muted, setMuted] = useState(true);
    const box = useRef<HTMLDivElement>(null);
    const video = useRef<HTMLVideoElement>(null);
    const liveVideo = useRef<HTMLVideoElement | null>(null);
    const pendingSeek = useRef<number | null>(initialTime ?? null);

    const segs = data.segments;

    // ─── dados do dia ───────────────────────────────────────────────────────
    const load = useCallback(async (signal?: AbortSignal) => {
        const r = await API.cameras.segments(cameraId, day, new Date(day.getTime() + 86_400_000), signal);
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
    const seek = useCallback((t: number) => {
        if (allowLive && t >= Date.now() - 20_000) { setLive(true); setCur(null); setPosition(null); return; }
        let idx = segs.findIndex(s => new Date(s.startAt).getTime() <= t && t < new Date(s.endAt).getTime());
        let offset = idx >= 0 ? (t - new Date(segs[idx].startAt).getTime()) / 1000 : 0;
        if (idx < 0) {
            idx = segs.findIndex(s => new Date(s.startAt).getTime() > t);
            offset = 0;
            if (idx < 0) {
                if (allowLive && isToday) { toast.info('Nada gravado depois desse horário: voltando ao vivo'); setLive(true); setCur(null); setPosition(null); }
                else toast.info('Nada gravado depois desse horário');
                return;
            }
            toast.info(`Sem gravação nesse horário: indo para ${formatTime(segs[idx].startAt)}`, { autoClose: 2000 });
        }
        setLive(false);
        setPaused(false);
        setCur(c => ({ id: segs[idx].id, offset, n: (c?.n ?? 0) + 1 }));
        setPosition(new Date(segs[idx].startAt).getTime() + offset * 1000);
    }, [segs, allowLive, isToday]);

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
    const goIdx = (i: number) => setCur(c => ({ id: segs[i].id, offset: 0, n: (c?.n ?? 0) + 1 }));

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
        if (cur.offset > 0 && cur.offset < v.duration) v.currentTime = cur.offset;
        v.playbackRate = rate;
        if (!paused) void v.play().catch(() => setPaused(true));
    };
    const onTime = () => {
        const v = video.current;
        if (v && seg) setPosition(new Date(seg.startAt).getTime() + v.currentTime * 1000);
    };
    const onEnded = async () => {
        if (!cur) return;
        if (curIdx >= 0 && curIdx + 1 < segs.length) { goIdx(curIdx + 1); return; }
        if (allowLive && isToday) { setLive(true); setCur(null); setPosition(null); return; }
        setPaused(true);
    };
    const onError = () => {
        if (!cur) return;
        toast.warn('Não consegui abrir este trecho: indo para o próximo', { autoClose: 2000 });
        if (curIdx >= 0 && curIdx + 1 < segs.length) goIdx(curIdx + 1);
    };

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
    const shiftDay = (d: number) => {
        const nd = new Date(day.getTime() + d * 86_400_000 + 3600_000);
        if (nd.getTime() > Date.now()) return;
        setDayKey(toDateKey(nd));
        setLive(false);
        setCur(null);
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
            {/* vídeo */}
            <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-xl bg-stage md:max-h-[72vh]">
                {live
                    ? <LivePlayer stream={streamName(cameraId)} audio muted={muted} poster={urls.snapshot(cameraId)} className="h-full w-full" onVideo={v => { liveVideo.current = v; }} />
                    : seg
                        ? <video key={seg.id} ref={video} src={urls.segment(seg.id)} className="h-full w-full object-contain" playsInline muted={muted}
                            onLoadedMetadata={onLoaded} onTimeUpdate={onTime} onEnded={() => void onEnded()} onError={onError}
                            onPlay={() => setPaused(false)} onPause={() => setPaused(true)} onClick={togglePlay} />
                        : <div className="flex h-full items-center justify-center text-ink-muted">{loading ? 'Carregando...' : segs.length ? 'Toque na linha do tempo para assistir' : 'Nada gravado neste dia'}</div>}
                <div className="pointer-events-none absolute left-2 top-2 flex gap-1">
                    {live
                        ? <span className="chip bg-live text-ink-inverse"><span className="size-2 rounded-full bg-ink-inverse" /> AO VIVO</span>
                        : position !== null && <span className="chip bg-overlay-strong text-ink tabular-nums">{formatDate(position)} {formatTime(position)}</span>}
                    {!live && rate !== 1 && <span className="chip bg-overlay-strong text-ink">{rate}x</span>}
                </div>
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
                <button className="ctl" onClick={() => toggleFullscreen(box.current, live ? liveVideo.current : video.current)} title="Tela cheia"><MdFullscreen /></button>
                {!live && seg && <a className="ctl" href={urls.segmentDownload(seg.id)} title="Baixar este trecho" download><MdDownload /></a>}
                {!live && <Segmented value={rate} onChange={setRate} options={RATES.map(r => ({ value: r, label: `${r}x` }))} />}
                {allowLive && isToday && !live && <button className="btn btn-live ml-auto" onClick={() => seek(Date.now())}><span className="size-2 rounded-full bg-ink-inverse" /> Ao vivo</button>}
            </div>

            {/* dia + linha do tempo */}
            <div className="panel p-3">
                <div className="mb-2 flex items-center gap-2">
                    <button className="btn btn-ghost btn-xs" onClick={() => shiftDay(-1)} aria-label="Dia anterior"><MdChevronLeft className="text-lg" /></button>
                    <input type="date" className="inp w-auto" value={dayKey} max={toDateKey(Date.now())} onChange={e => { if (e.target.value) { setDayKey(e.target.value); setLive(false); setCur(null); setPosition(null); } }} />
                    <button className="btn btn-ghost btn-xs" onClick={() => shiftDay(1)} disabled={isToday} aria-label="Próximo dia"><MdChevronRight className="text-lg" /></button>
                    <span className="ml-auto text-[12px] text-ink-muted">{data.events.length} movimento(s)</span>
                </div>
                <Timeline day={day} segments={segs} events={data.events} position={live ? null : position} live={live && isToday} onSeek={seek} />
            </div>

            {/* movimentos do dia */}
            {data.events.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                    {[...data.events].reverse().map(e => (
                        <button key={e.id} className="panel w-36 shrink-0 overflow-hidden text-left hover:border-accent" onClick={() => seek(new Date(e.startAt).getTime() - 3000)}>
                            {e.hasSnapshot
                                ? <img src={urls.eventSnapshot(e.id)} alt="" loading="lazy" className="aspect-video w-full bg-stage object-cover" />
                                : <div className="aspect-video w-full bg-stage" />}
                            <div className="px-2 py-1 text-[12px] tabular-nums text-ink-muted">{formatTime(e.startAt)}</div>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
