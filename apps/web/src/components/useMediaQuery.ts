'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Media query no React (ex.: computador x celular na tela Gravações). No servidor: false.
 */
import { useEffect, useState } from 'react';

export function useMediaQuery(query: string): boolean {
    const [match, setMatch] = useState(false);
    useEffect(() => {
        const m = window.matchMedia(query);
        const on = () => setMatch(m.matches);
        on();
        m.addEventListener('change', on);
        return () => m.removeEventListener('change', on);
    }, [query]);
    return match;
}

/** computador (tela larga e mouse): estilo NVR. Senão: estilo app (agulha fixa, arrastar e pinça) */
export const useDesktop = () => useMediaQuery('(min-width: 1024px) and (pointer: fine)');
