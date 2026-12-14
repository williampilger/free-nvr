/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Procurar câmeras na rede
 */
import { route } from '@/lib/authenticate';
import { discover } from '@/server/discover';

/** 🔐 admin. Demora ~10-15 s (espera as câmeras responderem). */
export const GET = route({ auth: 'admin' }, async () => discover());
