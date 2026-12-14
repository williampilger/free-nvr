'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Câmeras: lista com a situação, ordem na grade, adicionar
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MdAdd, MdArrowDownward, MdArrowUpward, MdEdit } from 'react-icons/md';
import { RECORD_MODE_LABEL, timeAgo, type CameraInfo } from '@nvr/shared';
import API, { urls } from '@/api';
import { Card, Empty, PageHeader, Spinner, StatusBadge } from '@/components/ui';
import { ConfigTabs } from './shared';

export default function CamerasView() {
    const [cams, setCams] = useState<CameraInfo[] | null>(null);
    const load = async () => { const r = await API.cameras.list({ alertError: false }); if (r.success) setCams(r.data.cameras); };
    useEffect(() => { void load(); const iv = setInterval(() => void load(), 5000); return () => clearInterval(iv); }, []);

    const move = async (i: number, d: -1 | 1) => {
        if (!cams) return;
        const next = [...cams];
        [next[i], next[i + d]] = [next[i + d], next[i]];
        setCams(next);
        await API.cameras.order(next.map(c => c.id));
    };

    return (
        <>
            <PageHeader title="Configurar" />
            <ConfigTabs />
            <Card title="Câmeras" actions={<Link href="/config/cameras/nova" className="btn btn-primary btn-xs"><MdAdd /> Adicionar</Link>}>
                {!cams ? <Spinner /> : !cams.length ? <Empty>Nenhuma câmera. <Link href="/config/cameras/nova" className="text-accent underline">Adicionar a primeira</Link></Empty> : (
                    <ul className="divide-y divide-line">
                        {cams.map((c, i) => (
                            <li key={c.id} className="flex items-center gap-3 py-2.5">
                                <img src={urls.snapshot(c.id, true)} alt="" className="hidden aspect-video w-28 shrink-0 rounded-md bg-stage object-cover sm:block" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} />
                                <div className="min-w-0 flex-1">
                                    <Link href={`/config/cameras/${c.id}`} className="block truncate font-medium hover:text-accent">{c.name}</Link>
                                    <div className="flex flex-wrap gap-1 pt-0.5">
                                        <StatusBadge status={c.status} />
                                        <span className="chip">{RECORD_MODE_LABEL[c.recordMode]}</span>
                                        {c.status.lastSegmentAt && <span className="chip">gravou {timeAgo(c.status.lastSegmentAt)}</span>}
                                    </div>
                                    {c.status.error && c.status.state !== 'online' && <div className="mt-1 truncate text-[12px] text-danger" title={c.status.error}>{c.status.error}</div>}
                                </div>
                                <div className="flex shrink-0 items-center gap-0.5">
                                    <button className="btn btn-ghost btn-xs" disabled={i === 0} onClick={() => void move(i, -1)} aria-label="Subir"><MdArrowUpward /></button>
                                    <button className="btn btn-ghost btn-xs" disabled={i === cams.length - 1} onClick={() => void move(i, 1)} aria-label="Descer"><MdArrowDownward /></button>
                                    <Link href={`/config/cameras/${c.id}`} className="btn btn-ghost btn-xs" aria-label="Editar"><MdEdit className="text-lg" /></Link>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
        </>
    );
}
