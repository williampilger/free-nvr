/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Perfis de uma câmera ONVIF (imagem principal e secundária)
 */
import { zodSchema_onvifProfiles } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { onvifProfiles } from '@/server/go2rtc';

/** 🔐 admin */
export const POST = route({ auth: 'admin' }, async ({ req }) => {
    const d = zodSchema_onvifProfiles.parse(await req.json());
    return { profiles: await onvifProfiles(d.host, d.port, d.user, d.password) };
});
