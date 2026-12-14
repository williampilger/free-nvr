/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Baixar / apagar um backup do servidor
 */
import fs from 'node:fs';
import path from 'node:path';
import { backupsDir, isBackupName } from '@nvr/db';
import { route } from '@/lib/authenticate';
import { NotFoundError } from '@/lib/errors';
import { msg } from '@/lib/http';
import { sendFile } from '@/server/files';

const file = (name: string) => {
    if (!isBackupName(name)) throw new NotFoundError('Backup não encontrado', 261214191701);
    return path.join(backupsDir(), name);
};

/** 🔐 admin ⚠️ o arquivo tem as senhas das câmeras */
export const GET = route<{ name: string }>({ auth: 'admin' }, async ({ req, params }) => sendFile(req, file(params.name), { type: 'application/json', downloadName: params.name, cache: 'no-store' }));

/** 🔐 admin */
export const DELETE = route<{ name: string }>({ auth: 'admin' }, async ({ params }) => {
    fs.rmSync(file(params.name), { force: true });
    return msg(261214191702, 'Backup apagado');
});
