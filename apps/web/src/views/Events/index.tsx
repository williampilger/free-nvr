'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Eventos: tudo o que se mexeu, mais novo primeiro, com foto. Tocar abre a gravação no ponto.
 * 2026.12.19 - O que a IA identificou (selo + caixa na foto) e filtro por tipo
 * 2026.12.21 - Opções de cada evento ("⋮", botão direito ou toque longo): assistir, exportar, ver a foto, excluir só o
 *   evento ou o evento com o vídeo (RecordingActions).
 * 2026.12.22 - Tags: selos no cartão, "Tags" no menu do evento e filtro por tag (filtrando por tag, aparecem também as
 *   gravações manuais com ela).
 * 2026.12.22 - Vários de uma vez: "Selecionar" (ou o quadradinho no canto do cartão, no computador) e a barra embaixo
 *   — tags, proteger e, para o administrador, tirar a proteção, excluir só os eventos ou excluir com o vídeo. Shift+clique
 *   marca do último até ali; "Selecionar o dia" marca o dia inteiro.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as RMouseEvent } from 'react';
import {
    MdCheckBox, MdCheckBoxOutlineBlank, MdChecklist, MdClose, MdDelete, MdDeleteForever, MdLabel, MdLock, MdMoreVert, MdRemoveModerator, MdSelectAll, MdShield,
} from 'react-icons/md';
import { formatDate, formatDuration, formatTime, OBJECT_LABEL_NAME, OBJECT_LABELS, toDateKey, type CameraInfo, type EventInfo, type EventsBulkAction, type ObjectLabel, type TagInfo } from '@nvr/shared';
import API, { urls } from '@/api';
import { useIsAdmin } from '@/components/Account';
import { useContextMenu, useLongPress } from '@/components/ContextMenu';
import DeleteRecordings, { type DeleteRecordingsTarget } from '@/components/DeleteRecordings';
import { EventSnapshot, LabelChip, OBJECT_ICON } from '@/components/ObjectLabel';
import { useRecordingActions } from '@/components/RecordingActions';
import { TagChip, TagChips, useTagList } from '@/components/Tags';
import { Empty, PageHeader, Select, Spinner, useConfirm } from '@/components/ui';

const PAGE = 60;
/** folga em volta do movimento (igual à do menu do evento) */
const MARGIN_MS = 5000;

const byName = (a: TagInfo, b: TagInfo) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });

export default function EventsView() {
    const admin = useIsAdmin();
    const allTags = useTagList();
    const [cams, setCams] = useState<CameraInfo[]>([]);
    const [cameraId, setCameraId] = useState<number>(0);
    /** tipos mostrados (vazio = todos) */
    const [labels, setLabels] = useState<ObjectLabel[]>([]);
    /** tags mostradas (vazio = todas; com alguma, eventos com qualquer uma delas) */
    const [tagIds, setTagIds] = useState<number[]>([]);
    const [events, setEvents] = useState<EventInfo[] | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [busy, setBusy] = useState(false);
    /** modo seleção (vários de uma vez) */
    const [selecting, setSelecting] = useState(false);
    const [sel, setSel] = useState<Set<number>>(() => new Set());
    const lastClicked = useRef<number | null>(null);
    const [toDelete, setToDelete] = useState<DeleteRecordingsTarget | null>(null);
    const [working, setWorking] = useState(false);
    const { confirm, node: confirmNode } = useConfirm();
    const more = useContextMenu();

    useEffect(() => { void API.cameras.list().then(r => { if (r.success) setCams(r.data.cameras); }); }, []);

    const load = useCallback(async (before?: string, limit = PAGE) => {
        setBusy(true);
        const r = await API.events.list({ cameraId: cameraId || undefined, before, limit, labels: labels.length ? labels.join(',') : undefined, tags: tagIds.length ? tagIds.join(',') : undefined });
        setBusy(false);
        if (!r.success) return;
        setEvents(prev => (before && prev ? [...prev, ...r.data.events] : r.data.events));
        setHasMore(r.data.hasMore);
    }, [cameraId, labels, tagIds]);

    useEffect(() => { setEvents(null); setSel(new Set()); void load(); }, [load]);
    // tag excluída (Configurar → Tags) some do filtro
    useEffect(() => { if (allTags) setTagIds(p => (p.every(id => allTags.some(t => t.id === id)) ? p : p.filter(id => allTags.some(t => t.id === id)))); }, [allTags]);

    /** recarrega mantendo quantos já estavam na tela (sem perder o "Ver mais antigos") */
    const shownCount = events?.length ?? 0;
    const reload = useCallback(() => load(undefined, Math.min(200, Math.max(PAGE, shownCount))), [load, shownCount]);

    /** tag posta/tirada: só muda na tela (sem recarregar a lista) */
    const patchTags = useCallback((ids: number[], tag: TagInfo, on: boolean) => {
        setEvents(prev => prev && prev.map(e => {
            if (!ids.includes(e.id)) return e;
            const rest = e.tags.filter(t => t.id !== tag.id);
            return { ...e, tags: on ? [...rest, tag].sort(byName) : rest };
        }));
    }, []);
    const actions = useRecordingActions({ onChanged: () => void reload(), onTagsChanged: patchTags });

    const byDay = useMemo(() => {
        const m = new Map<string, EventInfo[]>();
        for (const e of events ?? []) {
            const k = toDateKey(e.startAt);
            if (!m.has(k)) m.set(k, []);
            m.get(k)!.push(e);
        }
        return m;
    }, [events]);

    // ─── seleção ────────────────────────────────────────────────────────────
    const selected = useMemo(() => (events ?? []).filter(e => sel.has(e.id)), [events, sel]);
    const startSelecting = () => { setSelecting(true); setSel(new Set()); lastClicked.current = null; };
    const stopSelecting = () => { setSelecting(false); setSel(new Set()); lastClicked.current = null; };
    const toggle = (e: EventInfo, shift: boolean) => {
        if (!selecting) setSelecting(true);
        const list = events ?? [];
        setSel(prev => {
            const next = new Set(prev);
            const on = !prev.has(e.id);
            const from = shift && lastClicked.current !== null ? list.findIndex(x => x.id === lastClicked.current) : -1;
            const to = list.findIndex(x => x.id === e.id);
            if (from >= 0 && to >= 0) {
                for (let i = Math.min(from, to); i <= Math.max(from, to); i++) next.add(list[i].id);
            } else if (on) next.add(e.id);
            else next.delete(e.id);
            return next;
        });
        lastClicked.current = e.id;
    };
    const setMany = (evs: EventInfo[], on: boolean) => setSel(prev => {
        const next = new Set(prev);
        for (const e of evs) { if (on) next.add(e.id); else next.delete(e.id); }
        return next;
    });
    const allSelected = !!events?.length && events.every(e => sel.has(e.id));

    // ─── ações em massa ─────────────────────────────────────────────────────
    const bulk = async (action: EventsBulkAction) => {
        if (!selected.length) return;
        setWorking(true);
        const r = await API.events.bulk({ ids: selected.map(e => e.id), action });
        setWorking(false);
        if (!r.success) return;
        if (action === 'delete') setSel(new Set());
        void reload();
    };
    const protectedCount = selected.filter(e => e.protectedBy !== null).length;
    const motionCount = selected.filter(e => e.type === 'motion').length;
    const askUnprotect = async () => {
        if (!await confirm('Tirar a proteção?', <>As gravações manuais que protegem {protectedCount === 1 ? 'o evento selecionado' : `os ${protectedCount} eventos selecionados`} saem, e os vídeos voltam a seguir a limpeza automática (podem ser apagados quando passar do tempo de guarda). As tags dessas gravações manuais saem junto.</>, { ok: 'Tirar a proteção' })) return;
        await bulk('unprotect');
    };
    const askDeleteEvents = async () => {
        if (!await confirm('Excluir os eventos?', <>{motionCount === 1 ? 'O evento selecionado sai' : `Os ${motionCount} eventos selecionados saem`} da lista (com a foto e as tags). O vídeo continua na linha do tempo.{motionCount < selected.length && <> Gravações manuais não saem assim.</>}</>, { danger: true, ok: 'Excluir' })) return;
        await bulk('delete');
    };
    const askDeleteVideo = () => {
        if (!selected.length) return;
        const now = Date.now();
        const ranges = selected.map(e => ({
            cameraId: e.cameraId,
            startAt: new Date(e.startAt).getTime() - MARGIN_MS,
            endAt: Math.min(now, (e.endAt ? new Date(e.endAt).getTime() : now) + MARGIN_MS),
        })).filter(r => r.endAt > r.startAt);
        const camIds = [...new Set(selected.map(e => e.cameraId))];
        setToDelete({
            cameras: camIds.map(id => ({ id, name: selected.find(e => e.cameraId === id)!.cameraName })),
            startAt: Math.min(...ranges.map(r => r.startAt)),
            endAt: Math.max(...ranges.map(r => r.endAt)),
            what: selected.length === 1 ? 'O vídeo do evento selecionado' : `O vídeo dos ${selected.length} eventos selecionados`,
            ranges,
        });
    };
    const openMore = (ev: RMouseEvent<HTMLButtonElement>) => {
        const r = ev.currentTarget.getBoundingClientRect();
        more.open({
            x: r.right - 260, y: r.top - 8,
            title: `${selected.length} selecionado(s)`,
            items: [
                { icon: <MdRemoveModerator />, label: 'Tirar a proteção', hint: protectedCount ? `${protectedCount} protegido(s)` : 'Nenhum selecionado está protegido', disabled: !protectedCount, onClick: () => void askUnprotect() },
                'sep',
                { icon: <MdDelete />, danger: true, label: 'Excluir só os eventos', hint: 'Alarme falso: saem da lista; o vídeo continua', disabled: !motionCount, onClick: () => void askDeleteEvents() },
                { icon: <MdDeleteForever />, danger: true, label: 'Excluir os eventos com o vídeo', hint: 'Mostra antes o que vai sumir', onClick: askDeleteVideo },
            ],
        });
    };

    const filtered = labels.length > 0 || tagIds.length > 0;
    return (
        <div className={selecting ? 'pb-24' : undefined}>
            <PageHeader title="Eventos" subtitle="Movimentos detectados pelas câmeras"
                actions={(
                    <>
                        <Select value={cameraId} onChange={setCameraId} options={[{ value: 0, label: 'Todas as câmeras' }, ...cams.map(c => ({ value: c.id, label: c.name }))]} />
                        {selecting
                            ? <button type="button" className="btn" onClick={stopSelecting}><MdClose /> Cancelar</button>
                            : <button type="button" className="btn" onClick={startSelecting} disabled={!events?.length}><MdChecklist /> Selecionar</button>}
                    </>
                )} />
            <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo">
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
            {!!allTags?.length && (
                <div className="mb-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por tag">
                    <MdLabel className="text-lg text-ink-faint" title="Tags" />
                    {allTags.map(t => {
                        const on = tagIds.includes(t.id);
                        return (
                            <button key={t.id} type="button" aria-pressed={on} onClick={() => setTagIds(p => (on ? p.filter(x => x !== t.id) : [...p, t.id]))}
                                className={`rounded-full border-2 p-0.5 ${on ? '' : 'border-transparent opacity-60 hover:opacity-100'}`} style={on ? { borderColor: t.color } : undefined}>
                                <TagChip tag={t} />
                            </button>
                        );
                    })}
                    {tagIds.length > 0 && <button type="button" className="btn btn-ghost btn-xs" onClick={() => setTagIds([])}>Todas</button>}
                </div>
            )}
            {!allTags?.length && <div className="mb-4" />}
            {!events ? <Spinner /> : events.length === 0 ? <Empty>{filtered ? 'Nenhum evento com esse filtro.' : 'Nenhum movimento registrado.'}</Empty> : (
                <div className="flex flex-col gap-5">
                    {[...byDay.entries()].map(([day, evs]) => {
                        const dayAll = evs.every(e => sel.has(e.id));
                        return (
                            <section key={day}>
                                <div className="mb-2 flex items-center gap-2">
                                    <h2 className="lbl">{day === toDateKey(Date.now()) ? 'Hoje' : formatDate(evs[0].startAt)} · {evs.length}</h2>
                                    {selecting && (
                                        <button type="button" className="btn btn-ghost btn-xs" onClick={() => setMany(evs, !dayAll)}>
                                            {dayAll ? <MdCheckBox className="text-accent" /> : <MdCheckBoxOutlineBlank />} {dayAll ? 'Desmarcar o dia' : 'Selecionar o dia'}
                                        </button>
                                    )}
                                </div>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                                    {evs.map(e => (
                                        <EventCard key={e.id} e={e} selecting={selecting} selected={sel.has(e.id)}
                                            onToggle={shift => toggle(e, shift)} onMenu={(x, y) => actions.event(e, x, y)} />
                                    ))}
                                </div>
                            </section>
                        );
                    })}
                    {hasMore && <button className="btn self-center" disabled={busy} onClick={() => void load(events.at(-1)?.startAt)}>{busy ? 'Carregando...' : 'Ver mais antigos'}</button>}
                </div>
            )}

            {selecting && (
                <div className="fixed inset-x-0 bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+8px)] z-[45] flex justify-center px-2 md:bottom-4">
                    <div className="panel flex w-full max-w-3xl items-center gap-1.5 p-2 shadow-2xl">
                        <button type="button" className="btn btn-ghost btn-xs" onClick={stopSelecting} aria-label="Sair da seleção" title="Sair da seleção"><MdClose className="text-lg" /></button>
                        <span className="mr-auto min-w-0 truncate text-[14px] font-semibold tabular-nums">{selected.length}<span className="hidden sm:inline"> selecionado(s)</span></span>
                        <button type="button" className="btn btn-ghost btn-xs" onClick={() => setMany(events ?? [], !allSelected)} title={hasMore ? 'Os que estão na tela (carregue os mais antigos para incluir)' : undefined}>
                            <MdSelectAll /> <span className="hidden sm:inline">{allSelected ? 'Nenhum' : 'Todos'}</span>
                        </button>
                        <button type="button" className="btn btn-xs" disabled={!selected.length || working} onClick={() => actions.tags(selected)}><MdLabel /> Tags</button>
                        <button type="button" className="btn btn-xs" disabled={!selected.length || working} onClick={() => void bulk('protect')}><MdShield /> Proteger</button>
                        {admin && <button type="button" className="btn btn-xs" disabled={!selected.length || working} onClick={openMore} aria-label="Mais opções" title="Mais opções"><MdMoreVert className="text-lg" /></button>}
                    </div>
                </div>
            )}
            {actions.node}
            {more.node}
            {confirmNode}
            <DeleteRecordings target={toDelete} onClose={() => setToDelete(null)} onDone={() => { setSel(new Set()); void reload(); }} />
        </div>
    );
}

function EventCard({ e, selecting, selected, onToggle, onMenu }: { e: EventInfo, selecting: boolean, selected: boolean, onToggle: (shift: boolean) => void, onMenu: (x: number, y: number) => void }) {
    const lp = useLongPress(onMenu);
    const manual = e.type === 'manual';
    return (
        // no elemento de fora: o clique que vem depois do toque longo é barrado antes de chegar ao link
        <div className="group relative" {...lp}>
            <Link href={`/camera/${e.cameraId}?t=${encodeURIComponent(new Date(new Date(e.startAt).getTime() - 3000).toISOString())}`} draggable={false}
                onClick={ev => { if (selecting) { ev.preventDefault(); onToggle(ev.shiftKey); } }}
                className={`panel block select-none overflow-hidden ${selected ? 'border-accent ring-2 ring-accent' : 'hover:border-accent'}`}>
                <div className="relative">
                    {e.hasSnapshot ? <EventSnapshot ev={e} src={urls.eventSnapshot(e.id)} /> : <div className="flex aspect-video w-full items-center justify-center bg-stage">{manual && <MdShield className="text-3xl text-tl-manual" />}</div>}
                    <div className={`absolute left-1.5 top-1.5 flex gap-1 ${selecting ? 'pl-8' : 'pointer-fine:group-hover:pl-8'}`}>
                        {e.label && <LabelChip label={e.label} />}
                        {manual && <span className="chip bg-overlay-strong text-ink"><MdShield className="text-tl-manual" /> Gravação manual</span>}
                    </div>
                    {e.protectedBy !== null && !manual && <span className="chip absolute right-1.5 top-1.5 bg-overlay-strong text-ink" title="Protegido: a limpeza automática não apaga"><MdLock className="text-tl-manual" /> Protegido</span>}
                    {e.tags.length > 0 && <TagChips tags={e.tags} small max={3} className="absolute inset-x-1.5 bottom-1.5" />}
                </div>
                <div className="px-2 py-1.5 pr-8">
                    <div className="truncate text-[13px] font-semibold">{e.cameraName}</div>
                    <div className="text-[12px] tabular-nums text-ink-muted">
                        {formatTime(e.startAt)}{e.endAt ? ` · ${formatDuration((new Date(e.endAt).getTime() - new Date(e.startAt).getTime()) / 1000)}` : manual ? ' · gravando' : ' · agora'}
                    </div>
                </div>
            </Link>
            {/* quadradinho de seleção: sempre no modo seleção; no computador, também ao passar o mouse */}
            <button type="button" role="checkbox" aria-checked={selected} aria-label="Selecionar" title="Selecionar (Shift: do último até aqui)"
                onClick={ev => onToggle(ev.shiftKey)}
                className={`absolute left-1 top-1 flex size-8 items-center justify-center rounded-md text-2xl ${selected ? 'text-accent' : 'text-white'} drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)] ${selecting ? '' : 'pointer-coarse:hidden opacity-0 focus-visible:opacity-100 group-hover:opacity-100'}`}>
                {selected ? <MdCheckBox /> : <MdCheckBoxOutlineBlank />}
            </button>
            <button type="button" aria-label="Opções do evento" title="Opções"
                className="btn btn-ghost btn-xs absolute bottom-1.5 right-1 px-1.5"
                onClick={ev => { const r = ev.currentTarget.getBoundingClientRect(); onMenu(r.right - 240, r.bottom + 4); }}>
                <MdMoreVert className="text-lg" />
            </button>
        </div>
    );
}
