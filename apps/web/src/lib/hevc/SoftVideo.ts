/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Player de H.265 por software: um "<video>" para os trechos que o navegador não decodifica
 *
 * Chrome/Firefox de computador sem decodificação de H.265 por hardware (ex.: Linux) recebem o MP4 da câmera e não
 * mostram imagem. Aqui:
 *  1. baixa o trecho (1 min) e lê a tabela de quadros (mp4.ts);
 *  2. um Worker decodifica com WebAssembly (public/hevc/worker.js, @hevcjs/core) e devolve as imagens em 8 bits;
 *  3. a página desenha no <canvas> por WebGL (YUV -> RGB na placa de vídeo), no ritmo de um relógio próprio.
 * Não recodifica nada (por isso funciona em http: o WebCodecs exige HTTPS) e não toca o áudio.
 *
 * Imita a parte do HTMLVideoElement que o app usa (currentTime, duration, paused, playbackRate, readyState,
 * videoWidth, error, play(), pause()) e dispara os mesmos eventos: loadstart, loadedmetadata, loadeddata, play, playing,
 * waiting, timeupdate, pause, ended, error. Mais um próprio: `nothevc` (o arquivo não é H.265 ou não tem vídeo: use o
 * <video>).
 *
 * Controle de fluxo: no máximo AHEAD imagens prontas + IN_WORKER quadros dentro do worker (~20 MB por câmera em
 * 1080p). Pulo: volta ao quadro-chave anterior e decodifica até o ponto, descartando o que vier antes.
 * Workers ficam num pool e duram 60 s parados: trocar de trecho a cada minuto não recompila o WebAssembly.
 */
import { withBase } from '@/lib/basePath';
import { annexB, Mp4Error, parseMp4, type Mp4Video } from './mp4';

type Frame = { pts: number, width: number, height: number, cw: number, ch: number, y: Uint8Array, cb: Uint8Array, cr: Uint8Array };

/** imagens prontas esperando a vez */
const AHEAD = 6;
/** quadros enviados ao worker e ainda não processados */
const IN_WORKER = 4;
/** pacote de quadros por mensagem */
const BATCH = 2;

/** dá para usar este player neste navegador? */
export function softVideoSupported(): boolean {
    if (typeof window === 'undefined') return false;
    if (typeof WebAssembly !== 'object' || typeof Worker !== 'function') return false;
    try {
        const c = document.createElement('canvas');
        return !!c.getContext('webgl');
    } catch {
        return false;
    }
}

// ─── pool de workers ───────────────────────────────────────────────────────
type PooledWorker = { w: Worker, ready: Promise<void>, idleTimer?: ReturnType<typeof setTimeout> };
const idle: PooledWorker[] = [];
/** geração única no app todo: um worker reaproveitado pode ainda mandar respostas do dono anterior */
let genSeq = 0;

function acquireWorker(): PooledWorker {
    const pw = idle.pop();
    if (pw) { clearTimeout(pw.idleTimer); return pw; }
    const w = new Worker(withBase('/hevc/worker.js'), { type: 'module' });
    const ready = new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('o decodificador não respondeu')), 20_000);
        w.onmessage = ev => {
            clearTimeout(t);
            if (ev.data?.type === 'ready') resolve();
            else reject(new Error(ev.data?.message ?? 'falha ao carregar o decodificador'));
        };
        w.onerror = ev => { clearTimeout(t); reject(new Error(ev.message || 'falha ao carregar o decodificador')); };
        w.postMessage({ type: 'init' });
    });
    return { w, ready };
}

function releaseWorker(pw: PooledWorker, broken: boolean) {
    pw.w.onmessage = null;
    pw.w.onerror = null;
    if (broken) { pw.w.terminate(); return; }
    pw.w.postMessage({ type: 'reset', gen: -1 });
    pw.idleTimer = setTimeout(() => {
        const i = idle.indexOf(pw);
        if (i >= 0) idle.splice(i, 1);
        pw.w.terminate();
    }, 60_000);
    idle.push(pw);
}

// ─── desenho (WebGL) ───────────────────────────────────────────────────────
const VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2((p.x+1.)/2.,(1.-p.y)/2.);gl_Position=vec4(p,0.,1.);}';
// cor: a do arquivo (caixa colr) se houver; senão o que os navegadores supõem: BT.709 em HD, BT.601 em SD, faixa
// limitada (16-235). Colunas da matriz: Y, Cb, Cr.
const FS = `precision mediump float;varying vec2 uv;uniform sampler2D ty,tu,tv;uniform mat3 m;uniform vec3 r;
void main(){vec3 yuv=vec3((texture2D(ty,uv).r-r.x)*r.y,(texture2D(tu,uv).r-.5)*r.z,(texture2D(tv,uv).r-.5)*r.z);gl_FragColor=vec4(clamp(m*yuv,0.,1.),1.);}`;
const M709 = [1, 1, 1, 0, -0.1873, 1.8556, 1.5748, -0.4681, 0];
const M601 = [1, 1, 1, 0, -0.3441, 1.772, 1.402, -0.7141, 0];
/** [deslocamento do Y, escala do Y, escala do Cb/Cr] */
const LIMITED = [16 / 255, 255 / 219, 255 / 224];
const FULL = [0, 1, 1];

export type ColorInfo = { matrix: number, fullRange: boolean } | null;

class Renderer {
    private gl: WebGLRenderingContext;
    private tex: WebGLTexture[] = [];
    private mLoc: WebGLUniformLocation | null = null;
    private rLoc: WebGLUniformLocation | null = null;
    color: ColorInfo = null;

    constructor(private canvas: HTMLCanvasElement) {
        const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: false });
        if (!gl) throw new Error('WebGL indisponível');
        this.gl = gl;
        this.init();
    }

    init() {
        const gl = this.gl;
        const sh = (type: number, src: string) => {
            const s = gl.createShader(type)!;
            gl.shaderSource(s, src);
            gl.compileShader(s);
            return s;
        };
        const prog = gl.createProgram()!;
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
        gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(prog);
        gl.useProgram(prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const p = gl.getAttribLocation(prog, 'p');
        gl.enableVertexAttribArray(p);
        gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        this.tex = ['ty', 'tu', 'tv'].map((name, i) => {
            const t = gl.createTexture()!;
            gl.activeTexture(gl.TEXTURE0 + i);
            gl.bindTexture(gl.TEXTURE_2D, t);
            for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
            gl.uniform1i(gl.getUniformLocation(prog, name), i);
            return t;
        });
        this.mLoc = gl.getUniformLocation(prog, 'm');
        this.rLoc = gl.getUniformLocation(prog, 'r');
    }

    draw(f: Frame) {
        const gl = this.gl;
        if (gl.isContextLost()) return;
        if (this.canvas.width !== f.width || this.canvas.height !== f.height) {
            this.canvas.width = f.width;
            this.canvas.height = f.height;
        }
        gl.viewport(0, 0, f.width, f.height);
        const planes: [Uint8Array, number, number][] = [[f.y, f.width, f.height], [f.cb, f.cw, f.ch], [f.cr, f.cw, f.ch]];
        planes.forEach(([data, w, h], i) => {
            gl.activeTexture(gl.TEXTURE0 + i);
            gl.bindTexture(gl.TEXTURE_2D, this.tex[i]);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w, h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, data);
        });
        const mx = this.color?.matrix;
        gl.uniformMatrix3fv(this.mLoc, false, mx === 1 ? M709 : mx === 5 || mx === 6 ? M601 : f.height >= 720 ? M709 : M601);
        gl.uniform3fv(this.rLoc, this.color?.fullRange ? FULL : LIMITED);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
}

// ─── o player ──────────────────────────────────────────────────────────────
export class SoftVideo extends EventTarget {
    // API no formato do HTMLVideoElement
    duration = NaN;
    paused = true;
    readyState = 0;
    videoWidth = 0;
    videoHeight = 0;
    muted = true;
    error: { code: number, message: string } | null = null;
    private rate = 1;

    private abort = new AbortController();
    private renderer: Renderer;
    private buf: ArrayBuffer | null = null;
    private video: Mp4Video | null = null;
    private pw: PooledWorker | null = null;
    private destroyed = false;

    private gen = 0;
    /** próximo quadro (ordem de decodificação) a mandar ao worker */
    private next = 0;
    private sentLast = false;
    private inWorker = 0;
    /** tempos dos quadros enviados e ainda não exibidos (as imagens saem em ordem de exibição = ordem destes tempos) */
    private pending: number[] = [];
    private frames: Frame[] = [];
    /** pulo: imagens antes deste ponto não aparecem, exceto a última delas (o quadro "em exibição" no instante pedido,
     *  como no <video>) */
    private skipBefore = 0;
    private lastDropped: Frame | null = null;
    private shownPts = -1;
    private needShow = true;

    private clock = 0;
    private waiting = false;
    private raf = 0;
    private lastTick = 0;
    private lastTimeUpdate = 0;
    private frameDur = 1 / 15;

    constructor(canvas: HTMLCanvasElement, src: string) {
        super();
        this.renderer = new Renderer(canvas);
        canvas.addEventListener('webglcontextrestored', () => this.renderer.init());
        void this.load(src);
    }

    get currentTime() { return this.clock; }
    set currentTime(t: number) {
        if (!this.video || !Number.isFinite(t)) return;
        this.seek(Math.max(0, Math.min(t, this.duration)));
    }
    get playbackRate() { return this.rate; }
    set playbackRate(r: number) { if (r > 0 && Number.isFinite(r)) this.rate = r; }

    async play() {
        if (this.destroyed || !this.paused) return;
        this.paused = false;
        this.emit('play');
        if (this.video && this.clock >= this.duration - 1e-3) this.seek(0);
        this.lastTick = performance.now();
        if (this.readyState >= 2 && !this.waiting && !this.needShow) this.emit('playing');
        this.loop();
    }

    pause() {
        if (this.paused) return;
        this.paused = true;
        this.emit('pause');
    }

    destroy() {
        this.destroyed = true;
        this.paused = true;
        this.abort.abort();
        cancelAnimationFrame(this.raf);
        if (this.pw) releaseWorker(this.pw, !!this.error);
        this.pw = null;
        this.buf = null;
        this.frames = [];
    }

    private emit(type: string) {
        if (!this.destroyed) this.dispatchEvent(new Event(type));
    }

    private fail(code: number, message: string) {
        if (this.destroyed || this.error) return;
        this.error = { code, message };
        this.paused = true;
        this.emit('error');
    }

    private async load(src: string) {
        this.emit('loadstart');
        let buf: ArrayBuffer;
        try {
            const r = await fetch(src, { signal: this.abort.signal, cache: 'default' });
            if (!r.ok) { this.fail(2, `o servidor respondeu ${r.status}`); return; }
            buf = await r.arrayBuffer();
        } catch (e) {
            if (!this.destroyed) this.fail(2, (e as Error).message);
            return;
        }
        if (this.destroyed) return;
        let video: Mp4Video;
        try {
            video = parseMp4(buf);
        } catch (e) {
            if (e instanceof Mp4Error && e.noVideo) { this.emit('nothevc'); return; }
            this.fail(3, e instanceof Mp4Error ? e.message : `arquivo ilegível: ${(e as Error).message}`);
            return;
        }
        if (video.codec !== 'hevc') { this.emit('nothevc'); return; }
        if (!video.samples.length) { this.fail(3, 'o trecho não tem quadros'); return; }

        this.pw = acquireWorker();
        try {
            await this.pw.ready;
        } catch (e) {
            this.fail(4, `decodificador H.265: ${(e as Error).message}`);
            return;
        }
        if (this.destroyed) return;
        this.pw.w.onmessage = ev => this.onWorker(ev.data);
        this.pw.w.onerror = ev => this.fail(4, `decodificador H.265: ${ev.message}`);

        this.buf = buf;
        this.video = video;
        this.renderer.color = video.color;
        this.duration = video.duration;
        this.videoWidth = video.width;
        this.videoHeight = video.height;
        if (video.samples.length > 1) this.frameDur = Math.max(1 / 60, Math.min(0.5, video.duration / video.samples.length));
        this.readyState = 1;
        this.seek(0, false);
        this.emit('loadedmetadata');
        this.loop();
    }

    private seek(t: number, notify = true) {
        const v = this.video;
        if (!v || !this.pw) return;
        this.gen = ++genSeq;
        this.pw.w.postMessage({ type: 'reset', gen: this.gen });
        let key = 0;
        for (let i = 0; i < v.samples.length; i++) if (v.samples[i].sync && v.samples[i].pts <= t + 1e-6) key = i;
        this.next = key;
        this.sentLast = false;
        this.inWorker = 0;
        this.pending = [];
        this.frames = [];
        this.lastDropped = null;
        this.skipBefore = t + 1e-3;
        this.clock = t;
        this.needShow = true;
        this.lastTick = performance.now();
        if (!this.paused && notify) this.setWaiting(true);
        this.pump();
        if (notify) this.emit('timeupdate');
    }

    /** manda mais quadros ao worker enquanto houver espaço */
    private pump() {
        const v = this.video;
        const pw = this.pw;
        if (!v || !pw || !this.buf || this.error) return;
        while (!this.sentLast && this.inWorker < IN_WORKER && this.frames.length + this.inWorker < AHEAD + IN_WORKER) {
            const aus: ArrayBuffer[] = [];
            for (let k = 0; k < BATCH && this.next < v.samples.length; k++) {
                const s = v.samples[this.next++];
                const au = annexB(this.buf, v, s);
                aus.push(au.buffer as ArrayBuffer);
                // ordenado: as imagens saem na ordem de exibição
                const i = this.pending.findIndex(p => p > s.pts);
                if (i < 0) this.pending.push(s.pts); else this.pending.splice(i, 0, s.pts);
            }
            const last = this.next >= v.samples.length;
            if (!aus.length && !last) break;
            this.sentLast = last;
            this.inWorker += aus.length;
            pw.w.postMessage({ type: 'feed', gen: this.gen, aus, last }, aus);
            if (!aus.length) break;
        }
    }

    private onWorker(m: { type: string, gen: number, n?: number, message?: string } & Partial<Frame>) {
        if (m.type === 'error') { this.fail(3, `não foi possível decodificar: ${m.message}`); return; }
        if (m.gen !== this.gen) return;
        if (m.type === 'frame') {
            const pts = this.pending.shift() ?? (this.frames.at(-1)?.pts ?? this.shownPts) + this.frameDur;
            const f = { ...(m as Frame), pts };
            if (pts < this.skipBefore) { this.lastDropped = f; return; }
            if (this.lastDropped) { this.frames.push(this.lastDropped); this.lastDropped = null; }
            this.frames.push(f);
        } else if (m.type === 'skip') {
            this.pending.splice(0, m.n ?? 0);
        } else if (m.type === 'fed') {
            this.inWorker = Math.max(0, this.inWorker - (m.n ?? 0));
            if (this.sentLast && this.inWorker === 0 && !this.frames.length && this.needShow && this.lastDropped) this.frames.push(this.lastDropped);
            this.pump();
        }
        this.loop();
    }

    private setWaiting(w: boolean) {
        if (this.waiting === w) return;
        this.waiting = w;
        if (w) this.emit('waiting');
        else if (!this.paused) this.emit('playing');
    }

    private get drained() { return this.sentLast && this.inWorker === 0 && !this.frames.length; }

    private loop() {
        if (this.raf || this.destroyed) return;
        this.raf = requestAnimationFrame(now => { this.raf = 0; this.tick(now); });
    }

    private tick(now: number) {
        if (this.destroyed || !this.video) return;
        const dt = Math.min(0.25, Math.max(0, (now - this.lastTick) / 1000));
        this.lastTick = now;
        if (!this.paused && !this.waiting && !this.needShow) this.clock = Math.min(this.duration, this.clock + dt * this.rate);

        // a imagem da vez: a última com tempo <= relógio (as atrasadas são puladas)
        let show: Frame | null = null;
        if (this.needShow && this.frames.length) {
            show = this.frames.shift()!;
        } else {
            while (this.frames.length && this.frames[0].pts <= this.clock + 1e-3) show = this.frames.shift()!;
        }
        if (show) {
            this.renderer.draw(show);
            this.shownPts = show.pts;
            if (this.needShow) {
                this.needShow = false;
                this.clock = Math.max(this.clock, Math.min(show.pts, this.duration));
                this.lastTick = now;
                if (this.readyState < 4) { this.readyState = 4; this.emit('loadeddata'); }
                this.emit('timeupdate');
            }
            this.pump();
        }

        if (!this.paused) {
            if (this.drained && this.clock >= this.shownPts + this.frameDur * 0.5 - 1e-3) {
                this.clock = this.duration;
                this.emit('timeupdate');
                this.paused = true;
                this.waiting = false;
                this.emit('pause');
                this.emit('ended');
                return;
            }
            // sem imagem para o relógio atual: espera o decodificador (o relógio para)
            const late = !this.frames.length && !this.drained && (this.needShow || this.clock > this.shownPts + Math.max(0.25, this.frameDur * 2));
            if (late) {
                if (!this.needShow) this.clock = this.shownPts + this.frameDur;
                this.setWaiting(true);
            } else if (!this.needShow) {
                this.setWaiting(false);
            }
            if (now - this.lastTimeUpdate > 250 && !this.waiting) { this.lastTimeUpdate = now; this.emit('timeupdate'); }
        }
        if (!this.paused || (this.needShow && this.frames.length)) this.loop();
    }
}
