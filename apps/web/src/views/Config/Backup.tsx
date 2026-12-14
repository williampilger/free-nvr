'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Backup: baixar a configuração, backups automáticos no servidor e restaurar
 */
import { useEffect, useState } from 'react';
import { MdDelete, MdDownload, MdSave, MdUpload } from 'react-icons/md';
import { toast } from 'react-toastify';
import { formatBytes, formatDateTime, type BackupFileInfo } from '@nvr/shared';
import API, { urls } from '@/api';
import { useAccount } from '@/components/Account';
import { Card, Checkbox, Field, NumberInput, Notice, PageHeader, Spinner, useConfirm } from '@/components/ui';
import { ConfigTabs, EnvLock, useSettings } from './shared';

export default function BackupView() {
    const { refresh } = useAccount();
    const { draft, set, locked, save } = useSettings();
    const [list, setList] = useState<BackupFileInfo[] | null>(null);
    const { confirm, node } = useConfirm();
    const load = async () => { const r = await API.backups.list(); if (r.success) setList(r.data.backups); };
    useEffect(() => { void load(); }, []);

    const restore = async (file: File | undefined) => {
        if (!file) return;
        let json: unknown;
        try { json = JSON.parse(await file.text()); } catch { toast.error('Arquivo inválido (não é JSON)'); return; }
        const ok = await confirm('Restaurar a configuração?', <>
            <p>As câmeras, os usuários e os ajustes atuais serão <b>trocados</b> pelos do arquivo <b>{file.name}</b>.</p>
            <p className="mt-2 text-ink-muted">Antes, um backup do estado atual é salvo no servidor (para desfazer). As gravações não mudam. Todo mundo precisa entrar de novo.</p>
        </>, { danger: true, ok: 'Restaurar' });
        if (!ok) return;
        if ((await API.backups.restore(json)).success) await refresh();
    };

    return (
        <>
            <PageHeader title="Configurar" />
            <ConfigTabs />
            {node}
            <div className="flex flex-col gap-4">
                <Notice>O backup guarda a <b>configuração</b>: câmeras (com as senhas delas), usuários, permissões e ajustes. As <b>gravações não entram</b> (são grandes e vencem sozinhas). Guarde os arquivos em lugar seguro.</Notice>
                <Card title="Agora">
                    <div className="flex flex-wrap gap-2">
                        <a className="btn btn-primary" href={urls.exportConfig()} download><MdDownload /> Baixar a configuração</a>
                        <button className="btn" onClick={async () => { if ((await API.backups.create()).success) void load(); }}><MdSave /> Salvar backup no servidor</button>
                        <label className="btn cursor-pointer"><MdUpload /> Restaurar de um arquivo<input type="file" accept="application/json,.json" className="hidden" onChange={e => { void restore(e.target.files?.[0]); e.target.value = ''; }} /></label>
                    </div>
                </Card>
                <Card title="Automático (no servidor)">
                    {!draft ? <Spinner /> : (
                        <div className="flex flex-col gap-3">
                            <EnvLock k="backupEnabled" locked={locked('backupEnabled')}>
                                <Checkbox checked={draft.backupEnabled} onChange={v => set('backupEnabled', v)} disabled={locked('backupEnabled')} label="Fazer backup automático todo dia" />
                            </EnvLock>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <EnvLock k="backupHour" locked={locked('backupHour')}>
                                    <Field label="Hora (0 a 23)"><NumberInput value={draft.backupHour} onChange={v => set('backupHour', v ?? 3)} min={0} max={23} disabled={locked('backupHour')} /></Field>
                                </EnvLock>
                                <EnvLock k="backupKeep" locked={locked('backupKeep')}>
                                    <Field label="Manter os últimos" hint="Os feitos à mão nunca são apagados"><NumberInput value={draft.backupKeep} onChange={v => set('backupKeep', v ?? 14)} min={1} max={365} disabled={locked('backupKeep')} /></Field>
                                </EnvLock>
                            </div>
                            <div><button className="btn btn-primary" onClick={() => void save(['backupEnabled', 'backupHour', 'backupKeep'])}>Salvar</button></div>
                            <p className="text-[12px] text-ink-faint">Os arquivos ficam na pasta de backups do servidor (NVR_BACKUPS_DIR). Para ter uma cópia fora da máquina, aponte essa pasta para outro disco ou sincronize com a nuvem.</p>
                        </div>
                    )}
                </Card>
                <Card title="Backups no servidor">
                    {!list ? <Spinner /> : !list.length ? <p className="text-ink-muted">Nenhum ainda.</p> : (
                        <ul className="divide-y divide-line">
                            {list.map(b => (
                                <li key={b.name} className="flex items-center justify-between gap-2 py-2">
                                    <div className="min-w-0">
                                        <div className="truncate font-medium">{formatDateTime(b.createdAt)} {b.auto ? <span className="chip ml-1">automático</span> : <span className="chip ml-1 bg-accent-soft text-accent">manual</span>}</div>
                                        <div className="truncate text-[12px] text-ink-faint">{b.name} · {formatBytes(b.sizeBytes)}</div>
                                    </div>
                                    <div className="flex shrink-0 gap-1">
                                        <a className="btn btn-ghost btn-xs" href={urls.backup(b.name)} download title="Baixar"><MdDownload className="text-lg" /></a>
                                        <button className="btn btn-ghost btn-xs" title="Apagar" onClick={async () => { if (await confirm('Apagar backup?', b.name, { danger: true, ok: 'Apagar' })) { await API.backups.remove(b.name); void load(); } }}><MdDelete className="text-lg" /></button>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>
        </>
    );
}
