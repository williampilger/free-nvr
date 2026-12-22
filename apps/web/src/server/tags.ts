/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.22 - Tags (etiquetas) dos eventos e gravações manuais:
 *  - qualquer um que está logado vê a lista e cria tag na hora de marcar (nome repetido, sem olhar maiúsculas, devolve
 *    a que já existe);
 *  - renomear, trocar a cor e excluir é do administrador (Configurar → Tags). Excluir tira a tag de todos os eventos.
 */
import 'server-only';
import { prisma } from '@nvr/db';
import { nextTagColor, type TagInfo, type TagSaveData } from '@nvr/shared';
import type { AuthInfo } from '@/lib/authenticate';
import { InputError, NotFoundError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';

/** mais do que isso vira bagunça (e a lista de filtros não cabe na tela) */
const MAX_TAGS = 200;

const sameName = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { sensitivity: 'accent' }) === 0;

/** 🔐 - `events` (em quantos eventos está) só para o administrador: conta também câmeras que a pessoa não vê */
export async function listTags(auth: AuthInfo): Promise<TagInfo[]> {
    const admin = auth.user.role === 'admin';
    const rows = await prisma.tag.findMany({ include: admin ? { _count: { select: { Events: true } } } : undefined });
    return rows
        .map(t => ({ id: t.id, name: t.name, color: t.color, ...(admin ? { events: (t as typeof t & { _count: { Events: number } })._count.Events } : {}) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

/** 🔐 - cria (ou devolve a que já tem esse nome) */
export async function createTag(auth: AuthInfo, d: TagSaveData): Promise<{ tag: TagInfo, created: boolean }> {
    const all = await prisma.tag.findMany();
    const same = all.find(t => sameName(t.name, d.name));
    if (same) return { tag: { id: same.id, name: same.name, color: same.color }, created: false };
    if (all.length >= MAX_TAGS) throw new InputError(`No máximo ${MAX_TAGS} tags: exclua as que não usa mais (Configurar → Tags)`, 261222100101);
    const t = await prisma.tag.create({ data: { name: d.name, color: (d.color ?? nextTagColor(all.map(x => x.color))).toLowerCase() } });
    LogSystem.info(261222100102, `tag criada: ${t.name}`, { userId: auth.user.id, tagId: t.id });
    return { tag: { id: t.id, name: t.name, color: t.color }, created: true };
}

/** 🔐 admin */
export async function updateTag(auth: AuthInfo, id: number, d: TagSaveData): Promise<TagInfo> {
    const cur = await prisma.tag.findUnique({ where: { id } });
    if (!cur) throw new NotFoundError('Tag não encontrada', 261222100103);
    const all = await prisma.tag.findMany({ where: { id: { not: id } }, select: { name: true } });
    if (all.some(t => sameName(t.name, d.name))) throw new InputError(`Já existe uma tag "${d.name}"`, 261222100104);
    const t = await prisma.tag.update({ where: { id }, data: { name: d.name, ...(d.color ? { color: d.color.toLowerCase() } : {}) } });
    LogSystem.info(261222100105, `tag alterada: ${cur.name} → ${t.name}`, { userId: auth.user.id, tagId: id });
    return { id: t.id, name: t.name, color: t.color };
}

/** 🔐 admin - sai de todos os eventos (os eventos ficam) */
export async function deleteTag(auth: AuthInfo, id: number) {
    const t = await prisma.tag.findUnique({ where: { id }, include: { _count: { select: { Events: true } } } });
    if (!t) throw new NotFoundError('Tag não encontrada', 261222100106);
    await prisma.tag.delete({ where: { id } });
    LogSystem.info(261222100107, `tag excluída: ${t.name} (estava em ${t._count.Events} evento(s))`, { userId: auth.user.id, tagId: id });
    return { msg: `261222100108 - Tag "${t.name}" excluída${t._count.Events ? ` (saiu de ${t._count.Events} evento(s))` : ''}` };
}
