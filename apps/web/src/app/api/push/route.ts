/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Avisos por push: chave pública + aparelhos (GET), ativar/ajustar este aparelho (POST), parar (DELETE)
 */
import { zodSchema_pushSubscribe, zodSchema_pushUnsubscribe } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { pushInfo, pushSubscribe, pushUnsubscribe } from '@/server/alerts';

/** 🔐 usuário. ?endpoint= marca qual é este aparelho */
export const GET = route({}, async ({ req, auth }) => pushInfo(auth, req.nextUrl.searchParams.get('endpoint')));

/** 🔐 usuário */
export const POST = route({}, async ({ req, auth }) => pushSubscribe(auth, zodSchema_pushSubscribe.parse(await req.json())));

/** 🔐 usuário (só os próprios aparelhos) */
export const DELETE = route({}, async ({ req, auth }) => pushUnsubscribe(auth, zodSchema_pushUnsubscribe.parse(await req.json())));
