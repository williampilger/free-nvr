/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Primeiro acesso (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { BarePage } from '@/components/ui';
import SetupView from '@/views/Setup';

export const metadata: Metadata = { title: 'Primeiro acesso' };

export default function P() {
    return <BarePage guard="setup"><SetupView /></BarePage>;
}
