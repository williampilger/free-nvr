/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Baixar a configuração atual (backup na hora, sem gravar no servidor)
 */
import { exportConfig } from '@nvr/db';
import { route } from '@/lib/authenticate';

/** 🔐 admin ⚠️ o arquivo tem as senhas das câmeras */
export const GET = route({ auth: 'admin' }, async () => {
    const d = new Date();
    const stamp = d.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
    return new Response(JSON.stringify(await exportConfig(), null, 2), {
        headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="nvr-config-${stamp}.json"`, 'Cache-Control': 'no-store' },
    });
});
