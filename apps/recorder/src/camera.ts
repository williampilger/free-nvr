/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Uma câmera no recorder: gravação, índice dos arquivos e detecção de movimento
 *
 * GRAVAÇÃO: um ffmpeg lê a imagem principal pela RTSP do go2rtc (a câmera tem UMA conexão só, o go2rtc reparte) e
 *   grava arquivos MP4 de NVR_SEGMENT_SECONDS, cortados no relógio (12:00:00, 12:01:00...), sem recodificar o vídeo.
 *   Áudio: AAC é copiado; G.711 e outros viram AAC (o MP4 não aceita G.711; converter áudio custa quase nada).
 *   Arquivos: <gravações>/<id>/<AAAA-MM-DD>/<HH-MM-SS>.mp4, em UTC (sem ambiguidade no horário de verão).
 * ÍNDICE: a cada poucos segundos, os arquivos já fechados entram na tabela segments (início pelo nome, duração pelo
 *   ffprobe). Arquivo que não abre (ffmpeg morto no meio) é apagado.
 * MARCAS DE TEMPO (2026.12.16): a gravação usa o relógio de chegada dos pacotes (-use_wallclock_as_timestamps), e não
 *   a marca de tempo da câmera: câmeras baratas mandam a marca parada (a Yoosee: todos os quadros "no mesmo instante")
 *   e aí cada minuto virava 1 quadro congelado. E o fim de cada arquivo nunca passa da hora em que ele foi escrito
 *   (mtime): um arquivo com marca de tempo quebrada não pode "durar" horas e cobrir o dia todo na linha do tempo.
 * OLHEIRO (2026.12.16): outro ffmpeg, SEMPRE ligado, lê a imagem secundária (ou a principal) e entrega:
 *   - a foto mais recente (1 por segundo, ~640 px) em <gravações>/<id>/live.jpg, gravada de forma atômica. A web
 *     mostra essa foto NA HORA ao abrir o app: o go2rtc não guarda o último quadro-chave, então quem chega agora
 *     esperaria o próximo (segundos, em câmeras como a Yoosee);
 *   - os quadros pequenos em cinza para o MotionDetector (só usados quando a detecção está ligada).
 *   Ficar sempre ligado também mantém a conexão secundária com a câmera aberta: a grade do ao vivo não reconecta.
 * MOVIMENTO: cada movimento vira um evento, com uma foto (go2rtc) em <gravações>/<id>/events/<evento>.jpg.
 *   No modo "events", os trechos sem movimento são apagados depois (retention.ts).
 * MANUAL (2026.12.16): o botão Gravar do ao vivo abre um evento "manual". Enquanto ele está aberto a gravação roda
 *   mesmo no modo "não gravar", e os trechos dentro dele ficam protegidos (keep): a limpeza não apaga.
 */
import fs from 'node:fs';
import path from 'node:path';
import { prisma, recordingsDir } from '@nvr/db';
import { liveSnapshotRel, streamName, type RecordMode, type Transcode } from '@nvr/shared';
import ENV, { go2rtcRtsp } from './env';
import { fileDuration, lastLine, probe, Supervised } from './ffmpeg';
import { snapshot } from './go2rtc';
import LogSystem from './log';
import { MOTION_FRAME_BYTES, MOTION_H, MOTION_W, MotionDetector, type MotionChange } from './motion';

export type CamConfig = {
    id: number;
    name: string;
    sourceMain: string;
    sourceSub: string | null;
    recordMode: RecordMode;
    recordAudio: boolean;
    transcode: Transcode;
    motionEnabled: boolean;
    motionSensitivity: number;
    preSeconds: number;
    postSeconds: number;
    /** gravação manual em andamento */
    manual: boolean;
};

export type CamStatus = { state: 'online' | 'connecting' | 'error' | 'idle', recording: boolean, motion: boolean, error: string | null, lastSegmentAt: Date | null };

const pad = (n: number) => String(n).padStart(2, '0');
const utcDay = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** "3/2026-12-14/13-05-00.mp4" -> Date (UTC) */
/**
 * Fim de um arquivo gravado: início + duração, mas nunca depois da hora em que o arquivo foi escrito pela última vez
 * (mtime, com 2 s de folga). Marca de tempo quebrada não faz um arquivo de 1 min cobrir horas. Mínimo de 1 s.
 */
export function segmentEnd(start: Date, durSeconds: number, mtimeMs: number): Date {
    const byDur = start.getTime() + durSeconds * 1000;
    const byMtime = mtimeMs + 2000;
    return new Date(Math.max(start.getTime() + 1000, Math.min(byDur, byMtime)));
}

export function segmentStart(rel: string): Date | null {
    const m = /(\d{4})-(\d{2})-(\d{2})[/\\](\d{2})-(\d{2})-(\d{2})\.mp4$/.exec(rel);
    if (!m) return null;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

/** o ffmpeg da gravação só reinicia quando muda o que ele grava (o modo só muda o que a limpeza guarda) */
export const recordKey = (c: CamConfig) => JSON.stringify([c.sourceMain, c.recordAudio, c.transcode]);
/** grava: modo diferente de "não gravar", ou gravação manual em andamento */
export const records = (c: CamConfig) => c.recordMode !== 'off' || c.manual;
/** o olheiro só reinicia quando muda a fonte que ele lê */
export const watcherKey = (c: CamConfig) => JSON.stringify([c.sourceMain, c.sourceSub]);
export const motionKey = (c: CamConfig) => JSON.stringify([c.recordMode, c.motionEnabled, c.motionSensitivity, c.postSeconds]);
/** no modo "events" a detecção é obrigatória */
export const needsMotion = (c: CamConfig) => c.motionEnabled || c.recordMode === 'events';

export const LIVE_SNAPSHOT_WIDTH = 640;

/**
 * Argumentos do ffmpeg do olheiro: uma leitura da câmera, duas saídas
 *  1. quadros pequenos em cinza para a detecção de movimento (stdout)
 *  2. a foto mais recente, 1 por segundo, sobrescrita de forma atômica (o leitor nunca pega o arquivo pela metade)
 */
export function watcherArgs(input: string, motionFps: number, jpgPath: string): string[] {
    return [
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
        '-rtsp_transport', 'tcp', '-timeout', '10000000', '-i', input,
        '-map', '0:v:0', '-an', '-vf', `fps=${motionFps},scale=${MOTION_W}:${MOTION_H},format=gray,boxblur=1:1`, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
        '-map', '0:v:0', '-an', '-vf', `fps=1,scale=${LIVE_SNAPSHOT_WIDTH}:-2`, '-q:v', '5', '-f', 'image2', '-update', '1', '-atomic_writing', '1', jpgPath,
    ];
}

export class CameraWorker {
    private rec: Supervised | null = null;
    /** olheiro: foto ao vivo + quadros da detecção (sempre ligado) */
    private mot: Supervised | null = null;
    private detector: MotionDetector | null = null;
    private frameBuf: Buffer = Buffer.alloc(0);
    private lastFrameAt = 0;
    private lastGrowthAt = 0;
    private lastSize = -1;
    private lastFile = '';
    private recError: string | null = null;
    private motError: string | null = null;
    private activeEvent: { id: number, startAt: Date } | null = null;
    /** caminhos (relativos) já no índice */
    private indexed = new Set<string>();
    private indexing = false;
    private lastSegmentAt: Date | null = null;
    private keys = { rec: '', watch: '', mot: '' };
    status: CamStatus = { state: 'connecting', recording: false, motion: false, error: null, lastSegmentAt: null };

    constructor(public cfg: CamConfig) { }

    get id() { return this.cfg.id; }
    /** o ffmpeg da gravação está rodando (o arquivo mais novo ainda está aberto) */
    get isRecording() { return !!this.rec?.running; }
    private get dir() { return path.join(recordingsDir(), String(this.cfg.id)); }

    async init() {
        // arquivos dos últimos 3 dias que já estão no índice (o resto do índice não precisa estar na memória)
        const since = new Date(Date.now() - 3 * 86_400_000);
        const rows = await prisma.segment.findMany({ where: { cameraId: this.id, startAt: { gte: since } }, select: { path: true, startAt: true }, orderBy: { startAt: 'desc' } });
        for (const r of rows) this.indexed.add(r.path);
        this.lastSegmentAt = rows[0]?.startAt ?? null;
        await this.repairSegments();
        // movimento que ficou aberto (recorder caiu no meio): fecha. A gravação manual continua (quem para é a pessoa)
        await prisma.event.updateMany({ where: { cameraId: this.id, type: 'motion', endAt: null }, data: { endAt: new Date() } });
        this.apply(this.cfg, true);
    }

    /** aplica uma configuração nova, reiniciando só o que mudou */
    apply(cfg: CamConfig, first = false) {
        this.cfg = cfg;
        const rk = records(cfg) ? recordKey(cfg) : '';
        const wk = watcherKey(cfg);
        const mk = needsMotion(cfg) ? motionKey(cfg) : '';
        if (first || rk !== this.keys.rec) {
            this.keys.rec = rk;
            void this.rec?.stop();
            this.rec = rk ? this.makeRecorder() : null;
            this.rec?.start();
        }
        if (first || mk !== this.keys.mot || wk !== this.keys.watch) {
            this.keys.mot = mk;
            void this.endMotion(this.detector?.flush() ?? null);
            this.detector = mk ? new MotionDetector(cfg.motionSensitivity, cfg.postSeconds * 1000) : null;
        }
        if (first || wk !== this.keys.watch) {
            this.keys.watch = wk;
            void this.mot?.stop();
            this.mot = this.makeWatcher();
            this.mot.start();
        }
    }

    async stop() {
        await Promise.all([this.rec?.stop(), this.mot?.stop()]);
        this.rec = null;
        this.mot = null;
        await this.endMotion(this.detector?.flush() ?? null);
        await this.indexSegments(true);
    }

    // ─── Gravação ───────────────────────────────────────────────────────────

    private ensureDayDirs() {
        // o ffmpeg não cria pastas: a de hoje e a de daqui a 2 h (virada do dia em UTC) já ficam prontas
        for (const d of [new Date(), new Date(Date.now() + 2 * 3600_000)]) fs.mkdirSync(path.join(this.dir, utcDay(d)), { recursive: true });
    }

    private makeRecorder() {
        const input = go2rtcRtsp(streamName(this.id));
        return new Supervised({
            name: `rec${this.id}`,
            env: { TZ: 'UTC' },
            args: async () => {
                const pr = await probe(input).catch(e => { throw new Error(`Sem imagem da câmera: ${(e as Error).message}`); });
                this.ensureDayDirs();
                const c = this.cfg;
                const copyVideo = c.transcode === 'copy' && (pr.video === 'h264' || pr.video === 'hevc');
                const args = [
                    '-hide_banner', '-loglevel', 'warning', '-nostdin', '-fflags', '+genpts+discardcorrupt', '-use_wallclock_as_timestamps', '1',
                    '-rtsp_transport', 'tcp', '-timeout', '10000000',
                ];
                if (!copyVideo) args.push(...ENV.FFMPEG_HWACCEL_ARGS);
                args.push('-i', input, '-map', '0:v:0');
                if (c.recordAudio && pr.audio) args.push('-map', '0:a:0', ...(pr.audio === 'aac' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '64k']));
                else args.push('-an');
                if (copyVideo) {
                    args.push('-c:v', 'copy');
                    if (pr.video === 'hevc') args.push('-tag:v', 'hvc1'); // Safari só toca H.265 em MP4 com a tag hvc1
                } else {
                    args.push('-c:v', ENV.FFMPEG_H264_ENCODER);
                    if (ENV.FFMPEG_H264_ENCODER === 'libx264') args.push('-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p');
                }
                args.push(
                    '-avoid_negative_ts', 'make_zero',
                    '-f', 'segment', '-segment_time', String(ENV.SEGMENT_SECONDS), '-segment_atclocktime', '1', '-reset_timestamps', '1',
                    '-strftime', '1', '-segment_format', 'mp4', '-segment_format_options', 'movflags=+faststart',
                    path.join(this.dir, '%Y-%m-%d', '%H-%M-%S.mp4'),
                );
                LogSystem.debug(261214120101, `gravação: vídeo ${pr.video} ${pr.width}x${pr.height} (${copyVideo ? 'cópia' : 'convertendo para H.264'}), áudio ${c.recordAudio ? (pr.audio ?? 'nenhum') : 'desligado'}`, { cameraId: this.id });
                return args;
            },
            onStart: () => { this.recError = null; },
            onError: msg => {
                this.recError = msg;
                LogSystem.warn(261214120102, `gravação: ${msg}`, { cameraId: this.id });
            },
            onExit: (code, tail) => {
                if (code !== 0 && code !== 255) {
                    this.recError = lastLine(tail) || `ffmpeg saiu (código ${code})`;
                    LogSystem.warn(261214120103, `gravação parou (código ${code}): ${tail}`, { cameraId: this.id });
                }
                void this.indexSegments(true);
            },
        });
    }

    /** arquivo sendo gravado agora (o mais novo da pasta de hoje) cresceu desde a última olhada? */
    private checkGrowth() {
        if (!this.rec?.running) return;
        try {
            const day = path.join(this.dir, utcDay(new Date()));
            const files = fs.readdirSync(day).filter(f => f.endsWith('.mp4')).sort();
            const f = files.at(-1);
            if (!f) return;
            const size = fs.statSync(path.join(day, f)).size;
            if (f !== this.lastFile || size !== this.lastSize) this.lastGrowthAt = Date.now();
            this.lastFile = f;
            this.lastSize = size;
        } catch { /* pasta ainda não existe */ }
    }

    /**
     * Conserta o índice gravado antes de 2026.12.16: arquivos com marca de tempo quebrada entraram "durando" horas e
     * cobriam o dia na linha do tempo (o player tocava sempre o mesmo quadro). O fim de cada um passa a ser o menor
     * entre o fim registrado, a hora em que o arquivo foi escrito e o começo do próximo. Só mexe no que está errado.
     */
    private async repairSegments() {
        const rows = await prisma.segment.findMany({ where: { cameraId: this.id }, select: { id: true, path: true, startAt: true, endAt: true }, orderBy: { startAt: 'asc' } });
        const fixes: { id: number, endAt: Date }[] = [];
        for (const [i, r] of rows.entries()) {
            let limit = rows[i + 1]?.startAt.getTime() ?? Infinity;
            try { limit = Math.min(limit, fs.statSync(path.join(recordingsDir(), r.path)).mtimeMs + 2000); } catch { /* arquivo já apagado */ }
            if (r.endAt.getTime() > limit + 1000) fixes.push({ id: r.id, endAt: new Date(Math.max(r.startAt.getTime() + 1000, limit)) });
        }
        for (let i = 0; i < fixes.length; i += 200) {
            await prisma.$transaction(fixes.slice(i, i + 200).map(f => prisma.segment.update({ where: { id: f.id }, data: { endAt: f.endAt } })));
        }
        if (fixes.length) LogSystem.warn(261216180102, `${fixes.length} trecho(s) com duração errada no índice foram corrigidos`, { cameraId: this.id });
    }

    /** põe no índice os arquivos já fechados. `all`: o ffmpeg parou, então até o mais novo está fechado */
    async indexSegments(all = false) {
        if (this.indexing) return;
        this.indexing = true;
        try {
            const now = new Date();
            const days = [utcDay(new Date(now.getTime() - 86_400_000)), utcDay(now)];
            for (const day of days) {
                const abs = path.join(this.dir, day);
                let files: string[];
                try { files = fs.readdirSync(abs).filter(f => f.endsWith('.mp4')).sort(); } catch { continue; }
                const newest = day === days[1] && !all && this.rec?.running ? files.at(-1) : undefined;
                for (const f of files) {
                    const rel = `${this.id}/${day}/${f}`;
                    if (this.indexed.has(rel) || f === newest) continue;
                    await this.indexOne(rel, path.join(abs, f));
                }
            }
        } catch (e) {
            LogSystem.error(261214120104, `índice das gravações: ${(e as Error).message}`, { cameraId: this.id });
        } finally {
            this.indexing = false;
        }
    }

    private async indexOne(rel: string, abs: string) {
        const start = segmentStart(rel);
        let st: fs.Stats;
        try { st = fs.statSync(abs); } catch { return; }
        if (!start) return;
        const dur = await fileDuration(abs);
        if (!dur) {
            // não abre: só apaga se já é velho (pode ser o arquivo que acabou de fechar e ainda está sendo escrito)
            if (Date.now() - st.mtimeMs > 120_000) {
                fs.rmSync(abs, { force: true });
                this.indexed.add(rel);
                LogSystem.debug(261214120105, `arquivo incompleto descartado: ${rel}`, { cameraId: this.id });
            }
            return;
        }
        const endAt = segmentEnd(start, dur, st.mtimeMs);
        if (endAt.getTime() < start.getTime() + dur * 1000 - 5000) {
            LogSystem.warn(261216180101, `arquivo com marca de tempo quebrada (diz ${Math.round(dur)} s, foi escrito em ${Math.round((st.mtimeMs - start.getTime()) / 1000)} s): usando a hora do arquivo`, { cameraId: this.id });
        }
        const c = this.cfg;
        const [hit, manual] = await Promise.all([
            prisma.event.findFirst({
                where: {
                    cameraId: this.id,
                    type: 'motion',
                    startAt: { lte: new Date(endAt.getTime() + c.postSeconds * 1000) },
                    OR: [{ endAt: null }, { endAt: { gte: new Date(start.getTime() - c.preSeconds * 1000) } }],
                },
                select: { id: true },
            }),
            // dentro de uma gravação manual (aberta ou não): protegido
            prisma.event.findFirst({
                where: { cameraId: this.id, type: 'manual', startAt: { lt: endAt }, OR: [{ endAt: null }, { endAt: { gt: start } }] },
                select: { id: true },
            }),
        ]);
        await prisma.segment.upsert({
            where: { path: rel },
            create: { cameraId: this.id, path: rel, startAt: start, endAt, sizeBytes: st.size, hasMotion: !!hit, keep: !!manual },
            update: { endAt, sizeBytes: st.size, ...(manual ? { keep: true } : {}) },
        });
        this.indexed.add(rel);
        if (!this.lastSegmentAt || start > this.lastSegmentAt) this.lastSegmentAt = start;
    }

    // ─── Movimento ──────────────────────────────────────────────────────────

    private makeWatcher() {
        // sem secundária, "_sub" é a principal repassada pelo próprio go2rtc (mesma conexão com a câmera)
        const input = go2rtcRtsp(streamName(this.id, true));
        return new Supervised({
            name: `mot${this.id}`,
            args: async () => {
                fs.mkdirSync(this.dir, { recursive: true });
                return watcherArgs(input, ENV.MOTION_FPS, path.join(recordingsDir(), liveSnapshotRel(this.id)));
            },
            onStdout: chunk => this.onFrames(chunk),
            onStart: () => { this.motError = null; this.frameBuf = Buffer.alloc(0); },
            onError: msg => { this.motError = msg; },
            onExit: (code, tail) => {
                if (code !== 0 && code !== 255) {
                    this.motError = lastLine(tail) || `ffmpeg saiu (código ${code})`;
                    LogSystem.warn(261214120106, `leitura da imagem secundária parou (código ${code}): ${tail}`, { cameraId: this.id });
                }
                void this.endMotion(this.detector?.flush() ?? null);
            },
        });
    }

    private onFrames(chunk: Buffer) {
        this.frameBuf = this.frameBuf.length ? Buffer.concat([this.frameBuf, chunk]) : chunk;
        while (this.frameBuf.length >= MOTION_FRAME_BYTES) {
            const frame = this.frameBuf.subarray(0, MOTION_FRAME_BYTES);
            this.frameBuf = this.frameBuf.subarray(MOTION_FRAME_BYTES);
            this.lastFrameAt = Date.now();
            const ch = this.detector?.push(frame);
            if (ch?.type === 'start') void this.startMotion(ch);
            else if (ch?.type === 'end') void this.endMotion(ch);
        }
    }

    private async startMotion(ch: MotionChange) {
        const startAt = new Date(ch.at - 2000 / ENV.MOTION_FPS);
        try {
            const ev = await prisma.event.create({ data: { cameraId: this.id, type: 'motion', startAt, score: ch.score } });
            this.activeEvent = { id: ev.id, startAt };
            this.status.motion = true;
            LogSystem.debug(261214120107, `movimento (${(ch.score * 100).toFixed(1)}% da imagem)`, { cameraId: this.id });
            const jpg = await snapshot(streamName(this.id));
            if (jpg) {
                const rel = `${this.id}/events/${ev.id}.jpg`;
                fs.mkdirSync(path.join(this.dir, 'events'), { recursive: true });
                fs.writeFileSync(path.join(recordingsDir(), rel), jpg);
                await prisma.event.update({ where: { id: ev.id }, data: { snapshot: rel } });
            }
        } catch (e) {
            LogSystem.error(261214120108, `evento de movimento: ${(e as Error).message}`, { cameraId: this.id });
        }
    }

    private async endMotion(ch: MotionChange | null) {
        const ev = this.activeEvent;
        this.status.motion = false;
        if (!ch || !ev) return;
        this.activeEvent = null;
        try {
            const endAt = new Date(Math.max(ch.at, ev.startAt.getTime() + 1000));
            await prisma.event.update({ where: { id: ev.id }, data: { endAt, score: ch.score } });
            // trechos já no índice que encostam no movimento (com a margem) ficam marcados
            await prisma.segment.updateMany({
                where: { cameraId: this.id, startAt: { lte: new Date(endAt.getTime() + this.cfg.postSeconds * 1000) }, endAt: { gte: new Date(ev.startAt.getTime() - this.cfg.preSeconds * 1000) } },
                data: { hasMotion: true },
            });
        } catch (e) {
            LogSystem.error(261214120109, `fim do movimento: ${(e as Error).message}`, { cameraId: this.id });
        }
    }

    // ─── Situação (a cada ~5 s) ─────────────────────────────────────────────

    async tick() {
        this.ensureDayDirs();
        this.checkGrowth();
        await this.indexSegments();
        const now = Date.now();
        // quadros pararam de chegar sem o ffmpeg cair (câmera travou): reinicia a leitura
        if (this.mot?.running && this.lastFrameAt && now - this.lastFrameAt > 30_000) {
            LogSystem.warn(261214120110, 'imagem secundária sem quadros há 30 s: reiniciando', { cameraId: this.id });
            this.lastFrameAt = 0;
            void this.mot.stop().then(() => this.mot?.start());
        }
        const recOk = !!this.rec?.running && now - this.lastGrowthAt < 30_000;
        const motOk = !!this.mot?.running && now - this.lastFrameAt < 15_000;
        const wantsRec = !!this.rec;
        // o olheiro roda sempre, mas só é "obrigatório" para a situação quando há detecção de movimento
        const wantsMot = !!this.detector;
        const error = (wantsRec && !recOk ? this.recError : null) ?? (wantsMot && !motOk ? this.motError : null);
        let state: CamStatus['state'];
        if (!wantsRec && !wantsMot) state = 'idle';
        else if ((wantsRec ? recOk : true) && (wantsMot ? motOk : true)) state = 'online';
        else if (error) state = 'error';
        else state = 'connecting';
        // REC = o que está sendo gravado agora vai ficar guardado. No modo "events" o ffmpeg grava sem parar e a limpeza
        // apaga depois o que não teve movimento: aí só é REC durante o movimento (o detector já inclui os segundos depois).
        // Gravação manual: sempre REC. Modo "off" sem manual nem chega aqui com gravação.
        const kept = this.cfg.manual || this.cfg.recordMode !== 'events' || this.status.motion;
        this.status = { state, recording: recOk && kept, motion: this.status.motion, error: state === 'online' ? null : error, lastSegmentAt: this.lastSegmentAt };
    }
}
