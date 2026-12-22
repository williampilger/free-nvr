'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Excluir gravações (admin): mostra antes o que vai sumir (prévia no servidor) e só apaga ao confirmar.
 * Usado no recorte das Gravações (intervalo/dia) e em Configurar → câmera (tudo da câmera).
 * 2026.12.22 - `ranges`: vários intervalos soltos (o vídeo de vários eventos selecionados na tela Eventos)
 */
import { useEffect, useState } from 'react';
import { MdDeleteForever } from 'react-icons/md';
import { toast } from 'react-toastify';
import { formatBytes, formatDateTime, type RecordingsDeleteResult } from '@nvr/shared';
import API from '@/api';
import { Checkbox, Modal, Spinner } from './ui';

export interface DeleteRecordingsTarget {
    cameras: { id: number, name: string }[]
    startAt: number
    endAt: number
    /** o que a pessoa escolheu, em palavras ("21/12 das 10:00 às 10:15", "todas as gravações") */
    what: string
    /** em vez de um intervalo para todas as câmeras: um intervalo para cada item (startAt/endAt ficam só de referência) */
    ranges?: { cameraId: number, startAt: number, endAt: number }[]
}

export default function DeleteRecordings({ target, onClose, onDone }: { target: DeleteRecordingsTarget | null, onClose: () => void, onDone?: () => void }) {
    const [includeProtected, setIncludeProtected] = useState(false);
    const [preview, setPreview] = useState<RecordingsDeleteResult | null>(null);
    const [busy, setBusy] = useState(false);

    const iso = (t: number) => new Date(t).toISOString();
    const body = target && (target.ranges
        ? { ranges: target.ranges.map(r => ({ cameraId: r.cameraId, startAt: iso(r.startAt), endAt: iso(r.endAt) })), includeProtected }
        : { cameraIds: target.cameras.map(c => c.id), startAt: iso(target.startAt), endAt: iso(target.endAt), includeProtected });
    const key = JSON.stringify(body);

    useEffect(() => {
        setPreview(null);
        if (!body) return;
        let alive = true;
        void API.recordings.remove({ ...body, dryRun: true }).then(r => { if (alive && r.success) setPreview(r.data.result); });
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    useEffect(() => { if (!target) setIncludeProtected(false); }, [target]);

    const run = async () => {
        if (!body) return;
        setBusy(true);
        const r = await API.recordings.remove({ ...body, dryRun: false });
        setBusy(false);
        if (!r.success) return;
        const x = r.data.result;
        toast.success(`Excluído: ${x.segments} trecho(s) de vídeo (${formatBytes(x.bytes)})${x.events ? `, ${x.events} evento(s)` : ''}${x.manual ? `, ${x.manual} gravação(ões) manual(is)` : ''}`);
        onDone?.();
        onClose();
    };

    const nothing = preview && !preview.segments && !preview.events && !preview.manual;
    return (
        <Modal open={!!target} onClose={() => !busy && onClose()} title="Excluir gravações"
            footer={(
                <>
                    <button className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancelar</button>
                    <button className="btn btn-danger" onClick={() => void run()} disabled={busy || !preview || !!nothing}>
                        <MdDeleteForever /> {busy ? 'Excluindo...' : 'Excluir para sempre'}
                    </button>
                </>
            )}>
            {target && (
                <div className="flex flex-col gap-3 text-[14px]">
                    <div>
                        <b>{target.what}</b> de {target.cameras.length === 1 ? <b>{target.cameras[0].name}</b> : <>{target.cameras.length} câmeras: <b>{target.cameras.map(c => c.name).join(', ')}</b></>}.
                    </div>
                    {!preview
                        ? <Spinner />
                        : nothing
                            ? <div className="rounded-lg bg-surface-alt p-3 text-ink-muted">Não há gravação para excluir nesse período{preview.protectedKept ? ' (só gravações manuais protegidas: marque abaixo para incluir)' : ''}.</div>
                            : (
                                <div className="rounded-lg border border-danger bg-danger-soft p-3">
                                    <div>Vai sumir: <b>{preview.segments} trecho(s) de vídeo ({formatBytes(preview.bytes)})</b>{preview.events > 0 && <>, <b>{preview.events} evento(s)</b> de movimento com a foto</>}{preview.manual > 0 && <>, <b>{preview.manual} gravação(ões) manual(is)</b></>}.</div>
                                    {preview.from && preview.to && (
                                        <div className="mt-1 text-[13px] text-ink-muted">
                                            De {formatDateTime(preview.from)} a {formatDateTime(preview.to)}. Os vídeos são guardados em trechos de alguns minutos: sai o trecho inteiro que encosta no período, então pode passar um pouco das pontas.
                                        </div>
                                    )}
                                    <div className="mt-1 text-[13px] font-medium">Não dá para desfazer.</div>
                                </div>
                            )}
                    {preview && (preview.protectedKept > 0 || includeProtected) && (
                        <Checkbox checked={includeProtected} onChange={setIncludeProtected}
                            label="Incluir as gravações manuais (protegidas)"
                            hint={includeProtected ? 'As gravações manuais nesse período também vão sumir.' : `${preview.protectedKept} trecho(s) estão dentro de gravações manuais e vão ficar.`} />
                    )}
                    <div className="text-[12px] text-ink-faint">O trecho que está sendo gravado agora (últimos minutos) ainda não entrou no índice e fica.</div>
                </div>
            )}
        </Modal>
    );
}
