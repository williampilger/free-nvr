'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Gravações: escolhe a câmera e o dia
 * 2026.12.16 - Refeita no jeito da reprodução dos gravadores Intelbras:
 *  - computador (estilo NVR): calendário com os dias gravados e as câmeras ao lado; vídeo em cima; linha do tempo
 *    de 24 h embaixo, uma faixa por câmera (clique vai, roda aproxima, arrastar desloca);
 *  - celular (estilo app): vídeo em cima, agulha fixa no meio da régua (arrasta e solta, pinça aproxima), dia e
 *    câmeras em botões;
 *  - até 4 câmeras tocando juntas, no mesmo horário (ver PlaybackTile: uma é o relógio, as outras acompanham);
 *  - recorte: marcar início e fim (botões ou arrastando na régua, no computador) e exportar um MP4 (uma câmera) ou
 *    um ZIP (várias). O servidor monta o arquivo; a bandeja Exportações avisa quando ficar pronto;
 *  - gravações manuais do dia (protegidas da limpeza): ir, exportar e, para o administrador, tirar a proteção.
 * 2026.12.21 - Recorte também exclui (admin): o mesmo início/fim e câmeras, com prévia do que some. "Dia inteiro" marca o
 *   dia todo de uma vez.
 * 2026.12.21 - Botão direito / toque longo na linha do tempo: opções do trecho ali (exportar, excluir, baixar, marcar no
 *   recorte, copiar o link) — RecordingActions.
 * 2026.12.22 - Tags: aparecem no quadro enquanto o evento toca, na linha do tempo (risco colorido), na lista das
 *   gravações manuais e numa lista "Com tag" do dia; "Tags" no menu do evento/linha do tempo e nas listas.
 * URL: ?cameras=1,3&t=ISO (recarregar ou mandar o link abre no mesmo ponto). ?camera=1 também vale.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
    MdCalendarMonth, MdChevronLeft, MdChevronRight, MdContentCut, MdForward30, MdFullscreen, MdGridOn, MdPause, MdPlayArrow, MdReplay30,
    MdDeleteForever, MdLabel, MdShield, MdSkipNext, MdSkipPrevious, MdVolumeOff, MdVolumeUp,
} from 'react-icons/md';
import { toast } from 'react-toastify';
import { EXPORT_MAX_HOURS, formatDate, formatTime, toDateKey, type CameraInfo, type EventInfo, type OutageInfo, type SegmentInfo } from '@nvr/shared';
import API, { notifyExports } from '@/api';
import { useIsAdmin } from '@/components/Account';
import Calendar from '@/components/Calendar';
import { useMotionOverlayPref } from '@/components/MotionOverlay';
import { toggleFullscreen } from '@/components/LivePlayer';
import Timeline from '@/components/Timeline';
import { Checkbox, Empty, Modal, Segmented, Spinner, useConfirm } from '@/components/ui';
import DeleteRecordings, { type DeleteRecordingsTarget } from '@/components/DeleteRecordings';
import { useRecordingActions } from '@/components/RecordingActions';
import { TagChips, tagsAt } from '@/components/Tags';
import { useDesktop } from '@/components/useMediaQuery';
import { segmentAt } from '@/lib/segments';
import PlaybackTile from './PlaybackTile';

const MAX_CAMS = 4;
const RATES = [1, 2, 4, 8] as const;
/** trechos com folga menor que isso tocam em sequência, sem aviso */
const GAP_MS = 3000;

type DayData = { segments: SegmentInfo[], events: EventInfo[], outages?: OutageInfo[], motionLog?: boolean };
type Gap = { at: number, next: number | null, auto: boolean };
type Cut = { on: boolean, s: number | null, e: number | null, ids: number[] };

const dayOf = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const startOf = (s: { startAt: string }) => new Date(s.startAt).getTime();
const endOf = (s: { endAt: string }) => new Date(s.endAt).getTime();
const parseIds = (v: string | null) => (v ?? '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0);

export default function RecordingsView() {
    const sp = useSearchParams();
    const desktop = useDesktop();
    const admin = useIsAdmin();
    const { confirm, node: confirmNode } = useConfirm();
    const t0 = sp.get('t') ? new Date(sp.get('t')!).getTime() : null;

    const [cams, setCams] = useState<CameraInfo[] | null>(null);
    const [selected, setSelected] = useState<number[]>(() => [...parseIds(sp.get('cameras')), ...parseIds(sp.get('camera'))].slice(0, MAX_CAMS));
    const [dayKey, setDayKey] = useState(() => toDateKey(t0 && !Number.isNaN(t0) ? t0 : Date.now()));
    const day = useMemo(() => dayOf(dayKey), [dayKey]);
    const isToday = dayKey === toDateKey(Date.now());
    const [data, setData] = useState<Record<number, DayData>>({});
    const [showMotion, setShowMotion] = useMotionOverlayPref();
    const [loading, setLoading] = useState(true);

    // relógio da reprodução
    const [pos, setPos] = useState<number | null>(null);
    const [seekN, setSeekN] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [rate, setRate] = useState<number>(1);
    const [audio, setAudio] = useState(false);
    const [buffering, setBuffering] = useState(false);
    const [maxId, setMaxId] = useState<number | null>(null);
    const [gap, setGap] = useState<Gap | null>(null);
    const [cut, setCut] = useState<Cut>({ on: false, s: null, e: null, ids: [] });
    const [calOpen, setCalOpen] = useState(false);
    const [toDelete, setToDelete] = useState<DeleteRecordingsTarget | null>(null);
    const pendingSeek = useRef<number | null>(t0 && !Number.isNaN(t0) ? t0 : null);
    const grid = useRef<HTMLDivElement>(null);

    // ─── câmeras e dados do dia ─────────────────────────────────────────────
    useEffect(() => {
        void API.cameras.list().then(r => {
            if (!r.success) return;
            setCams(r.data.cameras);
            setSelected(sel => {
                const ok = sel.filter(id => r.data.cameras.some(c => c.id === id));
                return ok.length ? ok : r.data.cameras.slice(0, 1).map(c => c.id);
            });
        });
    }, []);

    const selKey = selected.join(',');
    const load = useCallback(async (signal?: AbortSignal) => {
        const to = new Date(day.getTime() + 86_400_000);
        const res = await Promise.all(selected.map(id => API.cameras.segments(id, day, to, signal)));
        const next: Record<number, DayData> = {};
        res.forEach((r, i) => { if (r.success) next[selected[i]] = r.data; });
        if (!signal?.aborted) { setData(next); setLoading(false); }
    }, [day, selKey]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!selected.length) return;
        const ac = new AbortController();
        setLoading(true);
        void load(ac.signal);
        const iv = isToday ? setInterval(() => void load(), 30_000) : undefined;
        return () => { ac.abort(); clearInterval(iv); };
    }, [load, isToday, selected.length]);

    const segsOf = useCallback((id: number) => data[id]?.segments ?? [], [data]);
    const segAt = useCallback((id: number, t: number) => segmentAt(segsOf(id), t), [segsOf]);
    /** primeiro começo de gravação (de qualquer câmera) depois de t */
    const nextStart = useCallback((t: number) => {
        let best: number | null = null;
        for (const id of selected) for (const s of segsOf(id)) { const st = startOf(s); if (st > t && (best === null || st < best)) best = st; }
        return best;
    }, [selected, segsOf]);
    const firstOfDay = useMemo(() => nextStart(day.getTime() - 1), [nextStart, day]);

    const masterId = pos === null ? null : selected.find(id => segAt(id, pos)) ?? null;

    // ─── pulos ──────────────────────────────────────────────────────────────
    /** pulo pedido pela pessoa: todos os quadros vão ao ponto exato */
    const seek = useCallback((t: number, play = true) => {
        setPos(t);
        setSeekN(n => n + 1);
        setPlaying(play);
        setBuffering(false);
        const any = selected.some(id => segAt(id, t));
        setGap(any ? null : { at: t, next: nextStart(t), auto: false });
    }, [selected, segAt, nextStart]);

    // ?t= da URL: espera os dados
    useEffect(() => {
        if (loading || pendingSeek.current === null) return;
        const t = pendingSeek.current;
        pendingSeek.current = null;
        seek(t, false);
    }, [loading, seek]);

    /** o arquivo do mestre acabou: segue para o próximo, de qualquer câmera */
    const onMasterEnded = useCallback((end: number) => {
        if (masterId === null) return;
        if (segAt(masterId, end + 100)) { setPos(end + 100); return; }
        const own = segsOf(masterId).find(s => startOf(s) >= end - 500 && startOf(s) - end <= GAP_MS);
        if (own) { setPos(Math.max(end, startOf(own)) + 1); return; }
        if (selected.some(id => id !== masterId && segAt(id, end + 500))) { setPos(end + 500); return; }
        setPos(end);
        setGap({ at: end, next: nextStart(end), auto: true });
    }, [masterId, segsOf, selected, segAt, nextStart]);

    // chegou tocando num buraco de todas as câmeras: avisa e pula para a próxima gravação
    useEffect(() => {
        if (!gap?.auto) return;
        if (gap.next === null) { setPlaying(false); return; }
        const next = gap.next;
        const t = setTimeout(() => seek(next), 2500);
        return () => clearTimeout(t);
    }, [gap, seek]);

    // URL
    useEffect(() => {
        const u = new URL(location.href);
        u.searchParams.delete('camera');
        if (selected.length) u.searchParams.set('cameras', selected.join(',')); else u.searchParams.delete('cameras');
        if (pos === null) u.searchParams.delete('t'); else u.searchParams.set('t', new Date(Math.floor(pos / 1000) * 1000).toISOString());
        history.replaceState(history.state, '', u);
    }, [selKey, pos === null ? null : Math.floor(pos / 5000)]); // eslint-disable-line react-hooks/exhaustive-deps

    // ─── controles ──────────────────────────────────────────────────────────
    const togglePlay = () => {
        if (pos === null || (gap && !gap.auto)) {
            const t = pos !== null && gap?.next ? gap.next : firstOfDay;
            if (t === null) { toast.info('Nada gravado neste dia'); return; }
            seek(t);
            return;
        }
        setPlaying(p => !p);
    };
    const jump = (s: number) => { if (pos !== null) seek(Math.max(day.getTime(), pos + s * 1000), playing); };
    const allEvents = useMemo(() => selected.flatMap(id => data[id]?.events ?? []).filter(e => e.type === 'motion').sort((a, b) => startOf(a) - startOf(b)), [data, selKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const manuals = useMemo(() => selected.flatMap(id => (data[id]?.events ?? []).filter(e => e.type === 'manual')).sort((a, b) => startOf(a) - startOf(b)), [data, selKey]); // eslint-disable-line react-hooks/exhaustive-deps
    const ref = pos ?? Date.now();
    const prevEvent = [...allEvents].reverse().find(e => startOf(e) < ref - 3000);
    const nextEvent = allEvents.find(e => startOf(e) > ref + 1000);
    const goEvent = (e: EventInfo | undefined) => { if (e) seek(startOf(e) - 3000); };
    const changeDay = (k: string) => {
        setDayKey(k);
        setPos(null);
        setPlaying(false);
        setGap(null);
        setCut(c => ({ ...c, s: null, e: null }));
        setCalOpen(false);
    };
    const shiftDay = (d: number) => {
        const nd = new Date(day.getTime() + d * 86_400_000 + 3600_000);
        if (nd.getTime() > Date.now()) return;
        changeDay(toDateKey(nd));
    };
    const toggleCam = (id: number) => {
        setSelected(sel => {
            if (sel.includes(id)) return sel.length > 1 ? sel.filter(x => x !== id) : sel;
            if (sel.length >= MAX_CAMS) { toast.info(`No máximo ${MAX_CAMS} câmeras ao mesmo tempo`); return sel; }
            return [...sel, id];
        });
        setMaxId(null);
        // os quadros novos entram no mesmo horário
        setSeekN(n => n + 1);
    };

    // teclado (PC): espaço, setas
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.target as HTMLElement)?.closest('input,select,textarea')) return;
            if (e.key === ' ') { e.preventDefault(); togglePlay(); }
            if (e.key === 'ArrowLeft') jump(-30);
            if (e.key === 'ArrowRight') jump(30);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    // ─── recorte / exportar ─────────────────────────────────────────────────
    const startCut = () => setCut({ on: true, s: null, e: null, ids: [...selected] });
    const actions = useRecordingActions({
        onCut: (id, r) => setCut({ on: true, s: Math.max(r.s, day.getTime()), e: Math.min(r.e, Date.now()), ids: [id] }),
        onPlay: (_id, t) => seek(t),
        onChanged: () => void load(),
    });
    const cutRange = cut.s !== null && cut.e !== null && cut.e > cut.s ? { s: cut.s, e: cut.e } : null;
    const cutPreview = cut.on ? (cutRange ?? (cut.s !== null && pos !== null && pos > cut.s ? { s: cut.s, e: pos } : null)) : null;
    const doExport = async (ids: number[], s: number, e: number) => {
        if (e - s > EXPORT_MAX_HOURS * 3600_000) { toast.error(`No máximo ${EXPORT_MAX_HOURS} horas por exportação`); return false; }
        const r = await API.exports.create({ cameraIds: ids, startAt: new Date(s).toISOString(), endAt: new Date(e).toISOString() });
        if (!r.success) return false;
        notifyExports();
        toast.success(ids.length > 1 ? 'Exportação pedida: um ZIP com as câmeras. Acompanhe em Exportações.' : 'Exportação pedida. Acompanhe em Exportações.');
        return true;
    };
    const exportCut = async () => {
        if (!cutRange) return;
        if (!cut.ids.length) { toast.error('Escolha pelo menos uma câmera'); return; }
        if (await doExport(cut.ids, cutRange.s, cutRange.e)) setCut({ on: false, s: null, e: null, ids: [] });
    };
    const wholeDay = () => {
        const s = day.getTime();
        const e = Math.min(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime(), Date.now());
        setCut(c => ({ ...c, s, e }));
    };
    const deleteCut = () => {
        if (!cutRange || !cut.ids.length || !cams) return;
        const full = cutRange.s === day.getTime() && cutRange.e >= Math.min(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime(), Date.now()) - 1000;
        setToDelete({
            cameras: cut.ids.map(id => ({ id, name: cams.find(c => c.id === id)?.name ?? `#${id}` })),
            startAt: cutRange.s, endAt: cutRange.e,
            what: full ? `Todo o dia ${formatDate(cutRange.s)}` : `${formatDate(cutRange.s)}, das ${formatTime(cutRange.s)} às ${formatTime(cutRange.e)}`,
        });
    };
    const unprotect = async (e: EventInfo) => {
        if (!(await confirm('Tirar a proteção?', <>A gravação manual de <b>{e.cameraName}</b> ({formatTime(e.startAt)} - {e.endAt ? formatTime(e.endAt) : 'agora'}) volta a seguir a limpeza normal e pode ser apagada.</>, { danger: true, ok: 'Tirar a proteção' }))) return;
        if ((await API.events.removeManual(e.id)).success) void load();
    };

    if (!cams) return <Spinner />;
    if (!cams.length) return <Empty>Nenhuma câmera.</Empty>;

    const camName = (id: number) => cams.find(c => c.id === id)?.name ?? `#${id}`;
    const visible = maxId !== null && selected.includes(maxId) ? [maxId] : selected;
    const cols = visible.length === 1 ? 'grid-cols-1' : 'grid-cols-2';
    const rows = selected.map(id => ({ id, label: camName(id), segments: segsOf(id), events: data[id]?.events ?? [], outages: data[id]?.outages }));

    const tiles = (
        <div ref={grid} className="mx-auto w-full bg-app" style={desktop ? { maxWidth: 'calc((100vh - 360px) * 16 / 9)' } : undefined}>
            <div className={`grid gap-1 ${cols}`}>
                {visible.map(id => (
                    <PlaybackTile key={id} camera={{ id, name: camName(id) }} segments={segsOf(id)} pos={pos} seekN={seekN} playing={playing} rate={rate}
                        master={id === masterId} audio={audio && id === (masterId ?? selected[0])} hold={buffering}
                        onTime={t => setPos(t)} onEnded={onMasterEnded} onBuffering={setBuffering}
                        maximized={maxId === id} onToggleMax={selected.length > 1 ? () => setMaxId(m => (m === id ? null : id)) : undefined}
                        motionLog={!!data[id]?.motionLog && showMotion} outages={data[id]?.outages} tags={tagsAt(data[id]?.events, pos)} />
                ))}
            </div>
        </div>
    );

    const controls = (
        <div className="flex flex-wrap items-center gap-2">
            <button className="ctl" onClick={togglePlay} aria-label={playing ? 'Pausar' : 'Tocar'}>{playing ? <MdPause /> : <MdPlayArrow />}</button>
            <button className="ctl" onClick={() => jump(-30)} disabled={pos === null} aria-label="Voltar 30 s"><MdReplay30 /></button>
            <button className="ctl" onClick={() => jump(30)} disabled={pos === null} aria-label="Avançar 30 s"><MdForward30 /></button>
            <button className="ctl" onClick={() => goEvent(prevEvent)} disabled={!prevEvent} title="Movimento anterior"><MdSkipPrevious /></button>
            <button className="ctl" onClick={() => goEvent(nextEvent)} disabled={!nextEvent} title="Próximo movimento"><MdSkipNext /></button>
            <button className={`ctl ${audio ? 'ctl-on' : ''}`} onClick={() => setAudio(a => !a)} title={audio ? 'Tirar o som' : 'Ligar o som'}>{audio ? <MdVolumeUp /> : <MdVolumeOff />}</button>
            <button className="ctl" onClick={() => toggleFullscreen(grid.current)} title="Tela cheia"><MdFullscreen /></button>
            <button className={`ctl ${cut.on ? 'ctl-on' : ''}`} onClick={() => (cut.on ? setCut({ on: false, s: null, e: null, ids: [] }) : startCut())} title={admin ? 'Recortar para exportar ou excluir' : 'Recortar para exportar'}><MdContentCut /></button>
            {selected.some(id => data[id]?.motionLog) && (
                <button className={`ctl ${showMotion ? 'ctl-on' : ''}`} onClick={() => setShowMotion(!showMotion)} aria-pressed={showMotion}
                    title={showMotion ? 'Esconder onde o detector viu movimento' : 'Mostrar onde o detector viu movimento (registro do movimento)'}><MdGridOn /></button>
            )}
            <Segmented value={rate} onChange={setRate} options={RATES.map(r => ({ value: r, label: `${r}x` }))} />
            {desktop && pos !== null && <span className="chip ml-auto bg-surface-alt tabular-nums text-ink">{formatDate(pos)} {formatTime(pos)}</span>}
        </div>
    );

    const gapBar = gap && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-alt px-3 py-2 text-[13px]">
            <span className="font-medium">Sem gravação às {formatTime(gap.at)}.</span>
            {gap.next !== null
                ? (gap.auto
                    ? <span className="text-ink-muted">Pulando para a próxima gravação, às {formatTime(gap.next)}...</span>
                    : <button className="btn btn-xs" onClick={() => seek(gap.next!)}>Ir para a próxima, às {formatTime(gap.next)}</button>)
                : <span className="text-ink-muted">Não há gravação depois deste horário neste dia.</span>}
        </div>
    );

    const cutPanel = cut.on && (
        <div className="panel flex flex-col gap-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{admin ? 'Recortar para exportar ou excluir' : 'Recortar para exportar'}</span>
                <span className="text-[12px] text-ink-muted">{desktop ? 'Arraste na linha do tempo, ou marque o início e o fim no ponto que está tocando.' : 'Leve a agulha ao ponto e marque o início; depois o fim.'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button className="btn btn-xs" disabled={pos === null} onClick={() => setCut(c => ({ ...c, s: pos, e: c.e !== null && pos !== null && c.e <= pos ? null : c.e }))}>Início aqui</button>
                <button className="btn btn-xs" disabled={pos === null || cut.s === null || pos <= cut.s} onClick={() => setCut(c => ({ ...c, e: pos }))}>Fim aqui</button>
                <button className="btn btn-xs" onClick={wholeDay}>Dia inteiro</button>
                <span className="tabular-nums text-[13px]">
                    {cut.s !== null ? formatTime(cut.s) : '--:--:--'} até {cut.e !== null ? formatTime(cut.e) : '--:--:--'}
                    {cutRange && <span className="text-ink-muted"> ({Math.round((cutRange.e - cutRange.s) / 1000)} s)</span>}
                </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
                {cams.map(c => (
                    <Checkbox key={c.id} checked={cut.ids.includes(c.id)} label={c.name}
                        onChange={v => setCut(cc => ({ ...cc, ids: v ? [...cc.ids, c.id] : cc.ids.filter(x => x !== c.id) }))} />
                ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button className="btn btn-primary btn-xs" disabled={!cutRange || !cut.ids.length} onClick={() => void exportCut()}>
                    Exportar {cut.ids.length > 1 ? `${cut.ids.length} câmeras (ZIP)` : '(MP4)'}
                </button>
                {admin && (
                    <button className="btn btn-danger btn-xs" disabled={!cutRange || !cut.ids.length} onClick={deleteCut}>
                        <MdDeleteForever /> Excluir
                    </button>
                )}
                <button className="btn btn-ghost btn-xs" onClick={() => setCut({ on: false, s: null, e: null, ids: [] })}>Cancelar</button>
            </div>
        </div>
    );

    const tagButton = (e: EventInfo) => (
        <button className="btn btn-ghost btn-xs" onClick={() => actions.tags([e])} title={e.tags.length ? 'Tags' : 'Pôr tag'} aria-label="Tags"><MdLabel /></button>
    );
    const manualList = manuals.length > 0 && (
        <div className="panel p-3">
            <div className="mb-1 flex items-center gap-1 font-semibold"><MdShield className="text-tl-manual" /> Gravações manuais</div>
            <ul className="divide-y divide-line text-[13px]">
                {manuals.map(e => (
                    <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <button className="min-w-0 text-left hover:text-accent" onClick={() => seek(startOf(e))}>
                            <span className="font-medium">{e.cameraName}</span> <span className="tabular-nums text-ink-muted">{formatTime(e.startAt)} - {e.endAt ? formatTime(e.endAt) : 'gravando'}</span>
                            {e.tags.length > 0 && <TagChips tags={e.tags} small className="mt-0.5" />}
                        </button>
                        <span className="flex gap-1">
                            {tagButton(e)}
                            {e.endAt && <button className="btn btn-ghost btn-xs" onClick={() => void doExport([e.cameraId], startOf(e), endOf({ endAt: e.endAt! }))}>Exportar</button>}
                            {admin && e.endAt && <button className="btn btn-ghost btn-xs" onClick={() => void unprotect(e)}>Tirar proteção</button>}
                        </span>
                    </li>
                ))}
            </ul>
        </div>
    );
    /** movimentos do dia com tag (as gravações manuais com tag estão na lista delas) */
    const tagged = allEvents.filter(e => e.tags.length);
    const taggedList = tagged.length > 0 && (
        <div className="panel p-3">
            <div className="mb-1 flex items-center gap-1 font-semibold"><MdLabel className="text-accent" /> Com tag</div>
            <ul className="divide-y divide-line text-[13px]">
                {tagged.map(e => (
                    <li key={e.id} className="flex items-center justify-between gap-2 py-1.5">
                        <button className="min-w-0 text-left hover:text-accent" onClick={() => seek(startOf(e) - 3000)}>
                            <span className="font-medium">{e.cameraName}</span> <span className="tabular-nums text-ink-muted">{formatTime(e.startAt)}</span>
                            <TagChips tags={e.tags} small className="mt-0.5" />
                        </button>
                        {tagButton(e)}
                    </li>
                ))}
            </ul>
        </div>
    );

    const timeline = (
        <div className="panel p-3">
            <div className="mb-2 flex items-center gap-2">
                <button className="btn btn-ghost btn-xs" onClick={() => shiftDay(-1)} aria-label="Dia anterior"><MdChevronLeft className="text-lg" /></button>
                {desktop
                    ? <span className="font-semibold">{day.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</span>
                    : <button className="btn btn-xs" onClick={() => setCalOpen(true)}><MdCalendarMonth /> {formatDate(day)}</button>}
                <button className="btn btn-ghost btn-xs" onClick={() => shiftDay(1)} disabled={isToday} aria-label="Próximo dia"><MdChevronRight className="text-lg" /></button>
                <span className="ml-auto text-[12px] text-ink-muted">{allEvents.length} movimento(s)</span>
            </div>
            {loading ? <Spinner /> : (
                <Timeline day={day} rows={rows} position={pos} onSeek={t => seek(t)} mode={desktop ? 'nvr' : 'app'}
                    selection={cutPreview} selecting={cut.on} onSelect={r => setCut(c => ({ ...c, s: r.s, e: r.e }))}
                    onContext={(t, id, x, y) => actions.atTime({ cameraId: Number(id), cameraName: camName(Number(id)), t, segments: segsOf(Number(id)), events: data[Number(id)]?.events ?? [], x, y })} />
            )}
        </div>
    );

    const cameraPicker = (
        <div className="flex flex-col gap-1">
            {cams.map(c => (
                <Checkbox key={c.id} checked={selected.includes(c.id)} onChange={() => toggleCam(c.id)} label={c.name}
                    disabled={!selected.includes(c.id) && selected.length >= MAX_CAMS} />
            ))}
            <span className="text-[11px] text-ink-faint">Até {MAX_CAMS} câmeras tocando juntas.</span>
        </div>
    );

    if (desktop) {
        return (
            <>
                {confirmNode}
                <DeleteRecordings target={toDelete} onClose={() => setToDelete(null)} onDone={() => { setCut({ on: false, s: null, e: null, ids: [] }); void load(); }} />
                {actions.node}
                <div className="grid grid-cols-[264px_minmax(0,1fr)] gap-4">
                    <aside className="flex flex-col gap-3">
                        <div className="panel p-3"><Calendar value={dayKey} onChange={changeDay} cameraIds={selected} /></div>
                        <div className="panel p-3"><div className="mb-1 font-semibold">Câmeras</div>{cameraPicker}</div>
                        {manualList}
                        {taggedList}
                    </aside>
                    <section className="flex min-w-0 flex-col gap-3">
                        {tiles}
                        {gapBar}
                        {controls}
                        {timeline}
                        {cutPanel}
                    </section>
                </div>
            </>
        );
    }

    return (
        <>
            {confirmNode}
            <DeleteRecordings target={toDelete} onClose={() => setToDelete(null)} onDone={() => { setCut({ on: false, s: null, e: null, ids: [] }); void load(); }} />
            {actions.node}
            <div className="-mx-4 -mt-5 flex flex-col gap-3">
                {tiles}
                <div className="flex flex-col gap-3 px-3">
                    {gapBar}
                    {controls}
                    <div className="flex gap-1 overflow-x-auto pb-1">
                        {cams.map(c => (
                            <button key={c.id} onClick={() => toggleCam(c.id)}
                                className={`chip shrink-0 ${selected.includes(c.id) ? 'bg-accent text-ink-inverse' : 'bg-surface-alt text-ink-muted'}`}>{c.name}</button>
                        ))}
                    </div>
                    {timeline}
                    {cutPanel}
                    {manualList}
                    {taggedList}
                </div>
            </div>
            <Modal open={calOpen} onClose={() => setCalOpen(false)} title="Escolha o dia">
                <Calendar value={dayKey} onChange={changeDay} cameraIds={selected} />
            </Modal>
        </>
    );
}
