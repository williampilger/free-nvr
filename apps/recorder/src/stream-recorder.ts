/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.17 - Gravador de UMA das imagens da câmera (principal ou secundária)
 *
 * Um ffmpeg lê a imagem pela RTSP do go2rtc e grava arquivos de NVR_SEGMENT_SECONDS na pasta da câmera:
 *   principal:  <gravações>/<id>/<AAAA-MM-DD>/<HH-MM-SS>.mp4
 *   secundária: <gravações>/<id>/<AAAA-MM-DD>/<HH-MM-SS>.sd.mp4
 * Os dois formam UMA gravação: a secundária grava sempre que é preciso gravar (rede de segurança: no instante em que a
 * principal falha, ela já está gravando) e o que a principal cobriu dela é apagado depois. Na linha do tempo a
 * principal tem preferência; a secundária aparece como baixa definição.
 *
 * Saúde: o que vale é CHEGAR QUADRO (o ffmpeg pode ficar conectado no go2rtc sem receber nada, e aí "rodando" não quer
 * dizer "gravando"). O tempo gravado vem do -progress do ffmpeg, porque o MP4 só vai para o disco em blocos. healthy() =
 * avançou pelo menos 2 vezes e a última há menos de 5 s. stalled() = rodando há mais de 20 s sem avançar: quem
 * controla reinicia.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Quality, Transcode } from '@nvr/shared';
import ENV from './env';
import { lastLine, probe, Supervised } from './ffmpeg';
import LogSystem from './log';

const pad = (n: number) => String(n).padStart(2, '0');
export const utcDay = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** nomes dos arquivos de cada imagem (dentro da pasta do dia) */
export const FILE_RE: Record<Quality, RegExp> = {
    main: /^\d{2}-\d{2}-\d{2}\.mp4$/,
    sub: /^\d{2}-\d{2}-\d{2}\.sd\.mp4$/,
};
export const qualityOfFile = (name: string): Quality | null => (FILE_RE.main.test(name) ? 'main' : FILE_RE.sub.test(name) ? 'sub' : null);

/** saúde: crescimento recente */
const HEALTHY_MS = 5000;
/** rodando sem crescer por isso: travado */
const STALL_MS = 20_000;

type Opts = {
    cameraId: number;
    quality: Quality;
    /** pasta da câmera */
    dir: string;
    /** RTSP do go2rtc */
    input: string;
    settings: () => { recordAudio: boolean, transcode: Transcode };
    /** o ffmpeg parou (arquivo fechado): reindexar */
    onClosed: () => void;
};

export class StreamRecorder {
    private sup: Supervised;
    private on = false;
    private growths = 0;
    private procStartedAt = 0;
    private outTime = -1;
    private progressTail = '';
    lastGrowthAt = 0;
    error: string | null = null;

    constructor(private o: Opts) {
        const label = o.quality === 'main' ? 'principal' : 'secundária';
        this.sup = new Supervised({
            name: `rec${o.cameraId}${o.quality === 'sub' ? 'sd' : ''}`,
            env: { TZ: 'UTC' },
            args: async () => {
                const pr = await probe(o.input).catch(e => { throw new Error(`Sem imagem ${label}: ${(e as Error).message}`); });
                this.ensureDayDirs();
                const { recordAudio, transcode } = o.settings();
                const copyVideo = transcode === 'copy' && (pr.video === 'h264' || pr.video === 'hevc');
                const args = [
                    // o MP4 só vai para o disco em blocos de ~256 KB (numa secundária leve, vários segundos): quem diz se está
                    // chegando imagem é a contagem de quadros que o ffmpeg informa a cada segundo
                    '-progress', 'pipe:1', '-stats_period', '1',
                    '-hide_banner', '-loglevel', 'warning', '-nostdin', '-fflags', '+genpts+discardcorrupt', '-use_wallclock_as_timestamps', '1',
                    '-rtsp_transport', 'tcp', '-timeout', '10000000',
                ];
                if (!copyVideo) args.push(...ENV.FFMPEG_HWACCEL_ARGS);
                args.push('-i', o.input, '-map', '0:v:0');
                if (recordAudio && pr.audio) args.push('-map', '0:a:0', ...(pr.audio === 'aac' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '64k']));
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
                    path.join(o.dir, '%Y-%m-%d', o.quality === 'sub' ? '%H-%M-%S.sd.mp4' : '%H-%M-%S.mp4'),
                );
                LogSystem.debug(261217100101, `gravação ${label}: vídeo ${pr.video} ${pr.width}x${pr.height} (${copyVideo ? 'cópia' : 'convertendo para H.264'}), áudio ${recordAudio ? (pr.audio ?? 'nenhum') : 'desligado'}`, { cameraId: o.cameraId });
                return args;
            },
            onStdout: (d: Buffer) => this.onProgress(d.toString()),
            onStart: () => {
                this.error = null;
                this.outTime = -1;
                this.progressTail = '';
                this.growths = 0;
                this.lastGrowthAt = 0;
                this.procStartedAt = Date.now();
            },
            onError: msg => {
                this.error = msg;
                LogSystem.warn(261217100102, `gravação ${label}: ${msg}`, { cameraId: o.cameraId });
            },
            onExit: (code, tail) => {
                if (code !== 0 && code !== 255) {
                    this.error = lastLine(tail) || `ffmpeg saiu (código ${code})`;
                    LogSystem.warn(261217100103, `gravação ${label} parou (código ${code}): ${tail}`, { cameraId: o.cameraId });
                }
                o.onClosed();
            },
        });
    }

    get quality() { return this.o.quality; }
    /** quando o ffmpeg atual subiu (0 = nunca) */
    get startedAt() { return this.procStartedAt; }
    /** deveria estar gravando (pedido por quem controla) */
    get wanted() { return this.on; }
    /** processo do ffmpeg de pé (o arquivo mais novo pode estar aberto) */
    get running() { return this.sup.running; }

    start() {
        if (this.on) return;
        this.on = true;
        this.sup.start();
    }

    async stop() {
        if (!this.on) return;
        this.on = false;
        await this.sup.stop();
    }

    /** travou (conectado sem receber nada): derruba e sobe de novo */
    async restart(reason: string) {
        if (!this.on) return;
        LogSystem.warn(261217100104, `gravação ${this.o.quality === 'main' ? 'principal' : 'secundária'} sem crescer: ${reason}. Reconectando`, { cameraId: this.o.cameraId });
        this.error = reason;
        await this.sup.stop();
        if (this.on) this.sup.start();
    }

    ensureDayDirs() {
        // o ffmpeg não cria pastas: a de hoje e a de daqui a 2 h (virada do dia em UTC) já ficam prontas
        for (const d of [new Date(), new Date(Date.now() + 2 * 3600_000)]) fs.mkdirSync(path.join(this.o.dir, utcDay(d)), { recursive: true });
    }

    /** arquivo mais novo desta imagem (nome dentro da pasta do dia de hoje), se houver */
    newestFile(day = utcDay(new Date())): string | undefined {
        try {
            return fs.readdirSync(path.join(this.o.dir, day)).filter(f => FILE_RE[this.o.quality].test(f)).sort().at(-1);
        } catch {
            return undefined;
        }
    }

    /** linhas do -progress: "out_time_us" sobe = chegou imagem e foi gravada (com -c:v copy não vem "frame=") */
    private onProgress(text: string) {
        const lines = (this.progressTail + text).split('\n');
        this.progressTail = lines.pop() ?? '';
        for (const l of lines) {
            const m = /^out_time_us=(\d+)/.exec(l.trim());
            if (!m) continue;
            const n = Number(m[1]);
            if (n > this.outTime) {
                if (this.outTime >= 0 || n > 0) { this.growths++; this.lastGrowthAt = Date.now(); }
                this.outTime = n;
            }
        }
    }

    /** mantido para quem controla chamar a cada ~1 s; a saúde vem do -progress */
    poll(_now: number) { /* nada: ver onProgress */ }

    healthy(now: number) {
        return this.running && this.growths >= 2 && now - this.lastGrowthAt < HEALTHY_MS;
    }

    stalled(now: number) {
        return this.running && now - Math.max(this.procStartedAt, this.lastGrowthAt) > STALL_MS;
    }
}
