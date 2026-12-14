/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Preparação (serviço `init` do docker-compose, roda antes de tudo, depois das migrations):
 *   cria as pastas e escreve o go2rtc.yaml. Assim o go2rtc já sobe escutando só em 127.0.0.1 e com as câmeras.
 */
import { dbReady, ensureDirs, prisma } from '@nvr/db';
import { loadCameras, toSpecs } from './config';
import { writeConfig } from './go2rtc';
import LogSystem from './log';

try {
    ensureDirs();
    await dbReady();
    const { enabled } = await loadCameras();
    writeConfig(toSpecs(enabled));
    LogSystem.info(261214140101, `preparação concluída: ${enabled.length} câmera(s) no go2rtc`);
    await prisma.$disconnect();
} catch (e) {
    LogSystem.fatal(261214140102, `preparação falhou: ${(e as Error).message}`);
    process.exit(1);
}
