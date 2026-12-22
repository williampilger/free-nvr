'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.22 - Configurar > Tags: criar, renomear, trocar a cor e excluir as tags dos eventos. Excluir tira a tag de
 * todos os eventos (os eventos ficam). Para marcar, use "Tags" no menu do evento ou selecione vários em Eventos.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MdAdd, MdCheck, MdDelete, MdEdit } from 'react-icons/md';
import { TAG_COLORS, TAG_NAME_MAX, type TagInfo } from '@nvr/shared';
import API from '@/api';
import { refreshTags, TagChip } from '@/components/Tags';
import { Card, Empty, Field, Input, Modal, PageHeader, Spinner, useConfirm } from '@/components/ui';
import { ConfigTabs } from './shared';

type Edit = { id: number | null, name: string, color: string | null };

export default function TagsView() {
    const [tags, setTags] = useState<TagInfo[] | null>(null);
    const [edit, setEdit] = useState<Edit | null>(null);
    const [saving, setSaving] = useState(false);
    const { confirm, node } = useConfirm();

    // aqui com a contagem de eventos (a lista compartilhada também serve, mas recarrega junto)
    const load = async () => {
        const r = await API.tags.list();
        if (r.success) setTags(r.data.tags);
        void refreshTags();
    };
    useEffect(() => { void load(); }, []);

    const save = async () => {
        if (!edit) return;
        setSaving(true);
        const data = { name: edit.name, color: edit.color ?? undefined };
        const r = edit.id ? await API.tags.update(edit.id, data) : await API.tags.create(data);
        setSaving(false);
        if (r.success) { setEdit(null); void load(); }
    };
    const remove = async (t: TagInfo) => {
        if (!await confirm('Excluir a tag?', <>A tag <TagChip tag={t} /> sai de {t.events ? <b>{t.events} evento(s)</b> : 'todos os eventos'}. Os eventos e os vídeos ficam.</>, { danger: true, ok: 'Excluir' })) return;
        if ((await API.tags.remove(t.id)).success) void load();
    };

    return (
        <>
            <PageHeader title="Configurar" />
            <ConfigTabs />
            {node}
            <Card title="Tags" actions={<button className="btn btn-primary btn-xs" onClick={() => setEdit({ id: null, name: '', color: null })}><MdAdd /> Nova</button>}>
                <p className="mb-3 text-[13px] text-ink-muted">
                    Para marcar eventos e gravações manuais (&ldquo;entrega&rdquo;, &ldquo;suspeito&rdquo;, &ldquo;visita&rdquo;...) e achar depois pelo filtro em <Link href="/eventos" className="text-accent hover:underline">Eventos</Link>.
                    Marque pelo menu de opções do evento (&ldquo;⋮&rdquo;, botão direito ou toque longo) ou selecione vários em Eventos. Dá para criar uma tag nova na hora de marcar.
                </p>
                {!tags ? <Spinner /> : !tags.length ? <Empty>Nenhuma tag ainda.</Empty> : (
                    <ul className="divide-y divide-line">
                        {tags.map(t => (
                            <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                                <div className="flex min-w-0 items-center gap-2">
                                    <TagChip tag={t} />
                                    <span className="shrink-0 text-[12px] text-ink-faint">{t.events ?? 0} evento(s)</span>
                                </div>
                                <div className="flex shrink-0 gap-1">
                                    <button className="btn btn-ghost btn-xs" title="Editar" aria-label={`Editar ${t.name}`} onClick={() => setEdit({ id: t.id, name: t.name, color: t.color })}><MdEdit className="text-lg" /></button>
                                    <button className="btn btn-ghost btn-xs" title="Excluir" aria-label={`Excluir ${t.name}`} onClick={() => void remove(t)}><MdDelete className="text-lg" /></button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>

            <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar tag' : 'Nova tag'}
                footer={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn btn-primary" disabled={saving || !edit?.name.trim()} onClick={() => void save()}>Salvar</button></>}>
                {edit && (
                    <div className="flex flex-col gap-3">
                        <Field label="Nome"><Input value={edit.name} onChange={v => setEdit({ ...edit, name: v })} maxLength={TAG_NAME_MAX} autoFocus
                            onKeyDown={e => { if (e.key === 'Enter') void save(); }} /></Field>
                        <Field label="Cor">
                            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cor">
                                {!edit.id && (
                                    <button type="button" role="radio" aria-checked={edit.color === null} onClick={() => setEdit({ ...edit, color: null })}
                                        className={`btn btn-xs ${edit.color === null ? 'btn-primary' : ''}`}>Automática</button>
                                )}
                                {TAG_COLORS.map(c => (
                                    <button key={c} type="button" role="radio" aria-checked={edit.color === c} aria-label={c} onClick={() => setEdit({ ...edit, color: c })}
                                        className="flex size-8 items-center justify-center rounded-full text-white" style={{ backgroundColor: c, boxShadow: edit.color === c ? `0 0 0 2px var(--color-surface), 0 0 0 4px ${c}` : undefined }}>
                                        {edit.color === c && <MdCheck />}
                                    </button>
                                ))}
                            </div>
                        </Field>
                        {edit.name.trim() && edit.color && <div className="text-[13px] text-ink-muted">Fica assim: <TagChip tag={{ name: edit.name.trim(), color: edit.color }} /></div>}
                    </div>
                )}
            </Modal>
        </>
    );
}
