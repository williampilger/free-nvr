'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Opções de uma gravação (botão direito / toque longo), as mesmas em Gravações, na tela da câmera e em
 * Eventos:
 *  - num ponto da linha do tempo: o movimento que está ali (se houver) e o arquivo daquele minuto — exportar, excluir
 *    (admin), baixar o arquivo, marcar no recorte, copiar o link do momento;
 *  - num evento: assistir, exportar o vídeo, ver a foto e (admin) excluir só o evento (o vídeo fica: alarme falso) ou
 *    o evento com o vídeo.
 * Excluir abre a mesma prévia do "Excluir gravações" (DeleteRecordings).
 * Proteger (qualquer um que vê a câmera): vira uma gravação manual com aquele horário. Tirar a proteção (admin).
 * 2026.12.22 - Tags: "Tags" no menu do evento e no da linha do tempo (o movimento ou a gravação manual que está ali);
 *   as tags do evento aparecem no cabeçalho do menu.
 */
import { useRouter } from 'next/navigation';
import { MdContentCut, MdDelete, MdDeleteForever, MdDownload, MdImage, MdLabel, MdLink, MdMovie, MdPlayArrow, MdRemoveModerator, MdShield } from 'react-icons/md';
import { toast } from 'react-toastify';
import { useState } from 'react';
import { EXPORT_MAX_HOURS, formatDate, formatDuration, formatTime, OBJECT_LABEL_NAME, type EventInfo, type SegmentInfo } from '@nvr/shared';
import API, { notifyExports, urls } from '@/api';
import { withBase } from '@/lib/basePath';
import { useIsAdmin } from './Account';
import { useContextMenu, type MenuItem } from './ContextMenu';
import DeleteRecordings, { type DeleteRecordingsTarget } from './DeleteRecordings';
import { TagChips, useTagPicker, type TagsApplied } from './Tags';
import { useConfirm } from './ui';

/** folga em volta do movimento (o começo e o fim, que a detecção pega com atraso) */
const MARGIN_MS = 5000;

type Range = { s: number, e: number };
const evRange = (e: EventInfo): Range => ({ s: new Date(e.startAt).getTime() - MARGIN_MS, e: (e.endAt ? new Date(e.endAt).getTime() : Date.now()) + MARGIN_MS });
const span = (r: Range) => `${formatTime(r.s)} – ${formatTime(r.e)}`;

type Protector = { id: number, when?: string, open?: boolean };
const manualProtector = (m: EventInfo): Protector => ({ id: m.id, when: `${formatTime(m.startAt)} – ${m.endAt ? formatTime(m.endAt) : 'gravando'}`, open: !m.endAt });
/** quem protege o evento: a própria gravação manual, ou a que cobre o movimento */
const protectorOfEvent = (e: EventInfo, all: EventInfo[] = []): Protector | null => {
    if (e.type === 'manual') return manualProtector(e);
    if (e.protectedBy === null || e.protectedBy === undefined) return null;
    const m = all.find(x => x.id === e.protectedBy);
    return m ? manualProtector(m) : { id: e.protectedBy };
};

export type AtTime = {
    cameraId: number
    cameraName: string
    t: number
    segments: SegmentInfo[]
    events: EventInfo[]
    x: number
    y: number
};

export function useRecordingActions(opts: {
    /** "Marcar no recorte" (só onde há recorte) */
    onCut?: (cameraId: number, r: Range) => void
    /** "Assistir" (sem: abre a tela da câmera) */
    onPlay?: (cameraId: number, t: number) => void
    /** algo foi excluído: recarregar */
    onChanged?: () => void
    /** tags postas/tiradas (sem: onChanged) */
    onTagsChanged?: TagsApplied
} = {}) {
    const admin = useIsAdmin();
    const router = useRouter();
    const menu = useContextMenu();
    const { confirm, node: confirmNode } = useConfirm();
    const [toDelete, setToDelete] = useState<DeleteRecordingsTarget | null>(null);
    const picker = useTagPicker({ onApplied: (ids, tag, on) => (opts.onTagsChanged ? opts.onTagsChanged(ids, tag, on) : opts.onChanged?.()) });
    const tagItem = (e: EventInfo): MenuItem => ({
        icon: <MdLabel />, label: e.tags.length ? 'Tags' : 'Pôr tag',
        hint: e.tags.length ? e.tags.map(t => t.name).join(', ') : `Marcar ${e.type === 'manual' ? 'a gravação manual' : 'o movimento'} para achar depois`,
        onClick: () => picker.open([e]),
    });
    const withTags = (text: string, e: EventInfo | undefined) => (e?.tags.length ? <>{text}<TagChips tags={e.tags} small className="mt-1" /></> : text);

    const doExport = async (cameraId: number, r: Range) => {
        if (r.e - r.s > EXPORT_MAX_HOURS * 3600_000) { toast.error(`No máximo ${EXPORT_MAX_HOURS} horas por exportação`); return; }
        const res = await API.exports.create({ cameraIds: [cameraId], startAt: new Date(r.s).toISOString(), endAt: new Date(Math.min(r.e, Date.now())).toISOString() });
        if (!res.success) return;
        notifyExports();
        toast.success('Exportação pedida. Acompanhe em Exportações.');
    };
    const askDelete = (cameraId: number, cameraName: string, r: Range, what: string) =>
        setToDelete({ cameras: [{ id: cameraId, name: cameraName }], startAt: r.s, endAt: Math.min(r.e, Date.now()), what });
    const play = (cameraId: number, t: number) => {
        if (opts.onPlay) opts.onPlay(cameraId, t);
        else router.push(`/camera/${cameraId}?t=${encodeURIComponent(new Date(t).toISOString())}`);
    };
    const copyLink = async (cameraId: number, t: number) => {
        const link = `${window.location.origin}${withBase(`/gravacoes?camera=${cameraId}&t=${encodeURIComponent(new Date(t).toISOString())}`)}`;
        try { await navigator.clipboard.writeText(link); toast.success('Link copiado'); } catch { window.prompt('Copie o link:', link); }
    };

    const protect = async (cameraId: number, r: Range) => {
        const res = await API.recordings.protect({ cameraId, startAt: new Date(r.s).toISOString(), endAt: new Date(Math.min(r.e, Date.now())).toISOString() });
        if (res.success) opts.onChanged?.();
    };
    /** `m`: a gravação manual que protege (horário, quando se sabe) */
    const unprotect = async (m: Protector) => {
        if (m.open) { toast.error('Pare a gravação manual antes de tirar a proteção'); return; }
        if (!await confirm('Tirar a proteção?', <>{m.when ? <>A gravação manual {m.when}</> : 'Este trecho'} volta a seguir a limpeza automática (pode ser apagado quando passar do tempo de guarda).</>, { ok: 'Tirar a proteção' })) return;
        const res = await API.events.removeManual(m.id);
        if (res.success) opts.onChanged?.();
    };
    /** proteger / tirar a proteção (só o admin tira) */
    const protectItem = (cameraId: number, r: Range, prot: Protector | null, what: string): MenuItem | null => {
        if (prot) return admin ? { icon: <MdRemoveModerator />, label: 'Tirar a proteção', hint: prot.when ? `Gravação manual ${prot.when}` : 'Protegido da limpeza automática', onClick: () => void unprotect(prot) } : null;
        return { icon: <MdShield />, label: `Proteger ${what}`, hint: `${span(r)} · a limpeza automática não apaga`, onClick: () => void protect(cameraId, r) };
    };

    /** opções do vídeo de um movimento (exportar/excluir) */
    const eventVideoItems = (e: EventInfo, r: Range): MenuItem[] => [
        { icon: <MdMovie />, label: e.type === 'manual' ? 'Exportar a gravação manual' : 'Exportar o vídeo do movimento', hint: span(r), onClick: () => void doExport(e.cameraId, r) },
        ...(admin ? [{
            icon: <MdDeleteForever />, danger: true, label: e.type === 'manual' ? 'Excluir a gravação manual' : 'Excluir o vídeo do movimento', hint: 'Mostra antes o que vai sumir',
            onClick: () => askDelete(e.cameraId, e.cameraName, r, `${e.type === 'manual' ? 'A gravação manual' : 'O movimento'} de ${formatDate(r.s)}, ${span(r)}`),
        }] : []),
    ];

    /** botão direito / toque longo num ponto da linha do tempo */
    const atTime = (a: AtTime) => {
        const ev = [...a.events]
            .filter(e => new Date(e.startAt).getTime() - MARGIN_MS <= a.t && (e.endAt ? new Date(e.endAt).getTime() : Date.now()) + MARGIN_MS >= a.t)
            // o manual (que pode ser longo) perde para o movimento que está exatamente ali
            .sort((x, y) => (x.type === y.type ? 0 : x.type === 'motion' ? -1 : 1))[0];
        const manualAt = a.events.find(e => e.type === 'manual' && new Date(e.startAt).getTime() <= a.t && (e.endAt ? new Date(e.endAt).getTime() : Date.now()) >= a.t);
        const covering = a.segments.filter(s => new Date(s.startAt).getTime() <= a.t && new Date(s.endAt).getTime() >= a.t);
        const seg = covering.find(s => s.quality !== 'sub') ?? covering[0];
        const segR = seg && { s: new Date(seg.startAt).getTime(), e: new Date(seg.endAt).getTime() };
        const items: MenuItem[] = [];
        if (ev) items.push(tagItem(ev), ...eventVideoItems(ev, evRange(ev)));
        if (seg && segR) {
            if (items.length) items.push('sep');
            items.push({ icon: <MdMovie />, label: 'Exportar este trecho', hint: `${span(segR)}${seg.quality === 'sub' ? ' · imagem secundária' : ''}`, onClick: () => void doExport(a.cameraId, segR) });
            if (admin) items.push({ icon: <MdDelete />, danger: true, label: 'Excluir este trecho', hint: span(segR), onClick: () => askDelete(a.cameraId, a.cameraName, segR, `O trecho de ${formatDate(segR.s)}, ${span(segR)}`) });
            items.push({ icon: <MdDownload />, label: 'Baixar o arquivo deste trecho', hint: 'MP4 como foi gravado', onClick: () => window.open(urls.segmentDownload(seg.id), '_blank') });
        }
        if (!ev && !seg) items.push({ label: 'Sem gravação neste horário', disabled: true, onClick: () => { /* nada */ } });
        const cutR = ev ? evRange(ev) : segR;
        const protector = manualAt ? manualProtector(manualAt) : ev ? protectorOfEvent(ev, a.events) : null;
        const prot = cutR && protectItem(a.cameraId, cutR, protector, ev && ev.type === 'motion' ? 'o movimento' : 'este trecho');
        if (prot) items.push('sep', prot);
        if (opts.onCut && cutR) items.push('sep', { icon: <MdContentCut />, label: 'Marcar no recorte', hint: 'Para ajustar o início e o fim', onClick: () => opts.onCut!(a.cameraId, cutR) });
        items.push('sep', { icon: <MdLink />, label: 'Copiar o link deste momento', onClick: () => void copyLink(a.cameraId, a.t) });
        menu.open({
            x: a.x, y: a.y,
            title: a.cameraName,
            subtitle: withTags(`${formatDate(a.t)} ${formatTime(a.t)}${ev ? ` · ${ev.type === 'manual' ? 'gravação manual' : ev.label ? OBJECT_LABEL_NAME[ev.label] : 'movimento'}` : ''}`, ev),
            items,
        });
    };

    /** botão direito / toque longo / "⋮" num evento */
    const event = (e: EventInfo, x: number, y: number) => {
        const r = evRange(e);
        const t0 = new Date(e.startAt).getTime();
        const dur = e.endAt ? ` · ${formatDuration((new Date(e.endAt).getTime() - t0) / 1000)}` : ' · agora';
        const items: MenuItem[] = [
            { icon: <MdPlayArrow />, label: 'Assistir', onClick: () => play(e.cameraId, t0 - 3000) },
            tagItem(e),
            ...eventVideoItems(e, r),
        ];
        if (e.hasSnapshot) items.push({ icon: <MdImage />, label: 'Ver a foto', onClick: () => window.open(urls.eventSnapshot(e.id), '_blank') });
        const prot = protectItem(e.cameraId, r, protectorOfEvent(e), 'o vídeo do movimento');
        if (prot) items.push(prot);
        if (admin && e.type === 'motion') {
            items.push('sep', {
                icon: <MdDelete />, danger: true, label: 'Excluir só o evento', hint: 'Alarme falso: sai da lista; o vídeo continua na linha do tempo',
                onClick: () => void (async () => {
                    if (!await confirm('Excluir o evento?', <>O evento das {formatTime(t0)} sai da lista (com a foto). O vídeo continua na linha do tempo.</>, { danger: true, ok: 'Excluir' })) return;
                    const res = await API.events.remove(e.id);
                    if (res.success) opts.onChanged?.();
                })(),
            });
        }
        items.push('sep', { icon: <MdLink />, label: 'Copiar o link deste momento', onClick: () => void copyLink(e.cameraId, t0 - 3000) });
        menu.open({ x, y, title: `${e.cameraName}${e.label ? ` · ${OBJECT_LABEL_NAME[e.label]}` : e.type === 'manual' ? ' · gravação manual' : ''}`, subtitle: withTags(`${formatDate(t0)} ${formatTime(t0)}${dur}`, e), items });
    };

    const node = (
        <>
            {menu.node}
            {confirmNode}
            {picker.node}
            <DeleteRecordings target={toDelete} onClose={() => setToDelete(null)} onDone={() => opts.onChanged?.()} />
        </>
    );
    return { atTime, event, tags: picker.open, node };
}
