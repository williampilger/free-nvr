/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Gravações (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page } from '@/components/ui';
import RecordingsView from '@/views/Recordings';

export const metadata: Metadata = { title: 'Gravações' };

export default function P() {
    return <Page wide><Suspense><RecordingsView /></Suspense></Page>;
}
