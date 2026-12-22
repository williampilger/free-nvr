'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Tela de uma câmera: título com a situação + CameraView (ao vivo e gravações)
 * 2026.12.21 - Passa o PTZ (joystick no ao vivo)
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { MdArrowBack, MdSettings } from 'react-icons/md';
import type { CameraInfo } from '@nvr/shared';
import API from '@/api';
import { useIsAdmin } from '@/components/Account';
import { Empty, Spinner, StatusBadge } from '@/components/ui';
import CameraView from '.';

/** recarregar a câmera agora (ex.: começou/parou a gravação manual) */
const RELOAD = 'nvr:camera-reload';

export default function CameraPage({ id, initialTime }: { id: number, initialTime: number | null }) {
    const admin = useIsAdmin();
    const [cam, setCam] = useState<CameraInfo | null | undefined>(undefined);
    useEffect(() => {
        let alive = true;
        const load = async () => {
            const r = await API.cameras.list({ alertError: false });
            if (alive && r.success) setCam(r.data.cameras.find(c => c.id === id) ?? null);
        };
        void load();
        const iv = setInterval(() => void load(), 10_000);
        const onReload = () => void load();
        window.addEventListener(RELOAD, onReload);
        return () => { alive = false; clearInterval(iv); window.removeEventListener(RELOAD, onReload); };
    }, [id]);

    if (cam === undefined) return <Spinner />;
    if (cam === null) return <Empty>Câmera não encontrada. <Link href="/" className="text-accent underline">Voltar</Link></Empty>;
    return (
        <>
            <div className="mb-3 flex items-center gap-2">
                <Link href="/" className="btn btn-ghost btn-xs" aria-label="Voltar"><MdArrowBack className="text-lg" /></Link>
                <h1 className="min-w-0 truncate text-xl font-bold">{cam.name}</h1>
                <StatusBadge status={cam.status} />
                {admin && <Link href={`/config/cameras/${cam.id}`} className="btn btn-ghost btn-xs ml-auto" title="Configurar"><MdSettings className="text-lg" /></Link>}
            </div>
            {cam.status.error && cam.status.state === 'error' && <div className="mb-2 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">{cam.status.error}</div>}
            {cam.status.error && cam.status.state === 'degraded' && <div className="mb-2 rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn">{cam.status.error}</div>}
            <CameraView cameraId={cam.id} cameraName={cam.name} allowLive={cam.enabled} initialTime={initialTime} hasSub={cam.hasSub}
                manualSince={cam.manualSince} onManualChange={() => window.dispatchEvent(new Event(RELOAD))}
                ptz={cam.ptz} admin={admin} onPtzChange={() => window.dispatchEvent(new Event(RELOAD))} extras={cam.extras} />
        </>
    );
}
