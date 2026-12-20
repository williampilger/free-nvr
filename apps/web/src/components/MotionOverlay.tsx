'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.20 - Registro do movimento por cima da gravação (diagnóstico; nada é gravado no vídeo)
 *
 * Lê o registro do trecho que está tocando (com 30 s de folga) e desenha, no instante do vídeo:
 *  - amarelo: os blocos em que o detector viu mudança;
 *  - laranja: os objetos (manchas do tamanho mínimo); vermelho quando o movimento está aberto;
 *  - faixa no alto: DISPAROU / fim / descartado / quadro estragado / troca da imagem inteira;
 *  - caixas coloridas: o que a IA identificou (rótulo e confiança).
 * As coordenadas são do quadro de análise (640x360, a imagem da câmera centralizada com faixas se a proporção for
 * outra): convertidas para onde o vídeo aparece na tela (object-contain).
 * Um canvas por cima do vídeo, redesenhado a cada quadro da tela (requestAnimationFrame) enquanto ligado.
 */
import { useEffect, useRef, useState } from 'react';
import { ANALYSIS_ASPECT, motionCells, MOTION_GRID_H, MOTION_GRID_W, OBJECT_LABEL_NAME, type MotionLogEntry, type NormBox, type ObjectLabel } from '@nvr/shared';
import API from '@/api';

/** até quanto tempo depois do quadro analisado ele ainda é mostrado (o detector vê ~4 quadros/s) */
const FRAME_HOLD_MS = 450;
/** o que a IA viu fica na tela por mais tempo (ela analisa a cada 1–3 s) */
const AI_HOLD_MS = 1600;
/** avisos (disparou, fim...) ficam na tela por */
const MARK_HOLD_MS = 2000;
const MARGIN_MS = 30_000;

const AI_COLOR: Record<string, string> = { person: '#e0533d', vehicle: '#2f7de1', animal: '#2e9e5b' };
const MARK_TEXT: Record<NonNullable<MotionLogEntry['k']>, [string, string]> = {
    s: ['DISPAROU', '#e0533d'],
    e: ['fim do movimento', '#6b7280'],
    d: ['descartado (curto / nada identificado)', '#6b7280'],
    g: ['quadro estragado: ignorado', '#b7791f'],
    r: ['imagem inteira mudou (luz/IR): ignorado', '#b7791f'],
};

const PREF_KEY = 'nvr:motionOverlay';
/** escolha de mostrar ou não o registro, lembrada no aparelho (padrão: mostrar) */
export function useMotionOverlayPref(): [boolean, (v: boolean) => void] {
    const [on, setOn] = useState(true);
    useEffect(() => { setOn(localStorage.getItem(PREF_KEY) !== '0'); }, []);
    return [on, (v: boolean) => { setOn(v); localStorage.setItem(PREF_KEY, v ? '1' : '0'); }];
}

/** último índice com t <= at (entradas em ordem), ou -1 */
function lastAt(entries: MotionLogEntry[], at: number): number {
    let lo = 0, hi = entries.length - 1, r = -1;
    while (lo <= hi) {
        const m = (lo + hi) >> 1;
        if (entries[m].t <= at) { r = m; lo = m + 1; } else hi = m - 1;
    }
    return r;
}

type Props = {
    cameraId: number;
    /** trecho tocando (o registro é buscado em volta dele) */
    range: { from: number, to: number } | null;
    /** instante do vídeo agora (ms), ou null */
    getTime: () => number | null;
    /** tamanho do vídeo (proporção da imagem da câmera) */
    getVideoSize: () => [number, number] | null;
};

export default function MotionOverlay({ cameraId, range, getTime, getVideoSize }: Props) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const entries = useRef<MotionLogEntry[]>([]);
    const loaded = useRef<{ from: number, to: number } | null>(null);
    const fns = useRef({ getTime, getVideoSize });
    fns.current = { getTime, getVideoSize };

    // busca o registro do trecho (reaproveita se o trecho novo já está dentro do que foi buscado)
    useEffect(() => {
        if (!range) return;
        const l = loaded.current;
        if (l && range.from >= l.from && range.to <= l.to) return;
        const ac = new AbortController();
        const from = range.from - MARGIN_MS, to = range.to + MARGIN_MS;
        void API.cameras.motionLog(cameraId, from, to, ac.signal).then(r => {
            if (ac.signal.aborted || !r.success) return;
            entries.current = r.data.entries;
            loaded.current = { from, to };
        });
        return () => ac.abort();
    }, [cameraId, range?.from, range?.to]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        let raf = 0;
        const draw = () => {
            raf = requestAnimationFrame(draw);
            const cv = canvas.current;
            if (!cv) return;
            const dpr = window.devicePixelRatio || 1;
            const cw = cv.clientWidth, ch = cv.clientHeight;
            if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
            const ctx = cv.getContext('2d');
            if (!ctx) return;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, cw, ch);
            const now = fns.current.getTime();
            const list = entries.current;
            if (now === null || !list.length) return;

            // onde o vídeo aparece (object-contain) e onde a imagem da câmera está no quadro de análise
            const size = fns.current.getVideoSize();
            const va = size && size[0] && size[1] ? size[0] / size[1] : ANALYSIS_ASPECT;
            const vw = cw / ch > va ? ch * va : cw, vh = vw / va;
            const vx = (cw - vw) / 2, vy = (ch - vh) / 2;
            const fw = va >= ANALYSIS_ASPECT ? 1 : va / ANALYSIS_ASPECT, fh = va >= ANALYSIS_ASPECT ? ANALYSIS_ASPECT / va : 1;
            const fx = (1 - fw) / 2, fy = (1 - fh) / 2;
            const px = (x: number) => vx + ((x - fx) / fw) * vw;
            const py = (y: number) => vy + ((y - fy) / fh) * vh;
            const rect = (b: NormBox) => [px(b[0]), py(b[1]), px(b[0] + b[2]) - px(b[0]), py(b[1] + b[3]) - py(b[1])] as const;

            ctx.save();
            ctx.beginPath();
            ctx.rect(vx, vy, vw, vh);
            ctx.clip();

            // quadro do detector mais recente (sem IA nem aviso solto)
            let frame: MotionLogEntry | null = null, ai: MotionLogEntry | null = null, mark: MotionLogEntry | null = null;
            for (let i = lastAt(list, now); i >= 0; i--) {
                const e = list[i];
                const age = now - e.t;
                if (age > Math.max(AI_HOLD_MS, MARK_HOLD_MS)) break;
                if (!frame && (e.c || e.o) && age <= FRAME_HOLD_MS) frame = e;
                if (!ai && e.ai && age <= AI_HOLD_MS) ai = e;
                if (!mark && e.k && age <= MARK_HOLD_MS) mark = e;
            }

            if (frame?.c) {
                ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
                ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
                ctx.lineWidth = 1;
                for (const c of motionCells(frame.c)) {
                    const gx = c % MOTION_GRID_W, gy = Math.floor(c / MOTION_GRID_W);
                    if (gy >= MOTION_GRID_H) continue;
                    const [x, y, w, h] = rect([gx / MOTION_GRID_W, gy / MOTION_GRID_H, 1 / MOTION_GRID_W, 1 / MOTION_GRID_H]);
                    ctx.fillRect(x, y, w, h);
                    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
                }
            }
            if (frame?.o) {
                ctx.strokeStyle = frame.on ? '#ef4444' : '#f97316';
                ctx.lineWidth = 2;
                ctx.setLineDash(frame.on ? [] : [6, 4]);
                for (const b of frame.o) { const [x, y, w, h] = rect(b); ctx.strokeRect(x, y, w, h); }
                ctx.setLineDash([]);
            }
            ctx.font = '600 12px system-ui, sans-serif';
            ctx.textBaseline = 'top';
            for (const [label, score, b] of ai?.ai ?? []) {
                const color = AI_COLOR[label] ?? '#9ca3af';
                const [x, y, w, h] = rect(b);
                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                ctx.strokeRect(x, y, w, h);
                const text = `${OBJECT_LABEL_NAME[label as ObjectLabel] ?? label} ${Math.round(score * 100)}%`;
                const tw = ctx.measureText(text).width + 8;
                ctx.fillStyle = color;
                ctx.fillRect(x, Math.max(vy, y - 17), tw, 17);
                ctx.fillStyle = '#fff';
                ctx.fillText(text, x + 4, Math.max(vy, y - 17) + 2);
            }
            ctx.restore();

            // faixa do alto: o que aconteceu, e se o movimento está aberto
            const banner = mark?.k ? MARK_TEXT[mark.k] : frame?.on ? ['movimento aberto', '#ef4444'] as [string, string] : null;
            if (banner) {
                ctx.font = '700 12px system-ui, sans-serif';
                const tw = ctx.measureText(banner[0]).width + 12;
                const bx = vx + vw - tw - 8, by = vy + vh - 26;
                ctx.fillStyle = banner[1];
                ctx.fillRect(bx, by, tw, 18);
                ctx.fillStyle = '#fff';
                ctx.fillText(banner[0], bx + 6, by + 3);
            }
        };
        raf = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(raf);
    }, []);

    return <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />;
}
