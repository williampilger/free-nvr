/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Usuários (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Page } from '@/components/ui';
import UsersView from '@/views/Config/Users';

export const metadata: Metadata = { title: 'Usuários' };

export default function P() {
    return <Page admin><UsersView /></Page>;
}
