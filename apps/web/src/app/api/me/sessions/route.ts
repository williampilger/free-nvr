/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Meus aparelhos (sessões abertas)
 */
import { prisma } from '@nvr/db';
import type { DeviceSessionInfo } from '@nvr/shared';
import { route } from '@/lib/authenticate';

/** 🔐 */
export const GET = route({}, async ({ auth }) => {
    const rows = await prisma.userSession.findMany({ where: { userId: auth.user.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: 'desc' } });
    const aparelhos: DeviceSessionInfo[] = rows.map(s => ({ id: s.id, deviceName: s.deviceName, userAgent: s.userAgent, lastSeenAt: s.lastSeenAt.toISOString(), createdAt: s.createdAt.toISOString(), current: s.id === auth.sessionId }));
    return { aparelhos };
});
