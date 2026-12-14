/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Câmeras (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Page } from '@/components/ui';
import CamerasView from '@/views/Config/Cameras';

export const metadata: Metadata = { title: 'Câmeras' };

export default function P() {
    return <Page admin><CamerasView /></Page>;
}
