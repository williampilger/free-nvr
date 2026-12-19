'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Eventos: tudo o que se mexeu, mais novo primeiro, com foto. Tocar abre a gravação no ponto.
 * 2026.12.19 - O que a IA identificou (selo + caixa na foto) e filtro por tipo
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { formatDate, formatDuration, formatTime, OBJECT_LABEL_NAME, OBJECT_LABELS, toDateKey, type CameraInfo, type EventInfo, type ObjectLabel } from '@nvr/shared';
import API, { urls } from '@/api';
import { EventSnapshot, LabelChip, OBJECT_ICON } from '@/components/ObjectLabel';
import { Empty, PageHeader, Select, Spinner } from '@/components/ui';

export default function EventsView() {
    const [cams, setCams] = useState<CameraInfo[]>([]);
    const [cameraId, setCameraId] = useState<number>(0);
    /** tipos mostrados (vazio = todos) */
    const [labels, setLabels] = useState<ObjectLabel[]>([]);
    const [events, setEvents] = useState<EventInfo[] | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [busy, setBusy] = useState(false);

    useEffect(() => { void API.cameras.list().then(r => { if (r.success) setCams(r.data.cameras); }); }, []);

    const load = useCallback(async (before?: string) => {
        setBusy(true);
        const r = await API.events.list({ cameraId: cameraId || undefined, before, limit: 60, labels: labels.length ? labels.join(',') : undefined });
        setBusy(false);
        if (!r.success) return;
        setEvents(prev => (before && prev ? [...prev, ...r.data.events] : r.data.events));
        setHasMore(r.data.hasMore);
    }, [cameraId, labels]);

    useEffect(() => { setEvents(null); void load(); }, [load]);

    const byDay = new Map<string, EventInfo[]>();
    for (const e of events ?? []) {
        const k = toDateKey(e.startAt);
        if (!byDay.has(k)) byDay.set(k, []);
        byDay.get(k)!.push(e);
    }

    return (
        <>
            <PageHeader title="Eventos" subtitle="Movimentos detectados pelas câmeras"
                actions={<Select value={cameraId} onChange={setCameraId} options={[{ value: 0, label: 'Todas as câmeras' }, ...cams.map(c => ({ value: c.id, label: c.name }))]} />} />
            <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo">
                {OBJECT_LABELS.map(l => {
                    const on = labels.includes(l);
                    const Icon = OBJECT_ICON[l];
                    return (
                        <button key={l} type="button" aria-pressed={on} className={`btn ${on ? 'btn-primary' : ''}`}
                            onClick={() => setLabels(p => (on ? p.filter(x => x !== l) : [...p, l]))}>
                            <Icon /> {OBJECT_LABEL_NAME[l]}
                        </button>
                    );
                })}
                {labels.length > 0 && <button type="button" className="btn btn-ghost" onClick={() => setLabels([])}>Todos</button>}
            </div>
            {!events ? <Spinner /> : events.length === 0 ? <Empty>{labels.length ? 'Nenhum movimento desse tipo.' : 'Nenhum movimento registrado.'}</Empty> : (
                <div className="flex flex-col gap-5">
                    {[...byDay.entries()].map(([day, evs]) => (
                        <section key={day}>
                            <h2 className="lbl mb-2">{day === toDateKey(Date.now()) ? 'Hoje' : formatDate(evs[0].startAt)} · {evs.length}</h2>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                                {evs.map(e => (
                                    <Link key={e.id} href={`/camera/${e.cameraId}?t=${encodeURIComponent(new Date(new Date(e.startAt).getTime() - 3000).toISOString())}`} className="panel overflow-hidden hover:border-accent">
                                        <div className="relative">
                                            {e.hasSnapshot ? <EventSnapshot ev={e} src={urls.eventSnapshot(e.id)} /> : <div className="aspect-video w-full bg-stage" />}
                                            {e.label && <LabelChip label={e.label} className="absolute left-1.5 top-1.5" />}
                                        </div>
                                        <div className="px-2 py-1.5">
                                            <div className="truncate text-[13px] font-semibold">{e.cameraName}</div>
                                            <div className="text-[12px] tabular-nums text-ink-muted">
                                                {formatTime(e.startAt)}{e.endAt ? ` · ${formatDuration((new Date(e.endAt).getTime() - new Date(e.startAt).getTime()) / 1000)}` : ' · agora'}
                                            </div>
                                        </div>
                                    </Link>
                                ))}
                            </div>
                        </section>
                    ))}
                    {hasMore && <button className="btn self-center" disabled={busy} onClick={() => void load(events.at(-1)?.startAt)}>{busy ? 'Carregando...' : 'Ver mais antigos'}</button>}
                </div>
            )}
        </>
    );
}
