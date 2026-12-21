'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Minha conta: nome, senha, aparelhos conectados, instalar o app, sair
 * 2026.12.21 - Avisos neste aparelho (push)
 */
import { useEffect, useState } from 'react';
import { MdLogout } from 'react-icons/md';
import { toast } from 'react-toastify';
import { ROLE_LABEL, timeAgo, type DeviceSessionInfo } from '@nvr/shared';
import API from '@/api';
import { useAccount } from '@/components/Account';
import PushSettings from '@/components/PushSettings';
import { InstallButton } from '@/components/pwa/InstallPwaCard';
import { Card, Field, Input, PageHeader } from '@/components/ui';

export default function AccountView() {
    const { state, refresh, logout } = useAccount();
    const user = state?.session?.user;
    const [name, setName] = useState(user?.name ?? '');
    const [pwd, setPwd] = useState({ cur: '', nw: '', confirm: '' });
    const [devices, setDevices] = useState<DeviceSessionInfo[]>([]);

    const loadDevices = async () => { const r = await API.me.sessions(); if (r.success) setDevices(r.data.aparelhos); };
    useEffect(() => { void loadDevices(); }, []);

    const saveName = async () => { if ((await API.me.update({ name })).success) await refresh(); };
    const changePwd = async (e: React.FormEvent) => {
        e.preventDefault();
        if (pwd.nw !== pwd.confirm) { toast.error('As senhas novas não conferem'); return; }
        const r = await API.me.password(pwd.cur, pwd.nw);
        if (!r.success) return;
        toast.success(`Senha alterada${r.data.outrosAparelhos ? `. ${r.data.outrosAparelhos} outro(s) aparelho(s) foram desconectados` : ''}`);
        setPwd({ cur: '', nw: '', confirm: '' });
        void loadDevices();
    };

    return (
        <>
            <PageHeader title="Minha conta" subtitle={user ? `${user.login} · ${ROLE_LABEL[user.role]}` : undefined}
                actions={<button className="btn" onClick={() => void logout()}><MdLogout /> Sair</button>} />
            <div className="flex flex-col gap-4">
                <Card title="Aplicativo">
                    <p className="mb-3 text-ink-muted">Instale para abrir direto da tela inicial, em tela cheia, no celular ou no computador.</p>
                    <InstallButton className="btn btn-primary" />
                </Card>
                <PushSettings />
                <Card title="Nome">
                    <div className="flex gap-2"><Input value={name} onChange={setName} className="flex-1" maxLength={60} /><button className="btn" onClick={() => void saveName()}>Salvar</button></div>
                </Card>
                <Card title="Trocar a senha">
                    <form onSubmit={changePwd} className="grid gap-3 sm:grid-cols-3">
                        <Field label="Senha atual"><Input type="password" value={pwd.cur} onChange={v => setPwd(p => ({ ...p, cur: v }))} required autoComplete="current-password" /></Field>
                        <Field label="Nova senha"><Input type="password" value={pwd.nw} onChange={v => setPwd(p => ({ ...p, nw: v }))} required minLength={8} autoComplete="new-password" /></Field>
                        <Field label="Repita a nova"><Input type="password" value={pwd.confirm} onChange={v => setPwd(p => ({ ...p, confirm: v }))} required minLength={8} autoComplete="new-password" /></Field>
                        <div className="sm:col-span-3"><button className="btn btn-primary">Trocar a senha</button></div>
                    </form>
                </Card>
                <Card title="Aparelhos conectados">
                    <ul className="divide-y divide-line">
                        {devices.map(d => (
                            <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                                <div className="min-w-0">
                                    <div className="truncate font-medium">{d.deviceName} {d.current && <span className="chip ml-1 bg-accent-soft text-accent">este</span>}</div>
                                    <div className="text-[12px] text-ink-faint">usado {timeAgo(d.lastSeenAt)}</div>
                                </div>
                                {!d.current && <button className="btn btn-ghost btn-xs" onClick={async () => { if ((await API.me.revokeSession(d.id)).success) void loadDevices(); }}>Desconectar</button>}
                            </li>
                        ))}
                    </ul>
                </Card>
            </div>
        </>
    );
}
