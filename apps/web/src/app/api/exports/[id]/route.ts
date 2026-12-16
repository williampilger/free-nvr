/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Uma exportação: apagar (o arquivo some na hora)
 */
import { idParam, route } from '@/lib/authenticate';
import { removeExport } from '@/server/exports';

/** 🔐 só a própria */
export const DELETE = route<{ id: string }>({}, async ({ params, auth }) => {
    await removeExport(auth, idParam(params.id));
    return { ok: true };
});
