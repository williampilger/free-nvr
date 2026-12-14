/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Usuários (admin)
 */
import { zodSchema_userSave } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import LogSystem from '@/lib/LogSystem';
import { listUsers, saveUser } from '@/server/users';

/** 🔐 admin */
export const GET = route({ auth: 'admin' }, async () => ({ users: await listUsers() }));

/** 🔐 admin */
export const POST = route({ auth: 'admin' }, async ({ req, auth }) => {
    const user = await saveUser(null, zodSchema_userSave.parse(await req.json()));
    LogSystem.info(261214191301, `Usuário criado: ${user.login} (${user.role})`, { userId: auth.user.id });
    return { msg: '261214191302 - Usuário criado', user };
});
