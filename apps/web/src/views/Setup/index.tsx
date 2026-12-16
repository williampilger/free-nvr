'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Primeiro acesso: cria o administrador (ou restaura um backup) e já leva para adicionar a 1ª câmera
 */
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MdRestore, MdRocketLaunch } from 'react-icons/md';
import { toast } from 'react-toastify';
import API from '@/api';
import { useAccount } from '@/components/Account';
import { Field, Input, Notice, guessDeviceName } from '@/components/ui';
import { withBase } from '@/lib/basePath';

export default function SetupView() {
    const { refresh } = useAccount();
    const router = useRouter();
    const [mode, setMode] = useState<'choose' | 'new' | 'restore'>('choose');
    const [f, setF] = useState({ systemName: 'Câmeras de casa', name: '', login: 'admin', password: '', confirm: '' });
    const [busy, setBusy] = useState(false);
    const set = (k: keyof typeof f) => (v: string) => setF(p => ({ ...p, [k]: v }));

    const create = async (e: React.FormEvent) => {
        e.preventDefault();
        if (f.password !== f.confirm) { toast.error('As senhas não conferem'); return; }
        setBusy(true);
        const r = await API.setup.create({ name: f.name, login: f.login, password: f.password, systemName: f.systemName, deviceName: guessDeviceName() });
        setBusy(false);
        if (!r.success) return;
        await refresh();
        router.replace('/config/cameras/nova?primeira=1');
    };

    const restore = async (file: File | undefined) => {
        if (!file) return;
        let json: unknown;
        try { json = JSON.parse(await file.text()); } catch { toast.error('Arquivo inválido (não é JSON)'); return; }
        setBusy(true);
        const r = await API.setup.restore(json);
        setBusy(false);
        if (!r.success) return;
        toast.success(`Restaurado: ${r.data.cameras} câmera(s) e ${r.data.users} usuário(s). Entre com um usuário do backup.`);
        await refresh();
        router.replace('/entrar');
    };

    return (
        <div className="panel flex flex-col gap-4 p-5">
            <div className="flex items-center gap-3">
                <img src={withBase('/icon.svg')} alt="" width={40} height={40} className="rounded-lg" />
                <div>
                    <h1 className="text-xl font-bold">Bem-vindo ao Free NVR</h1>
                    <p className="text-ink-muted">Primeiro acesso: vamos configurar o sistema.</p>
                </div>
            </div>
            {mode === 'choose' && (
                <div className="flex flex-col gap-2">
                    <button className="btn btn-primary btn-lg justify-start" onClick={() => setMode('new')}><MdRocketLaunch /> Começar do zero</button>
                    <button className="btn btn-lg justify-start" onClick={() => setMode('restore')}><MdRestore /> Restaurar um backup</button>
                    <p className="text-[12px] text-ink-faint">Backup = arquivo <code>nvr-config-....json</code> baixado de outro Free NVR (câmeras, usuários e ajustes).</p>
                </div>
            )}
            {mode === 'new' && (
                <form onSubmit={create} className="flex flex-col gap-3">
                    <Field label="Nome do sistema" hint="Aparece no topo e no ícone do app instalado"><Input value={f.systemName} onChange={set('systemName')} required maxLength={60} /></Field>
                    <Field label="Seu nome"><Input value={f.name} onChange={set('name')} required autoFocus maxLength={60} /></Field>
                    <Field label="Usuário (para entrar)"><Input value={f.login} onChange={set('login')} required autoCapitalize="none" autoComplete="username" /></Field>
                    <Field label="Senha" hint="Mínimo de 8 caracteres"><Input type="password" value={f.password} onChange={set('password')} required minLength={8} autoComplete="new-password" /></Field>
                    <Field label="Repita a senha"><Input type="password" value={f.confirm} onChange={set('confirm')} required minLength={8} autoComplete="new-password" /></Field>
                    <Notice>Este usuário será o <b>administrador</b>. Depois você cria usuários só para assistir (família, vizinhos...).</Notice>
                    <div className="flex gap-2">
                        <button type="button" className="btn" onClick={() => setMode('choose')}>Voltar</button>
                        <button className="btn btn-primary flex-1" disabled={busy}>{busy ? 'Criando...' : 'Criar e continuar'}</button>
                    </div>
                </form>
            )}
            {mode === 'restore' && (
                <div className="flex flex-col gap-3">
                    <Notice kind="warn">As gravações não fazem parte do backup: só câmeras, usuários e ajustes.</Notice>
                    <input type="file" accept="application/json,.json" className="inp pt-1.5" disabled={busy} onChange={e => void restore(e.target.files?.[0])} />
                    <button type="button" className="btn" onClick={() => setMode('choose')}>Voltar</button>
                </div>
            )}
        </div>
    );
}
