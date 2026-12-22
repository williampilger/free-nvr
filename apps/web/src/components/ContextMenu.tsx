'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Menu de opções: botão direito no computador, toque longo no celular.
 *  - `useContextMenu()`: abre o menu num ponto da tela (no celular, como folha embaixo, fácil de tocar);
 *  - `useLongPress(cb)`: toque longo (0,5 s parado) em quem não tem botão direito. O Android já manda "contextmenu" no
 *    toque longo; o iPhone não manda, por isso o cronômetro. O clique que vem depois do toque longo é cancelado (não
 *    abre o link que estava embaixo do dedo).
 *  - o menu só aceita toque que COMEÇOU nele: ao soltar o dedo do toque longo, o "clique" cai no que apareceu embaixo
 *    (a folha de opções no celular) e escolhia "Assistir" sozinho. Teclado (Enter) vale sempre.
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type MenuItem = { label: ReactNode, icon?: ReactNode, onClick: () => void, danger?: boolean, disabled?: boolean, hint?: ReactNode } | 'sep';
export type MenuSpec = { x: number, y: number, title?: ReactNode, subtitle?: ReactNode, items: MenuItem[] };

export const LONG_PRESS_MS = 500;

export function useContextMenu() {
    const [menu, setMenu] = useState<MenuSpec | null>(null);
    const close = useCallback(() => setMenu(null), []);
    const open = useCallback((m: MenuSpec) => setMenu(m), []);
    const node = menu ? <ContextMenu spec={menu} onClose={close} /> : null;
    return { open, close, node };
}

function ContextMenu({ spec, onClose }: { spec: MenuSpec, onClose: () => void }) {
    const box = useRef<HTMLDivElement>(null);
    /** houve um toque/clique que começou no menu (o dedo do toque longo levantando não conta) */
    const armed = useRef(false);
    const [pos, setPos] = useState<{ left: number, top: number } | null>(null);
    const sheet = typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        const onScroll = () => onClose();
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', onScroll);
        if (!sheet) window.addEventListener('scroll', onScroll, true);
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onScroll); window.removeEventListener('scroll', onScroll, true); };
    }, [onClose, sheet]);
    // dentro da tela
    useEffect(() => {
        if (sheet || !box.current) return;
        const r = box.current.getBoundingClientRect();
        setPos({ left: Math.max(8, Math.min(spec.x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(spec.y, window.innerHeight - r.height - 8)) });
        box.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    }, [spec, sheet]);

    const run = (it: Exclude<MenuItem, 'sep'>, e: { detail: number }) => {
        if (!armed.current && e.detail !== 0) return;
        onClose();
        it.onClick();
    };
    const list = (
        <div ref={box} role="menu" onContextMenu={e => e.preventDefault()} onPointerDown={() => { armed.current = true; }}
            className={sheet
                ? 'fixed inset-x-0 bottom-0 z-[60] max-h-[80vh] overflow-y-auto rounded-t-2xl border border-line bg-surface p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-2xl'
                : 'fixed z-[60] min-w-[240px] max-w-[340px] rounded-lg border border-line bg-surface p-1 shadow-2xl'}
            style={sheet ? undefined : { left: pos?.left ?? spec.x, top: pos?.top ?? spec.y, visibility: pos ? 'visible' : 'hidden' }}>
            {(spec.title || spec.subtitle) && (
                <div className="border-b border-line px-3 pb-2 pt-1.5">
                    {spec.title && <div className="truncate text-[13px] font-semibold text-ink">{spec.title}</div>}
                    {spec.subtitle && <div className="text-[12px] tabular-nums text-ink-muted">{spec.subtitle}</div>}
                </div>
            )}
            <div className="flex flex-col py-1">
                {spec.items.map((it, i) => it === 'sep'
                    ? <div key={i} className="my-1 border-t border-line" />
                    : (
                        <button key={i} type="button" role="menuitem" disabled={it.disabled} onClick={e => run(it, e)}
                            className={`flex items-start gap-2.5 rounded-md px-3 text-left disabled:opacity-40 ${sheet ? 'py-3 text-[15px]' : 'py-2 text-[13px]'} ${it.danger ? 'text-danger hover:bg-danger-soft' : 'text-ink hover:bg-surface-hover'} focus:outline-none focus-visible:bg-surface-hover`}>
                            {it.icon && <span className="mt-0.5 shrink-0 text-[1.15em]">{it.icon}</span>}
                            <span className="min-w-0">
                                <span className="block">{it.label}</span>
                                {it.hint && <span className="block text-[11px] text-ink-faint">{it.hint}</span>}
                            </span>
                        </button>
                    ))}
            </div>
            {sheet && <button type="button" className="btn btn-ghost mt-1 w-full" onClick={onClose}>Cancelar</button>}
        </div>
    );
    return createPortal(
        <>
            <div className={`fixed inset-0 z-[59] ${sheet ? 'bg-overlay' : ''}`} onPointerDown={onClose} onContextMenu={e => { e.preventDefault(); onClose(); }} />
            {list}
        </>,
        document.body,
    );
}

/**
 * Toque longo (e botão direito) num elemento. `cb` recebe o ponto da tela.
 * Espalhe o retorno no elemento: {...longPress}.
 */
export function useLongPress(cb: (x: number, y: number) => void) {
    const t = useRef<{ timer: ReturnType<typeof setTimeout>, x: number, y: number } | null>(null);
    /** o toque longo abriu o menu: o clique e o "contextmenu" do Android que vêm depois são ignorados */
    const firedAt = useRef(0);
    const clear = () => { if (t.current) { clearTimeout(t.current.timer); t.current = null; } };
    return {
        onPointerDown: (e: RPointerEvent) => {
            if (e.pointerType === 'mouse') return;
            clear();
            const { clientX: x, clientY: y } = e;
            t.current = { x, y, timer: setTimeout(() => { t.current = null; firedAt.current = Date.now(); navigator.vibrate?.(15); cb(x, y); }, LONG_PRESS_MS) };
        },
        onPointerMove: (e: RPointerEvent) => {
            if (t.current && Math.hypot(e.clientX - t.current.x, e.clientY - t.current.y) > 10) clear();
        },
        onPointerUp: clear,
        onPointerCancel: clear,
        onContextMenu: (e: RMouseEvent) => {
            e.preventDefault();
            // Android: o toque longo dele pode chegar antes ou depois do nosso cronômetro; abre uma vez só
            if (Date.now() - firedAt.current < 1500) return;
            const touch = !!t.current;
            clear();
            if (touch) firedAt.current = Date.now();
            cb(e.clientX, e.clientY);
        },
        onClickCapture: (e: RMouseEvent) => {
            if (Date.now() - firedAt.current < 1500) { e.preventDefault(); e.stopPropagation(); }
        },
        style: { WebkitTouchCallout: 'none' } as const,
    };
}
