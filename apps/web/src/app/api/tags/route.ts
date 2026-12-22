/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.22 - Tags (etiquetas): lista e criar (na hora de marcar um evento)
 */
import { zodSchema_tagSave } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { createTag, listTags } from '@/server/tags';

/** 🔐 (administrador recebe também em quantos eventos cada uma está) */
export const GET = route({}, async ({ auth }) => ({ tags: await listTags(auth) }));

/** 🔐 - nome que já existe (sem olhar maiúsculas) devolve a existente */
export const POST = route({}, async ({ req, auth }) => createTag(auth, zodSchema_tagSave.parse(await req.json())));
