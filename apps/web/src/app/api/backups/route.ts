/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Backups da configuração: lista e "fazer agora"
 */
import path from 'node:path';
import { listBackups, writeBackupFile } from '@nvr/db';
import { route } from '@/lib/authenticate';
import LogSystem from '@/lib/LogSystem';

/** 🔐 admin */
export const GET = route({ auth: 'admin' }, async () => ({ backups: listBackups() }));

/** 🔐 admin: grava um backup na pasta de backups do servidor */
export const POST = route({ auth: 'admin' }, async ({ auth }) => {
    const file = await writeBackupFile(false);
    LogSystem.info(261214191601, `Backup manual: ${path.basename(file)}`, { userId: auth.user.id });
    return { msg: '261214191602 - Backup salvo no servidor', name: path.basename(file) };
});
