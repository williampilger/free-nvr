/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Entrar (wrapper fino: a tela fica em src/views)
 */
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BarePage } from '@/components/ui';
import LoginView from '@/views/Login';

export const metadata: Metadata = { title: 'Entrar' };

export default function P() {
    return <BarePage guard="public"><Suspense><LoginView /></Suspense></BarePage>;
}
