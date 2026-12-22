/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.22 - Renomear / trocar a cor / excluir uma tag
 */
import { zodSchema_tagSave } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { deleteTag, updateTag } from '@/server/tags';

/** 🔐 admin */
export const PUT = route<{ id: string }>({ auth: 'admin' }, async ({ req, params, auth }) => ({ tag: await updateTag(auth, idParam(params.id), zodSchema_tagSave.parse(await req.json())) }));

/** 🔐 admin - ⚠️ sai de todos os eventos */
export const DELETE = route<{ id: string }>({ auth: 'admin' }, async ({ params, auth }) => deleteTag(auth, idParam(params.id)));
