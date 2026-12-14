/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Primeiro acesso: em vez de começar do zero, restaurar um backup da configuração
 */
import { parseBackup, restoreConfig } from '@nvr/db';
import { clientIp, route } from '@/lib/authenticate';
import { InconsistencyError, InputError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';
import { hitRate } from '@/lib/rateLimit';
import { needsSetup } from '@/server/users';

/** 🔓 ⚠️ só com o sistema vazio (sem usuários). Depois, a pessoa entra com um usuário do backup. */
export const POST = route({ auth: 'none' }, async ({ req }) => {
    hitRate(`setup:${clientIp(req)}`, 10, 900);
    if (!(await needsSetup())) throw new InconsistencyError('O sistema já está configurado: restaure pela tela Configurações > Backup', 261214190201);
    let backup;
    try { backup = parseBackup(await req.json()); } catch (e) { throw new InputError((e as Error).message, 261214190202); }
    await restoreConfig(backup);
    LogSystem.INFO(261214190203, `Configuração restaurada no primeiro acesso (${backup.cameras.length} câmeras, ${backup.users.length} usuários)`);
    return { ok: true, cameras: backup.cameras.length, users: backup.users.length };
});
