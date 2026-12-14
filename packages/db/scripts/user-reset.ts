/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Esqueceu a senha? Define uma senha nova para o usuário (e o reativa), encerrando as sessões dele.
 * Uso: npm run user:reset -- <login> <nova-senha>   |   no Docker: npm run nvr:user -- user-reset.ts <login> <nova-senha>
 */
import { hash } from '@node-rs/argon2';
import { prisma } from '../src';

const [login, password] = process.argv.slice(2);
if (!login || !password || password.length < 8) {
    console.error('Uso: user-reset.ts <login> <nova-senha (mín. 8 caracteres)>');
    process.exit(1);
}
const user = await prisma.user.findUnique({ where: { login: login.toLowerCase() } });
if (!user) {
    console.error(`Usuário "${login}" não encontrado. Veja a lista com user-list.ts`);
    process.exit(1);
}
await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hash(password), active: true } });
await prisma.userSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
console.log(`Senha de "${user.login}" alterada. Sessões abertas foram encerradas.`);
await prisma.$disconnect();
