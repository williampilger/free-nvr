/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Uma câmera: ao vivo + linha do tempo (?t=ISO abre a gravação nesse horário)
 */
import { Page } from '@/components/ui';
import CameraPage from '@/views/CameraView/Page';

export default async function P({ params, searchParams }: { params: Promise<{ id: string }>, searchParams: Promise<{ t?: string }> }) {
    const [{ id }, { t }] = await Promise.all([params, searchParams]);
    const time = t ? new Date(t).getTime() : NaN;
    return <Page wide><CameraPage id={Number(id)} initialTime={Number.isFinite(time) ? time : null} /></Page>;
}
