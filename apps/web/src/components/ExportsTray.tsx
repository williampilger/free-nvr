'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Bandeja de exportações (canto da tela, em todas as telas com login)
 *
 * Mostra os arquivos pedidos (recorte das gravações, "Parar" da gravação manual) enquanto o servidor monta e,
 * quando ficam prontos, o botão Baixar. Abre sozinha quando alguém pede uma exportação (evento EXPORTS_CHANGED).
 * Consulta o servidor a cada 3 s só enquanto há algo sendo montado.
 * ⚠️ Não importa o ui.tsx (que importa este arquivo): componente autossuficiente.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { MdClose, MdDelete, MdDownload, MdMovie } from 'react-icons/md';
import { toast } from 'react-toastify';
import { formatBytes, formatDate, formatTime, type ExportInfo } from '@nvr/shared';
import API, { EXPORTS_CHANGED, urls } from '@/api';

const BUSY = new Set(['pending', 'waiting', 'running']);
const STATUS: Record<ExportInfo['status'], string> = { pending: 'Na fila', waiting: 'Esperando a gravação fechar', running: 'Montando o arquivo', done: 'Pronto', error: 'Falhou' };

export default function ExportsTray() {
    const [list, setList] = useState<ExportInfo[] | null>(null);
    const [open, setOpen] = useState(false);
    const prev = useRef(new Map<number, ExportInfo['status']>());

    const load = useCallback(async () => {
        const r = await API.exports.list({ alertError: false });
        if (!r.success) return;
        const items = r.data.exports;
        // ficou pronta agora: avisa com o link (mesmo com a bandeja fechada)
        for (const e of items) {
            const before = prev.current.get(e.id);
            if (before && BUSY.has(before) && e.status === 'done') {
                toast.success(<span>Arquivo pronto: <a className="underline" href={urls.exportFile(e.id)} download>baixar {e.fileName}</a></span>, { autoClose: 15_000 });
            }
            if (before && BUSY.has(before) && e.status === 'error') toast.error(`Exportação falhou: ${e.message ?? ''}`);
        }
        prev.current = new Map(items.map(e => [e.id, e.status]));
        setList(items);
    }, []);

    useEffect(() => { void load(); }, [load]);
    useEffect(() => {
        const on = () => { setOpen(true); void load(); };
        window.addEventListener(EXPORTS_CHANGED, on);
        return () => window.removeEventListener(EXPORTS_CHANGED, on);
    }, [load]);
    const busy = !!list?.some(e => BUSY.has(e.status));
    useEffect(() => {
        if (!busy) return;
        const iv = setInterval(() => void load(), 3000);
        return () => clearInterval(iv);
    }, [busy, load]);

    if (!list?.length) return null;
    const remove = async (id: number) => { if ((await API.exports.remove(id)).success) void load(); };

    return (
        <div className="fixed bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+8px)] right-2 z-40 md:bottom-4 md:right-4">
            {open
                ? (
                    <div className="panel w-[min(92vw,22rem)] overflow-hidden shadow-lg">
                        <div className="flex items-center justify-between border-b border-line px-3 py-2">
                            <span className="font-semibold">Exportações</span>
                            <button className="btn btn-ghost btn-xs" onClick={() => setOpen(false)} aria-label="Fechar"><MdClose /></button>
                        </div>
                        <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto">
                            {list.map(e => (
                                <li key={e.id} className="px-3 py-2 text-[13px]">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="truncate font-medium">{e.fromManual ? 'Gravação manual: ' : ''}{e.cameraNames.join(', ')}</div>
                                            <div className="tabular-nums text-ink-muted">{formatDate(e.startAt)} {formatTime(e.startAt)} - {formatTime(e.endAt)}</div>
                                            <div className={e.status === 'error' ? 'text-danger' : e.status === 'done' ? 'text-ok' : 'text-warn'}>
                                                {STATUS[e.status]}{e.status === 'done' && e.sizeBytes ? ` · ${formatBytes(e.sizeBytes)}` : ''}
                                                {BUSY.has(e.status) && <span className="ml-1 inline-block size-2 animate-pulse rounded-full bg-warn" />}
                                            </div>
                                            {e.message && <div className="text-ink-faint">{e.message}</div>}
                                        </div>
                                        <div className="flex shrink-0 gap-1">
                                            {e.status === 'done' && <a className="btn btn-primary btn-xs" href={urls.exportFile(e.id)} download title="Baixar"><MdDownload /></a>}
                                            {e.status !== 'running' && <button className="btn btn-ghost btn-xs" onClick={() => void remove(e.id)} title="Apagar"><MdDelete /></button>}
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                        <div className="border-t border-line px-3 py-1.5 text-[11px] text-ink-faint">Os arquivos ficam disponíveis por 24 h.</div>
                    </div>
                )
                : (
                    <button className="btn shadow-lg" onClick={() => setOpen(true)} title="Exportações">
                        <MdMovie className="text-lg" /> Exportações
                        {busy && <span className="inline-block size-2 animate-pulse rounded-full bg-warn" />}
                    </button>
                )}
        </div>
    );
}
