'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.22 - Tags (etiquetas) dos eventos e gravações manuais:
 *  - `TagChip` / `TagChips`: o selo colorido (cor fixa da tag, texto branco: vai por cima da foto e do vídeo);
 *  - `useTagList()`: a lista de tags, uma cópia só para a tela toda (recarrega com `refreshTags()`);
 *  - `useTagPicker()`: a janela de marcar tags em um ou vários eventos. Cada tag mostra se está em todos, em alguns ou
 *    em nenhum; tocar põe em todos (ou tira, se já estava em todos). Digitar um nome que não existe cria a tag ali mesmo.
 *    Cada toque já salva (não tem "Salvar").
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MdAdd, MdCheckBox, MdCheckBoxOutlineBlank, MdIndeterminateCheckBox, MdLabel, MdSettings } from 'react-icons/md';
import type { EventInfo, TagInfo } from '@nvr/shared';
import API from '@/api';
import { useIsAdmin } from './Account';
import { Modal } from './ui';

// ─── Lista (compartilhada) ──────────────────────────────────────────────────

let tagCache: TagInfo[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function refreshTags(): Promise<void> {
    loading = API.tags.list({ alertError: false }).then(r => {
        if (r.success) { tagCache = r.data.tags; emit(); }
    }).finally(() => { loading = null; });
    return loading;
}

const subscribe = (cb: () => void) => {
    listeners.add(cb);
    if (!tagCache && !loading) void refreshTags();
    return () => { listeners.delete(cb); };
};

/** todas as tags, por nome (null = carregando) */
export function useTagList(): TagInfo[] | null {
    return useSyncExternalStore(subscribe, () => tagCache, () => null);
}

// ─── Selo ───────────────────────────────────────────────────────────────────

export function TagChip({ tag, className = '', small }: { tag: Pick<TagInfo, 'name' | 'color'>, className?: string, small?: boolean }) {
    return (
        <span className={`chip max-w-full gap-1 font-semibold text-white ${small ? 'h-[18px] px-1.5 text-[10px]' : 'text-[11px]'} ${className}`} style={{ backgroundColor: tag.color }} title={tag.name}>
            <MdLabel className="shrink-0" /> <span className="truncate">{tag.name}</span>
        </span>
    );
}

export function TagChips({ tags, className = '', small, max }: { tags: TagInfo[], className?: string, small?: boolean, max?: number }) {
    if (!tags.length) return null;
    const shown = max && tags.length > max ? tags.slice(0, max - 1) : tags;
    const rest = tags.length - shown.length;
    return (
        <span className={`flex min-w-0 flex-wrap gap-1 ${className}`}>
            {shown.map(t => <TagChip key={t.id} tag={t} small={small} />)}
            {rest > 0 && <span className={`chip bg-overlay-strong text-ink ${small ? 'h-[18px] px-1.5 text-[10px]' : 'text-[11px]'}`} title={tags.slice(shown.length).map(t => t.name).join(', ')}>+{rest}</span>}
        </span>
    );
}

/** tags dos eventos que cobrem o horário `t` (com folga: a detecção pega o começo e o fim com atraso), sem repetir */
export function tagsAt(events: EventInfo[] | undefined, t: number | null, marginMs = 1000): TagInfo[] {
    if (t === null || !events?.length) return [];
    const out = new Map<number, TagInfo>();
    for (const e of events) {
        if (!e.tags.length) continue;
        const s = new Date(e.startAt).getTime() - marginMs;
        const en = (e.endAt ? new Date(e.endAt).getTime() : Date.now()) + marginMs;
        if (s <= t && t <= en) for (const tag of e.tags) out.set(tag.id, tag);
    }
    return [...out.values()];
}

// ─── Marcar ─────────────────────────────────────────────────────────────────

/** `ids`: eventos que mudaram; `on`: a tag entrou (true) ou saiu (false) */
export type TagsApplied = (ids: number[], tag: TagInfo, on: boolean) => void;

export function useTagPicker({ onApplied }: { onApplied: TagsApplied }) {
    const [events, setEvents] = useState<EventInfo[] | null>(null);
    const open = useCallback((evs: EventInfo[]) => { if (evs.length) setEvents(evs); }, []);
    const close = useCallback(() => setEvents(null), []);
    const node = events ? <TagPicker events={events} onClose={close} onApplied={onApplied} /> : null;
    return { open, node };
}

function TagPicker({ events, onClose, onApplied }: { events: EventInfo[], onClose: () => void, onApplied: TagsApplied }) {
    const admin = useIsAdmin();
    const all = useTagList();
    const [q, setQ] = useState('');
    const [busy, setBusy] = useState(false);
    /** tags de cada evento, atualizadas a cada toque */
    const [has, setHas] = useState(() => new Map(events.map(e => [e.id, new Set(e.tags.map(t => t.id))])));
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => { input.current?.focus(); }, []);

    const ids = events.map(e => e.id);
    const count = (tagId: number) => ids.filter(id => has.get(id)?.has(tagId)).length;
    const query = q.trim();
    const shown = useMemo(() => (all ?? []).filter(t => !query || t.name.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR'))), [all, query]);
    const exact = (all ?? []).find(t => t.name.localeCompare(query, 'pt-BR', { sensitivity: 'accent' }) === 0);

    const apply = async (tag: TagInfo, on: boolean) => {
        setBusy(true);
        const r = await API.events.bulk({ ids, action: on ? 'tag' : 'untag', tagIds: [tag.id] }, false);
        setBusy(false);
        if (!r.success) return;
        setHas(prev => {
            const next = new Map(prev);
            for (const id of ids) {
                const s = new Set(next.get(id));
                if (on) s.add(tag.id); else s.delete(tag.id);
                next.set(id, s);
            }
            return next;
        });
        onApplied(ids, tag, on);
    };
    const toggle = (tag: TagInfo) => { if (!busy) void apply(tag, count(tag.id) < ids.length); };
    const create = async () => {
        if (!query || busy) return;
        setBusy(true);
        const r = await API.tags.create({ name: query });
        setBusy(false);
        if (!r.success) return;
        await refreshTags();
        setQ('');
        // nome que já existia: a de sempre; nova ou não, entra em todos
        if (count(r.data.tag.id) < ids.length) await apply(r.data.tag, true);
    };
    const onEnter = () => {
        if (exact) toggle(exact);
        else void create();
    };

    return (
        <Modal open onClose={onClose} title={events.length === 1 ? 'Tags do evento' : `Tags de ${events.length} eventos`}
            footer={(
                <>
                    {admin && <Link href="/config/tags" className="btn btn-ghost mr-auto" onClick={onClose}><MdSettings /> Editar as tags</Link>}
                    <button className="btn btn-primary" onClick={onClose}>Pronto</button>
                </>
            )}>
            <div className="flex flex-col gap-2">
                <input ref={input} className="inp w-full" placeholder="Buscar ou criar uma tag" value={q} maxLength={30}
                    onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } }} />
                {events.length > 1 && <p className="text-[12px] text-ink-faint">Tocar põe a tag em todos os {events.length}; se todos já têm, tira de todos.</p>}
                {!all ? <div className="p-4 text-center text-ink-muted">Carregando...</div> : (
                    <div className="flex max-h-[50vh] flex-col overflow-y-auto">
                        {shown.map(t => {
                            const n = count(t.id);
                            const Icon = n === ids.length ? MdCheckBox : n > 0 ? MdIndeterminateCheckBox : MdCheckBoxOutlineBlank;
                            return (
                                <button key={t.id} type="button" disabled={busy} onClick={() => toggle(t)} aria-pressed={n === ids.length}
                                    className="flex min-h-11 items-center gap-3 rounded-md px-2 text-left hover:bg-surface-hover disabled:opacity-60">
                                    <Icon className={`shrink-0 text-xl ${n ? 'text-accent' : 'text-ink-faint'}`} />
                                    <TagChip tag={t} />
                                    {n > 0 && n < ids.length && <span className="ml-auto text-[12px] text-ink-faint">em {n} de {ids.length}</span>}
                                </button>
                            );
                        })}
                        {query && !exact && (
                            <button type="button" disabled={busy} onClick={() => void create()}
                                className="flex min-h-11 items-center gap-3 rounded-md px-2 text-left text-accent hover:bg-surface-hover disabled:opacity-60">
                                <MdAdd className="shrink-0 text-xl" /> Criar a tag <b className="truncate">&ldquo;{query}&rdquo;</b>
                            </button>
                        )}
                        {!shown.length && !query && <div className="p-3 text-center text-ink-muted">Nenhuma tag ainda. Digite um nome para criar a primeira.</div>}
                    </div>
                )}
            </div>
        </Modal>
    );
}
