/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Exportações da pessoa: listar e pedir uma nova (o recorder monta o arquivo)
 */
import { zodSchema_exportCreate } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { createExport, listExports } from '@/server/exports';

/** 🔐 */
export const GET = route({}, async ({ auth }) => ({ exports: await listExports(auth) }));

/** 🔐 só câmeras que a pessoa pode ver */
export const POST = route({}, async ({ req, auth }) => ({ export: await createExport(auth, zodSchema_exportCreate.parse(await req.json())) }));
