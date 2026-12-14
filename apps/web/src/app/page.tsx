/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Início: câmeras ao vivo (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Page } from '@/components/ui';
import LiveView from '@/views/Live';

export const metadata: Metadata = { title: 'Ao vivo' };

export default function P() {
    return <Page full><LiveView /></Page>;
}
