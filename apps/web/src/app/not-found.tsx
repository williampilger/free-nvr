/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Página não encontrada
 */
import Link from 'next/link';

export default function NotFound() {
    return (
        <div className="flex min-h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <h1 className="text-2xl font-bold">Página não encontrada</h1>
            <Link href="/" className="btn btn-primary">Voltar para as câmeras</Link>
        </div>
    );
}
