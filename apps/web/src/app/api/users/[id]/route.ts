/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Um usuário (admin): alterar, excluir
 */
import { zodSchema_userSave } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import LogSystem from '@/lib/LogSystem';
import { removeUser, saveUser } from '@/server/users';

/** 🔐 admin. Senha vazia mantém a atual; trocar a senha ou desativar encerra as sessões do usuário. */
export const PUT = route<{ id: string }>({ auth: 'admin' }, async ({ req, params, auth }) => {
    const user = await saveUser(idParam(params.id), zodSchema_userSave.parse(await req.json()));
    LogSystem.info(261214191401, `Usuário alterado: ${user.login}`, { userId: auth.user.id });
    return { msg: '261214191402 - Usuário salvo', user };
});

/** 🔐 admin */
export const DELETE = route<{ id: string }>({ auth: 'admin' }, async ({ params, auth }) => {
    await removeUser(idParam(params.id), auth.user.id);
    LogSystem.info(261214191403, `Usuário #${params.id} excluído`, { userId: auth.user.id });
    return { msg: '261214191404 - Usuário excluído' };
});
