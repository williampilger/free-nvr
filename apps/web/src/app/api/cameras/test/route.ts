/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Testar conexão (antes de salvar): foto e codecs da principal e da secundária
 * 2026.12.15 - RTSP que falha por TCP é testado de novo por UDP (Yoosee e muitas genéricas só falam UDP)
 */
import { isRtspSource, withRtspTransport, zodSchema_cameraTest, type CameraTestResult } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { testSource } from '@/server/go2rtc';

/** 🔐 admin */
export const POST = route({ auth: 'admin' }, async ({ req }): Promise<CameraTestResult> => {
    const d = zodSchema_cameraTest.parse(await req.json());
    const [main, sub] = await Promise.all([testSource(d.sourceMain), d.sourceSub ? testSource(d.sourceSub) : Promise.resolve(null)]);
    // a câmera pode simplesmente não aceitar RTSP por TCP (o único que o go2rtc fala nativo): tenta por UDP
    if (!main.ok && isRtspSource(d.sourceMain)) {
        const udpSub = d.sourceSub ? withRtspTransport(d.sourceSub, 'udp') : null;
        const [uMain, uSub] = await Promise.all([testSource(withRtspTransport(d.sourceMain, 'udp')), udpSub ? testSource(udpSub) : Promise.resolve(null)]);
        if (uMain.ok) return { main: uMain, sub: uSub, udpFallback: true };
    }
    return { main, sub, udpFallback: false };
});
