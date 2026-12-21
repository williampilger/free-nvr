/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - "Descobrir" o que a câmera oferece pelo ONVIF: comandos auxiliares (luz, sirene), relés, alto-falante
 */
import { zodSchema_ptzTest, type CameraFeatures } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { discoverFeatures } from '@/server/alerts';

/** 🔐 admin. Não mexe na câmera */
export const POST = route({ auth: 'admin' }, async ({ req }): Promise<{ features: CameraFeatures }> => ({ features: await discoverFeatures(zodSchema_ptzTest.parse(await req.json())) }));
