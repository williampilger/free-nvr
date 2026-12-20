/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.20 - Registro do movimento (diagnóstico, ligado por câmera)
 *
 * O que o detector viu em cada quadro analisado (blocos que mexeram, objetos, disparo, fim, quadro estragado) e o que
 * a IA viu, em JSON Lines por hora (UTC): <gravações>/<id>/motionlog/<AAAA-MM-DD>/<HH>.jsonl (formato em
 * @nvr/shared, MotionLogEntry). A web lê e desenha por cima da gravação, sem tocar no vídeo.
 * Só entram os quadros com alguma coisa. Escrita em lote a cada segundo (um appendFile por hora tocada); falha de
 * escrita só avisa no log (é diagnóstico: nunca atrapalha a gravação). A limpeza (retention.ts) apaga os dias velhos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { recordingsDir } from '@nvr/db';
import { motionLogRel, type MotionLogEntry, type NormBox } from '@nvr/shared';
import type { Detection } from './ai';
import LogSystem from './log';
import type { MotionTrace } from './motion';

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const box3 = (b: NormBox): NormBox => [r3(b[0]), r3(b[1]), r3(b[2]), r3(b[3])];

/** blocos ligados -> hex (4 blocos por dígito, linha a linha) */
export function cellsHex(active: Uint8Array): string {
    let s = '';
    for (let i = 0; i < active.length; i += 4) {
        s += ((active[i] ? 8 : 0) | (active[i + 1] ? 4 : 0) | (active[i + 2] ? 2 : 0) | (active[i + 3] ? 1 : 0)).toString(16);
    }
    return s;
}

/** linha do registro para um quadro, ou null se não há nada para contar */
export function traceEntry(t: MotionTrace): MotionLogEntry | null {
    const e: MotionLogEntry = { t: t.at };
    if (t.active && t.active.some(Boolean)) e.c = cellsHex(t.active);
    if (t.objects.length) e.o = t.objects.map(box3);
    if (t.on) e.on = 1;
    if (t.kind) e.k = t.kind;
    return e.c || e.o || e.k ? e : null;
}

export class MotionLogWriter {
    private buf = new Map<string, string[]>();
    private timer: ReturnType<typeof setInterval> | undefined;
    private failedAt = 0;

    constructor(private cameraId: number) { }

    add(e: MotionLogEntry | null) {
        if (!e) return;
        const rel = motionLogRel(this.cameraId, e.t);
        let lines = this.buf.get(rel);
        if (!lines) this.buf.set(rel, lines = []);
        lines.push(JSON.stringify(e));
        this.timer ??= setInterval(() => void this.flush(), 1000);
    }

    /** o que a IA viu num quadro (t = hora do quadro analisado) */
    addAi(t: number, dets: Detection[]) {
        this.add({ t, ai: dets.map(d => [d.label, Math.round(d.score * 100) / 100, box3(d.box)]) });
    }

    /** algo que aconteceu com o movimento (descartado pela IA / curto demais) */
    mark(t: number, k: MotionLogEntry['k']) {
        this.add({ t, k });
    }

    async flush() {
        if (!this.buf.size) { clearInterval(this.timer); this.timer = undefined; return; }
        const batch = this.buf;
        this.buf = new Map();
        for (const [rel, lines] of batch) {
            const abs = path.join(recordingsDir(), rel);
            try {
                await fs.promises.mkdir(path.dirname(abs), { recursive: true });
                await fs.promises.appendFile(abs, lines.join('\n') + '\n');
            } catch (e) {
                if (Date.now() - this.failedAt > 600_000) {
                    this.failedAt = Date.now();
                    LogSystem.warn(261220110101, `registro do movimento: ${(e as Error).message}`, { cameraId: this.cameraId });
                }
            }
        }
    }

    async close() {
        clearInterval(this.timer);
        this.timer = undefined;
        await this.flush();
    }
}
