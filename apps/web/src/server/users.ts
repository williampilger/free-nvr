/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Usuários: primeiro acesso, cadastro pelo admin e senha
 * Regra: sempre sobra pelo menos UM administrador ativo (não dá para se trancar fora do sistema pela tela).
 */
import 'server-only';
import { hash, verify } from '@node-rs/argon2';
import { prisma, type User, type UserCamera } from '@nvr/db';
import type { UserInfo, UserSaveData } from '@nvr/shared';
import { invalidateAuth, revokeSessions } from '@/lib/authenticate';
import { InconsistencyError, InputError, NotFoundError } from '@/lib/errors';

export const hashPassword = (p: string) => hash(p);
export const checkPassword = async (h: string, p: string) => { try { return await verify(h, p); } catch { return false; } };

/** um hash qualquer, para o login de usuário inexistente gastar o mesmo tempo (não revela quem existe) */
let dummy: string | null = null;
export async function dummyVerify(p: string) {
    dummy ??= await hash('senha-que-ninguem-usa');
    await checkPassword(dummy, p);
}

export const needsSetup = async () => (await prisma.user.count()) === 0;

type UserRow = User & { Cameras: UserCamera[] };
const toInfo = (u: UserRow): UserInfo => ({
    id: u.id, name: u.name, login: u.login, role: u.role, active: u.active, allCameras: u.allCameras,
    cameraIds: u.Cameras.map(c => c.cameraId), lastLoginAt: u.lastLoginAt?.toISOString() ?? null, createdAt: u.createdAt.toISOString(),
});

export async function listUsers(): Promise<UserInfo[]> {
    return (await prisma.user.findMany({ include: { Cameras: true }, orderBy: [{ role: 'asc' }, { name: 'asc' }] })).map(toInfo);
}

async function assertAdminLeft(exceptUserId: number) {
    const others = await prisma.user.count({ where: { role: 'admin', active: true, id: { not: exceptUserId } } });
    if (!others) throw new InconsistencyError('Precisa sobrar pelo menos um administrador ativo', 261214180401);
}

export async function saveUser(id: number | null, d: UserSaveData): Promise<UserInfo> {
    if (!id && !d.password) throw new InputError('Defina uma senha para o novo usuário', 261214180402);
    const cams = d.allCameras || d.role === 'admin' ? [] : d.cameraIds;
    const data = { name: d.name, login: d.login, role: d.role, active: d.active, allCameras: d.role === 'admin' ? true : d.allCameras };
    if (id) {
        const cur = await prisma.user.findUnique({ where: { id } });
        if (!cur) throw new NotFoundError('Usuário não encontrado', 261214180403);
        if (cur.role === 'admin' && (d.role !== 'admin' || !d.active)) await assertAdminLeft(id);
        await prisma.$transaction([
            prisma.user.update({ where: { id }, data: { ...data, ...(d.password ? { passwordHash: await hashPassword(d.password) } : {}) } }),
            prisma.userCamera.deleteMany({ where: { userId: id } }),
            ...cams.map(cameraId => prisma.userCamera.create({ data: { userId: id, cameraId } })),
        ]);
        if (!d.active || d.password) await revokeSessions(id, {});
        invalidateAuth(i => i.user.id === id);
        return toInfo((await prisma.user.findUnique({ where: { id }, include: { Cameras: true } }))!);
    }
    const u = await prisma.user.create({ data: { ...data, passwordHash: await hashPassword(d.password!) } });
    if (cams.length) await prisma.$transaction(cams.map(cameraId => prisma.userCamera.create({ data: { userId: u.id, cameraId } })));
    return toInfo((await prisma.user.findUnique({ where: { id: u.id }, include: { Cameras: true } }))!);
}

export async function removeUser(id: number, selfId: number) {
    if (id === selfId) throw new InconsistencyError('Você não pode excluir o seu próprio usuário', 261214180404);
    const u = await prisma.user.findUnique({ where: { id } });
    if (!u) throw new NotFoundError('Usuário não encontrado', 261214180405);
    if (u.role === 'admin') await assertAdminLeft(id);
    await prisma.user.delete({ where: { id } });
    invalidateAuth(i => i.user.id === id);
}
