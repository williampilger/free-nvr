'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Kit de componentes básicos (layout com navegação, formulário, modal) - base: webcast
 *
 * ⚠️ Cores SOMENTE via tokens do tema (globals.css). Reutilize estes componentes nas telas.
 * Navegação: barra no topo no computador; abas fixas embaixo no celular (alcance do polegar).
 * 2026.12.21 - Assinatura (DevCredit) em todas as telas: estava escondida no ao vivo (tela inicial) e no celular.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { MdClose, MdEvent, MdLogout, MdPerson, MdSettings, MdVideoLibrary, MdVideocam, MdVisibility, MdVisibilityOff } from 'react-icons/md';
import type { CameraStatusInfo } from '@nvr/shared';
import { withBase } from '@/lib/basePath';
import { useAccount, useGuard, useIsAdmin } from './Account';
import DevCredit from './DevCredit';
import ExportsTray from './ExportsTray';

// ─── Layout ─────────────────────────────────────────────────────────────────

/** Marca do app (nome configurável) */
export function Brand({ className = '' }: { className?: string }) {
    const { state } = useAccount();
    return (
        <Link href="/" className={`inline-flex min-w-0 items-center gap-2 font-bold tracking-tight text-ink ${className}`}>
            <img src={withBase('/icon.svg')} alt="" width={26} height={26} className="shrink-0 rounded-md" />
            <span className="truncate text-[17px]">{state?.systemName ?? 'Free NVR'}</span>
        </Link>
    );
}

const NAV = [
    { href: '/', label: 'Ao vivo', icon: MdVideocam, match: (p: string) => p === '/' || p.startsWith('/camera') },
    { href: '/gravacoes', label: 'Gravações', icon: MdVideoLibrary, match: (p: string) => p.startsWith('/gravacoes') },
    { href: '/eventos', label: 'Eventos', icon: MdEvent, match: (p: string) => p.startsWith('/eventos') },
];

function navItems(admin: boolean) {
    return [...NAV, admin
        ? { href: '/config', label: 'Configurar', icon: MdSettings, match: (p: string) => p.startsWith('/config') }
        : { href: '/conta', label: 'Conta', icon: MdPerson, match: (p: string) => p.startsWith('/conta') }];
}

export function AppHeader() {
    const { state, logout } = useAccount();
    const admin = useIsAdmin();
    const path = usePathname();
    const session = state?.session;
    return (
        <header className="pt-safe sticky top-0 z-20 border-b border-line bg-app/95 backdrop-blur">
            <div className="mx-auto flex h-header max-w-7xl items-center justify-between gap-3 px-4">
                <Brand />
                <nav className="hidden items-center gap-1 md:flex">
                    {navItems(admin).map(n => (
                        <Link key={n.href} href={n.href} className={`btn btn-ghost btn-xs ${n.match(path) ? 'bg-surface-selected text-ink' : 'text-ink-muted'}`}>
                            <n.icon className="text-lg" /> {n.label}
                        </Link>
                    ))}
                </nav>
                {session && (
                    <div className="flex items-center gap-1">
                        <Link href="/conta" className="btn btn-ghost btn-xs" title={session.user.login}><MdPerson className="text-lg" /> <span className="hidden max-w-[9rem] truncate sm:inline">{session.user.name}</span></Link>
                        <button className="btn btn-ghost btn-xs hidden md:inline-flex" title="Sair" onClick={() => void logout()}><MdLogout className="text-lg" /></button>
                    </div>
                )}
            </div>
        </header>
    );
}

/** Abas do celular */
export function TabBar() {
    const admin = useIsAdmin();
    const path = usePathname();
    return (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-app/95 backdrop-blur md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
            <div className="flex h-tabbar items-stretch">
                {navItems(admin).map(n => {
                    const on = n.match(path);
                    return (
                        <Link key={n.href} href={n.href} className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${on ? 'text-accent' : 'text-ink-muted'}`}>
                            <n.icon className="text-[22px]" />
                            {n.label}
                        </Link>
                    );
                })}
            </div>
        </nav>
    );
}

/**
 * Tela comum: guarda (login/admin) + cabeçalho + conteúdo + abas do celular.
 * `full`: sem largura máxima nem margens (grade ao vivo).
 */
export function Page({ children, wide, full, admin }: { children: ReactNode, wide?: boolean, full?: boolean, admin?: boolean }) {
    const ok = useGuard(admin ? 'admin' : 'user');
    return (
        <div className="pb-tabbar flex min-h-full flex-col">
            <AppHeader />
            <main className={full ? 'w-full flex-1' : `mx-auto w-full flex-1 px-4 py-5 ${wide ? 'max-w-7xl' : 'max-w-3xl'}`}>
                {ok ? children : <Spinner />}
            </main>
            {/* assinatura em todas as telas, também no ao vivo e no celular (acima das abas) */}
            <footer className="flex justify-center py-4"><DevCredit /></footer>
            {ok && <ExportsTray />}
            <TabBar />
        </div>
    );
}

/** Tela sem navegação (login, primeiro acesso) */
export function BarePage({ children, guard }: { children: ReactNode, guard: 'public' | 'setup' }) {
    const ok = useGuard(guard);
    return (
        <div className="flex min-h-full flex-col items-center justify-center px-4 py-8">
            <div className="w-full max-w-md">{ok ? children : <Spinner />}</div>
            <footer className="pb-safe mt-8 flex justify-center"><DevCredit /></footer>
        </div>
    );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode, subtitle?: ReactNode, actions?: ReactNode }) {
    return (
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
                <h1 className="text-2xl font-bold text-ink">{title}</h1>
                {subtitle && <p className="mt-0.5 text-ink-muted">{subtitle}</p>}
            </div>
            {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
    );
}

export function Card({ title, actions, children, className = '' }: { title?: ReactNode, actions?: ReactNode, children: ReactNode, className?: string }) {
    return (
        <section className={`panel p-4 ${className}`}>
            {(title || actions) && (
                <div className="mb-3 flex items-center justify-between gap-2">
                    {title && <h2 className="text-base font-semibold text-ink">{title}</h2>}
                    {actions && <div className="flex gap-2">{actions}</div>}
                </div>
            )}
            {children}
        </section>
    );
}

export function Empty({ children }: { children: ReactNode }) {
    return <div className="rounded-xl border border-dashed border-line p-6 text-center text-ink-muted">{children}</div>;
}

export function Spinner({ label = 'Carregando...' }: { label?: string }) {
    return <div className="p-8 text-center text-ink-muted">{label}</div>;
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'danger' | 'ok', children: ReactNode }) {
    const cls = { info: 'bg-info-soft text-info', warn: 'bg-warn-soft text-warn', danger: 'bg-danger-soft text-danger', ok: 'bg-ok-soft text-ok' }[kind];
    return <div className={`rounded-lg px-3 py-2 text-[13px] ${cls}`}>{children}</div>;
}

// ─── Situação da câmera ─────────────────────────────────────────────────────

export const STATE_LABEL: Record<CameraStatusInfo['state'], string> = {
    online: 'Funcionando', degraded: 'Usando a imagem de reserva', connecting: 'Conectando...', error: 'Com problema', idle: 'Só ao vivo', disabled: 'Desligada',
};

export function StatusBadge({ status, compact }: { status: CameraStatusInfo, compact?: boolean }) {
    const color = { online: 'bg-ok', degraded: 'bg-warn', connecting: 'bg-warn', error: 'bg-danger', idle: 'bg-info', disabled: 'bg-ink-faint' }[status.state];
    return (
        <span className="chip" title={status.error ?? STATE_LABEL[status.state]}>
            <span className={`size-2 rounded-full ${color}`} />
            {!compact && STATE_LABEL[status.state]}
            {status.recording && <><span className="live-dot" /> {!compact && 'REC'}</>}
            {status.motion && <span className="text-warn">● {!compact && 'movimento'}</span>}
        </span>
    );
}

// ─── Formulário ─────────────────────────────────────────────────────────────

export function Field({ label, children, hint, className = '' }: { label: ReactNode, children: ReactNode, hint?: ReactNode, className?: string }) {
    return (
        <label className={`block [&_.inp]:w-full ${className}`}>
            <span className="lbl mb-1 block">{label}</span>
            {children}
            {hint && <span className="mt-1 block text-xs text-ink-faint">{hint}</span>}
        </label>
    );
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: string | number | null | undefined, onChange: (v: string) => void };
export function Input({ value, onChange, className = '', type, ...rest }: InputProps) {
    const [reveal, setReveal] = useState(false);
    if (type !== 'password') return <input type={type} className={`inp ${className}`} value={value ?? ''} onChange={e => onChange(e.target.value)} {...rest} />;
    // senha: botão de olho para conferir o que foi digitado (some com a troca de tela; o navegador não guarda)
    return (
        <div className="relative w-full">
            <input type={reveal ? 'text' : 'password'} className={`inp w-full pr-10 ${className}`} value={value ?? ''} onChange={e => onChange(e.target.value)}
                autoCapitalize="none" spellCheck={false} {...rest} />
            <button type="button" className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-lg text-ink-faint hover:text-ink disabled:opacity-50"
                onClick={() => setReveal(v => !v)} disabled={rest.disabled}
                aria-label={reveal ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={reveal} title={reveal ? 'Ocultar senha' : 'Mostrar senha'}>
                {reveal ? <MdVisibilityOff /> : <MdVisibility />}
            </button>
        </div>
    );
}

/** número (vazio = null) */
export function NumberInput({ value, onChange, className = '', ...rest }: Omit<InputProps, 'value' | 'onChange' | 'type'> & { value: number | null | undefined, onChange: (v: number | null) => void }) {
    return <input type="number" inputMode="numeric" className={`inp ${className}`} value={value ?? ''} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))} {...rest} />;
}

export function Select<V extends string | number>({ value, onChange, options, placeholder, className = '', disabled }: { value: V | null | undefined, onChange: (v: V) => void, options: { value: V, label: string, group?: string }[], placeholder?: string, className?: string, disabled?: boolean }) {
    const groups = [...new Set(options.map(o => o.group ?? ''))];
    const opt = (o: { value: V, label: string }) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>;
    return (
        <select className={`inp ${className}`} disabled={disabled} value={value ?? ''} onChange={e => {
            const o = options.find(x => String(x.value) === e.target.value);
            if (o) onChange(o.value);
        }}>
            {placeholder !== undefined && <option value="">{placeholder}</option>}
            {groups.length > 1
                ? groups.map(g => <optgroup key={g} label={g}>{options.filter(o => (o.group ?? '') === g).map(opt)}</optgroup>)
                : options.map(opt)}
        </select>
    );
}

export function Checkbox({ checked, onChange, label, disabled, hint }: { checked: boolean, onChange: (v: boolean) => void, label: ReactNode, disabled?: boolean, hint?: ReactNode }) {
    return (
        <label className={`flex min-h-9 cursor-pointer items-start gap-2 py-1 ${disabled ? 'opacity-60' : ''}`}>
            <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-accent" />
            <span>{label}{hint && <span className="block text-xs text-ink-faint">{hint}</span>}</span>
        </label>
    );
}

/** Grupo de botões (escolha única) */
export function Segmented<V extends string | number>({ value, onChange, options, className = '' }: { value: V, onChange: (v: V) => void, options: { value: V, label: ReactNode, title?: string }[], className?: string }) {
    return (
        <div className={`inline-flex flex-wrap gap-1 rounded-xl border border-line bg-surface-alt p-1 ${className}`}>
            {options.map(o => (
                <button key={String(o.value)} type="button" title={o.title} onClick={() => onChange(o.value)}
                    className={`btn btn-xs border-transparent ${o.value === value ? 'bg-accent text-ink-inverse hover:bg-accent-strong' : 'bg-transparent'}`}>
                    {o.label}
                </button>
            ))}
        </div>
    );
}

/** Abas (links) de uma área, ex.: Configurar */
export function Tabs({ items }: { items: { href: string, label: string }[] }) {
    const path = usePathname();
    return (
        <div className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
            {items.map(t => {
                const on = t.href === path || (t.href !== '/config' && path.startsWith(t.href));
                return <Link key={t.href} href={t.href} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[14px] font-medium ${on ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}>{t.label}</Link>;
            })}
        </div>
    );
}

// ─── Modal ──────────────────────────────────────────────────────────────────

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean, onClose: () => void, title: ReactNode, children: ReactNode, footer?: ReactNode, wide?: boolean }) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);
    if (!open) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 sm:items-center sm:p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
            <div role="dialog" aria-modal className={`panel pb-safe flex max-h-[92vh] w-full flex-col rounded-b-none sm:rounded-b-[14px] ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
                <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                    <h2 className="text-base font-semibold">{title}</h2>
                    <button type="button" className="btn btn-ghost btn-xs" onClick={onClose} aria-label="Fechar"><MdClose className="text-lg" /></button>
                </div>
                <div className="overflow-y-auto p-4">{children}</div>
                {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
            </div>
        </div>
    );
}

/** Confirmação simples. Retorna o componente e a função que pergunta (Promise<boolean>). */
export function useConfirm() {
    const [ask, setAsk] = useState<{ title: string, body: ReactNode, danger?: boolean, ok: string, resolve: (v: boolean) => void } | null>(null);
    const confirm = (title: string, body: ReactNode, opts: { danger?: boolean, ok?: string } = {}) => new Promise<boolean>(resolve => setAsk({ title, body, danger: opts.danger, ok: opts.ok ?? 'Confirmar', resolve }));
    const close = (v: boolean) => { ask?.resolve(v); setAsk(null); };
    const node = (
        <Modal open={!!ask} onClose={() => close(false)} title={ask?.title}
            footer={<><button className="btn" onClick={() => close(false)}>Cancelar</button><button className={`btn ${ask?.danger ? 'btn-live' : 'btn-primary'}`} onClick={() => close(true)}>{ask?.ok}</button></>}>
            {ask?.body}
        </Modal>
    );
    return { confirm, node };
}

/** Nome deste aparelho para a lista de sessões ("Chrome no Android") */
export function guessDeviceName(): string {
    if (typeof navigator === 'undefined') return 'Navegador';
    const ua = navigator.userAgent;
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iPhone' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'aparelho';
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
    return `${br} no ${os}`;
}
