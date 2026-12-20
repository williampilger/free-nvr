/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - ffmpeg/ffprobe: sondagem dos codecs e processo supervisionado (reinicia sozinho, com espera crescente)
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { redactUrl } from '@nvr/shared';
import ENV from './env';

export type ProbeResult = { video: string | null, audio: string | null, width: number | null, height: number | null };

/** Codecs da imagem (pela RTSP do go2rtc). Lança erro com a última linha do ffprobe. */
export function probe(url: string, timeoutMs = 20_000): Promise<ProbeResult> {
    return new Promise((resolve, reject) => {
        const p = spawn(ENV.FFPROBE, ['-v', 'error', '-rtsp_transport', 'tcp', '-timeout', '10000000', '-show_entries', 'stream=codec_type,codec_name,width,height', '-of', 'json', url], { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
        p.stdout.on('data', d => { out += d; });
        p.stderr.on('data', d => { err += d; });
        p.on('error', e => { clearTimeout(t); reject(e); });
        p.on('close', code => {
            clearTimeout(t);
            try {
                const j = JSON.parse(out || '{}') as { streams?: { codec_type?: string, codec_name?: string, width?: number, height?: number }[] };
                const v = j.streams?.find(s => s.codec_type === 'video');
                const a = j.streams?.find(s => s.codec_type === 'audio');
                if (!v) throw new Error(lastLine(err) || `ffprobe saiu com ${code} sem imagem`);
                resolve({ video: v.codec_name ?? null, audio: a?.codec_name ?? null, width: v.width ?? null, height: v.height ?? null });
            } catch (e) {
                reject(new Error(redactUrl((e as Error).message)));
            }
        });
    });
}

/** Duração (s) de um arquivo gravado; null = arquivo incompleto/corrompido */
export function fileDuration(file: string): Promise<number | null> {
    return new Promise(resolve => {
        const p = spawn(ENV.FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { stdio: ['ignore', 'pipe', 'ignore'] });
        let out = '';
        const t = setTimeout(() => p.kill('SIGKILL'), 15_000);
        p.stdout.on('data', d => { out += d; });
        p.on('error', () => { clearTimeout(t); resolve(null); });
        p.on('close', () => {
            clearTimeout(t);
            const n = parseFloat(out.trim());
            resolve(Number.isFinite(n) && n > 0 ? n : null);
        });
    });
}

export const lastLine = (s: string) => s.trim().split('\n').filter(Boolean).pop()?.trim() ?? '';

type SupervisedOpts = {
    name: string;
    /** monta os argumentos a cada (re)início: pode sondar a câmera antes */
    args: () => Promise<string[]>;
    env?: NodeJS.ProcessEnv;
    onStdout?: (chunk: Buffer) => void;
    /** cada linha que o ffmpeg escreve no stderr */
    onStderrLine?: (line: string) => void;
    onStart?: () => void;
    onExit?: (code: number | null, stderrTail: string) => void;
    onError?: (msg: string) => void;
};

/**
 * Processo ffmpeg que reinicia sozinho: 2 s, 4 s, ... até 60 s entre as tentativas. Se ficou de pé mais de 1 min,
 * a espera volta para 2 s.
 */
export class Supervised {
    private proc: ChildProcess | null = null;
    private stopped = false;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private backoff = 2000;
    private startedAt = 0;
    private tail: string[] = [];

    constructor(private o: SupervisedOpts) { }

    get running() { return !!this.proc; }

    start() {
        this.stopped = false;
        void this.launch();
    }

    private async launch() {
        if (this.stopped) return;
        let args: string[];
        try {
            args = await this.o.args();
        } catch (e) {
            this.o.onError?.((e as Error).message);
            this.schedule();
            return;
        }
        if (this.stopped) return;
        this.tail = [];
        this.startedAt = Date.now();
        const p = spawn(ENV.FFMPEG, args, { stdio: ['ignore', this.o.onStdout ? 'pipe' : 'ignore', 'pipe'], env: { ...process.env, ...this.o.env } });
        this.proc = p;
        this.o.onStart?.();
        if (this.o.onStdout) p.stdout?.on('data', this.o.onStdout);
        p.stderr?.on('data', (d: Buffer) => {
            for (const l of d.toString().split('\n')) {
                if (!l.trim()) continue;
                this.tail.push(redactUrl(l.trim()));
                this.o.onStderrLine?.(l);
            }
            if (this.tail.length > 8) this.tail.splice(0, this.tail.length - 8);
        });
        p.on('error', e => this.o.onError?.(`não foi possível rodar o ffmpeg: ${e.message}`));
        p.on('close', code => {
            this.proc = null;
            this.o.onExit?.(code, this.tail.join('\n'));
            if (Date.now() - this.startedAt > 60_000) this.backoff = 2000;
            this.schedule();
        });
    }

    private schedule() {
        if (this.stopped) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.launch(), this.backoff);
        this.backoff = Math.min(60_000, this.backoff * 2);
    }

    /** SIGINT (o ffmpeg fecha o arquivo direito) e SIGKILL depois de 6 s */
    stop(): Promise<void> {
        this.stopped = true;
        clearTimeout(this.timer);
        const p = this.proc;
        if (!p) return Promise.resolve();
        return new Promise(resolve => {
            const k = setTimeout(() => p.kill('SIGKILL'), 6000);
            p.once('close', () => { clearTimeout(k); resolve(); });
            p.kill('SIGINT');
        });
    }
}
