/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Gravação manual e exportações (lado da web)
 *
 * A web só registra: o evento "manual" (o recorder vê pelo _configRev e grava/protege) e o pedido de exportação
 * (o recorder junta os arquivos e deixa pronto em <dados>/exports). Ver apps/recorder/src/exports.ts.
 * Cada pessoa vê e baixa só as exportações que pediu; e só de câmeras que pode ver.
 */
import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { bumpConfigRev, exportsDir, prisma, type Export } from '@nvr/db';
import type { ExportInfo, ManualResult } from '@nvr/shared';
import { canSee, type AuthInfo } from '@/lib/authenticate';
import { ForbiddenError, InputError, NotFoundError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';
import { getVisibleCamera } from './cameras';

// ─── Gravação manual ────────────────────────────────────────────────────────

/** Começa (se ainda não está) ou para a gravação manual. Ao parar, já pede a exportação do trecho gravado. */
export async function manualRecording(auth: AuthInfo, cameraId: number, action: 'start' | 'stop'): Promise<ManualResult> {
    const cam = await getVisibleCamera(auth, cameraId);
    if (!cam.enabled) throw new InputError('A câmera está desligada', 261216150101);
    const open = await prisma.event.findFirst({ where: { cameraId, type: 'manual', endAt: null } });
    if (action === 'start') {
        if (open) return { manualSince: open.startAt.toISOString(), exportId: null };
        const ev = await prisma.event.create({ data: { cameraId, type: 'manual', startAt: new Date() } });
        await bumpConfigRev();
        LogSystem.info(261216150102, `Gravação manual iniciada: ${cam.name}`, { userId: auth.user.id, cameraId });
        return { manualSince: ev.startAt.toISOString(), exportId: null };
    }
    if (!open) return { manualSince: null, exportId: null };
    const endAt = new Date();
    await prisma.event.update({ where: { id: open.id }, data: { endAt } });
    // trechos já no índice ficam protegidos agora; o que ainda está sendo gravado o recorder marca ao indexar
    await prisma.segment.updateMany({ where: { cameraId, startAt: { lt: endAt }, endAt: { gt: open.startAt } }, data: { keep: true } });
    await bumpConfigRev();
    const ex = await prisma.export.create({
        data: { userId: auth.user.id, cameraIds: JSON.stringify([cameraId]), startAt: open.startAt, endAt, fromManual: true },
    });
    LogSystem.info(261216150103, `Gravação manual parada: ${cam.name} (${Math.round((endAt.getTime() - open.startAt.getTime()) / 1000)} s)`, { userId: auth.user.id, cameraId });
    return { manualSince: null, exportId: ex.id };
}

/**
 * 🔐 admin - Tira a proteção de uma gravação manual: o evento some e os trechos voltam a seguir a limpeza normal
 * (os que ainda estão dentro de outra gravação manual continuam protegidos).
 */
export async function removeManual(id: number) {
    const ev = await prisma.event.findUnique({ where: { id } });
    if (!ev || ev.type !== 'manual') throw new NotFoundError('Gravação manual não encontrada', 261216150104);
    if (!ev.endAt) throw new InputError('Pare a gravação antes de tirar a proteção', 261216150105);
    await prisma.event.delete({ where: { id } });
    await prisma.segment.updateMany({ where: { cameraId: ev.cameraId, startAt: { lt: ev.endAt }, endAt: { gt: ev.startAt } }, data: { keep: false } });
    // outras gravações manuais que encostam nesses trechos: protege de novo
    const others = await prisma.event.findMany({ where: { cameraId: ev.cameraId, type: 'manual', startAt: { lt: ev.endAt }, OR: [{ endAt: null }, { endAt: { gt: ev.startAt } }] } });
    for (const o of others) {
        await prisma.segment.updateMany({ where: { cameraId: ev.cameraId, startAt: { lt: o.endAt ?? new Date() }, endAt: { gt: o.startAt } }, data: { keep: true } });
    }
}

// ─── Exportações ────────────────────────────────────────────────────────────

export async function toExportInfo(rows: Export[]): Promise<ExportInfo[]> {
    const ids = [...new Set(rows.flatMap(r => parseIds(r.cameraIds)))];
    const cams = await prisma.camera.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    const name = new Map(cams.map(c => [c.id, c.name]));
    return rows.map(r => {
        const cameraIds = parseIds(r.cameraIds);
        return {
            id: r.id, cameraIds, cameraNames: cameraIds.map(i => name.get(i) ?? `#${i}`),
            startAt: r.startAt.toISOString(), endAt: r.endAt.toISOString(), status: r.status, message: r.message,
            fileName: r.fileName, sizeBytes: r.sizeBytes, fromManual: r.fromManual,
            createdAt: r.createdAt.toISOString(), expiresAt: r.expiresAt?.toISOString() ?? null,
        };
    });
}

function parseIds(json: string): number[] {
    try { return (JSON.parse(json) as unknown[]).filter((n): n is number => Number.isInteger(n)); } catch { return []; }
}

export async function listExports(auth: AuthInfo): Promise<ExportInfo[]> {
    const rows = await prisma.export.findMany({ where: { userId: auth.user.id }, orderBy: { id: 'desc' }, take: 30 });
    return toExportInfo(rows);
}

export async function createExport(auth: AuthInfo, d: { cameraIds: number[], startAt: string, endAt: string }): Promise<ExportInfo> {
    const ids = [...new Set(d.cameraIds)];
    for (const id of ids) await getVisibleCamera(auth, id);
    const pending = await prisma.export.count({ where: { userId: auth.user.id, status: { in: ['pending', 'waiting', 'running'] } } });
    if (pending >= 5) throw new InputError('Já há 5 exportações na fila: espere alguma terminar', 261216150106);
    const row = await prisma.export.create({ data: { userId: auth.user.id, cameraIds: JSON.stringify(ids), startAt: new Date(d.startAt), endAt: new Date(d.endAt) } });
    LogSystem.info(261216150107, `Exportação pedida: câmeras ${ids.join(', ')}, ${d.startAt} a ${d.endAt}`, { userId: auth.user.id });
    return (await toExportInfo([row]))[0];
}

/** exportação da própria pessoa (e ainda com acesso às câmeras dela) */
export async function getOwnExport(auth: AuthInfo, id: number): Promise<Export> {
    const row = await prisma.export.findUnique({ where: { id } });
    if (!row || row.userId !== auth.user.id) throw new NotFoundError('Exportação não encontrada', 261216150108);
    if (!parseIds(row.cameraIds).every(c => canSee(auth, c))) throw new ForbiddenError('Você não tem mais acesso a essas câmeras', 261216150109);
    return row;
}

export async function removeExport(auth: AuthInfo, id: number) {
    const row = await getOwnExport(auth, id);
    if (row.status === 'running') throw new InputError('A exportação está sendo montada agora: espere terminar', 261216150110);
    fs.rmSync(path.join(exportsDir(), String(row.id)), { recursive: true, force: true });
    await prisma.export.delete({ where: { id: row.id } });
}

// ─── Dias com gravação (calendário) ─────────────────────────────────────────

/**
 * Para cada dia a partir de `start` (meia-noite local de quem pediu, em ms), se alguma das câmeras tem gravação.
 * Um findFirst por dia, pelo índice (camera_id, start_at): barato mesmo com meses de gravação.
 */
export async function recordingDays(auth: AuthInfo, cameraIds: number[], start: number, days: number): Promise<boolean[]> {
    const ids = cameraIds.filter(id => canSee(auth, id));
    if (!ids.length) return Array.from({ length: days }, () => false);
    const out: boolean[] = [];
    for (let i = 0; i < days; i++) {
        const from = new Date(start + i * 86_400_000);
        const to = new Date(start + (i + 1) * 86_400_000);
        const hit = await prisma.segment.findFirst({ where: { cameraId: { in: ids }, startAt: { lt: to }, endAt: { gt: from } }, select: { id: true } });
        out.push(!!hit);
    }
    return out;
}
