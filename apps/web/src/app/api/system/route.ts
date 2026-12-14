/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Situação do sistema
 */
import { route } from '@/lib/authenticate';
import { systemInfo } from '@/server/system';

/** 🔐 admin */
export const GET = route({ auth: 'admin' }, async () => systemInfo());
