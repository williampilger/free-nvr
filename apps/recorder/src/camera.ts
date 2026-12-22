/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Uma câmera no recorder: gravação, índice dos arquivos e detecção de movimento
 *
 * GRAVAÇÃO (2026.12.17): UMA gravação por câmera, sem NENHUM buraco enquanto houver alguma imagem. Dois gravadores
 *   (stream-recorder.ts), um por imagem:
 *   - a secundária grava SEMPRE que é preciso gravar: é a rede de segurança, já gravando no instante em que a
 *     principal falha (ligar só depois de perceber a falha deixaria segundos sem imagem);
 *   - a principal grava quando é preciso alta definição (ver wantsMain);
 *   - o que a principal cobriu é apagado da secundária assim que os dois arquivos fecham (pruneCoveredSub): na
 *     linha do tempo fica uma gravação só, e a secundária aparece apenas onde a principal faltou;
 *   - gravador que fica sem crescer é reconectado (a outra imagem continua gravando).
 *   Modos (streamMode): standard = detecção pela secundária, principal só quando precisa (movimento no modo "só com
 *   movimento", sempre no "gravar sempre"); main_priority = tudo pela principal, secundária de reserva; dual = as duas
 *   abertas, detecção na secundária, gravação na principal. Sem secundária própria: só a principal.
 *   Arquivos de 1 min cortados no relógio, sem recodificar; áudio G.711 vira AAC. Em UTC.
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
 *   - o quadro de análise (640x360 colorido, ~4/s) para o MotionDetector e para a IA (só usado com a detecção ligada).
 *   Ficar sempre ligado também mantém a conexão secundária com a câmera aberta: a grade do ao vivo não reconecta.
 * MOVIMENTO: a gravação começa no primeiro quadro com movimento. A IA (ai.ts) olha o quadro de análise, ~1 vez por
 *   segundo até identificar e depois a cada 3 s, e o Judge (judge.ts) decide se vira evento e com que rótulo (pessoa,
 *   veículo, animal, outro), conforme o que a câmera aceita. Descartado: não vira evento e, no modo "events", os
 *   trechos não ficam (luz, sombra, folhas). A foto do evento é o quadro em que a IA achou o rótulo (a caixa casa com
 *   ela), em <gravações>/<id>/events/<evento>.jpg.
 *   O olheiro lê a imagem preferida do modo e, se ela parar, a outra (e tenta voltar a cada 2 min).
 *   No modo "events", os trechos sem movimento são apagados depois (retention.ts).
 *   2026.12.20: o olheiro avisa o detector quando o ffmpeg reclama da decodificação (quadro estragado por perda de
 *   pacote: ver motion.ts). A IA não tem mais teto de análises enquanto nada foi identificado (só fica mais espaçada):
 *   um movimento falso longo (travada, folhas) gastava as 24 análises e a pessoa que aparecia depois, no mesmo
 *   movimento, nunca era vista: o movimento era descartado e, no modo "events", os trechos apagados.
 * MODO DA DETECÇÃO (2026.12.20): "ai" = a IA decide o que fica (Judge); "simple" = sem IA, todo movimento vira evento.
 * REGISTRO DO MOVIMENTO (2026.12.20, diagnóstico por câmera): o que o detector e a IA viram em cada quadro vai para
 *   <gravações>/<id>/motionlog (motionlog.ts); a web desenha por cima da gravação.
 * MANUAL (2026.12.16): o botão Gravar do ao vivo abre um evento "manual". Enquanto ele está aberto a gravação roda
 *   mesmo no modo "não gravar", e os trechos dentro dele ficam protegidos (keep): a limpeza não apaga.
 * QUEDAS (2026.12.21): sem imagem nenhuma (gravadores e olheiro) por 20 s, a queda vai para a tabela outages
 *   (outage.ts) e aparece listrada na linha do tempo; fecha quando a imagem volta ou a câmera para.
 * DETECÇÃO PARADA (2026.12.21): a gravação seguindo não dizia nada sobre a detecção. A Yoosee ficou horas com o olheiro
 *   sem quadros (a noite toda, e de novo de manhã) e a câmera só aparecia como "conectando": nada disparava e, no modo
 *   "só com movimento", tudo foi apagado. Agora, gravando mas com a detecção sem quadros por DETECTION_STALL_MS, a câmera
 *   fica em erro ("Detecção de movimento parada") e abre uma queda "detection" na linha do tempo.
 *   O olheiro também passou a usar o relógio de chegada (-use_wallclock_as_timestamps), como a gravação desde 2026.12.16:
 *   com a marca de tempo da câmera parada, o filtro fps não soltava quadro nenhum.
 * 2026.12.21 - O olheiro trocando de imagem (a cada 2 min tenta voltar para a preferida) recomeça o fundo do detector:
 *   o fundo aprendido na secundária, comparado com a principal, acendia meia imagem e virava um "movimento" de ~40 s.
 *   E as voltas para a preferida que não dão quadro passam a ser espaçadas (2 -> 4 -> ... 32 min): a Yoosee tentava a
 *   cada 2m16s e ficava ~20 s sem detecção em cada uma.
 * PTZ (2026.12.21): câmera que gira tem um PtzController (ptz.ts). Enquanto ela gira (joystick ou seguindo) e até a
 *   imagem assentar, os quadros não vão para o detector; depois, o fundo recomeça e os objetos parados são esquecidos
 *   (outra posição, outra cena). Seguindo, a IA olha mais vezes (ANALYSIS_TRACK_MS) e cada alvo vai para o controlador.
 * ZONAS, AVISOS E ALARME (2026.12.21): "detectar só nas zonas" vira máscara do detector. Cada coisa identificada num
 *   movimento (ou o movimento em si, sem IA / "outro") vai para o Notifier (notify.ts), que decide aviso ou alarme.
 * VÍDEO DE OUTRA HORA (2026.12.21): a Yoosee mandou na principal a tarde (relógio da imagem 16:59) às 19:17, ao vivo
 *   só na secundária; um arquivo ficou 70 min aberto e a tarde foi parar na noite da linha do tempo.
 *  - a cada 30 s a principal é comparada com a secundária (liveness.ts); "não ao vivo": o que ela grava é descartado
 *    (a secundária cobre), ela é reconectada e o status avisa;
 *  - arquivo que fica aberto mais de 3x SEGMENT_SECONDS: o gravador é reconectado; ao indexar (e no conserto do
 *    índice, ao subir) ele é descartado em vez de entrar com a hora errada.
 * IA (2026.12.21): confere cada objeto contra as manchas do instante (detector.recentObjects), não a caixa que junta
 *   todas; os objetos parados (Stationary) são guardados no banco (`_still:<id>`) e sobrevivem a reinícios.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getInternal, prisma, recordingsDir, setInternal, type OnvifTarget } from '@nvr/db';
import { liveSnapshotRel, streamName, zonesMask, type AlarmRules, type AlertRules, type CameraExtras, type DetectMode, type ObjectLabel, type PtzConfig, type Zone, type Quality, type RecordMode, type StreamMode, type Transcode } from '@nvr/shared';
import { ANALYSIS_FRAME_BYTES, ANALYSIS_H, ANALYSIS_W, objectDetector, type Box } from './ai';
import ENV, { go2rtcRtsp } from './env';
import { fileDuration, lastLine, Supervised } from './ffmpeg';
import LogSystem from './log';
import { Judge, Stationary } from './judge';
import { compareThumbs, grabThumb, LiveCheck } from './liveness';
import { MOTION_GRID, MotionDetector, type MotionChange } from './motion';
import { MotionLogWriter, traceEntry } from './motionlog';
import { DETECTION_STALL_MS, dbOutageStore, OutageTracker } from './outage';
import { forgetAlarmMode, Notifier, type NotifyConfig, type NotifyState } from './notify';
import { PtzController } from './ptz';
import { qualityOfFile, StreamRecorder, utcDay } from './stream-recorder';
import { coveredBy } from './timeline';

export type CamConfig = {
    id: number;
    name: string;
    sourceMain: string;
    sourceSub: string | null;
    recordMode: RecordMode;
    recordAudio: boolean;
    transcode: Transcode;
    streamMode: StreamMode;
    motionEnabled: boolean;
    motionSensitivity: number;
    /** o que vira evento (o resto do movimento é descartado) */
    detectLabels: ObjectLabel[];
    detectMode: DetectMode;
    /** registro do movimento (diagnóstico) */
    motionDebug: boolean;
    preSeconds: number;
    postSeconds: number;
    /** gravação manual em andamento */
    manual: boolean;
    /** PTZ ligado (e onde falar ONVIF com a câmera); null = câmera que não gira */
    ptz: PtzConfig | null;
    ptzTarget: OnvifTarget | null;
    zones: Zone[];
    motionInZonesOnly: boolean;
    alerts: AlertRules | null;
    alarm: AlarmRules | null;
    extras: CameraExtras | null;
    /** JSON do formulário (ConnectionValues): host/usuário/senha para o ONVIF */
    connection: string | null;
};

/** degraded: funcionando com a imagem de reserva (a mensagem diz qual e desde quando) */
export type CamStatus = { state: 'online' | 'connecting' | 'error' | 'idle' | 'degraded', recording: boolean, motion: boolean, error: string | null, lastSegmentAt: Date | null };

/** a câmera tem secundária própria (sem ela, "_sub" é a principal repassada: não serve de reserva) */
export const hasOwnSub = (c: CamConfig) => !!c.sourceSub;
/** imagem preferida para a detecção de movimento */
export const watchPreferred = (c: CamConfig): Quality => (hasOwnSub(c) && c.streamMode !== 'main_priority' ? 'sub' : 'main');
/**
 * Fim de um arquivo gravado: início + duração, mas nunca depois da hora em que o arquivo foi escrito pela última vez
 * (mtime, com 2 s de folga). Marca de tempo quebrada não faz um arquivo de 1 min cobrir horas. Mínimo de 1 s.
 */
export function segmentEnd(start: Date, durSeconds: number, mtimeMs: number): Date {
    const byDur = start.getTime() + durSeconds * 1000;
    const byMtime = mtimeMs + 2000;
    return new Date(Math.max(start.getTime() + 1000, Math.min(byDur, byMtime)));
}

/** fração de [a, b) dentro dos períodos "não ao vivo" (fim null = ainda) */
export function notLiveOverlap(spans: [number, number | null][], a: number, b: number, now = Date.now()): number {
    if (b <= a) return 0;
    let inside = 0;
    for (const [s, e] of spans) inside += Math.max(0, Math.min(b, e ?? now) - Math.max(a, s));
    return Math.min(1, inside / (b - a));
}

/** "3/2026-12-14/13-05-00.mp4" (ou ".sd.mp4", secundária) -> Date (UTC) */
export function segmentStart(rel: string): Date | null {
    const m = /(\d{4})-(\d{2})-(\d{2})[/\\](\d{2})-(\d{2})-(\d{2})(?:\.sd)?\.mp4$/.exec(rel);
    if (!m) return null;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

/** os gravadores só são refeitos quando muda o que eles gravam */
export const recordKey = (c: CamConfig) => JSON.stringify([c.sourceMain, c.sourceSub, c.recordAudio, c.transcode]);
/** grava: modo diferente de "não gravar", ou gravação manual em andamento */
export const records = (c: CamConfig) => c.recordMode !== 'off' || c.manual;
/** o olheiro só reinicia quando muda a fonte que ele lê */
export const watcherKey = (c: CamConfig) => JSON.stringify([c.sourceMain, c.sourceSub, c.streamMode]);
export const motionKey = (c: CamConfig) => JSON.stringify([c.recordMode, c.motionEnabled, c.motionSensitivity, c.postSeconds, c.detectLabels]);
/** no modo "events" a detecção é obrigatória */
export const needsMotion = (c: CamConfig) => c.motionEnabled || c.recordMode === 'events';

export const LIVE_SNAPSHOT_WIDTH = 640;

type Candidate = {
    judge: Judge;
    startAt: Date;
    /** evento no banco (null = ainda não: espera a IA identificar algo que a câmera aceita) */
    eventId: number | null;
    /** criação do evento em andamento */
    creating: Promise<void> | null;
    /** análise em andamento (o fim do movimento espera por ela) */
    inflight: Promise<void> | null;
    nextAt: number;
    /** aviso/alarme já mandados neste movimento */
    notified: NotifyState;
    /** última área que mexeu (para zona do "outro" / sem IA) */
    motionBox: Box | null;
};

/** depois de identificado, máximo de análises por movimento (só procura um rótulo mais importante) */
const MAX_ANALYSES = 24;
/** espera entre análises: as primeiras, rápido; movimento longo sem nada identificado, a cada 3 s, sem teto */
const analysisDelay = (j: Judge) => (j.confirmed || j.analyses >= 10 ? 3000 : 1000);
/** seguindo movimento: a IA olha mais vezes (cada olhada pode virar um passo da câmera) e sem limite de análises */
const ANALYSIS_TRACK_MS = 700;

/** linha do stderr do ffmpeg que indica quadro estragado (perda de pacote, decodificação com erro) */
export const DECODE_TROUBLE = /\[(h264|hevc|h265|mjpeg|rtsp|rtp)\b[^\]]*@|corrupt|conceal|error while decoding|missed \d+ packets|invalid nal|missing picture|could not find ref/i;


/**
 * Argumentos do ffmpeg do olheiro: uma leitura da câmera, duas saídas
 *  1. o quadro de análise (640x360 BGR, proporção mantida com faixa cinza) para o movimento e a IA (stdout)
 *  2. a foto mais recente, 1 por segundo, sobrescrita de forma atômica (o leitor nunca pega o arquivo pela metade)
 */
export function watcherArgs(input: string, motionFps: number, jpgPath: string): string[] {
    return [
        // relógio de chegada (como a gravação): câmera com a marca de tempo parada (Yoosee) fazia o filtro fps não soltar
        // quadro nenhum, e a detecção ficava cega com a gravação rodando
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-fflags', '+genpts', '-use_wallclock_as_timestamps', '1',
        '-rtsp_transport', 'tcp', '-timeout', '10000000', '-i', input,
        '-map', '0:v:0', '-an', '-vf', `fps=${motionFps},scale=${ANALYSIS_W}:${ANALYSIS_H}:force_original_aspect_ratio=decrease,pad=${ANALYSIS_W}:${ANALYSIS_H}:-1:-1:color=0x727272`,
        '-f', 'rawvideo', '-pix_fmt', 'bgr24', 'pipe:1',
        '-map', '0:v:0', '-an', '-vf', `fps=1,scale=${LIVE_SNAPSHOT_WIDTH}:-2`, '-q:v', '5', '-f', 'image2', '-update', '1', '-atomic_writing', '1', jpgPath,
    ];
}

/** quadro de análise (BGR) -> JPEG, pelo ffmpeg. false se falhar */
function encodeJpeg(frame: Uint8Array, file: string): Promise<boolean> {
    return new Promise(resolve => {
        const tmp = `${file}.tmp.jpg`;
        const p = spawn(ENV.FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', `${ANALYSIS_W}x${ANALYSIS_H}`, '-i', 'pipe:0', '-frames:v', '1', '-q:v', '4', tmp], { stdio: ['pipe', 'ignore', 'ignore'] });
        const t = setTimeout(() => p.kill('SIGKILL'), 10_000);
        p.on('error', () => { clearTimeout(t); resolve(false); });
        p.on('close', code => {
            clearTimeout(t);
            try {
                if (code === 0) { fs.renameSync(tmp, file); resolve(true); return; }
            } catch { /* cai no false */ }
            fs.rmSync(tmp, { force: true });
            resolve(false);
        });
        p.stdin.on('error', () => undefined);
        p.stdin.end(frame);
    });
}

export class CameraWorker {
    private recMain: StreamRecorder | null = null;
    private recSub: StreamRecorder | null = null;
    /** a principal mostra o ao vivo? (comparada com a secundária, liveness.ts) */
    private live = new LiveCheck();
    private liveCheckAt = 0;
    private liveChecking = false;
    /** períodos em que a principal não mostrava o ao vivo: arquivos dela nesse tempo são descartados */
    private notLiveSpans: [number, number | null][] = [];
    /** olheiro: foto ao vivo + quadros da detecção (sempre ligado) */
    private mot: Supervised | null = null;
    /** imagem que o olheiro está lendo agora, e desde quando */
    private watchQuality: Quality = 'sub';
    private watchSince = 0;
    private detector: MotionDetector | null = null;
    private frameBuf: Buffer = Buffer.alloc(0);
    private lastFrameAt = 0;
    /** último quadro da detecção, sem zerar quando o olheiro troca de imagem (para "detecção parada desde") */
    private detFrameAt = Date.now();
    private motError: string | null = null;
    /** movimento em andamento: o que a IA viu até agora e o evento (se já existe) */
    private cand: Candidate | null = null;
    /** último quadro de análise (a IA e a foto do evento usam) */
    private lastFrame: Uint8Array | null = null;
    private stationary = new Stationary();
    /** câmera que gira */
    private ptz: PtzController | null = null;
    /** avisos e alarme */
    private notifier: Notifier | null = null;
    /** quadros que não foram para o detector (câmera girando): quando voltar, o fundo recomeça */
    private ptzPaused = false;
    /** trocas seguidas do olheiro sem receber quadro (espera cada vez maior) */
    private watchFailures = 0;
    /** voltas seguidas para a imagem preferida que não deram quadro (espaça as próximas tentativas) */
    private prefFailures = 0;
    /** caminhos (relativos) já no índice */
    private indexed = new Set<string>();
    private indexing = false;
    private lastSegmentAt: Date | null = null;
    private keys = { rec: '', watch: '', mot: '' };
    /** a detecção está ignorando os avisos de quadro estragado (a câmera reclama quase sempre) */
    private ignoringGlitches = false;
    /** registro do movimento (só com cfg.motionDebug) */
    private motionLog: MotionLogWriter | null = null;
    private timer: ReturnType<typeof setInterval> | undefined;
    /** desde quando a principal deveria estar gravando e não está (para a mensagem) */
    private mainDownSince = 0;
    /** desde quando é preciso gravar (carência para "conectando") */
    private recWantedSince = 0;
    private controlling = false;
    /** queda (sem imagem nenhuma) em andamento */
    private outage: OutageTracker;
    /** detecção parada com a gravação rodando */
    private detOutage: OutageTracker;
    status: CamStatus = { state: 'connecting', recording: false, motion: false, error: null, lastSegmentAt: null };

    constructor(public cfg: CamConfig) {
        this.outage = new OutageTracker(dbOutageStore(cfg.id));
        this.detOutage = new OutageTracker(dbOutageStore(cfg.id, 'detection'), Date.now(), DETECTION_STALL_MS);
    }

    get id() { return this.cfg.id; }
    /** algum gravador está rodando (o arquivo mais novo ainda está aberto) */
    get isRecording() { return !!(this.recMain?.running || this.recSub?.running); }
    private get dir() { return path.join(recordingsDir(), String(this.cfg.id)); }
    private get stillKey() { return `_still:${this.cfg.id}` as const; }
    private stillSavedAt = 0;

    /** guarda os objetos parados (no máximo 1x/min) */
    private async saveStationary(now: number, force = false) {
        if (!this.stationary.dirty || (!force && now - this.stillSavedAt < 60_000)) return;
        this.stillSavedAt = now;
        try { await setInternal(this.stillKey, this.stationary.toJSON()); } catch (e) {
            LogSystem.warn(261221213001, `guardar objetos parados: ${(e as Error).message}`, { cameraId: this.id });
        }
    }

    async init() {
        // arquivos dos últimos 3 dias que já estão no índice (o resto do índice não precisa estar na memória)
        const since = new Date(Date.now() - 3 * 86_400_000);
        const rows = await prisma.segment.findMany({ where: { cameraId: this.id, startAt: { gte: since } }, select: { path: true, startAt: true }, orderBy: { startAt: 'desc' } });
        for (const r of rows) this.indexed.add(r.path);
        this.lastSegmentAt = rows[0]?.startAt ?? null;
        // objetos parados (palete, cone, carro na garagem) que a IA já conhece: não recomeçar do zero a cada deploy
        this.stationary = Stationary.fromJSON(await getInternal<unknown>(this.stillKey).catch(() => null));
        this.stillSavedAt = Date.now();
        await this.repairSegments();
        // movimento que ficou aberto (recorder caiu no meio): fecha. A gravação manual continua (quem para é a pessoa)
        await prisma.event.updateMany({ where: { cameraId: this.id, type: 'motion', endAt: null }, data: { endAt: new Date() } });
        this.apply(this.cfg, true);
        // a decisão de qual imagem grava é a cada segundo: troca rápida, sem depender do tick de 5 s
        this.timer = setInterval(() => void this.control(), 1000);
    }

    /** aplica uma configuração nova, refazendo só o que mudou */
    apply(cfg: CamConfig, first = false) {
        this.cfg = cfg;
        const rk = recordKey(cfg);
        const wk = watcherKey(cfg);
        const mk = needsMotion(cfg) ? motionKey(cfg) : '';
        if (first || rk !== this.keys.rec) {
            this.keys.rec = rk;
            void this.recMain?.stop();
            void this.recSub?.stop();
            this.recMain = this.makeRecorder('main');
            this.recSub = hasOwnSub(cfg) ? this.makeRecorder('sub') : null;
        }
        if (first || mk !== this.keys.mot || wk !== this.keys.watch) {
            this.keys.mot = mk;
            void this.endMotion(this.detector?.flush() ?? null);
            this.detector = mk ? new MotionDetector(cfg.motionSensitivity, cfg.postSeconds * 1000) : null;
            this.detFrameAt = Date.now();
        }
        this.detector?.setMask(cfg.motionInZonesOnly && cfg.zones.length ? zonesMask(cfg.zones, MOTION_GRID.w, MOTION_GRID.h) : null);
        const nc: NotifyConfig = { name: cfg.name, zones: cfg.zones, alerts: cfg.alerts, alarm: cfg.alarm, extras: cfg.extras, camera: { id: cfg.id, connection: cfg.connection, sourceMain: cfg.sourceMain } };
        forgetAlarmMode();
        if (this.notifier) this.notifier.update(nc);
        else this.notifier = new Notifier(this.id, nc);
        if (first || wk !== this.keys.watch) {
            this.keys.watch = wk;
            this.startWatcher(watchPreferred(cfg));
        }
        if (cfg.ptz && cfg.ptzTarget) {
            if (this.ptz) this.ptz.update(cfg.ptz, cfg.ptzTarget);
            else {
                this.ptz = new PtzController(this.id, cfg.ptz, cfg.ptzTarget, () => !!this.cand);
                this.ptz.start();
            }
        } else if (this.ptz) {
            void this.ptz.stop();
            this.ptz = null;
        }
        if (cfg.motionDebug) this.motionLog ??= new MotionLogWriter(this.id);
        else if (this.motionLog) { void this.motionLog.close(); this.motionLog = null; }
        void this.control();
    }

    async stop() {
        clearInterval(this.timer);
        await this.ptz?.stop();
        this.ptz = null;
        await Promise.all([this.recMain?.stop(), this.recSub?.stop(), this.mot?.stop()]);
        this.recMain = null;
        this.recSub = null;
        this.mot = null;
        await this.endMotion(this.detector?.flush() ?? null);
        await this.motionLog?.close();
        await this.indexSegments(true);
        await this.outage.close().catch(e => LogSystem.error(261221100101, `fechar a queda da câmera: ${(e as Error).message}`, { cameraId: this.id }));
        await this.detOutage.close().catch(e => LogSystem.error(261221111001, `fechar a queda da detecção: ${(e as Error).message}`, { cameraId: this.id }));
    }

    // ─── Gravação: qual imagem grava ────────────────────────────────────────

    private makeRecorder(quality: Quality) {
        return new StreamRecorder({
            cameraId: this.id,
            quality,
            dir: this.dir,
            input: go2rtcRtsp(streamName(this.id, quality === 'sub')),
            settings: () => ({ recordAudio: this.cfg.recordAudio, transcode: this.cfg.transcode }),
            onClosed: () => void this.indexSegments(),
        });
    }

    /** é preciso gravar alguma coisa agora */
    private wantsRecording() {
        return records(this.cfg);
    }

    /**
     * É preciso a imagem principal agora. No modo standard, a principal só é chamada quando a gravação importa em alta
     * definição: gravar sempre, gravação manual, ou movimento acontecendo (o detector já inclui os segundos depois).
     */
    private wantsMain() {
        const c = this.cfg;
        if (!this.wantsRecording()) return false;
        if (!hasOwnSub(c) || c.streamMode !== 'standard') return true;
        return c.recordMode === 'continuous' || c.manual || this.status.motion;
    }

    /**
     * A cada segundo: secundária gravando sempre que é preciso gravar; principal quando é pedida; travados
     * (rodando sem crescer) reconectados. Sem secundária própria, a principal grava sempre que é preciso gravar.
     */
    async control() {
        if (this.controlling) return;
        this.controlling = true;
        try {
            const now = Date.now();
            const main = this.recMain;
            const sub = this.recSub;
            main?.poll(now);
            sub?.poll(now);
            const wantRec = this.wantsRecording();
            const wantMain = this.wantsMain();
            if (wantRec && !this.recWantedSince) this.recWantedSince = now;
            if (!wantRec) this.recWantedSince = 0;

            const mainOk = !!main?.healthy(now);

            // secundária: rede de segurança, sempre que é preciso gravar
            if (sub) {
                if (wantRec) sub.start();
                else await sub.stop();
            }
            // principal: quando é pedida
            if (main) {
                if (wantMain) main.start();
                else await main.stop();
            }
            // travados
            if (main?.stalled(now)) await main.restart('nenhum dado novo há 20 s');
            if (sub?.stalled(now)) await sub.restart('nenhum dado novo há 20 s');
            // chega dado, mas o arquivo não fecha (sem quadro-chave, vídeo fora do normal): recomeça
            for (const r of [main, sub]) {
                const open = r?.running ? r.newestFile() : undefined;
                const st = open ? segmentStart(`${utcDay(new Date(now))}/${open}`) : null;
                if (r && st && st.getTime() >= r.startedAt - 2000 && now - st.getTime() > (3 * ENV.SEGMENT_SECONDS + 30) * 1000) {
                    await r.restart(`arquivo aberto há ${Math.round((now - st.getTime()) / 60_000)} min (devia fechar a cada ${ENV.SEGMENT_SECONDS} s)`);
                }
            }

            // desde quando a principal está faltando (só conta quando ela é pedida)
            if (wantMain && !mainOk) { if (!this.mainDownSince) this.mainDownSince = now; } else this.mainDownSince = 0;

            this.controlWatcher(now);
        } catch (e) {
            LogSystem.error(261217100201, `controle da gravação: ${(e as Error).message}`, { cameraId: this.id });
        } finally {
            this.controlling = false;
        }
    }

    /**
     * Conserta o índice gravado antes de 2026.12.16: arquivos com marca de tempo quebrada entraram "durando" horas e
     * cobriam o dia na linha do tempo (o player tocava sempre o mesmo quadro). O fim de cada um passa a ser o menor
     * entre o fim registrado, a hora em que o arquivo foi escrito e o começo do próximo. Só mexe no que está errado.
     * E o que, mesmo assim, cobre muito mais que um arquivo deveria (vídeo de outra hora) é descartado.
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
        // 2026.12.21: arquivo que ficou aberto muito mais que SEGMENT_SECONDS tem vídeo de outra hora (a Yoosee mandou
        // na principal a tarde por cima da noite). Sai do índice e do disco; os protegidos (gravação manual) ficam
        const maxMs = (3 * ENV.SEGMENT_SECONDS + 30) * 1000;
        const fixed = new Map(fixes.map(f => [f.id, f.endAt]));
        const bad = rows.filter(r => (fixed.get(r.id) ?? r.endAt).getTime() - r.startAt.getTime() > maxMs);
        const kept = bad.length ? new Set((await prisma.segment.findMany({ where: { id: { in: bad.map(b => b.id) }, keep: true }, select: { id: true } })).map(k => k.id)) : new Set<number>();
        for (const b of bad.filter(r => !kept.has(r.id))) {
            fs.rmSync(path.join(recordingsDir(), b.path), { force: true });
            await prisma.segment.delete({ where: { id: b.id } }).catch(() => { /* já foi */ });
            LogSystem.warn(261221214005, `gravação descartada ${b.path}: cobria ${Math.round((b.endAt.getTime() - b.startAt.getTime()) / 60_000)} min (devia ter ${ENV.SEGMENT_SECONDS} s): vídeo de outra hora`, { cameraId: this.id });
        }
    }

    /** põe no índice os arquivos já fechados. `all`: os gravadores pararam, então até os mais novos estão fechados */
    async indexSegments(all = false) {
        if (this.indexing) return;
        this.indexing = true;
        try {
            const now = new Date();
            const today = utcDay(now);
            const days = [utcDay(new Date(now.getTime() - 86_400_000)), today];
            // o arquivo mais novo de cada gravador que está rodando ainda está aberto
            const open = new Set<string>();
            if (!all) {
                for (const r of [this.recMain, this.recSub]) {
                    const f = r?.running ? r.newestFile(today) : undefined;
                    if (f) open.add(`${today}/${f}`);
                }
            }
            for (const day of days) {
                const abs = path.join(this.dir, day);
                let files: string[];
                try { files = fs.readdirSync(abs).filter(f => qualityOfFile(f) !== null).sort(); } catch { continue; }
                for (const f of files) {
                    const rel = `${this.id}/${day}/${f}`;
                    if (this.indexed.has(rel) || open.has(`${day}/${f}`)) continue;
                    await this.indexOne(rel, path.join(abs, f));
                }
            }
        } catch (e) {
            LogSystem.error(261214120104, `índice das gravações: ${(e as Error).message}`, { cameraId: this.id });
        } finally {
            this.indexing = false;
        }
    }

    /** arquivo que não pode entrar na linha do tempo: apaga (a secundária cobre o período) */
    private discard(rel: string, abs: string, why: string) {
        fs.rmSync(abs, { force: true });
        this.indexed.add(rel);
        LogSystem.warn(261221214001, `gravação descartada ${rel}: ${why}`, { cameraId: this.id });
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
        // arquivo que não fechou no tempo (deveria fechar a cada SEGMENT_SECONDS): a câmera mandou algo fora do normal
        // (vídeo velho, sem quadro-chave). O que tem dentro não é do horário do nome: fora da linha do tempo
        const openSeconds = (st.mtimeMs - start.getTime()) / 1000;
        const maxSeconds = 3 * ENV.SEGMENT_SECONDS + 30;
        if (dur > maxSeconds && openSeconds > maxSeconds) {
            this.discard(rel, abs, `ficou aberto ${Math.round(openSeconds / 60)} min e diz durar ${Math.round(dur / 60)} min (devia fechar a cada ${ENV.SEGMENT_SECONDS} s): a câmera mandou imagem fora do normal`);
            return;
        }
        if (qualityOfFile(path.basename(rel)) === 'main' && notLiveOverlap(this.notLiveSpans, start.getTime(), start.getTime() + dur * 1000) > 0.5) {
            this.discard(rel, abs, 'gravado enquanto a principal não mostrava o ao vivo (diferente da secundária)');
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
            create: { cameraId: this.id, path: rel, startAt: start, endAt, sizeBytes: st.size, hasMotion: !!hit, keep: !!manual, quality: qualityOfFile(path.basename(rel)) ?? 'main' },
            update: { endAt, sizeBytes: st.size, ...(manual ? { keep: true } : {}) },
        });
        this.indexed.add(rel);
        if (!this.lastSegmentAt || start > this.lastSegmentAt) this.lastSegmentAt = start;
    }

    /**
     * Apaga da secundária o que a principal cobriu (os dois já fechados e no índice). Coberto = a união dos arquivos
     * da principal cobre o arquivo da secundária inteiro (folga de 1 s nas pontas e nas emendas). Arquivo da secundária
     * cobrindo um pedaço que a principal não tem fica: é o que preenche a falha.
     */
    private async pruneCoveredSub() {
        if (!this.recSub) return;
        try {
            const since = new Date(Date.now() - 6 * 3600_000);
            const subs = await prisma.segment.findMany({ where: { cameraId: this.id, quality: 'sub', startAt: { gte: since } }, orderBy: { startAt: 'asc' }, take: 500 });
            for (const s of subs) {
                const mains = await prisma.segment.findMany({
                    where: { cameraId: this.id, quality: 'main', startAt: { lt: new Date(s.endAt.getTime() + 3000) }, endAt: { gt: new Date(s.startAt.getTime() - 3000) } },
                    orderBy: { startAt: 'asc' }, select: { startAt: true, endAt: true },
                });
                if (!coveredBy(s.startAt.getTime(), s.endAt.getTime(), mains.map(m => [m.startAt.getTime(), m.endAt.getTime()]))) continue;
                fs.rmSync(path.join(recordingsDir(), s.path), { force: true });
                await prisma.segment.delete({ where: { id: s.id } }).catch(() => { });
            }
        } catch (e) {
            LogSystem.error(261217100301, `limpeza da secundária coberta: ${(e as Error).message}`, { cameraId: this.id });
        }
    }

    // ─── Movimento ──────────────────────────────────────────────────────────

    /** liga o olheiro na imagem pedida (sem secundária própria, só existe a principal) */
    private startWatcher(q: Quality) {
        const quality: Quality = hasOwnSub(this.cfg) ? q : 'main';
        void this.mot?.stop();
        this.watchQuality = quality;
        this.watchSince = Date.now();
        this.lastFrameAt = 0;
        // outra imagem (ou a mesma reconectada): o fundo aprendido não vale mais
        this.detector?.rebase();
        this.mot = this.makeWatcher(quality);
        this.mot.start();
    }

    /**
     * O olheiro precisa de quadros: se a imagem que ele lê parar, passa para a outra (se houver) ou reconecta.
     * Espera 15 s na primeira vez e dobra a cada troca sem sucesso (até 2 min): com a câmera ou o go2rtc fora, tentar
     * de novo a cada poucos segundos abre uma sessão nova na câmera a cada vez, e câmera barata tem poucas sessões —
     * as presas de antes não expiram e ela fica recusando tudo. Volta a 15 s assim que chega um quadro.
     * Na imagem de reserva, tenta voltar para a preferida a cada 2 min, espaçando enquanto ela não ficar de pé.
     */
    private controlWatcher(now: number) {
        if (!this.mot) return;
        const pref = watchPreferred(this.cfg);
        const other: Quality = this.watchQuality === 'main' ? 'sub' : 'main';
        if (this.lastFrameAt > this.watchSince) {
            this.watchFailures = 0;
            // a preferida só "voltou" se ficou de pé por 1 min (a Yoosee manda uns quadros e trava de novo)
            if (this.watchQuality === pref && this.lastFrameAt - this.watchSince > 60_000) this.prefFailures = 0;
        }
        const silentFor = now - Math.max(this.watchSince, this.lastFrameAt);
        const wait = Math.min(120_000, 15_000 * 2 ** this.watchFailures);
        if (silentFor > wait) {
            const next = hasOwnSub(this.cfg) ? other : 'main';
            this.watchFailures = Math.min(this.watchFailures + 1, 8);
            if (this.watchQuality === pref && next !== pref) this.prefFailures = Math.min(this.prefFailures + 1, 4);
            LogSystem.warn(261214120110, `detecção sem quadros da imagem ${this.watchQuality === 'main' ? 'principal' : 'secundária'} há ${Math.round(silentFor / 1000)} s: passando para a ${next === 'main' ? 'principal' : 'secundária'} (próxima troca em até ${Math.round(Math.min(120_000, 15_000 * 2 ** this.watchFailures) / 1000)} s)`, { cameraId: this.id });
            this.startWatcher(next);
            return;
        }
        // volta para a preferida: a cada 2 min, espaçando (4, 8, 16, 32 min) enquanto ela seguir sem dar quadro. Cada
        // tentativa frustrada deixa a detecção ~20 s sem imagem
        if (this.watchQuality !== pref && now - this.watchSince > 120_000 * 2 ** this.prefFailures) this.startWatcher(pref);
    }

    private makeWatcher(quality: Quality) {
        const input = go2rtcRtsp(streamName(this.id, quality === 'sub'));
        const label = quality === 'main' ? 'principal' : 'secundária';
        return new Supervised({
            name: `mot${this.id}`,
            args: async () => {
                fs.mkdirSync(this.dir, { recursive: true });
                return watcherArgs(input, ENV.MOTION_FPS, path.join(recordingsDir(), liveSnapshotRel(this.id)));
            },
            onStdout: chunk => this.onFrames(chunk),
            onStderrLine: line => { if (DECODE_TROUBLE.test(line)) this.detector?.glitch(); },
            onStart: () => { this.motError = null; this.frameBuf = Buffer.alloc(0); this.detector?.rebase(); },
            onError: msg => { this.motError = msg; },
            onExit: (code, tail) => {
                if (code !== 0 && code !== 255) {
                    this.motError = lastLine(tail) || `ffmpeg saiu (código ${code})`;
                    LogSystem.warn(261214120106, `leitura da imagem ${label} (detecção) parou (código ${code}): ${tail}`, { cameraId: this.id });
                }
                void this.endMotion(this.detector?.flush() ?? null);
            },
        });
    }

    private onFrames(chunk: Buffer) {
        this.frameBuf = this.frameBuf.length ? Buffer.concat([this.frameBuf, chunk]) : chunk;
        while (this.frameBuf.length >= ANALYSIS_FRAME_BYTES) {
            // cópia: o quadro fica guardado para a IA e a foto (o buffer de leitura é reaproveitado)
            const frame = Uint8Array.prototype.slice.call(this.frameBuf, 0, ANALYSIS_FRAME_BYTES);
            this.frameBuf = this.frameBuf.subarray(ANALYSIS_FRAME_BYTES);
            this.lastFrameAt = Date.now();
            this.detFrameAt = this.lastFrameAt;
            this.lastFrame = frame;
            // câmera girando (ou assentando): a imagem toda muda, não é movimento
            if (this.ptz?.busy(this.lastFrameAt)) {
                this.ptzPaused = true;
                continue;
            }
            if (this.ptzPaused) {
                this.ptzPaused = false;
                this.detector?.rebase();
                // girou: o que estava parado agora está em outro lugar da imagem
                this.stationary = new Stationary();
                this.stationary.dirty = true;
            }
            const ch = this.detector?.push(frame, this.lastFrameAt);
            if (this.cand && this.detector?.box) this.cand.motionBox = this.detector.box;
            // seguir sem IA ("qualquer movimento"): a área que mexeu
            if (this.ptz?.tracking && this.detector?.isActive && this.detector.box) void this.ptz.track('motion', this.detector.box, this.lastFrameAt);
            if (this.motionLog && this.detector?.trace) this.motionLog.add(traceEntry(this.detector.trace));
            if (ch?.type === 'start') void this.startMotion(ch);
            else if (ch?.type === 'end') void this.endMotion(ch);
        }
        if (this.cand) this.analyze();
    }

    private async startMotion(ch: Extract<MotionChange, { type: 'start' }>) {
        const startAt = new Date(ch.at - 2000 / ENV.MOTION_FPS);
        const judge = new Judge(this.cfg.detectLabels, this.aiOn());
        const c: Candidate = { judge, startAt, eventId: null, creating: null, inflight: null, nextAt: 0, notified: { alerted: false, alarmed: false }, motionBox: ch.box };
        this.cand = c;
        // grava JÁ (a IA decide depois se fica): no modo standard a principal é chamada agora
        this.status.motion = true;
        void this.control();
        LogSystem.debug(261214120107, `movimento (${(ch.score * 100).toFixed(1)}% da imagem)`, { cameraId: this.id });
        if (judge.earlyEvent) await this.ensureEvent(c, null, this.lastFrame, ch.score);
        // sem IA (modo simples ou IA fora): o próprio movimento já é o "outro"
        if (!judge.aiOn) void this.notifier?.seen(c.notified, 'other', ch.box, c.startAt, c.eventId);
        this.analyze();
    }

    /** pede uma análise à IA (se é a hora e não há outra em andamento) */
    private analyze() {
        const c = this.cand;
        const frame = this.lastFrame;
        const frameAt = this.lastFrameAt;
        const tracking = !!this.ptz?.tracking;
        if (!c || !c.judge.aiOn || c.inflight || !frame || Date.now() < c.nextAt || (!tracking && c.judge.confirmed && c.judge.analyses >= MAX_ANALYSES)) return;
        if (this.ptz?.busy()) return;
        const box = this.detector?.box ?? null;
        c.inflight = (async () => {
            const dets = await objectDetector.detect(this.id, frame, box);
            const now = Date.now();
            if (!dets) { c.nextAt = now + 500; return; }
            this.motionLog?.addAi(frameAt, dets);
            // as manchas de perto do quadro analisado; sem elas (ex.: quadro antigo), a caixa que junta tudo
            const blobs = this.detector?.recentObjects(frameAt) ?? [];
            const better = c.judge.add(dets, blobs.length ? blobs : box, this.stationary, now);
            c.nextAt = now + (tracking ? ANALYSIS_TRACK_MS : analysisDelay(c.judge));
            if (tracking) {
                // o alvo mais confiável entre os tipos que a câmera segue (objeto parado, como o cone, não)
                const targets: readonly string[] = this.cfg.ptz?.track.targets ?? [];
                const best = dets.filter(d => targets.includes(d.label) && !this.stationary.isStill(d, now)).sort((a, b) => b.score - a.score)[0];
                if (best) void this.ptz?.track(best.label, best.box, frameAt);
            }
            if (better) {
                LogSystem.debug(261219090104, `identificado: ${better.label} (${(better.score * 100).toFixed(0)}%)`, { cameraId: this.id });
                if (c.eventId === null) await this.ensureEvent(c, better, frame, 0);
                else await this.labelEvent(c, better, frame);
                void this.notifier?.seen(c.notified, better.label, better.box, c.startAt, c.eventId);
            }
        })().catch(e => {
            LogSystem.warn(261219090105, `análise do movimento: ${(e as Error).message}`, { cameraId: this.id });
        }).finally(() => { c.inflight = null; });
    }

    /** cria o evento do movimento (uma vez só), com a foto do quadro */
    private async ensureEvent(c: Candidate, best: { label: ObjectLabel, box: Box } | null, frame: Uint8Array | null, score: number) {
        if (c.eventId !== null) return;
        if (c.creating) { await c.creating; return; }
        c.creating = (async () => {
            try {
                const ev = await prisma.event.create({
                    data: { cameraId: this.id, type: 'motion', startAt: c.startAt, score, label: best?.label ?? null, box: best ? JSON.stringify(best.box) : null },
                });
                c.eventId = ev.id;
                const rel = await this.saveSnapshot(ev.id, frame);
                if (rel) await prisma.event.update({ where: { id: ev.id }, data: { snapshot: rel } });
            } catch (e) {
                LogSystem.error(261214120108, `evento de movimento: ${(e as Error).message}`, { cameraId: this.id });
            }
        })();
        await c.creating;
    }

    /** rótulo melhor apareceu: atualiza o evento e a foto (para a caixa casar com ela) */
    private async labelEvent(c: Candidate, best: { label: ObjectLabel, box: Box }, frame: Uint8Array) {
        if (c.creating) await c.creating;
        if (c.eventId === null) return;
        try {
            const rel = await this.saveSnapshot(c.eventId, frame);
            await prisma.event.update({ where: { id: c.eventId }, data: { label: best.label, box: JSON.stringify(best.box), ...(rel ? { snapshot: rel } : {}) } });
        } catch (e) {
            LogSystem.warn(261219090106, `rótulo do evento: ${(e as Error).message}`, { cameraId: this.id });
        }
    }

    /** foto do evento: o quadro de análise em JPEG (ou, sem ele, a foto ao vivo) */
    private async saveSnapshot(eventId: number, frame: Uint8Array | null): Promise<string | null> {
        const rel = `${this.id}/events/${eventId}.jpg`;
        const abs = path.join(recordingsDir(), rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        if (frame && await encodeJpeg(frame, abs)) return rel;
        const live = path.join(recordingsDir(), liveSnapshotRel(this.id));
        if (!fs.existsSync(live)) return null;
        fs.copyFileSync(live, abs);
        return rel;
    }

    private async endMotion(ch: MotionChange | null) {
        const c = this.cand;
        this.status.motion = false;
        if (!ch || !c) return;
        this.cand = null;
        // a análise que estava rodando ainda conta (movimento curto: às vezes é a única)
        await c.inflight;
        if (c.creating) await c.creating;
        const v = c.judge.verdict(ch.type === 'end' ? ch : undefined);
        try {
            if (!v.keep) {
                if (c.eventId !== null) {
                    await prisma.event.delete({ where: { id: c.eventId } }).catch(() => undefined);
                    fs.rmSync(path.join(this.dir, 'events', `${c.eventId}.jpg`), { force: true });
                }
                const seen = Object.keys(v.labels).join(', ') || 'nada';
                this.motionLog?.mark(ch.at, 'd');
                LogSystem.debug(261219090107, v.short ? 'movimento descartado (curto demais e a IA não identificou nada)' : `movimento descartado (a IA viu: ${seen})`, { cameraId: this.id });
                return;
            }
            // só chega aqui sem evento quando ele não foi criado antes (sem IA): foto do último quadro, sem caixa
            if (c.eventId === null) await this.ensureEvent(c, null, this.lastFrame, ch.score);
            if (c.eventId === null) return;
            const endAt = new Date(Math.max(ch.at, c.startAt.getTime() + 1000));
            await prisma.event.update({
                where: { id: c.eventId },
                // a caixa fica a que foi gravada com a foto (mesmo quadro)
                data: { endAt, score: ch.score, label: v.label, labels: Object.keys(v.labels).length ? JSON.stringify(v.labels) : null },
            });
            // "outro" (a IA não identificou nada, mas o movimento ficou): avisa agora, pela área que mexeu
            if (v.label === 'other' && c.judge.aiOn) void this.notifier?.seen(c.notified, 'other', c.motionBox, c.startAt, c.eventId);
            // trechos já no índice que encostam no movimento (com a margem) ficam marcados
            await prisma.segment.updateMany({
                where: { cameraId: this.id, startAt: { lte: new Date(endAt.getTime() + this.cfg.postSeconds * 1000) }, endAt: { gte: new Date(c.startAt.getTime() - this.cfg.preSeconds * 1000) } },
                data: { hasMotion: true },
            });
        } catch (e) {
            LogSystem.error(261214120109, `fim do movimento: ${(e as Error).message}`, { cameraId: this.id });
        }
    }

    /** a IA decide o movimento desta câmera (modo inteligente, com a IA carregada) */
    private aiOn() {
        return this.cfg.detectMode === 'ai' && ENV.AI && objectDetector.available;
    }

    // ─── Situação (a cada ~5 s) ─────────────────────────────────────────────

    /**
     * A cada 30 s, com principal e secundária chegando: as duas mostram a mesma cena? (liveness.ts). Principal "não ao
     * vivo": o que ela grava é descartado (a secundária cobre) e ela é reconectada.
     */
    private async checkLive(now: number) {
        const c = this.cfg;
        if (this.liveChecking || now - this.liveCheckAt < 30_000 || !hasOwnSub(c) || !this.live.usable) return;
        const subLive = !!this.recSub?.healthy(now) || (!!this.mot?.running && this.watchQuality === 'sub' && now - this.lastFrameAt < 15_000);
        if (!this.recMain?.healthy(now) || !subLive || this.ptz?.busy(now)) return;
        this.liveChecking = true;
        this.liveCheckAt = now;
        try {
            const [a, b] = await Promise.all([grabThumb(go2rtcRtsp(streamName(this.id, false))), grabThumb(go2rtcRtsp(streamName(this.id, true)))]);
            if (!a || !b || this.ptz?.busy()) return;
            const before = this.live.state;
            const corr = compareThumbs(a, b);
            const st = this.live.add(corr);
            if (st === 'notLive' && before !== 'notLive') {
                // desde a primeira conferência diferente desta sequência
                const since = Date.now() - (this.live.badStreak - 1) * 30_000 - 30_000;
                this.notLiveSpans.push([since, null]);
                if (this.notLiveSpans.length > 50) this.notLiveSpans.shift();
                LogSystem.warn(261221214002, `a imagem principal não mostra o ao vivo (parecença com a secundária ${corr.toFixed(2)}): descartando o que ela grava e gravando pela secundária`, { cameraId: this.id });
                await this.recMain?.restart('imagem principal diferente da secundária (não é o ao vivo)');
            } else if (st === 'live' && before === 'notLive') {
                const span = this.notLiveSpans.at(-1);
                if (span) span[1] = Date.now();
                LogSystem.info(261221214003, `a imagem principal voltou a mostrar o ao vivo (parecença ${corr.toFixed(2)})`, { cameraId: this.id });
            }
        } catch (e) {
            LogSystem.warn(261221214004, `conferir a imagem principal: ${(e as Error).message}`, { cameraId: this.id });
        } finally {
            this.liveChecking = false;
        }
    }

    async tick() {
        // o ffmpeg não cria pastas e roda por dias: a de amanhã (UTC) tem que existir antes da virada
        this.recMain?.ensureDayDirs();
        await this.control();
        await this.indexSegments();
        await this.pruneCoveredSub();
        const now = Date.now();
        await this.saveStationary(now);
        void this.checkLive(now);
        const hhmm = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const main = this.recMain;
        const sub = this.recSub;
        const mainOk = !!main?.healthy(now);
        const subOk = !!sub?.healthy(now);
        const recordingNow = mainOk || subOk;
        const wantRec = this.wantsRecording();
        const wantMain = this.wantsMain();
        const wantsMot = !!this.detector;
        const motOk = !!this.mot?.running && now - this.lastFrameAt < 15_000;
        // gravando, mas a detecção sem quadros há muito tempo: nada dispara (e no modo "events" tudo é apagado)
        const detStalled = wantsMot && recordingNow && !motOk && now - this.detFrameAt >= DETECTION_STALL_MS;
        const watchOnBackup = this.watchQuality !== watchPreferred(this.cfg);
        const ign = !!this.detector?.ignoringGlitches;
        if (ign !== this.ignoringGlitches) {
            this.ignoringGlitches = ign;
            if (ign) LogSystem.warn(261220100101, 'a imagem da detecção chega com erro de decodificação quase sempre (perda de pacotes?): os quadros estragados deixam de ser descartados e podem gerar alarme falso', { cameraId: this.id });
            else LogSystem.info(261220100102, 'imagem da detecção voltou ao normal: quadros estragados voltam a ser descartados', { cameraId: this.id });
        }

        let state: CamStatus['state'] = 'online';
        let error: string | null = null;
        if (!wantRec && !wantsMot) {
            state = 'idle';
        } else if (wantRec && !recordingNow) {
            if (now - this.recWantedSince < 20_000) state = 'connecting';
            else {
                state = 'error';
                const why = [`principal: ${main?.error ?? 'sem imagem'}`, sub ? `secundária: ${sub.error ?? 'sem imagem'}` : null].filter(Boolean).join('; ');
                error = `Sem imagem para gravar (${why})`;
            }
        } else if (detStalled) {
            state = 'error';
            error = `Detecção de movimento parada desde ${hhmm(this.detFrameAt)}: a câmera grava, mas nenhum movimento é detectado${this.motError ? ` (${this.motError})` : ''}`;
        } else if (this.live.state === 'notLive' && subOk) {
            state = 'degraded';
            error = `A imagem principal não está mostrando o ao vivo (diferente da secundária desde ${hhmm(this.notLiveSpans.at(-1)?.[0] ?? now)}; reprodução de gravações aberta no app da câmera?). Gravando pela secundária`;
        } else if (wantMain && !mainOk && subOk && this.mainDownSince && now - this.mainDownSince > 8000) {
            state = 'degraded';
            error = `Gravando a imagem secundária: a principal está sem imagem desde ${hhmm(this.mainDownSince)}${main?.error ? ` (${main.error})` : ''}`;
        } else if (wantsMot && !motOk) {
            state = this.motError ? 'error' : 'connecting';
            error = this.motError ? `Detecção de movimento: ${this.motError}` : null;
        } else if (wantsMot && watchOnBackup) {
            state = 'degraded';
            error = `Detecção pela imagem ${this.watchQuality === 'main' ? 'principal' : 'secundária'}: a ${this.watchQuality === 'main' ? 'secundária' : 'principal'} parou de mandar imagem`;
        } else if (wantsMot && ENV.AI && this.cfg.detectMode === 'ai' && !objectDetector.available && objectDetector.error !== 'carregando') {
            // sem IA não se descarta nada: grava todo movimento, sem rótulo
            state = 'degraded';
            error = `Identificação por IA indisponível (${objectDetector.error}): gravando todo movimento, sem dizer o que foi`;
        }
        // REC = o que está sendo gravado agora vai ficar guardado. No modo "events" grava sem parar e a limpeza apaga
        // depois o que não teve movimento: aí só é REC durante o movimento (o detector já inclui os segundos depois).
        const kept = this.cfg.manual || this.cfg.recordMode !== 'events' || this.status.motion;
        this.status = { state, recording: recordingNow && kept, motion: this.status.motion, error, lastSegmentAt: this.lastSegmentAt };

        // queda: nenhuma imagem chegando (o olheiro fica sempre ligado, então vale até sem gravar)
        const hasImage = recordingNow || (!!this.mot?.running && now - this.lastFrameAt < 15_000);
        const reason = error ?? (this.motError ? `Sem imagem: ${this.motError}` : null);
        try {
            const was = this.outage.isOpen;
            await this.outage.update(now, hasImage, reason);
            if (!was && this.outage.isOpen) LogSystem.warn(261221100102, `câmera sem imagem${reason ? `: ${reason}` : ''}`, { cameraId: this.id });
            if (was && !this.outage.isOpen) LogSystem.info(261221100103, 'câmera voltou a mandar imagem', { cameraId: this.id });
        } catch (e) {
            LogSystem.error(261221100104, `registrar a queda da câmera: ${(e as Error).message}`, { cameraId: this.id });
        }
        // detecção parada: só com a gravação rodando (sem imagem nenhuma, a queda acima já cobre)
        const detOk = !wantsMot || !recordingNow || motOk;
        try {
            const was = this.detOutage.isOpen;
            await this.detOutage.update(now, detOk, error);
            if (!was && this.detOutage.isOpen) LogSystem.warn(261221111002, `detecção de movimento sem quadros desde ${hhmm(this.detFrameAt)} (a gravação continua)${this.motError ? `: ${this.motError}` : ''}`, { cameraId: this.id });
            if (was && !this.detOutage.isOpen) LogSystem.info(261221111003, 'detecção de movimento voltou a receber quadros', { cameraId: this.id });
        } catch (e) {
            LogSystem.error(261221111004, `registrar a queda da detecção: ${(e as Error).message}`, { cameraId: this.id });
        }
    }
}
