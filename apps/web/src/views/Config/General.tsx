'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Geral: nome, armazenamento e a situação do sistema
 */
import { useEffect, useState } from 'react';
import { formatBytes, formatDate, timeAgo, type SystemInfo } from '@nvr/shared';
import API from '@/api';
import { useAccount } from '@/components/Account';
import { Card, Field, Input, NumberInput, Notice, PageHeader, Spinner } from '@/components/ui';
import { ConfigTabs, EnvLock, useSettings } from './shared';

export default function GeneralView() {
    const { refresh } = useAccount();
    const { draft, set, locked, save } = useSettings();
    const [sys, setSys] = useState<SystemInfo | null>(null);

    useEffect(() => {
        const load = () => void API.system().then(r => { if (r.success) setSys(r.data); });
        load();
        const iv = setInterval(load, 15_000);
        return () => clearInterval(iv);
    }, []);

    if (!draft) return <><PageHeader title="Configurar" /><ConfigTabs /><Spinner /></>;
    const d = sys?.disk;
    const usedPct = d ? Math.round((d.usedBytes / d.totalBytes) * 100) : 0;

    return (
        <>
            <PageHeader title="Configurar" />
            <ConfigTabs />
            <div className="flex flex-col gap-4">
                <Card title="Sistema">
                    <EnvLock k="systemName" locked={locked('systemName')}>
                        <Field label="Nome do sistema" hint="Aparece no topo, na aba do navegador e no app instalado">
                            <Input value={draft.systemName} onChange={v => set('systemName', v)} disabled={locked('systemName')} maxLength={60} />
                        </Field>
                    </EnvLock>
                    <button className="btn btn-primary mt-3" onClick={async () => { await save(['systemName']); await refresh(); }}>Salvar</button>
                </Card>

                <Card title="Armazenamento">
                    {d && (
                        <div className="mb-4">
                            <div className="mb-1 flex justify-between text-[13px]"><span>Disco das gravações: {formatBytes(d.usedBytes)} de {formatBytes(d.totalBytes)} ({usedPct}%)</span><span className="text-ink-muted">livre: {formatBytes(d.freeBytes)}</span></div>
                            <div className="h-3 overflow-hidden rounded-full bg-surface-alt">
                                <div className="h-full bg-tl-rec" style={{ width: `${Math.min(100, (d.recordingsBytes / d.totalBytes) * 100)}%` }} title="gravações" />
                            </div>
                            <div className="mt-1 text-[12px] text-ink-faint">Gravações: {formatBytes(d.recordingsBytes)} · {sys?.recordings.count ?? 0} arquivos{sys?.recordings.oldest ? ` · desde ${formatDate(sys.recordings.oldest)}` : ''} · pasta {d.path}</div>
                        </div>
                    )}
                    <div className="grid gap-3 sm:grid-cols-2">
                        <EnvLock k="retentionDays" locked={locked('retentionDays')}>
                            <Field label="Guardar as gravações por (dias)" hint="Padrão das câmeras; cada câmera pode ter o seu">
                                <NumberInput value={draft.retentionDays} onChange={v => set('retentionDays', v ?? 30)} min={1} max={3650} disabled={locked('retentionDays')} />
                            </Field>
                        </EnvLock>
                        <EnvLock k="maxDiskPercent" locked={locked('maxDiskPercent')}>
                            <Field label="Uso máximo do disco (%)" hint="Passou disso, as gravações mais antigas são apagadas antes do prazo">
                                <NumberInput value={draft.maxDiskPercent} onChange={v => set('maxDiskPercent', v ?? 90)} min={10} max={98} disabled={locked('maxDiskPercent')} />
                            </Field>
                        </EnvLock>
                    </div>
                    <button className="btn btn-primary mt-3" onClick={() => void save(['retentionDays', 'maxDiskPercent'])}>Salvar</button>
                </Card>

                <Card title="Situação">
                    {!sys ? <Spinner /> : (
                        <div className="flex flex-col gap-2">
                            {!sys.recorder.alive && <Notice kind="danger">O gravador não está respondendo{sys.recorder.lastSeenAt ? ` (último sinal ${timeAgo(sys.recorder.lastSeenAt)})` : ''}. Confira o container <code>recorder</code> (<code>docker compose logs recorder</code>).</Notice>}
                            {!sys.go2rtc.alive && <Notice kind="danger">O go2rtc (vídeo ao vivo) não está respondendo. Confira o container <code>go2rtc</code>.</Notice>}
                            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
                                <dt className="text-ink-muted">Versão</dt><dd>Free NVR {sys.version}</dd>
                                <dt className="text-ink-muted">Gravador</dt><dd>{sys.recorder.alive ? `funcionando (desde ${sys.recorder.startedAt ? new Date(sys.recorder.startedAt).toLocaleString('pt-BR') : '?'})` : 'parado'}</dd>
                                <dt className="text-ink-muted">go2rtc</dt><dd>{sys.go2rtc.alive ? `funcionando (${sys.go2rtc.version})` : 'parado'}</dd>
                                <dt className="text-ink-muted">Câmeras</dt><dd>{sys.cameras.online} de {sys.cameras.total} funcionando · {sys.cameras.recording} gravando</dd>
                                <dt className="text-ink-muted">Pastas</dt><dd className="break-all">dados {sys.paths.data} · backups {sys.paths.backups}</dd>
                            </dl>
                        </div>
                    )}
                </Card>
            </div>
        </>
    );
}
