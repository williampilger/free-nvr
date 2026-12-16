/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Gravação manual (botão Gravar do ao vivo): { action: 'start' | 'stop' }
 * Parar já pede a exportação do trecho (exportId) para a pessoa baixar quando ficar pronta.
 */
import { zodSchema_manual, type ManualResult } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { manualRecording } from '@/server/exports';

/** 🔐 quem pode ver a câmera */
export const POST = route<{ id: string }>({}, async ({ req, params, auth }): Promise<ManualResult> => {
    const d = zodSchema_manual.parse(await req.json());
    return manualRecording(auth, idParam(params.id), d.action);
});
