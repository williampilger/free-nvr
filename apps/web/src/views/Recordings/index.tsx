'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Gravações: escolhe a câmera e o dia; a reprodução é a mesma da tela da câmera (CameraView)
 */
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { CameraInfo } from '@nvr/shared';
import API from '@/api';
import { Empty, PageHeader, Select, Spinner } from '@/components/ui';
import CameraView from '@/views/CameraView';

export default function RecordingsView() {
    const sp = useSearchParams();
    const router = useRouter();
    const [cams, setCams] = useState<CameraInfo[] | null>(null);
    const cameraId = Number(sp.get('camera')) || cams?.[0]?.id || 0;
    const t = sp.get('t') ? new Date(sp.get('t')!).getTime() : null;

    useEffect(() => { void API.cameras.list().then(r => { if (r.success) setCams(r.data.cameras); }); }, []);

    if (!cams) return <Spinner />;
    if (!cams.length) return <Empty>Nenhuma câmera.</Empty>;
    return (
        <>
            <PageHeader title="Gravações" actions={
                <Select value={cameraId} onChange={id => router.replace(`/gravacoes?camera=${id}`)} options={cams.map(c => ({ value: c.id, label: c.name }))} />
            } />
            <CameraView key={cameraId} cameraId={cameraId} allowLive={false} initialTime={t} />
        </>
    );
}
