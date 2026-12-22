/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Excluir gravações (admin): um intervalo de uma ou mais câmeras, ou tudo de uma câmera.
 *  - Os trechos são arquivos inteiros (SEGMENT_SECONDS): sai todo trecho que encosta no intervalo, então o que some
 *    pode passar um pouco das pontas. A prévia (dryRun) mostra o intervalo de fato.
 *  - Trechos protegidos (dentro de gravação manual) só saem com includeProtected; aí as gravações manuais inteiras
 *    dentro do que saiu também somem.
 *  - Eventos de movimento cujo vídeo sumiu saem junto (com a foto). Os que caem num trecho protegido que ficou, ficam.
 *  - Registro do movimento (motionlog): saem as horas inteiras dentro do que saiu (menos as de trecho protegido que ficou).
 *  - O trecho que está sendo gravado agora ainda não está no índice: fica.
 *  - Exportação em andamento no mesmo período e câmera: recusa (o recorder está lendo esses arquivos).
 * 2026.12.21 - `deleteEvent`: tira só o evento de movimento (e a foto) da lista; o vídeo fica. Para alarme falso.
 * 2026.12.21 - `protectRange`: protege um trecho já gravado — vira uma gravação manual com aquele horário (vermelho na
 *   linha do tempo, na lista das manuais; a limpeza não apaga). Tirar a proteção é o mesmo de sempre (removeManual).
 */
import 'server-only';
import fs from 'node:fs';
import { prisma } from '@nvr/db';
import { motionLogDirRel, type RecordingsDeleteData, type RecordingsDeleteResult, type RecordingsProtectData } from '@nvr/shared';
import type { AuthInfo } from '@/lib/authenticate';
import { InputError, NotFoundError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';
import { getVisibleCamera } from './cameras';
import { recordingPath } from './files';

const BATCH = 500;

const rm = (rel: string | null) => {
    if (!rel) return;
    try { fs.rmSync(recordingPath(rel), { force: true }); } catch (e) {
        LogSystem.warn(261221190101, `não consegui apagar ${rel}: ${(e as Error).message}`);
    }
};

async function deleteIds(model: 'segment' | 'event', ids: number[]) {
    for (let i = 0; i < ids.length; i += BATCH) {
        const chunk = ids.slice(i, i + BATCH);
        if (model === 'segment') await prisma.segment.deleteMany({ where: { id: { in: chunk } } });
        else await prisma.event.deleteMany({ where: { id: { in: chunk } } });
    }
}

/** horas do registro do movimento (<id>/motionlog/<AAAA-MM-DD>/<HH>.jsonl, UTC) inteiras dentro de [from, to), menos as
 * que encostam num trecho protegido que ficou (o vídeo dela continua e o registro serve para ele) */
function deleteMotionLogHours(cameraId: number, from: number, to: number, kept: { startAt: Date, endAt: Date }[]) {
    const dir = motionLogDirRel(cameraId);
    let days: string[] = [];
    try { days = fs.readdirSync(recordingPath(dir)); } catch { return; }
    for (const d of days) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
        const day0 = Date.parse(`${d}T00:00:00Z`);
        if (day0 + 86_400_000 <= from || day0 >= to) continue;
        let files: string[] = [];
        try { files = fs.readdirSync(recordingPath(`${dir}/${d}`)); } catch { continue; }
        for (const f of files) {
            const m = /^(\d{2})\.jsonl$/.exec(f);
            if (!m) continue;
            const h = day0 + Number(m[1]) * 3600_000;
            if (h >= from && h + 3600_000 <= to && !kept.some(k => k.startAt.getTime() < h + 3600_000 && k.endAt.getTime() > h)) rm(`${dir}/${d}/${f}`);
        }
        try { fs.rmdirSync(recordingPath(`${dir}/${d}`)); } catch { /* não está vazia */ }
    }
}

/** 🔐 admin */
export async function deleteRecordings(auth: AuthInfo, d: RecordingsDeleteData & { includeProtected: boolean, dryRun: boolean }): Promise<RecordingsDeleteResult> {
    const ids = [...new Set(d.cameraIds)];
    const start = new Date(d.startAt);
    const end = new Date(d.endAt);
    const cams = await prisma.camera.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    if (cams.length !== ids.length) throw new NotFoundError('Câmera não encontrada', 261221190102);

    if (!d.dryRun) {
        const busy = await prisma.export.findMany({
            where: { status: { in: ['pending', 'waiting', 'running'] }, startAt: { lt: end }, endAt: { gt: start } },
            select: { cameraIds: true },
        });
        if (busy.some(e => (JSON.parse(e.cameraIds) as number[]).some(id => ids.includes(id)))) {
            throw new InputError('Tem uma exportação deste período sendo feita. Espere ela terminar (ou cancele em Exportações) e tente de novo.', 261221190103);
        }
    }

    const overlap = { cameraId: { in: ids }, startAt: { lt: end }, endAt: { gt: start } };
    const segs = await prisma.segment.findMany({
        where: { ...overlap, ...(d.includeProtected ? {} : { keep: false }) },
        select: { id: true, path: true, sizeBytes: true, startAt: true, endAt: true },
    });
    const kept = d.includeProtected ? [] : await prisma.segment.findMany({ where: { ...overlap, keep: true }, select: { cameraId: true, startAt: true, endAt: true } });

    // o que sai de fato (trechos inteiros) — os eventos dentro disso ficam sem vídeo
    let from = start.getTime();
    let to = end.getTime();
    for (const s of segs) { from = Math.min(from, s.startAt.getTime()); to = Math.max(to, s.endAt.getTime()); }
    const inKept = (cameraId: number, t: number) => kept.some(k => k.cameraId === cameraId && k.startAt.getTime() <= t && k.endAt.getTime() > t);

    const motion = (await prisma.event.findMany({
        where: { cameraId: { in: ids }, type: 'motion', startAt: { gte: new Date(from), lt: new Date(to) } },
        select: { id: true, cameraId: true, startAt: true, snapshot: true },
    })).filter(e => !inKept(e.cameraId, e.startAt.getTime()));
    const manual = d.includeProtected
        ? await prisma.event.findMany({ where: { cameraId: { in: ids }, type: 'manual', startAt: { gte: new Date(from) }, endAt: { not: null, lte: new Date(to) } }, select: { id: true, snapshot: true } })
        : [];

    const result: RecordingsDeleteResult = {
        segments: segs.length,
        bytes: segs.reduce((a, s) => a + s.sizeBytes, 0),
        events: motion.length,
        manual: manual.length,
        protectedKept: kept.length,
        from: segs.length ? new Date(Math.min(...segs.map(s => s.startAt.getTime()))).toISOString() : null,
        to: segs.length ? new Date(Math.max(...segs.map(s => s.endAt.getTime()))).toISOString() : null,
    };
    if (d.dryRun) return result;

    for (const s of segs) rm(s.path);
    await deleteIds('segment', segs.map(s => s.id));
    for (const e of [...motion, ...manual]) rm(e.snapshot);
    await deleteIds('event', [...motion, ...manual].map(e => e.id));
    for (const id of ids) deleteMotionLogHours(id, from, to, kept.filter(k => k.cameraId === id));

    LogSystem.info(261221190104, `gravações excluídas: ${result.segments} trecho(s), ${(result.bytes / 1e9).toFixed(2)} GB, ${result.events} evento(s), ${result.manual} manual(is)`, {
        userId: auth.user.id, cameraIds: ids, startAt: d.startAt, endAt: d.endAt, includeProtected: d.includeProtected,
    });
    return result;
}

/** 🔐 admin - só o evento de movimento (e a foto); o vídeo continua na linha do tempo */
export async function deleteEvent(auth: AuthInfo, id: number) {
    const ev = await prisma.event.findUnique({ where: { id }, select: { id: true, type: true, snapshot: true, cameraId: true, startAt: true } });
    if (!ev || ev.type !== 'motion') throw new NotFoundError('Evento não encontrado', 261221221001);
    await prisma.event.delete({ where: { id } });
    rm(ev.snapshot);
    LogSystem.info(261221221002, `evento #${id} excluído (o vídeo fica)`, { userId: auth.user.id, cameraId: ev.cameraId, startAt: ev.startAt.toISOString() });
}

/** quem pode ver a câmera (como a gravação manual) */
export async function protectRange(auth: AuthInfo, d: RecordingsProtectData) {
    const cam = await getVisibleCamera(auth, d.cameraId);
    const start = new Date(d.startAt);
    const end = new Date(Math.min(new Date(d.endAt).getTime(), Date.now()));
    if (end <= start) throw new InputError('Esse trecho ainda não foi gravado', 261221222001);
    const covering = await prisma.event.findFirst({ where: { cameraId: cam.id, type: 'manual', startAt: { lte: start }, OR: [{ endAt: null }, { endAt: { gte: end } }] } });
    if (covering) return { msg: '261221222002 - Esse trecho já está protegido' };
    const n = await prisma.segment.count({ where: { cameraId: cam.id, startAt: { lt: end }, endAt: { gt: start } } });
    if (!n) throw new InputError('Não há gravação nesse trecho', 261221222003);
    await prisma.event.create({ data: { cameraId: cam.id, type: 'manual', startAt: start, endAt: end } });
    await prisma.segment.updateMany({ where: { cameraId: cam.id, startAt: { lt: end }, endAt: { gt: start } }, data: { keep: true } });
    LogSystem.info(261221222004, `trecho protegido: ${cam.name}`, { userId: auth.user.id, cameraId: cam.id, startAt: start.toISOString(), endAt: end.toISOString() });
    return { msg: '261221222005 - Trecho protegido: a limpeza automática não apaga (aparece em Gravações manuais)' };
}
