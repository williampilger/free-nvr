/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Envio de arquivos gravados com suporte a Range (o player pula para qualquer ponto; o Safari exige)
 */
import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';
import { exportsDir, recordingsDir } from '@nvr/db';
import { NotFoundError } from '@/lib/errors';

/** caminho relativo do banco -> absoluto, sem deixar sair da pasta das gravações */
export function recordingPath(rel: string): string {
    return inside(recordingsDir(), rel);
}

/** caminho relativo de uma exportação -> absoluto, sem sair da pasta das exportações */
export function exportPath(rel: string): string {
    return inside(exportsDir(), rel);
}

function inside(dir: string, rel: string): string {
    const root = path.resolve(dir);
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(root + path.sep)) throw new NotFoundError('Arquivo não encontrado', 261214180301);
    return abs;
}

export function sendFile(req: NextRequest, abs: string, opts: { type: string, downloadName?: string, cache?: string }): Response {
    let st: fs.Stats;
    try { st = fs.statSync(abs); } catch { throw new NotFoundError('O arquivo não existe mais (apagado pela limpeza?)', 261214180302); }
    const headers: Record<string, string> = {
        'Content-Type': opts.type,
        'Accept-Ranges': 'bytes',
        'Cache-Control': opts.cache ?? 'private, max-age=3600',
        'Last-Modified': st.mtime.toUTCString(),
    };
    if (opts.downloadName) headers['Content-Disposition'] = `attachment; filename="${opts.downloadName}"`;

    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
    if (range && st.size > 0) {
        let start = range[1] ? Number(range[1]) : NaN;
        let end = range[2] ? Number(range[2]) : st.size - 1;
        if (Number.isNaN(start)) { start = Math.max(0, st.size - end); end = st.size - 1; } // bytes=-N
        end = Math.min(end, st.size - 1);
        if (start > end || start >= st.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
        const stream = Readable.toWeb(fs.createReadStream(abs, { start, end })) as ReadableStream;
        return new Response(stream, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': String(end - start + 1) } });
    }
    const stream = Readable.toWeb(fs.createReadStream(abs)) as ReadableStream;
    return new Response(stream, { status: 200, headers: { ...headers, 'Content-Length': String(st.size) } });
}
