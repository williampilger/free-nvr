/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.22 - Configurar > Tags (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Page } from '@/components/ui';
import TagsView from '@/views/Config/Tags';

export const metadata: Metadata = { title: 'Tags' };

export default function P() {
    return <Page admin><TagsView /></Page>;
}
