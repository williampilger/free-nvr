/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Restaurar a configuração a partir de um backup (troca câmeras, usuários e ajustes)
 */
import { NextResponse } from 'next/server';
import { parseBackup, restoreConfig, writeBackupFile } from '@nvr/db';
import { clearSessionCookie, invalidateAuth, route } from '@/lib/authenticate';
import { InputError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';

/** 🔐 admin ⚠️ antes, salva um backup do estado atual (para desfazer). Todo mundo precisa entrar de novo. */
export const POST = route({ auth: 'admin' }, async ({ req, auth }) => {
    let backup;
    try { backup = parseBackup(await req.json()); } catch (e) { throw new InputError((e as Error).message, 261214191801); }
    await writeBackupFile(false);
    await restoreConfig(backup);
    invalidateAuth();
    LogSystem.INFO(261214191802, `Configuração restaurada de um backup (${backup.cameras.length} câmeras, ${backup.users.length} usuários)`, { userId: auth.user.id });
    const res = NextResponse.json({ msg: '261214191803 - Configuração restaurada. Entre de novo.' });
    clearSessionCookie(req, res);
    return res;
});
