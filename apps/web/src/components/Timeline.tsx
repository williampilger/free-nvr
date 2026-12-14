'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Linha do tempo de um dia: trechos gravados (azul), movimento (laranja), agulha (o que está tocando)
 *
 * - Toque/clique: vai para aquele horário. Arrastar: mostra o horário embaixo do dedo e solta para ir.
 * - Zoom: dia inteiro, 6 h ou 1 h (centralizado na agulha); as setas andam pela janela.
 * - Hoje: a ponta direita é "agora" (ao vivo).
 * Os trechos vizinhos (folga < 5 s) viram um bloco só: um dia de gravação contínua são ~1440 arquivos.
 */
import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { MdChevronLeft, MdChevronRight } from 'react-icons/md';
import { formatTime, pad2, type EventInfo, type SegmentInfo } from '@nvr/shared';
import { Segmented } from './ui';

type Range = { s: number, e: number };

function merge(items: Range[], gapMs: number): Range[] {
    const out: Range[] = [];
    for (const r of [...items].sort((a, b) => a.s - b.s)) {
        const last = out.at(-1);
        if (last && r.s - last.e <= gapMs) last.e = Math.max(last.e, r.e);
        else out.push({ ...r });
    }
    return out;
}

type Props = {
    /** início do dia (00:00 local) */
    day: Date;
    segments: SegmentInfo[];
    events: EventInfo[];
    /** horário que está tocando (null = ao vivo / nada) */
    position: number | null;
    live?: boolean;
    onSeek: (t: number) => void;
};

const ZOOMS = [{ value: 24, label: 'Dia' }, { value: 6, label: '6 h' }, { value: 1, label: '1 h' }] as const;

export default function Timeline({ day, segments, events, position, live, onSeek }: Props) {
    const bar = useRef<HTMLDivElement>(null);
    const dayStart = day.getTime();
    const dayEnd = dayStart + 86_400_000;
    const [zoom, setZoom] = useState<24 | 6 | 1>(24);
    const [center, setCenter] = useState<number | null>(null);
    const [hover, setHover] = useState<number | null>(null);
    const dragging = useRef(false);

    const now = Date.now();
    const span = zoom * 3600_000;
    const c = center ?? position ?? Math.min(now, dayEnd - 1);
    const viewStart = zoom === 24 ? dayStart : Math.min(Math.max(dayStart, c - span / 2), dayEnd - span);
    const viewEnd = viewStart + span;
    const pct = (t: number) => ((t - viewStart) / span) * 100;

    const recBlocks = useMemo(() => merge(segments.map(s => ({ s: new Date(s.startAt).getTime(), e: new Date(s.endAt).getTime() })), 5000), [segments]);
    const motionBlocks = useMemo(() => merge(events.map(e => ({ s: new Date(e.startAt).getTime(), e: e.endAt ? new Date(e.endAt).getTime() : Date.now() })), 2000), [events]);

    const ticks = useMemo(() => {
        const step = zoom === 24 ? 3 : zoom === 6 ? 1 : 0.25;
        const out: number[] = [];
        for (let t = dayStart; t <= dayEnd; t += step * 3600_000) if (t >= viewStart && t <= viewEnd) out.push(t);
        return out;
    }, [zoom, dayStart, dayEnd, viewStart, viewEnd]);

    const timeAt = (clientX: number) => {
        const r = bar.current!.getBoundingClientRect();
        const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
        return viewStart + f * span;
    };
    const down = (e: PointerEvent) => {
        dragging.current = true;
        (e.target as Element).setPointerCapture?.(e.pointerId);
        setHover(timeAt(e.clientX));
    };
    const move = (e: PointerEvent) => {
        if (e.pointerType === 'mouse' || dragging.current) setHover(timeAt(e.clientX));
    };
    const up = (e: PointerEvent) => {
        if (!dragging.current) return;
        dragging.current = false;
        const t = timeAt(e.clientX);
        setHover(null);
        onSeek(Math.min(t, Date.now()));
    };
    const pan = (dir: -1 | 1) => setCenter(Math.min(dayEnd, Math.max(dayStart, c + dir * span * 0.75)));
    const label = (t: number) => (t >= dayEnd ? '24:00' : `${pad2(new Date(t).getHours())}:${pad2(new Date(t).getMinutes())}`);

    return (
        <div className="select-none">
            <div className="mb-2 flex items-center justify-between gap-2">
                <Segmented value={zoom} onChange={z => { setZoom(z); setCenter(null); }} options={ZOOMS.map(z => ({ value: z.value, label: z.label }))} />
                <div className="flex items-center gap-1 text-[12px] text-ink-muted">
                    {zoom !== 24 && <button className="btn btn-ghost btn-xs" onClick={() => pan(-1)} aria-label="Antes"><MdChevronLeft className="text-lg" /></button>}
                    <span className="tabular-nums">{label(viewStart)} - {label(viewEnd)}</span>
                    {zoom !== 24 && <button className="btn btn-ghost btn-xs" onClick={() => pan(1)} aria-label="Depois"><MdChevronRight className="text-lg" /></button>}
                </div>
            </div>
            <div ref={bar} className="relative h-14 cursor-pointer touch-none overflow-hidden rounded-lg border border-line bg-tl-bg"
                onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => { if (!dragging.current) setHover(null); }}>
                {/* futuro (hoje) */}
                {now < viewEnd && <div className="absolute inset-y-0 right-0 bg-surface-alt/60" style={{ left: `${Math.max(0, pct(now))}%` }} />}
                {/* gravado */}
                {recBlocks.filter(b => b.e > viewStart && b.s < viewEnd).map(b => (
                    <div key={`r${b.s}`} className="absolute top-2 h-7 rounded-[3px] bg-tl-rec" style={{ left: `${Math.max(0, pct(b.s))}%`, width: `${Math.max(0.25, pct(Math.min(b.e, viewEnd)) - Math.max(0, pct(b.s)))}%` }} />
                ))}
                {/* movimento */}
                {motionBlocks.filter(b => b.e > viewStart && b.s < viewEnd).map(b => (
                    <div key={`m${b.s}`} className="absolute top-9 h-2.5 rounded-[2px] bg-tl-motion" style={{ left: `${Math.max(0, pct(b.s))}%`, width: `${Math.max(0.3, pct(Math.min(b.e, viewEnd)) - Math.max(0, pct(b.s)))}%` }} />
                ))}
                {/* marcas de hora */}
                {ticks.map(t => (
                    <div key={t} className="pointer-events-none absolute bottom-0 h-2 w-px bg-line-strong" style={{ left: `${pct(t)}%` }} />
                ))}
                {/* agulha */}
                {(live ? now : position) !== null && (live ? now : position)! >= viewStart && (live ? now : position)! <= viewEnd && (
                    <div className={`pointer-events-none absolute inset-y-0 w-0.5 ${live ? 'bg-live' : 'bg-tl-needle'}`} style={{ left: `${pct(live ? now : position!)}%` }} />
                )}
                {hover !== null && (
                    <>
                        <div className="pointer-events-none absolute inset-y-0 w-px bg-ink-muted" style={{ left: `${pct(hover)}%` }} />
                        <div className="chip pointer-events-none absolute top-0.5 bg-overlay-strong text-ink tabular-nums" style={{ left: `clamp(0px, calc(${pct(hover)}% - 28px), calc(100% - 64px))` }}>{formatTime(hover)}</div>
                    </>
                )}
            </div>
            <div className="relative mt-1 h-4 text-[11px] text-ink-faint">
                {ticks.map(t => <span key={t} className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${pct(t)}%` }}>{label(t)}</span>)}
            </div>
        </div>
    );
}
