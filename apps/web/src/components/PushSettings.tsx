'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - "Avisos neste aparelho" (Minha conta): ativar o push, escolher avisos/alarme e câmeras, testar
 *
 * Cada aparelho se inscreve sozinho (é o navegador/app que recebe). O que avisa em cada câmera (rótulos, zonas,
 * horários do alarme) é configurado pelo administrador na câmera; aqui é só se ESTE aparelho quer receber.
 */
import { useCallback, useEffect, useState } from 'react';
import { MdNotificationsActive, MdNotificationsOff } from 'react-icons/md';
import { toast } from 'react-toastify';
import { timeAgo, type CameraInfo, type PushDeviceInfo } from '@nvr/shared';
import API from '@/api';
import { currentSubscription, pushSupport, PUSH_WHY, subscribePush, subscriptionJson } from '@/lib/push';
import { Card, Checkbox, Notice } from './ui';

export default function PushSettings() {
    const [support] = useState(() => (typeof window === 'undefined' ? { ok: true as const } : pushSupport()));
    const [endpoint, setEndpoint] = useState<string | null>(null);
    const [devices, setDevices] = useState<PushDeviceInfo[]>([]);
    const [publicKey, setPublicKey] = useState('');
    const [cams, setCams] = useState<CameraInfo[]>([]);
    const [busy, setBusy] = useState(false);
    const me = devices.find(d => d.current) ?? null;

    const load = useCallback(async () => {
        const sub = await currentSubscription().catch(() => null);
        const ep = sub?.endpoint ?? null;
        setEndpoint(ep);
        const r = await API.push.info(ep);
        if (r.success) { setDevices(r.data.devices); setPublicKey(r.data.publicKey); }
    }, []);
    useEffect(() => {
        void load();
        void API.cameras.list().then(r => { if (r.success) setCams(r.data.cameras); });
    }, [load]);

    const save = async (prefs: { alerts: boolean, alarms: boolean, cameraIds: number[] | null }) => {
        setBusy(true);
        try {
            const sub = await subscribePush(publicKey);
            const r = await API.push.subscribe({ subscription: subscriptionJson(sub), ...prefs });
            if (r.success) { setEndpoint(sub.endpoint); setDevices(r.data.devices); }
        } catch (e) {
            toast.error((e as Error).message);
        } finally { setBusy(false); }
    };

    const disable = async () => {
        setBusy(true);
        const sub = await currentSubscription().catch(() => null);
        const ep = sub?.endpoint ?? endpoint;
        await sub?.unsubscribe().catch(() => { });
        if (ep) { const r = await API.push.unsubscribe({ endpoint: ep }); if (r.success) setDevices(r.data.devices); }
        setEndpoint(null);
        setBusy(false);
    };

    const prefs = { alerts: me?.alerts ?? true, alarms: me?.alarms ?? true, cameraIds: me?.cameraIds ?? null };
    const others = devices.filter(d => !d.current);
    return (
        <Card title="Avisos neste aparelho">
            {!support.ok ? <Notice kind="warn">{PUSH_WHY[support.why]}</Notice> : (
                <div className="flex flex-col gap-3">
                    <p className="text-ink-muted">Recebe aviso de movimento e o ALARME (nos horários programados de cada câmera) mesmo com o app fechado. O que avisa em cada câmera é configurado pelo administrador.</p>
                    {me ? (
                        <>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="chip bg-ok-soft text-ok"><MdNotificationsActive /> Recebendo neste aparelho</span>
                                <button className="btn btn-ghost btn-xs" disabled={busy} onClick={() => void disable()}><MdNotificationsOff /> Parar</button>
                            </div>
                            <div className="grid gap-x-4 sm:grid-cols-2">
                                <Checkbox checked={prefs.alerts} onChange={v => void save({ ...prefs, alerts: v })} label="Avisos de movimento" hint="Pessoa, veículo... conforme cada câmera" />
                                <Checkbox checked={prefs.alarms} onChange={v => void save({ ...prefs, alarms: v })} label="Alarme" hint="Fica na tela até você tocar; vibra forte (Android); com o app aberto, toca a sirene" />
                            </div>
                            {cams.length > 1 && (
                                <div>
                                    <Checkbox checked={prefs.cameraIds === null} onChange={v => void save({ ...prefs, cameraIds: v ? null : cams.map(c => c.id) })} label="Todas as câmeras" />
                                    {prefs.cameraIds !== null && (
                                        <div className="mt-1 flex flex-wrap gap-1.5 pl-6">
                                            {cams.map(c => {
                                                const sel = prefs.cameraIds!.includes(c.id);
                                                return <button key={c.id} type="button" aria-pressed={sel} className={`btn btn-xs ${sel ? 'btn-primary' : ''}`}
                                                    onClick={() => void save({ ...prefs, cameraIds: sel ? prefs.cameraIds!.filter(x => x !== c.id) : [...prefs.cameraIds!, c.id] })}>{c.name}</button>;
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}
                            <div className="flex flex-wrap gap-2">
                                <button className="btn" onClick={() => void API.push.test(endpoint, 'alert')}>Testar aviso</button>
                                <button className="btn" onClick={() => void API.push.test(endpoint, 'alarm')}>Testar alarme</button>
                            </div>
                        </>
                    ) : (
                        <div><button className="btn btn-primary" disabled={busy || !publicKey} onClick={() => void save({ alerts: true, alarms: true, cameraIds: null })}><MdNotificationsActive /> Ativar avisos neste aparelho</button></div>
                    )}
                    {others.length > 0 && (
                        <div>
                            <div className="mb-1 text-[13px] text-ink-muted">Outros aparelhos recebendo:</div>
                            <ul className="divide-y divide-line">
                                {others.map(d => (
                                    <li key={d.id} className="flex items-center justify-between gap-2 py-1.5">
                                        <span className="truncate">{d.deviceName} <span className="text-[12px] text-ink-faint">· desde {timeAgo(d.createdAt)}</span></span>
                                        <button className="btn btn-ghost btn-xs" onClick={async () => { const r = await API.push.unsubscribe({ id: d.id }); if (r.success) setDevices(r.data.devices); }}>Parar</button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            )}
        </Card>
    );
}
