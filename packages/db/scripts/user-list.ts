/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Lista os usuários. Uso: npm run user:list   |   no Docker: npm run nvr:user -- user-list.ts
 */
import { prisma } from '../src';

const users = await prisma.user.findMany({ orderBy: { id: 'asc' } });
if (!users.length) console.log('Nenhum usuário: abra o sistema no navegador para fazer o primeiro acesso.');
for (const u of users) console.log(`#${u.id}  ${u.login.padEnd(20)} ${u.role.padEnd(7)} ${u.active ? 'ativo  ' : 'inativo'}  ${u.name}`);
await prisma.$disconnect();
