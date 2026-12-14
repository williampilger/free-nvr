/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Câmera (adicionar = "nova")
 */
import { Suspense } from 'react';
import { Page } from '@/components/ui';
import CameraEditView from '@/views/Config/CameraEdit';

export default async function P({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const n = Number(id);
    return <Page admin><Suspense><CameraEditView id={id === 'nova' || !Number.isInteger(n) ? null : n} /></Suspense></Page>;
}
