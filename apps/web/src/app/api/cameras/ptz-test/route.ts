/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Testar PTZ (antes de salvar): o que a câmera suporta pelo ONVIF. ⚠️ Gira a câmera um pouco e volta.
 */
import { zodSchema_ptzTest, type PtzCaps } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { ptzTest } from '@/server/ptz';

/** 🔐 admin */
export const POST = route({ auth: 'admin' }, async ({ req }): Promise<{ caps: PtzCaps }> => ({ caps: await ptzTest(zodSchema_ptzTest.parse(await req.json())) }));
