'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurar > Usuários: quem entra, o que pode (admin / só assistir) e quais câmeras vê
 */
import { useEffect, useState } from 'react';
import { MdAdd, MdDelete, MdEdit } from 'react-icons/md';
import { ROLE_LABEL, timeAgo, type CameraInfo, type Role, type UserInfo, type UserSaveData } from '@nvr/shared';
import API from '@/api';
import { useAccount } from '@/components/Account';
import { Card, Checkbox, Field, Input, Modal, PageHeader, Segmented, Spinner, useConfirm } from '@/components/ui';
import { ConfigTabs } from './shared';

const EMPTY: UserSaveData = { name: '', login: '', password: '', role: 'viewer', active: true, allCameras: true, cameraIds: [] };

export default function UsersView() {
    const { state } = useAccount();
    const [users, setUsers] = useState<UserInfo[] | null>(null);
    const [cams, setCams] = useState<CameraInfo[]>([]);
    const [edit, setEdit] = useState<{ id: number | null, d: UserSaveData } | null>(null);
    const { confirm, node } = useConfirm();

    const load = async () => { const r = await API.users.list(); if (r.success) setUsers(r.data.users); };
    useEffect(() => { void load(); void API.cameras.list().then(r => { if (r.success) setCams(r.data.cameras); }); }, []);

    const save = async () => {
        if (!edit) return;
        const r = edit.id ? await API.users.update(edit.id, edit.d) : await API.users.create(edit.d);
        if (r.success) { setEdit(null); void load(); }
    };
    const set = (p: Partial<UserSaveData>) => setEdit(e => (e ? { ...e, d: { ...e.d, ...p } } : e));

    return (
        <>
            <PageHeader title="Configurar" />
            <ConfigTabs />
            {node}
            <Card title="Usuários" actions={<button className="btn btn-primary btn-xs" onClick={() => setEdit({ id: null, d: EMPTY })}><MdAdd /> Novo</button>}>
                {!users ? <Spinner /> : (
                    <ul className="divide-y divide-line">
                        {users.map(u => (
                            <li key={u.id} className="flex items-center justify-between gap-2 py-2.5">
                                <div className="min-w-0">
                                    <div className="truncate font-medium">{u.name} <span className="text-ink-faint">({u.login})</span></div>
                                    <div className="flex flex-wrap gap-1 pt-0.5">
                                        <span className={`chip ${u.role === 'admin' ? 'bg-accent-soft text-accent' : ''}`}>{ROLE_LABEL[u.role]}</span>
                                        {!u.active && <span className="chip bg-danger-soft text-danger">desativado</span>}
                                        {u.role !== 'admin' && <span className="chip">{u.allCameras ? 'todas as câmeras' : `${u.cameraIds.length} câmera(s)`}</span>}
                                        <span className="chip">entrou {timeAgo(u.lastLoginAt)}</span>
                                    </div>
                                </div>
                                <div className="flex shrink-0 gap-1">
                                    <button className="btn btn-ghost btn-xs" title="Editar" onClick={() => setEdit({ id: u.id, d: { name: u.name, login: u.login, password: '', role: u.role, active: u.active, allCameras: u.allCameras, cameraIds: u.cameraIds } })}><MdEdit className="text-lg" /></button>
                                    {u.id !== state?.session?.user.id && <button className="btn btn-ghost btn-xs" title="Excluir" onClick={async () => { if (await confirm('Excluir usuário?', <>{u.name} ({u.login}) não vai mais conseguir entrar.</>, { danger: true, ok: 'Excluir' })) { await API.users.remove(u.id); void load(); } }}><MdDelete className="text-lg" /></button>}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>

            <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar usuário' : 'Novo usuário'}
                footer={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn btn-primary" onClick={() => void save()}>Salvar</button></>}>
                {edit && (
                    <div className="flex flex-col gap-3">
                        <Field label="Nome"><Input value={edit.d.name} onChange={v => set({ name: v })} maxLength={60} /></Field>
                        <Field label="Usuário (para entrar)"><Input value={edit.d.login} onChange={v => set({ login: v })} autoCapitalize="none" autoComplete="off" /></Field>
                        <Field label={edit.id ? 'Nova senha (vazio = não muda)' : 'Senha'} hint="Mínimo de 8 caracteres. Trocar a senha desconecta o usuário dos aparelhos.">
                            <Input type="password" value={edit.d.password} onChange={v => set({ password: v })} autoComplete="new-password" />
                        </Field>
                        <Field label="Pode">
                            <Segmented value={edit.d.role} onChange={(r: Role) => set({ role: r })} options={[{ value: 'viewer', label: 'Só assistir' }, { value: 'admin', label: 'Administrar tudo' }]} />
                        </Field>
                        {edit.d.role === 'viewer' && (
                            <div className="panel bg-surface-alt p-3">
                                <Checkbox checked={edit.d.allCameras} onChange={v => set({ allCameras: v })} label="Ver todas as câmeras (inclusive as que forem adicionadas depois)" />
                                {!edit.d.allCameras && (
                                    <div className="mt-1 grid gap-x-3 sm:grid-cols-2">
                                        {cams.map(c => (
                                            <Checkbox key={c.id} checked={edit.d.cameraIds.includes(c.id)} label={c.name}
                                                onChange={v => set({ cameraIds: v ? [...edit.d.cameraIds, c.id] : edit.d.cameraIds.filter(x => x !== c.id) })} />
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                        <Checkbox checked={edit.d.active} onChange={v => set({ active: v })} label="Ativo (pode entrar)" />
                    </div>
                )}
            </Modal>
        </>
    );
}
