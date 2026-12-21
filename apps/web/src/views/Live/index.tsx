'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Início: todas as câmeras ao vivo numa grade
 * 2026.12.21 - Modo do alarme (armado/desarmado) no topo, quando alguma câmera tem alarme; selo de alarme armado
 *  - usa a imagem secundária (leve) de cada câmera; tocar abre a câmera (imagem principal, som, gravações)
 *  - colunas automáticas pela quantidade de câmeras e tamanho da tela, ou escolhidas (fica salvo no aparelho)
 *  - tela cheia da grade inteira (monitor na parede / TV)
 */
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { MdAdd, MdFullscreen, MdGridView } from 'react-icons/md';
import { streamName, type CameraInfo } from '@nvr/shared';
import API, { urls } from '@/api';
import { useIsAdmin } from '@/components/Account';
import AlarmMode from '@/components/AlarmMode';
import LivePlayer, { toggleFullscreen } from '@/components/LivePlayer';
import { InstallPwaCard } from '@/components/pwa/InstallPwaCard';
import { Empty, Segmented, Spinner, StatusBadge } from '@/components/ui';

type Cols = 0 | 1 | 2 | 3 | 4;
const COLS_KEY = 'nvr:grid-cols';

const autoCols = (n: number, wide: boolean) => (n <= 1 ? 1 : !wide ? (n <= 2 ? 1 : 2) : n <= 4 ? 2 : n <= 9 ? 3 : 4);
const GRID: Record<number, string> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' };

export default function LiveView() {
    const admin = useIsAdmin();
    const [cams, setCams] = useState<CameraInfo[] | null>(null);
    const [cols, setCols] = useState<Cols>(0);
    const [wide, setWide] = useState(true);
    const grid = useRef<HTMLDivElement>(null);

    useEffect(() => {
        try { setCols(Number(localStorage.getItem(COLS_KEY) ?? 0) as Cols); } catch { /* privado */ }
        const mq = window.matchMedia('(min-width: 768px)');
        const on = () => setWide(mq.matches);
        on();
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);

    const [reload, setReload] = useState(0);
    useEffect(() => {
        let alive = true;
        const load = async () => {
            const r = await API.cameras.list({ alertError: false });
            if (alive && r.success) setCams(r.data.cameras);
        };
        void load();
        const iv = setInterval(() => void load(), 10_000);
        return () => { alive = false; clearInterval(iv); };
    }, [reload]);

    const pick = (c: Cols) => {
        setCols(c);
        try { localStorage.setItem(COLS_KEY, String(c)); } catch { /* privado */ }
    };

    if (!cams) return <Spinner />;
    const visible = cams.filter(c => c.enabled);
    const n = cols || autoCols(visible.length, wide);

    return (
        <div className="flex flex-col gap-3 p-2 md:p-4">
            <InstallPwaCard />
            {visible.length === 0
                ? (
                    <div className="mx-auto w-full max-w-xl py-10">
                        <Empty>
                            {cams.length ? 'Todas as câmeras estão desligadas.' : 'Nenhuma câmera ainda.'}
                            {admin
                                ? <div className="mt-3"><Link href="/config/cameras/nova" className="btn btn-primary"><MdAdd /> Adicionar câmera</Link></div>
                                : <div className="mt-1 text-[13px]">Peça para o administrador liberar as câmeras para você.</div>}
                        </Empty>
                    </div>
                )
                : (
                    <>
                        <div className="flex flex-wrap items-center gap-2 px-1">
                            <Segmented className="shrink-0 flex-nowrap" value={cols} onChange={pick} options={[
                                { value: 0 as Cols, label: <MdGridView />, title: 'Automático' },
                                { value: 1 as Cols, label: '1' }, { value: 2 as Cols, label: '2' }, { value: 3 as Cols, label: '3' }, { value: 4 as Cols, label: '4' },
                            ]} />
                            <div className="ml-auto" />
                            <button className="btn btn-ghost btn-xs shrink-0 sm:order-last" onClick={() => toggleFullscreen(grid.current)} title="Tela cheia"><MdFullscreen className="text-lg" /> <span className="hidden sm:inline">Tela cheia</span></button>
                            {/* no celular vai para uma linha própria, embaixo (não espreme os botões de colunas) */}
                            <AlarmMode className="w-full justify-between sm:w-auto sm:justify-start" admin={admin} armedCount={visible.filter(c => c.alarmArmed).length} onChange={() => setReload(x => x + 1)} />
                        </div>
                        <div ref={grid} className={`grid gap-1 bg-app md:gap-2 ${GRID[n]}`}>
                            {visible.map(c => (
                                <Link key={c.id} href={`/camera/${c.id}`} className="group relative block aspect-video overflow-hidden rounded-lg bg-stage">
                                    <LivePlayer stream={streamName(c.id, true)} poster={urls.snapshot(c.id, true)} cover className="h-full w-full" />
                                    <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-1 bg-gradient-to-b from-overlay-strong to-transparent px-2 py-1.5">
                                        <span className="truncate text-[13px] font-semibold text-ink">{c.name}</span>
                                        <StatusBadge status={c.status} compact />
                                    </div>
                                </Link>
                            ))}
                        </div>
                    </>
                )}
        </div>
    );
}
