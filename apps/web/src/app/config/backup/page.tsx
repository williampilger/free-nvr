/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Backup (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Page } from '@/components/ui';
import BackupView from '@/views/Config/Backup';

export const metadata: Metadata = { title: 'Backup' };

export default function P() {
    return <Page admin><BackupView /></Page>;
}
