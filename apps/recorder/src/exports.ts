/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Exportações: junta um intervalo das gravações num arquivo só para baixar
 *
 * A web só cria o pedido (tabela exports); quem trabalha é o recorder, que já tem o ffmpeg. Um pedido por vez:
 *  1. espera o último trecho do intervalo fechar (gravação manual que acabou de parar: até ~1 min), no máximo 3 min;
 *  2. para cada câmera: os arquivos de 1 min que encostam no intervalo, cortados no começo e no fim (inpoint/outpoint
 *     do concat do ffmpeg), num MP4 só, SEM recodificar (o corte cai no quadro-chave anterior: pode sobrar 1 a 2 s);
 *  3. uma câmera: o MP4 é o arquivo final. Várias: um ZIP com um MP4 por câmera (sem comprimir: vídeo não encolhe).
 * 2026.12.17 - Principal e secundária: a gravação é uma só (timeline.ts monta os pedaços: principal onde houver,
 *   secundária só onde ela faltou). Tudo de uma imagem só: cópia, sem recodificar. Misturado: cada trecho seguido da
 *   mesma imagem é cortado (cópia) e convertido para H.264 no tamanho da principal, e aí emendado: um MP4 só.
 * Os arquivos ficam em <dados>/exports/<id>/ e somem depois de EXPORT_TTL_HOURS (cleanupExports, a cada minuto).
 * Buracos no intervalo (câmera desligada) simplesmente não aparecem no MP4: o vídeo pula.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import yazl from 'yazl';
import { exportsDir, prisma, recordingsDir } from '@nvr/db';
import { EXPORT_TTL_HOURS } from '@nvr/shared';
import ENV from './env';
import { lastLine } from './ffmpeg';
import LogSystem from './log';
import { buildPieces, concatList, runsOf, type Piece } from './timeline';

/** quanto esperar o último trecho do intervalo ser fechado e indexado antes de exportar o que tiver */
const WAIT_LAST_SEGMENT_MS = 3 * 60_000;
/** uma câmera não pode levar mais que isso juntando arquivos (24 h de gravação, disco lento) */
const FFMPEG_TIMEOUT_MS = 30 * 60_000;

const pad = (n: number) => String(n).padStart(2, '0');
/** horário local do servidor (TZ do docker-compose) para o nome do arquivo: 2026-12-16_14-05-00 */
const stamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
/** nome de câmera seguro para nome de arquivo (o Windows não aceita : / \ ? * etc.) */
export const safeName = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 _.-]+/g, '').trim().replace(/\s+/g, '_').slice(0, 40) || 'camera';

function runFfmpeg(args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const p = spawn(ENV.FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let err = '';
        const t = setTimeout(() => p.kill('SIGKILL'), FFMPEG_TIMEOUT_MS);
        p.stderr.on('data', d => { err = (err + d).slice(-4000); });
        p.on('error', e => { clearTimeout(t); reject(e); });
        p.on('close', code => {
            clearTimeout(t);
            if (code === 0) resolve();
            else reject(new Error(lastLine(err) || `ffmpeg saiu com ${code}`));
        });
    });
}

function zipFiles(files: { abs: string, name: string }[], out: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const zip = new yazl.ZipFile();
        // vídeo já é comprimido: guardar sem comprimir é tão pequeno quanto e muito mais rápido
        for (const f of files) zip.addFile(f.abs, f.name, { compress: false });
        const ws = fs.createWriteStream(out);
        ws.on('close', () => resolve());
        ws.on('error', reject);
        zip.outputStream.on('error', reject).pipe(ws);
        zip.end();
    });
}

const ffmpegBase = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];

/** junta pedaços (de uma imagem só) num MP4, sem recodificar */
async function copyJoin(pieces: Piece[], out: string, listFile: string) {
    fs.writeFileSync(listFile, concatList(pieces, recordingsDir(), path.join));
    await runFfmpeg([...ffmpegBase, '-f', 'concat', '-safe', '0', '-i', listFile, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-avoid_negative_ts', 'make_zero', '-movflags', '+faststart', out]);
    fs.rmSync(listFile, { force: true });
}

/** largura x altura do vídeo de um arquivo */
function videoSize(file: string): Promise<{ w: number, h: number } | null> {
    return new Promise(resolve => {
        const p = spawn(ENV.FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { stdio: ['ignore', 'pipe', 'ignore'] });
        let o = '';
        p.stdout.on('data', d => { o += d; });
        p.on('close', () => {
            const [w, h] = o.trim().split('x').map(Number);
            resolve(w > 0 && h > 0 ? { w, h } : null);
        });
        p.on('error', () => resolve(null));
    });
}

/**
 * Pedaços de uma câmera -> um MP4. Uma imagem só: cópia. Principal e secundária misturadas: cada trecho seguido vira
 * um arquivo (cópia), é convertido para H.264 no tamanho da principal (mesmos parâmetros em todos) e os convertidos
 * são emendados por cópia. Só a mistura recodifica.
 */
async function joinPieces(pieces: Piece[], out: string, tmp: string) {
    const runs = runsOf(pieces);
    if (runs.length === 1) { await copyJoin(pieces, out, `${tmp}.txt`); return; }
    fs.mkdirSync(tmp, { recursive: true });
    try {
        const raw: string[] = [];
        for (const [i, r] of runs.entries()) {
            const f = path.join(tmp, `r${i}.mp4`);
            await copyJoin(r, f, path.join(tmp, `r${i}.txt`));
            raw.push(f);
        }
        const mainIdx = runs.findIndex(r => r[0].quality === 'main');
        const size = (await videoSize(raw[mainIdx >= 0 ? mainIdx : 0])) ?? { w: 1280, h: 720 };
        const w = size.w - (size.w % 2);
        const h = size.h - (size.h % 2);
        const conv: string[] = [];
        for (const [i, f] of raw.entries()) {
            const c = path.join(tmp, `c${i}.mp4`);
            await runFfmpeg([
                ...ffmpegBase, '-i', f, '-map', '0:v:0', '-an',
                '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`,
                '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-video_track_timescale', '90000', c,
            ]);
            conv.push(c);
        }
        const list = path.join(tmp, 'all.txt');
        fs.writeFileSync(list, `${conv.map(c => `file '${c.replace(/'/g, "'\\''")}'`).join('\n')}\n`);
        await runFfmpeg([...ffmpegBase, '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out]);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

const setJob = (id: number, data: Parameters<typeof prisma.export.update>[0]['data']) => prisma.export.update({ where: { id }, data });

/** pedidos que estavam rodando quando o recorder caiu voltam para a fila */
export async function resetRunningExports() {
    await prisma.export.updateMany({ where: { status: 'running' }, data: { status: 'pending', message: null } });
}

/**
 * Processa o próximo pedido (um por vez). `isRecording(cameraId)`: o gravador daquela câmera está escrevendo agora
 * (então o último trecho do intervalo ainda pode estar aberto).
 */
export async function processExports(isRecording: (cameraId: number) => boolean) {
    const job = await prisma.export.findFirst({ where: { status: { in: ['pending', 'waiting'] } }, orderBy: { id: 'asc' } });
    if (!job) return;
    let cameraIds: number[];
    try { cameraIds = (JSON.parse(job.cameraIds) as number[]).filter(n => Number.isInteger(n)); } catch { cameraIds = []; }
    if (!cameraIds.length) { await setJob(job.id, { status: 'error', message: 'Pedido sem câmeras', finishedAt: new Date() }); return; }

    // 1. o fim do intervalo ainda pode estar no arquivo que está sendo gravado: espera ele fechar e entrar no índice
    if (Date.now() - job.createdAt.getTime() < WAIT_LAST_SEGMENT_MS) {
        for (const cameraId of cameraIds) {
            if (!isRecording(cameraId)) continue;
            const last = await prisma.segment.findFirst({ where: { cameraId }, orderBy: { endAt: 'desc' }, select: { endAt: true } });
            if (!last || last.endAt < job.endAt) {
                if (job.status !== 'waiting') await setJob(job.id, { status: 'waiting', message: 'Esperando o último trecho da gravação fechar (até 1 minuto)' });
                return;
            }
        }
    }

    // 2. junta câmera por câmera
    const dir = path.join(exportsDir(), String(job.id));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const cams = await prisma.camera.findMany({ where: { id: { in: cameraIds } }, select: { id: true, name: true } });
    const nameOf = new Map(cams.map(c => [c.id, c.name]));
    const made: { abs: string, name: string }[] = [];
    const skipped: string[] = [];
    try {
        for (const [i, cameraId] of cameraIds.entries()) {
            const camName = nameOf.get(cameraId) ?? `camera ${cameraId}`;
            await setJob(job.id, { status: 'running', message: cameraIds.length > 1 ? `Juntando ${camName} (${i + 1} de ${cameraIds.length})` : `Juntando ${camName}` });
            const segs = await prisma.segment.findMany({
                where: { cameraId, startAt: { lt: job.endAt }, endAt: { gt: job.startAt } },
                orderBy: { startAt: 'asc' },
                select: { path: true, startAt: true, endAt: true, quality: true },
            });
            const present = segs.filter(s => fs.existsSync(path.join(recordingsDir(), s.path)));
            const pieces = buildPieces(present, job.startAt.getTime(), job.endAt.getTime());
            if (!pieces.length) { skipped.push(camName); continue; }
            const name = `${safeName(camName)}_${stamp(job.startAt)}.mp4`;
            const out = path.join(dir, name);
            await joinPieces(pieces, out, path.join(dir, `tmp${cameraId}`));
            made.push({ abs: out, name });
        }
        if (!made.length) {
            await setJob(job.id, { status: 'error', message: 'Nada gravado nesse intervalo', finishedAt: new Date() });
            fs.rmSync(dir, { recursive: true, force: true });
            return;
        }

        // 3. arquivo final
        let file: string;
        let fileName: string;
        if (made.length === 1 && cameraIds.length === 1) {
            file = path.relative(exportsDir(), made[0].abs);
            fileName = made[0].name;
        } else {
            fileName = `cameras_${stamp(job.startAt)}.zip`;
            const zipAbs = path.join(dir, fileName);
            await setJob(job.id, { message: 'Montando o ZIP' });
            await zipFiles(made, zipAbs);
            for (const f of made) fs.rmSync(f.abs, { force: true });
            file = path.relative(exportsDir(), zipAbs);
        }
        const sizeBytes = fs.statSync(path.join(exportsDir(), file)).size;
        await setJob(job.id, {
            status: 'done', file, fileName, sizeBytes, finishedAt: new Date(), expiresAt: new Date(Date.now() + EXPORT_TTL_HOURS * 3600_000),
            message: skipped.length ? `Sem gravação no intervalo: ${skipped.join(', ')}` : null,
        });
        LogSystem.info(261216140101, `exportação ${job.id} pronta: ${fileName} (${(sizeBytes / 1e6).toFixed(1)} MB)`);
    } catch (e) {
        const msg = (e as Error).message;
        LogSystem.error(261216140102, `exportação ${job.id} falhou: ${msg}`);
        await setJob(job.id, { status: 'error', message: `Não foi possível juntar os arquivos: ${msg}`.slice(0, 500), finishedAt: new Date() });
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** exportações vencidas (e as que deram erro há mais de 1 dia) somem com os arquivos */
export async function cleanupExports() {
    const now = new Date();
    const old = await prisma.export.findMany({
        where: { OR: [{ expiresAt: { lt: now } }, { status: 'error', createdAt: { lt: new Date(now.getTime() - 86_400_000) } }] },
        select: { id: true },
    });
    for (const e of old) fs.rmSync(path.join(exportsDir(), String(e.id)), { recursive: true, force: true });
    if (old.length) await prisma.export.deleteMany({ where: { id: { in: old.map(e => e.id) } } });
}
