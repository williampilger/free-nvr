'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Entrar
 */
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import API from '@/api';
import { useAccount } from '@/components/Account';
import { Brand, Field, Input, guessDeviceName } from '@/components/ui';

export default function LoginView() {
    const { refresh } = useAccount();
    const router = useRouter();
    const next = useSearchParams().get('next');
    const [login, setLogin] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        const r = await API.auth.login({ login, password, deviceName: guessDeviceName() });
        setBusy(false);
        if (!r.success) return;
        await refresh();
        router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
    };

    return (
        <form onSubmit={submit} className="panel flex flex-col gap-4 p-5">
            <Brand className="self-center" />
            <Field label="Usuário"><Input value={login} onChange={setLogin} autoComplete="username" autoCapitalize="none" autoFocus required /></Field>
            <Field label="Senha"><Input type="password" value={password} onChange={setPassword} autoComplete="current-password" required /></Field>
            <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Entrando...' : 'Entrar'}</button>
            <p className="text-center text-[12px] text-ink-faint">Esqueceu a senha? O administrador troca em Configurar › Usuários (ou pelo servidor: veja o README).</p>
        </form>
    );
}
