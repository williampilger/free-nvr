'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Desenhar zonas sobre a foto da câmera
 *
 * "Nova zona": toque na foto para pôr cada ponto (o contorno fecha sozinho), "Concluir" com 3+ pontos. Arrastar um
 * ponto de uma zona pronta ajusta. Coordenadas 0..1 (valem para qualquer resolução da câmera).
 */
import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { MdAdd, MdCheck, MdDelete, MdUndo } from 'react-icons/md';
import type { Zone } from '@nvr/shared';
import { urls } from '@/api';

const COLORS = ['#3d7cff', '#2fbf71', '#e9a23b', '#ff5a5f', '#b36bff', '#25c2d9', '#ff8ad8', '#c7d04a'];
export const zoneColor = (i: number) => COLORS[i % COLORS.length];

const newId = () => Math.random().toString(36).slice(2, 10);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export default function ZoneEditor({ cameraId, zones, onChange }: { cameraId: number | null, zones: Zone[], onChange: (z: Zone[]) => void }) {
    const box = useRef<HTMLDivElement>(null);
    const [draft, setDraft] = useState<[number, number][] | null>(null);
    const [drag, setDrag] = useState<{ zone: number, point: number } | null>(null);
    const [t] = useState(() => Date.now());

    const at = (e: RPointerEvent): [number, number] => {
        const r = box.current!.getBoundingClientRect();
        return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
    };

    const onDown = (e: RPointerEvent) => {
        if (draft) setDraft([...draft, at(e)]);
    };
    const onMove = (e: RPointerEvent) => {
        if (!drag) return;
        const p = at(e);
        onChange(zones.map((z, i) => (i !== drag.zone ? z : { ...z, points: z.points.map((q, j) => (j === drag.point ? p : q)) })));
    };

    const finish = () => {
        if (!draft || draft.length < 3) return;
        onChange([...zones, { id: newId(), name: `Zona ${zones.length + 1}`, points: draft }]);
        setDraft(null);
    };

    const poly = (pts: [number, number][]) => pts.map(p => `${p[0] * 100},${p[1] * 100}`).join(' ');
    return (
        <div className="flex flex-col gap-2">
            {cameraId ? (
                <div ref={box} className={`relative aspect-video w-full touch-none select-none overflow-hidden rounded-lg bg-stage ${draft ? 'cursor-crosshair' : ''}`}
                    onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => setDrag(null)} onPointerLeave={() => setDrag(null)}>
                    <img src={urls.snapshot(cameraId, true, t)} alt="" className="absolute inset-0 h-full w-full object-fill" draggable={false} />
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                        {zones.map((z, i) => (
                            <polygon key={z.id} points={poly(z.points)} fill={zoneColor(i)} fillOpacity={0.22} stroke={zoneColor(i)} strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
                        ))}
                        {draft && draft.length > 0 && <polygon points={poly(draft)} fill="#fff" fillOpacity={0.15} stroke="#fff" strokeDasharray="2 1" strokeWidth={0.6} />}
                    </svg>
                    {/* pontos: arrastáveis nas zonas prontas */}
                    {!draft && zones.map((z, i) => z.points.map((p, j) => (
                        <span key={`${z.id}-${j}`} className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-white"
                            style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%`, background: zoneColor(i) }}
                            onPointerDown={e => { e.stopPropagation(); (box.current as HTMLElement).setPointerCapture(e.pointerId); setDrag({ zone: i, point: j }); }} />
                    )))}
                    {draft?.map((p, j) => <span key={j} className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }} />)}
                    {draft && <span className="chip pointer-events-none absolute left-2 top-2 bg-overlay-strong text-[12px] text-ink">Toque para pôr os pontos ({draft.length})</span>}
                    {zones.map((z, i) => {
                        const cx = z.points.reduce((s, p) => s + p[0], 0) / z.points.length, cy = z.points.reduce((s, p) => s + p[1], 0) / z.points.length;
                        return <span key={z.id} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded px-1 text-[11px] font-semibold text-white" style={{ left: `${cx * 100}%`, top: `${cy * 100}%`, background: zoneColor(i) }}>{z.name}</span>;
                    })}
                </div>
            ) : <div className="rounded-lg bg-surface-alt p-3 text-[13px] text-ink-muted">Salve a câmera primeiro: as zonas são desenhadas sobre a imagem dela.</div>}
            {cameraId && (
                <div className="flex flex-wrap items-center gap-2">
                    {!draft ? (
                        <button type="button" className="btn" disabled={zones.length >= 8} onClick={() => setDraft([])}><MdAdd /> Nova zona</button>
                    ) : (
                        <>
                            <button type="button" className="btn btn-primary" disabled={draft.length < 3} onClick={finish}><MdCheck /> Concluir</button>
                            <button type="button" className="btn" disabled={!draft.length} onClick={() => setDraft(draft.slice(0, -1))}><MdUndo /> Desfazer ponto</button>
                            <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>Cancelar</button>
                        </>
                    )}
                </div>
            )}
            {zones.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                    {zones.map((z, i) => (
                        <li key={z.id} className="flex items-center gap-2">
                            <span className="size-3 shrink-0 rounded-sm" style={{ background: zoneColor(i) }} />
                            <input className="inp h-8 flex-1" value={z.name} maxLength={40} aria-label="Nome da zona"
                                onChange={e => onChange(zones.map(q => (q.id === z.id ? { ...q, name: e.target.value } : q)))} />
                            <button type="button" className="btn btn-ghost btn-xs" aria-label={`Apagar ${z.name}`} onClick={() => onChange(zones.filter(q => q.id !== z.id))}><MdDelete /></button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
