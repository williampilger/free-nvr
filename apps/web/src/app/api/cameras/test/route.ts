/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Testar conexão (antes de salvar): foto e codecs da principal e da secundária
 */
import { zodSchema_cameraTest, type CameraTestResult } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { testSource } from '@/server/go2rtc';

/** 🔐 admin */
export const POST = route({ auth: 'admin' }, async ({ req }): Promise<CameraTestResult> => {
    const d = zodSchema_cameraTest.parse(await req.json());
    const [main, sub] = await Promise.all([testSource(d.sourceMain), d.sourceSub ? testSource(d.sourceSub) : Promise.resolve(null)]);
    return { main, sub };
});
