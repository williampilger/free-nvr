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
 * 2026.12.22 - Excluir também por intervalos soltos (`ranges`: o vídeo de vários eventos de uma vez). Cada intervalo é
 *   tratado como antes; o que se repete entre eles (o mesmo trecho de 1 min) conta e sai uma vez só.
 */
import 'server-only';
import fs from 'node:fs';
import { prisma } from '@nvr/db';
import { motionLogDirRel, type RecordingsDeleteParsed, type RecordingsDeleteResult, type RecordingsProtectData } from '@nvr/shared';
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

type DelRange = { cameraId: number, start: number, end: number };

/** um intervalo por câmera (o mesmo para todas) ou os intervalos soltos; os que se encostam na mesma câmera viram um só */
function deleteRanges(d: RecordingsDeleteParsed): DelRange[] {
    const raw: DelRange[] = d.ranges.length
        ? d.ranges.map(r => ({ cameraId: r.cameraId, start: Date.parse(r.startAt), end: Date.parse(r.endAt) }))
        : [...new Set(d.cameraIds)].map(cameraId => ({ cameraId, start: Date.parse(d.startAt!), end: Date.parse(d.endAt!) }));
    const out: DelRange[] = [];
    for (const r of raw.sort((a, b) => a.cameraId - b.cameraId || a.start - b.start)) {
        const last = out.at(-1);
        if (last && last.cameraId === r.cameraId && r.start <= last.end) last.end = Math.max(last.end, r.end);
        else out.push({ ...r });
    }
    return out;
}

type SegRow = { id: number, path: string, sizeBytes: number, startAt: Date, endAt: Date };
type EvRow = { id: number, snapshot: string | null };

/** 🔐 admin */
export async function deleteRecordings(auth: AuthInfo, d: RecordingsDeleteParsed): Promise<RecordingsDeleteResult> {
    const ranges = deleteRanges(d);
    const ids = [...new Set(ranges.map(r => r.cameraId))];
    const cams = await prisma.camera.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    if (cams.length !== ids.length) throw new NotFoundError('Câmera não encontrada', 261221190102);
    const minStart = Math.min(...ranges.map(r => r.start));
    const maxEnd = Math.max(...ranges.map(r => r.end));

    if (!d.dryRun) {
        const busy = await prisma.export.findMany({
            where: { status: { in: ['pending', 'waiting', 'running'] }, startAt: { lt: new Date(maxEnd) }, endAt: { gt: new Date(minStart) } },
            select: { cameraIds: true, startAt: true, endAt: true },
        });
        const hit = busy.some(e => (JSON.parse(e.cameraIds) as number[]).some(id => ranges.some(r => r.cameraId === id && r.start < e.endAt.getTime() && r.end > e.startAt.getTime())));
        if (hit) throw new InputError('Tem uma exportação deste período sendo feita. Espere ela terminar (ou cancele em Exportações) e tente de novo.', 261221190103);
    }

    const segs = new Map<number, SegRow>();
    const keptIds = new Set<number>();
    const motion = new Map<number, EvRow>();
    const manual = new Map<number, EvRow>();
    const logs: { cameraId: number, from: number, to: number, kept: { startAt: Date, endAt: Date }[] }[] = [];
    for (const r of ranges) {
        const overlap = { cameraId: r.cameraId, startAt: { lt: new Date(r.end) }, endAt: { gt: new Date(r.start) } };
        const rs = await prisma.segment.findMany({
            where: { ...overlap, ...(d.includeProtected ? {} : { keep: false }) },
            select: { id: true, path: true, sizeBytes: true, startAt: true, endAt: true },
        });
        const kept = d.includeProtected ? [] : await prisma.segment.findMany({ where: { ...overlap, keep: true }, select: { id: true, startAt: true, endAt: true } });

        // o que sai de fato (trechos inteiros) — os eventos dentro disso ficam sem vídeo
        let from = r.start;
        let to = r.end;
        for (const s of rs) { from = Math.min(from, s.startAt.getTime()); to = Math.max(to, s.endAt.getTime()); segs.set(s.id, s); }
        for (const k of kept) keptIds.add(k.id);
        const inKept = (t: number) => kept.some(k => k.startAt.getTime() <= t && k.endAt.getTime() > t);

        const mv = await prisma.event.findMany({
            where: { cameraId: r.cameraId, type: 'motion', startAt: { gte: new Date(from), lt: new Date(to) } },
            select: { id: true, startAt: true, snapshot: true },
        });
        for (const e of mv) if (!inKept(e.startAt.getTime())) motion.set(e.id, e);
        if (d.includeProtected) {
            const mn = await prisma.event.findMany({ where: { cameraId: r.cameraId, type: 'manual', startAt: { gte: new Date(from) }, endAt: { not: null, lte: new Date(to) } }, select: { id: true, snapshot: true } });
            for (const e of mn) manual.set(e.id, e);
        }
        logs.push({ cameraId: r.cameraId, from, to, kept });
    }

    const segList = [...segs.values()];
    const result: RecordingsDeleteResult = {
        segments: segList.length,
        bytes: segList.reduce((a, s) => a + s.sizeBytes, 0),
        events: motion.size,
        manual: manual.size,
        protectedKept: keptIds.size,
        from: segList.length ? new Date(Math.min(...segList.map(s => s.startAt.getTime()))).toISOString() : null,
        to: segList.length ? new Date(Math.max(...segList.map(s => s.endAt.getTime()))).toISOString() : null,
    };
    if (d.dryRun) return result;

    for (const s of segList) rm(s.path);
    await deleteIds('segment', segList.map(s => s.id));
    const evs = [...motion.values(), ...manual.values()];
    for (const e of evs) rm(e.snapshot);
    await deleteIds('event', evs.map(e => e.id));
    for (const l of logs) deleteMotionLogHours(l.cameraId, l.from, l.to, l.kept);

    LogSystem.info(261221190104, `gravações excluídas: ${result.segments} trecho(s), ${(result.bytes / 1e9).toFixed(2)} GB, ${result.events} evento(s), ${result.manual} manual(is)`, {
        userId: auth.user.id, cameraIds: ids, ranges: ranges.length, startAt: new Date(minStart).toISOString(), endAt: new Date(maxEnd).toISOString(), includeProtected: d.includeProtected,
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

export type ProtectOutcome = 'done' | 'already' | 'empty' | 'future';

/** protege [start, end] de uma câmera (vira gravação manual), sem conferir quem pede: quem chama confere */
export async function protectSpan(cameraId: number, start: Date, endAt: Date): Promise<ProtectOutcome> {
    const end = new Date(Math.min(endAt.getTime(), Date.now()));
    if (end <= start) return 'future';
    const covering = await prisma.event.findFirst({ where: { cameraId, type: 'manual', startAt: { lte: start }, OR: [{ endAt: null }, { endAt: { gte: end } }] } });
    if (covering) return 'already';
    const n = await prisma.segment.count({ where: { cameraId, startAt: { lt: end }, endAt: { gt: start } } });
    if (!n) return 'empty';
    await prisma.event.create({ data: { cameraId, type: 'manual', startAt: start, endAt: end } });
    await prisma.segment.updateMany({ where: { cameraId, startAt: { lt: end }, endAt: { gt: start } }, data: { keep: true } });
    return 'done';
}

/** quem pode ver a câmera (como a gravação manual) */
export async function protectRange(auth: AuthInfo, d: RecordingsProtectData) {
    const cam = await getVisibleCamera(auth, d.cameraId);
    const start = new Date(d.startAt);
    const end = new Date(d.endAt);
    const r = await protectSpan(cam.id, start, end);
    if (r === 'future') throw new InputError('Esse trecho ainda não foi gravado', 261221222001);
    if (r === 'already') return { msg: '261221222002 - Esse trecho já está protegido' };
    if (r === 'empty') throw new InputError('Não há gravação nesse trecho', 261221222003);
    LogSystem.info(261221222004, `trecho protegido: ${cam.name}`, { userId: auth.user.id, cameraId: cam.id, startAt: start.toISOString(), endAt: end.toISOString() });
    return { msg: '261221222005 - Trecho protegido: a limpeza automática não apaga (aparece em Gravações manuais)' };
}
