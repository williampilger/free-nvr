/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Geral (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Page } from '@/components/ui';
import GeneralView from '@/views/Config/General';

export const metadata: Metadata = { title: 'Geral' };

export default function P() {
    return <Page admin><GeneralView /></Page>;
}
