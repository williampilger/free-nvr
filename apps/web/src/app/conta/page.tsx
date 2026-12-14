/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Minha conta (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Page } from '@/components/ui';
import AccountView from '@/views/Account';

export const metadata: Metadata = { title: 'Minha conta' };

export default function P() {
    return <Page><AccountView /></Page>;
}
