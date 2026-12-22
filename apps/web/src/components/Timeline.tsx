'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Linha do tempo de um dia
 * 2026.12.16 - Refeita no jeito dos gravadores Intelbras, em dois estilos:
 *  - "nvr" (computador): régua parada, a agulha anda. Clique vai para o horário; roda do mouse aproxima/afasta no
 *    ponto do mouse; arrastar desloca a régua. No modo recorte, arrastar marca o trecho a exportar.
 *  - "app" (celular): agulha FIXA no meio; arrastar a régua escolhe o horário (solta = vai), pinça aproxima/afasta,
 *    tocar num ponto vai direto para ele.
 * Uma linha por câmera: azul = gravado, cinza-azulado = gravado pela imagem secundária (a principal faltou),
 * laranja = movimento, vermelho = gravação manual (protegida).
 * Trechos vizinhos (folga < 5 s) viram um bloco só: um dia de gravação contínua são ~1440 arquivos.
 * 2026.12.21 - Quedas, listradas: vermelho = câmera sem imagem, cinza = gravador parado (passar o mouse diz o motivo).
 *   Um buraco liso continua sendo "não gravou" (modo só com movimento, ou gravação desligada) com a câmera no ar.
 * 2026.12.21 - Listrado âmbar = detecção parada (a câmera gravava, mas o movimento não era detectado).
 * 2026.12.21 - `onContext`: botão direito (computador) ou toque longo parado (celular) num ponto: o horário e a linha
 *   (câmera) embaixo, para o menu de opções (exportar/excluir o trecho...). O toque longo não vira clique nem arrasto.
 * 2026.12.21 - iPhone: com o menu aberto por cima, o "soltar o dedo" do toque longo não chegava aqui; o dedo ficava
 *   "apertado" para sempre e todo toque seguinte virava pinça (não dava mais para navegar). Agora o toque longo esquece
 *   os dedos, e todo toque que começa sozinho (isPrimary) começa um gesto novo.
 * 2026.12.22 - Evento com tag: risco no meio da faixa, na cor da (primeira) tag; passar o mouse mostra as tags.
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react';
import { LONG_PRESS_MS } from './ContextMenu';
import { MdRemove, MdAdd } from 'react-icons/md';
import { formatDate, formatTime, OUTAGE_KIND_LABEL, pad2, type EventInfo, type OutageInfo, type SegmentInfo } from '@nvr/shared';

type Range = { s: number, e: number };
/** listrado de cada tipo de queda (globals.css) */
const OUTAGE_CLASS: Record<OutageInfo['kind'], string> = { camera: 'tl-offline', system: 'tl-down', detection: 'tl-nodetect' };

type OutageBlock = Range & { kind: OutageInfo['kind'], reason: string | null, open: boolean };
type TagBlock = Range & { id: number, color: string, title: string };

function merge(items: Range[], gapMs: number): Range[] {
    const out: Range[] = [];
    for (const r of [...items].sort((a, b) => a.s - b.s)) {
        const last = out.at(-1);
        if (last && r.s - last.e <= gapMs) last.e = Math.max(last.e, r.e);
        else out.push({ ...r });
    }
    return out;
}

export type TimelineRow = { id: number | string, label?: string, segments: SegmentInfo[], events: EventInfo[], outages?: OutageInfo[] };
export type TimelineMode = 'nvr' | 'app';

type Props = {
    /** início do dia (00:00 local) */
    day: Date;
    rows: TimelineRow[];
    /** horário tocando (null = ao vivo / nada) */
    position: number | null;
    live?: boolean;
    onSeek: (t: number) => void;
    mode?: TimelineMode;
    /** trecho marcado para exportar */
    selection?: Range | null;
    /** modo recorte: no estilo nvr, arrastar marca o trecho */
    selecting?: boolean;
    onSelect?: (r: Range) => void;
    /** botão direito / toque longo: horário, linha (id) e ponto da tela */
    onContext?: (t: number, rowId: number | string, x: number, y: number) => void;
};

const MIN = 60_000;
const HOUR = 3600_000;
const MIN_SPAN = 5 * MIN;
const MAX_SPAN = 24 * HOUR;
const PRESETS = [{ span: 24 * HOUR, label: '24 h' }, { span: 6 * HOUR, label: '6 h' }, { span: HOUR, label: '1 h' }, { span: 10 * MIN, label: '10 min' }];
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360].map(m => m * MIN);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export default function Timeline({ day, rows, position, live, onSeek, mode = 'nvr', selection, selecting, onSelect, onContext }: Props) {
    const bar = useRef<HTMLDivElement>(null);
    const dayStart = day.getTime();
    const dayEnd = dayStart + 86_400_000;
    const app = mode === 'app';
    const [span, setSpan] = useState(app ? 2 * HOUR : 24 * HOUR);
    /** centro escolhido pela pessoa (arrastou/aproximou); null = acompanha a agulha */
    const [center, setCenter] = useState<number | null>(null);
    const [hover, setHover] = useState<number | null>(null);
    /** estilo app: horário sob a agulha enquanto arrasta */
    const [preview, setPreview] = useState<number | null>(null);
    const [width, setWidth] = useState(600);
    const drag = useRef<{ x: number, center: number, moved: boolean, t0: number } | null>(null);
    const pointers = useRef(new Map<number, number>());
    const pinch = useRef<{ dist: number, span: number } | null>(null);
    const press = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pressedAt = useRef(0);
    const stopPress = () => { if (press.current) { clearTimeout(press.current); press.current = null; } };
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(iv); }, []);
    useEffect(() => { setCenter(null); setPreview(null); }, [dayStart]);
    useEffect(() => {
        const el = bar.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setWidth(el.clientWidth || 600));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const needle = live ? now : position;
    const fallback = Math.min(now, dayEnd - 1) >= dayStart ? Math.min(now, dayEnd - 1) : dayStart + 12 * HOUR;
    const c = preview ?? center ?? needle ?? fallback;
    // app: a agulha é sempre o meio (pode passar do dia); nvr: a janela fica dentro do dia
    const viewStart = app ? c - span / 2 : clamp(c - span / 2, dayStart, dayEnd - span);
    const viewEnd = viewStart + span;
    const pct = (t: number) => ((t - viewStart) / span) * 100;
    const timeAtX = (clientX: number) => {
        const r = bar.current!.getBoundingClientRect();
        return viewStart + ((clientX - r.left) / r.width) * span;
    };

    // nvr: a agulha saiu da janela (tocando): a janela pula para ela
    useEffect(() => {
        if (app || center === null || needle === null) return;
        if (needle < viewStart || needle > viewEnd) setCenter(needle);
    }, [needle]); // eslint-disable-line react-hooks/exhaustive-deps

    // roda do mouse: aproxima/afasta mantendo o horário embaixo do mouse (listener não passivo, para impedir a rolagem)
    const live_ = useRef({ span, c, viewStart });
    live_.current = { span, c, viewStart };
    useEffect(() => {
        const el = bar.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const { span: sp, c: cur, viewStart: vs } = live_.current;
            const ns = clamp(sp * Math.exp(e.deltaY * 0.0015), MIN_SPAN, MAX_SPAN);
            setSpan(ns);
            if (app) return; // agulha fixa: aproxima em volta dela
            const r = el.getBoundingClientRect();
            const tAt = vs + ((e.clientX - r.left) / r.width) * sp;
            setCenter(clamp(tAt + (cur - tAt) * (ns / sp), dayStart + ns / 2, dayEnd - ns / 2));
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [app, dayStart, dayEnd]);

    const rowBlocks = useMemo(() => rows.map(r => ({
        id: r.id,
        label: r.label,
        rec: merge(r.segments.filter(s => s.quality !== 'sub').map(s => ({ s: new Date(s.startAt).getTime(), e: new Date(s.endAt).getTime() })), 5000),
        // secundária: só o que a principal não cobre (desenhada por baixo da principal)
        sub: merge(r.segments.filter(s => s.quality === 'sub').map(s => ({ s: new Date(s.startAt).getTime(), e: new Date(s.endAt).getTime() })), 5000),
        manual: merge([
            ...r.segments.filter(s => s.keep).map(s => ({ s: new Date(s.startAt).getTime(), e: new Date(s.endAt).getTime() })),
            ...r.events.filter(e => e.type === 'manual').map(e => ({ s: new Date(e.startAt).getTime(), e: e.endAt ? new Date(e.endAt).getTime() : Date.now() })),
        ], 5000),
        motion: merge(r.events.filter(e => e.type === 'motion').map(e => ({ s: new Date(e.startAt).getTime(), e: e.endAt ? new Date(e.endAt).getTime() : Date.now() })), 2000),
        tagged: r.events.filter(e => e.tags?.length).map((e): TagBlock => ({
            id: e.id, s: new Date(e.startAt).getTime(), e: e.endAt ? new Date(e.endAt).getTime() : Date.now(), color: e.tags[0].color,
            title: `${e.tags.map(t => t.name).join(', ')} · ${formatTime(e.startAt, false)}`,
        })),
        outages: (r.outages ?? []).map((o): OutageBlock => ({ s: new Date(o.startAt).getTime(), e: o.endAt ? new Date(o.endAt).getTime() : Date.now(), kind: o.kind, reason: o.reason, open: !o.endAt })),
    })), [rows]);
    const outageKinds = useMemo(() => new Set(rowBlocks.flatMap(r => r.outages.map(o => o.kind))), [rowBlocks]);
    const tagColor = useMemo(() => rowBlocks.find(r => r.tagged.length)?.tagged[0].color ?? null, [rowBlocks]);
    const outageTitle = (o: OutageBlock) => `${OUTAGE_KIND_LABEL[o.kind]}: ${formatTime(o.s, false)} - ${o.open ? 'agora' : formatTime(o.e, false)}${o.reason ? `\n${o.reason}` : ''}`;

    const ticks = useMemo(() => {
        const maxLabels = Math.max(3, Math.floor(width / 64));
        const step = TICK_STEPS.find(s => span / s <= maxLabels) ?? 6 * HOUR;
        const out: number[] = [];
        const first = dayStart + Math.ceil((viewStart - dayStart) / step) * step;
        for (let t = first; t <= viewEnd; t += step) out.push(t);
        return { list: out, step };
    }, [span, width, viewStart, viewEnd, dayStart]);

    // ─── ponteiro: clique, arrastar, pinça, toque longo ─────────────────────
    const rowAt = (target: EventTarget | null) => (target as HTMLElement | null)?.closest?.('[data-row]')?.getAttribute('data-row') ?? null;
    const rowIdOf = (raw: string | null) => rows.find(r => String(r.id) === raw)?.id ?? rows[0]?.id;
    const fireContext = (clientX: number, clientY: number, target: EventTarget | null) => {
        const id = rowIdOf(rowAt(target));
        if (!onContext || id === undefined) return;
        const t = clamp(timeAtX(clientX), dayStart, Math.min(dayEnd, Date.now()));
        onContext(t, id, clientX, clientY);
    };
    const contextMenu = (e: RMouseEvent<HTMLDivElement>) => {
        if (!onContext) return;
        e.preventDefault();
        // Android manda "contextmenu" no toque longo: se o nosso já abriu, ignora
        if (Date.now() - pressedAt.current < 1500) return;
        stopPress();
        drag.current = null;
        fireContext(e.clientX, e.clientY, e.target);
    };
    const down = (e: RPointerEvent<HTMLDivElement>) => {
        // botão direito/do meio: não é clique nem arrasto (o direito abre o menu, em onContextMenu)
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        stopPress();
        // primeiro dedo de um gesto novo: o que ficou de antes (soltar que não chegou) não conta
        if (e.isPrimary) { pointers.current.clear(); pinch.current = null; }
        if (onContext && e.pointerType !== 'mouse' && pointers.current.size === 0) {
            const { clientX, clientY, target } = e;
            press.current = setTimeout(() => {
                press.current = null;
                if (pointers.current.size !== 1 || drag.current?.moved) return;
                pressedAt.current = Date.now();
                // o menu vai por cima: o "soltar" deste dedo pode nunca chegar aqui
                for (const id of pointers.current.keys()) { try { bar.current?.releasePointerCapture(id); } catch { /* já solto */ } }
                pointers.current.clear();
                pinch.current = null;
                drag.current = null;
                setPreview(null);
                navigator.vibrate?.(15);
                fireContext(clientX, clientY, target);
            }, LONG_PRESS_MS);
        }
        try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* dedo que o navegador já soltou */ }
        pointers.current.set(e.pointerId, e.clientX);
        if (pointers.current.size === 2) {
            stopPress();
            const [a, b] = [...pointers.current.values()];
            pinch.current = { dist: Math.max(10, Math.abs(a - b)), span };
            drag.current = null;
            return;
        }
        drag.current = { x: e.clientX, center: c, moved: false, t0: timeAtX(e.clientX) };
    };
    const move = (e: RPointerEvent<HTMLDivElement>) => {
        if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, e.clientX);
        if (pinch.current && pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            setSpan(clamp(pinch.current.span * (pinch.current.dist / Math.max(10, Math.abs(a - b))), MIN_SPAN, MAX_SPAN));
            return;
        }
        const d = drag.current;
        if (!d) {
            if (!app && e.pointerType === 'mouse') setHover(timeAtX(e.clientX));
            return;
        }
        const dx = e.clientX - d.x;
        if (Math.abs(dx) > 4) { d.moved = true; stopPress(); }
        if (!d.moved) return;
        if (!app && selecting && onSelect) {
            const t = clamp(timeAtX(e.clientX), dayStart, Math.min(dayEnd, Date.now()));
            const t0 = clamp(d.t0, dayStart, Math.min(dayEnd, Date.now()));
            onSelect({ s: Math.min(t0, t), e: Math.max(t0, t) });
            setHover(t);
            return;
        }
        const w = bar.current?.clientWidth || 1;
        const nc = d.center - (dx / w) * span;
        if (app) setPreview(clamp(nc, dayStart, Math.min(dayEnd, Date.now())));
        else { setCenter(clamp(nc, dayStart + span / 2, dayEnd - span / 2)); setHover(null); }
    };
    const up = (e: RPointerEvent<HTMLDivElement>) => {
        stopPress();
        pointers.current.delete(e.pointerId);
        if (pinch.current) {
            if (pointers.current.size < 2) pinch.current = null;
            return;
        }
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (!d.moved) {
            const t = clamp(timeAtX(e.clientX), dayStart, Math.min(dayEnd, Date.now()));
            setPreview(null);
            setCenter(app ? null : center);
            onSeek(t);
            return;
        }
        if (app && preview !== null) {
            const t = preview;
            setPreview(null);
            onSeek(t);
        }
        if (!app && selecting) setHover(null);
    };
    const cancel = (e: RPointerEvent<HTMLDivElement>) => {
        stopPress();
        pointers.current.delete(e.pointerId);
        pinch.current = null;
        drag.current = null;
        setPreview(null);
    };

    const zoomTo = (ns: number) => { setSpan(clamp(ns, MIN_SPAN, MAX_SPAN)); if (!app) setCenter(null); };
    const label = (t: number) => {
        if (t >= dayEnd && t - dayEnd < MIN) return '24:00';
        const d = new Date(t);
        return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    };
    const rowH = rows.length > 1 ? (app ? 'h-8' : 'h-7') : (app ? 'h-14' : 'h-12');
    const blockStyle = (b: Range) => ({ left: `${Math.max(0, pct(b.s))}%`, width: `${Math.max(0.2, pct(Math.min(b.e, viewEnd)) - Math.max(0, pct(b.s)))}%` });
    const inView = (b: Range) => b.e > viewStart && b.s < viewEnd;
    const shown = app ? (preview ?? needle ?? c) : null;

    return (
        <div className="select-none">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                {app
                    ? <div className="tabular-nums text-[15px] font-semibold text-ink">{shown !== null ? `${formatDate(shown)} ${formatTime(shown)}` : '-'}{preview !== null && <span className="ml-2 text-[12px] font-normal text-ink-muted">solte para ir</span>}</div>
                    : <span className="tabular-nums text-[12px] text-ink-muted">{label(viewStart)} - {label(viewEnd)}</span>}
                <div className="flex items-center gap-1">
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => zoomTo(span * 2)} aria-label="Afastar" title="Afastar"><MdRemove /></button>
                    <div className="inline-flex gap-0.5 rounded-lg border border-line bg-surface-alt p-0.5">
                        {PRESETS.map(p => (
                            <button key={p.span} type="button" onClick={() => zoomTo(p.span)}
                                className={`rounded-md px-2 py-0.5 text-[12px] ${Math.abs(span - p.span) < 1000 ? 'bg-accent text-ink-inverse' : 'text-ink-muted hover:text-ink'}`}>{p.label}</button>
                        ))}
                    </div>
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => zoomTo(span / 2)} aria-label="Aproximar" title="Aproximar"><MdAdd /></button>
                </div>
            </div>
            <div ref={bar} className={`relative touch-none overflow-hidden rounded-lg border border-line bg-tl-bg ${selecting && !app ? 'cursor-crosshair' : app ? 'cursor-grab' : 'cursor-pointer'}`}
                onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onContextMenu={contextMenu}
                style={{ WebkitTouchCallout: 'none' }}
                onPointerLeave={() => { if (!drag.current) setHover(null); }}>
                <div className="flex flex-col gap-px py-1">
                    {rowBlocks.map(r => (
                        <div key={r.id} data-row={String(r.id)} className={`relative ${rowH}`}>
                            {r.outages.filter(inView).map(b => <div key={`o${b.s}`} className={`absolute inset-y-0.5 rounded-[3px] ${OUTAGE_CLASS[b.kind]}`} style={blockStyle(b)} title={outageTitle(b)} />)}
                            {r.sub.filter(inView).map(b => <div key={`s${b.s}`} className="absolute inset-y-0.5 rounded-[3px] bg-tl-sub" style={blockStyle(b)} />)}
                            {r.rec.filter(inView).map(b => <div key={`r${b.s}`} className="absolute inset-y-0.5 rounded-[3px] bg-tl-rec" style={blockStyle(b)} />)}
                            {r.motion.filter(inView).map(b => <div key={`m${b.s}`} className="absolute bottom-0.5 h-1/3 rounded-[2px] bg-tl-motion" style={blockStyle(b)} />)}
                            {r.manual.filter(inView).map(b => <div key={`k${b.s}`} className="absolute top-0.5 h-1/3 rounded-[2px] bg-tl-manual" style={blockStyle(b)} />)}
                            {r.tagged.filter(inView).map(b => (
                                <div key={`t${b.id}`} className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
                                    style={{ ...blockStyle(b), minWidth: 6, backgroundColor: b.color }} title={`Tags: ${b.title}`} />
                            ))}
                            {r.label && rows.length > 1 && <span className="pointer-events-none absolute left-1 top-1/2 max-w-[40%] -translate-y-1/2 truncate rounded bg-overlay px-1 text-[10px] leading-4 text-ink">{r.label}</span>}
                        </div>
                    ))}
                </div>
                {/* fora do dia e futuro */}
                {viewStart < dayStart && <div className="pointer-events-none absolute inset-y-0 left-0 bg-tl-outside" style={{ width: `${pct(dayStart)}%` }} />}
                {Math.min(now, dayEnd) < viewEnd && <div className="pointer-events-none absolute inset-y-0 right-0 bg-tl-outside" style={{ left: `${Math.max(0, pct(Math.min(now, dayEnd)))}%` }} />}
                {/* trecho marcado */}
                {selection && selection.e > viewStart && selection.s < viewEnd && (
                    <div className="pointer-events-none absolute inset-y-0 border-x-2 border-accent bg-tl-select" style={blockStyle(selection)} />
                )}
                {/* marcas */}
                {ticks.list.map(t => <div key={t} className="pointer-events-none absolute bottom-0 h-1.5 w-px bg-line-strong" style={{ left: `${pct(t)}%` }} />)}
                {/* agulha */}
                {app
                    ? <div className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-tl-needle" />
                    : needle !== null && needle >= viewStart && needle <= viewEnd && <div className={`pointer-events-none absolute inset-y-0 w-0.5 ${live ? 'bg-live' : 'bg-tl-needle'}`} style={{ left: `${pct(needle)}%` }} />}
                {!app && hover !== null && (
                    <>
                        <div className="pointer-events-none absolute inset-y-0 w-px bg-ink-muted" style={{ left: `${pct(hover)}%` }} />
                        <div className="chip pointer-events-none absolute top-0.5 bg-overlay-strong text-ink tabular-nums" style={{ left: `clamp(0px, calc(${pct(hover)}% - 28px), calc(100% - 64px))` }}>{formatTime(hover)}</div>
                    </>
                )}
            </div>
            <div className="relative mt-1 h-4 overflow-hidden text-[11px] text-ink-faint">
                {ticks.list.map(t => {
                    // nas pontas o rótulo encosta na borda (centralizado, ficaria cortado)
                    const p = pct(t);
                    const align = p < 3 ? '' : p > 97 ? '-translate-x-full' : '-translate-x-1/2';
                    return <span key={t} className={`absolute tabular-nums ${align}`} style={{ left: `${p}%` }}>{label(t)}</span>;
                })}
            </div>
            <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-ink-faint">
                <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-3 rounded-sm bg-tl-rec" /> Gravado</span>
                <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-3 rounded-sm bg-tl-sub" /> Gravado pela secundária</span>
                <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-3 rounded-sm bg-tl-motion" /> Movimento</span>
                <span className="inline-flex items-center gap-1"><span className="inline-block h-2 w-3 rounded-sm bg-tl-manual" /> Manual (protegida)</span>
                {tagColor && <span className="inline-flex items-center gap-1"><span className="inline-block h-1.5 w-3 rounded-full" style={{ backgroundColor: tagColor }} /> Com tag</span>}
                {outageKinds.has('camera') && <span className="inline-flex items-center gap-1"><span className="tl-offline inline-block h-2 w-3 rounded-sm" /> Câmera sem imagem</span>}
                {outageKinds.has('system') && <span className="inline-flex items-center gap-1"><span className="tl-down inline-block h-2 w-3 rounded-sm" /> Gravador parado</span>}
                {outageKinds.has('detection') && <span className="inline-flex items-center gap-1"><span className="tl-nodetect inline-block h-2 w-3 rounded-sm" /> Detecção parada</span>}
                {app ? <span>Arraste para escolher o horário · pinça para aproximar{onContext ? ' · toque longo: opções' : ''}</span> : <span>{selecting ? 'Arraste para marcar o trecho' : `Clique para ir · roda do mouse aproxima · arraste para deslocar${onContext ? ' · botão direito: opções' : ''}`}</span>}
            </div>
        </div>
    );
}
