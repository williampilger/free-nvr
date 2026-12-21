/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Excluir gravações de um intervalo (dryRun: só a prévia do que sumiria)
 */
import { zodSchema_recordingsDelete } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { deleteRecordings } from '@/server/recordings';

/** 🔐 admin */
export const POST = route({ auth: 'admin' }, async ({ req, auth }) => ({ result: await deleteRecordings(auth, zodSchema_recordingsDelete.parse(await req.json())) }));
