/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Recorder: o processo que grava (container `recorder`)
 *
 * Laços:
 *  - 2 s  : a web mudou algo (_configRev)? recarrega as câmeras, reescreve o go2rtc.yaml e aplica no go2rtc
 *  - 5 s  : situação de cada câmera (CameraStatus) e índice dos arquivos gravados
 *  - 30 s : confere o go2rtc de novo (se ele reiniciou, as câmeras voltam pelo yaml; aqui só garante)
 *  - 60 s : limpeza (retention.ts), uso do disco, backup automático da configuração
 *  - 10 s : pulso (_recorder) que a tela Sistema mostra
 *  - 3 s  : exportações pedidas na web (exports.ts), uma por vez
 * SIGTERM/SIGINT: fecha os arquivos que estão sendo gravados antes de sair (docker stop).
 * 2026.12.21 - Ao iniciar, o tempo parado vira queda "system" (outage.ts); na saída, o pulso marca a hora exata.
 */
import { dbReady, ensureDirs, getConfigRev, getInternal, getSettings, prisma, pruneBackups, setInternal, writeBackupFile } from '@nvr/db';
import { NVR_VERSION, type Settings } from '@nvr/shared';
import { defaultAiThreads, objectDetector } from './ai';
import { CameraWorker } from './camera';
import { loadCameras, toSpecs } from './config';
import { cleanupExports, processExports, resetRunningExports } from './exports';
import { go2rtcAlive, reconcile, writeConfig } from './go2rtc';
import { recoverAfterRestart } from './outage';
import ENV from './env';
import LogSystem from './log';
import { diskUsage, runRetention } from './retention';

const workers = new Map<number, CameraWorker>();
let settings: Settings;
let rev = -1;
let specs: ReturnType<typeof toSpecs> = [];
let syncing = false;
let stopping = false;
const startedAt = new Date().toISOString();

async function sync() {
    if (syncing) return;
    syncing = true;
    try {
        const r = await getConfigRev();
        if (r === rev) return;
        rev = r;
        settings = (await getSettings()).values;
        const { enabled, disabledIds } = await loadCameras();
        specs = toSpecs(enabled);
        writeConfig(specs);
        await reconcile(specs);

        const want = new Set(enabled.map(c => c.id));
        for (const [id, w] of workers) {
            if (want.has(id)) continue;
            workers.delete(id);
            await w.stop();
            LogSystem.info(261214150101, 'câmera parada', { cameraId: id });
        }
        for (const c of enabled) {
            const w = workers.get(c.id);
            if (w) { w.apply(c); continue; }
            const nw = new CameraWorker(c);
            workers.set(c.id, nw);
            await nw.init();
            LogSystem.info(261214150102, `câmera iniciada: ${c.name} (${c.recordMode})`, { cameraId: c.id });
        }
        for (const id of disabledIds) {
            await prisma.cameraStatus.upsert({ where: { cameraId: id }, create: { cameraId: id, state: 'disabled' }, update: { state: 'disabled', recording: false, motion: false, error: null } });
        }
    } catch (e) {
        rev = -1; // tenta de novo no próximo laço
        LogSystem.error(261214150103, `falha ao aplicar a configuração: ${(e as Error).message}`);
    } finally {
        syncing = false;
    }
}

const lastWritten = new Map<number, { key: string, at: number }>();
async function statusTick() {
    for (const w of workers.values()) {
        try {
            await w.tick();
            const s = w.status;
            const key = JSON.stringify(s);
            // grava quando muda, e no máximo a cada ~15 s mesmo sem mudar (a tela usa o updatedAt)
            const prev = lastWritten.get(w.id);
            if (prev?.key === key && Date.now() - prev.at < 15_000) continue;
            lastWritten.set(w.id, { key, at: Date.now() });
            const data = { state: s.state, recording: s.recording, motion: s.motion, error: s.error?.slice(0, 500) ?? null, lastSegmentAt: s.lastSegmentAt };
            await prisma.cameraStatus.upsert({ where: { cameraId: w.id }, create: { cameraId: w.id, ...data }, update: data });
        } catch (e) {
            LogSystem.error(261214150104, `situação da câmera: ${(e as Error).message}`, { cameraId: w.id });
        }
    }
}

async function minuteTick() {
    try {
        settings = (await getSettings()).values;
        await runRetention(settings);
        await cleanupExports();
        const du = diskUsage();
        const agg = await prisma.segment.aggregate({ _sum: { sizeBytes: true } });
        await setInternal('_disk', { ...du, recordingsBytes: agg._sum.sizeBytes ?? 0, at: new Date().toISOString() });
        await autoBackup();
    } catch (e) {
        LogSystem.error(261214150105, `rotina de 1 minuto: ${(e as Error).message}`);
    }
}

async function autoBackup() {
    if (!settings.backupEnabled) return;
    const now = new Date();
    if (now.getHours() !== settings.backupHour) return;
    const today = now.toDateString();
    if ((await getInternal<string>('_lastAutoBackup')) === today) return;
    try {
        const file = await writeBackupFile(true);
        const removed = pruneBackups(settings.backupKeep);
        await setInternal('_lastAutoBackup', today);
        LogSystem.info(261214150106, `backup automático da configuração: ${file}${removed.length ? ` (${removed.length} antigos apagados)` : ''}`);
    } catch (e) {
        LogSystem.ERROR(261214150107, `backup automático falhou: ${(e as Error).message}`);
    }
}

/** pulso: a tela Sistema mostra, e o próximo início sabe até quando o gravador esteve de pé (queda "system") */
const heartbeat = () => setInternal('_recorder', {
    lastSeenAt: new Date().toISOString(), startedAt, version: NVR_VERSION,
    ai: { available: objectDetector.available, error: objectDetector.error, avgMs: Math.round(objectDetector.avgMs) },
});

async function shutdown(sig: string) {
    if (stopping) return;
    stopping = true;
    LogSystem.info(261214150108, `${sig}: fechando as gravações...`);
    await Promise.all([...workers.values()].map(w => w.stop().catch(() => { })));
    await prisma.cameraStatus.updateMany({ data: { recording: false, motion: false, state: 'connecting', error: 'gravador reiniciando' } }).catch(() => { });
    await heartbeat().catch(() => { });
    await prisma.$disconnect().catch(() => { });
    process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

// ─── início ─────────────────────────────────────────────────────────────────

ensureDirs();
await dbReady();
settings = (await getSettings()).values;
LogSystem.info(261214150109, `Free NVR recorder ${NVR_VERSION} iniciando`);
for (let i = 0; i < 30 && !(await go2rtcAlive()); i++) await new Promise(r => setTimeout(r, 1000));
await resetRunningExports();
try {
    const down = await recoverAfterRestart();
    if (down !== null) LogSystem.warn(261221100105, `o gravador esteve parado por ${Math.round(down / 60_000)} min (marcado na linha do tempo de todas as câmeras)`);
} catch (e) {
    LogSystem.error(261221100106, `registrar o tempo parado: ${(e as Error).message}`);
}
// pulso já: se cair de novo antes do primeiro pulso, o próximo início não registra a mesma parada outra vez
await heartbeat().catch(() => { });
// a IA carrega antes das câmeras: o primeiro movimento já é identificado (falhou: grava todo movimento, sem rótulo)
if (ENV.AI) await objectDetector.load(ENV.AI_MODEL, ENV.AI_THREADS || defaultAiThreads());
else objectDetector.error = 'desligada (NVR_AI=off)';
await sync();
await minuteTick();

const every = (ms: number, fn: () => Promise<void>) => {
    let busy = false;
    setInterval(() => {
        if (busy || stopping) return;
        busy = true;
        fn().catch(e => LogSystem.error(261214150110, (e as Error).message)).finally(() => { busy = false; });
    }, ms);
};
every(2_000, sync);
every(5_000, statusTick);
every(30_000, async () => { if (specs.length || rev >= 0) await reconcile(specs); });
every(60_000, minuteTick);
every(3_000, () => processExports(id => workers.get(id)?.isRecording ?? false));
every(10_000, heartbeat);
