/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Respostas JSON - base: webcast
 */
import { NextResponse } from 'next/server';

export function json(data: unknown, status = 200, headers?: HeadersInit): NextResponse {
    return new NextResponse(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}

export const msg = (code: number, message: string, status = 200) => json({ msg: `${code} - ${message}` }, status);
