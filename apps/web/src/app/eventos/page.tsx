/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Eventos (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Page } from '@/components/ui';
import EventsView from '@/views/Events';

export const metadata: Metadata = { title: 'Eventos' };

export default function P() {
    return <Page wide><EventsView /></Page>;
}
