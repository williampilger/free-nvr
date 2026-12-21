'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Adicionar / editar câmera
 *
 * Caminho mais curto para quem não entende de câmera:
 *  1. "Procurar na rede" acha as câmeras (ONVIF, XMeye, porta RTSP aberta) e já preenche o IP e o tipo;
 *  2. escolhe a marca (ou ONVIF), põe usuário e senha;
 *  3. "Testar" mostra a foto da câmera (principal e secundária) antes de salvar.
 * Quem sabe o que quer: "Endereço manual" (RTSP/HTTP) ou "Avançado" (qualquer fonte do go2rtc), e os endereços
 * gerados podem ser editados à mão em "Endereços".
 * 2026.12.21 - PTZ (câmera que gira): ligar, testar pelo ONVIF, velocidade, travas, volta automática, seguir movimento.
 *   A posição padrão e os limites se marcam no ao vivo, levando a câmera até lá com o joystick.
 */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { MdArrowBack, MdCheckCircle, MdDelete, MdEdit, MdError, MdManageSearch, MdNetworkCheck, MdOpenWith, MdSave } from 'react-icons/md';
import { toast } from 'react-toastify';
import {
    DETECT_MODE_HINT, DETECT_MODE_LABEL, DETECT_MODES, OBJECT_LABEL_NAME, OBJECT_LABELS,
    CAMERA_PRESETS, STREAM_MODE_HINT, STREAM_MODE_LABEL, STREAM_MODES, PRESET_FIELD_LABEL, RECORD_MODE_LABEL, RECORD_MODES, RTSP_TRANSPORT_LABEL, RTSP_TRANSPORTS, TRANSCODE_LABEL, TRANSCODES,
    TRANSPORT_FIELD_LABEL, buildSources, presetByKey, presetUsesRtsp, redactUrl, transportOf, withRtspTransport,
    PTZ_DEFAULTS, PTZ_LIMIT_LABEL, PTZ_LIMIT_SIDES, PTZ_TRACK_TARGET_LABEL, PTZ_TRACK_TARGETS, defaultOnvifPort,
    type CameraSaveData, type PtzCaps, type PtzConfig, type RtspTransport, type CameraTestResult, type ConnectionValues, type DiscoveredDevice, type PresetField, type StreamTestResult,
} from '@nvr/shared';
import API from '@/api';
import { OBJECT_ICON } from '@/components/ObjectLabel';
import { Card, Checkbox, Field, Input, Modal, Notice, NumberInput, PageHeader, Select, Spinner, useConfirm } from '@/components/ui';

const DEFAULT_FORM: Omit<CameraSaveData, 'sourceMain' | 'sourceSub' | 'connection'> = {
    name: '', enabled: true, recordMode: 'continuous', recordAudio: true, transcode: 'copy', streamMode: 'standard', retentionDays: null,
    motionEnabled: true, motionSensitivity: 50, detectLabels: [...OBJECT_LABELS], detectMode: 'ai', motionDebug: false, preSeconds: 5, postSeconds: 10,
    ptz: null,
};

const withDefaults = (key: string, base: Partial<ConnectionValues> = {}): ConnectionValues => {
    const p = presetByKey(key);
    return { preset: p.key, port: p.defaults.port ?? null, user: p.defaults.user ?? '', channel: p.defaults.channel ?? null, device: p.defaults.device ?? '', transport: p.defaults.transport ?? 'tcp', password: '', host: '', url: '', subUrl: '', ...base };
};

export default function CameraEditView({ id }: { id: number | null }) {
    const router = useRouter();
    const first = useSearchParams().get('primeira') === '1';
    const [loaded, setLoaded] = useState(!id);
    const [form, setForm] = useState(DEFAULT_FORM);
    const [conn, setConn] = useState<ConnectionValues>(() => withDefaults('onvif'));
    /** endereços escolhidos à mão (perfis ONVIF ou edição): não são recalculados pelo formulário */
    const [manual, setManual] = useState<{ main: string, sub: string } | null>(null);
    const [showSources, setShowSources] = useState(false);
    const [test, setTest] = useState<CameraTestResult | null>(null);
    const [testing, setTesting] = useState(false);
    const [saving, setSaving] = useState(false);
    const [profiles, setProfiles] = useState<{ url: string, name: string | null }[] | null>(null);
    const [scanOpen, setScanOpen] = useState(false);
    const [removeOpen, setRemoveOpen] = useState(false);
    const [purge, setPurge] = useState(false);
    const { confirm, node } = useConfirm();

    useEffect(() => {
        if (!id) return;
        void API.cameras.get(id).then(r => {
            if (!r.success) { router.replace('/config/cameras'); return; }
            const c = r.data.camera;
            setForm({ name: c.name, enabled: c.enabled, recordMode: c.recordMode, recordAudio: c.recordAudio, transcode: c.transcode, streamMode: c.streamMode, retentionDays: c.retentionDays, motionEnabled: c.motionEnabled, motionSensitivity: c.motionSensitivity, detectLabels: c.detectLabels, detectMode: c.detectMode, motionDebug: c.motionDebug, preSeconds: c.preSeconds, postSeconds: c.postSeconds, ptz: c.ptzConfig });
            const cv = c.connection ? withDefaults(c.connection.preset, c.connection) : withDefaults('custom', { url: c.sourceMain, subUrl: c.sourceSub ?? '' });
            setConn(cv);
            const built = buildSources(cv);
            if (built.main !== c.sourceMain || (built.sub ?? '') !== (c.sourceSub ?? '')) setManual({ main: c.sourceMain, sub: c.sourceSub ?? '' });
            setLoaded(true);
        });
    }, [id, router]);

    const preset = presetByKey(conn.preset);
    const built = useMemo(() => buildSources(conn), [conn]);
    const usesRtsp = useMemo(() => presetUsesRtsp(conn), [conn]);
    const sources = manual ?? { main: built.main, sub: built.sub ?? '' };
    /** a câmera tem imagem secundária própria (o modo das imagens só faz sentido com ela) */
    const hasSubSource = !!sources.sub.trim();
    const setF = (p: Partial<typeof form>) => setForm(f => ({ ...f, ...p }));
    const setC = (p: Partial<ConnectionValues>) => { setConn(c => ({ ...c, ...p })); setTest(null); };
    const changePreset = (key: string) => {
        setConn(c => withDefaults(key, { host: c.host, user: c.user || presetByKey(key).defaults.user || '', password: c.password }));
        setManual(null);
        setProfiles(null);
        setTest(null);
    };

    const runTest = async () => {
        if (!sources.main) { toast.error('Preencha os dados da câmera'); return; }
        setTesting(true);
        setTest(null);
        const r = await API.cameras.test(sources.main, sources.sub || null);
        setTesting(false);
        if (r.success) setTest(r.data);
    };

    /** o teste achou que só funciona por UDP: aplica sem perder o resultado do teste */
    const applyUdp = () => {
        if (manual) setManual({ main: withRtspTransport(manual.main, 'udp'), sub: manual.sub ? withRtspTransport(manual.sub, 'udp') : '' });
        else setConn(c => ({ ...c, transport: 'udp' }));
        setTest(t => (t ? { ...t, udpFallback: false } : t));
        toast.success('Transporte trocado para UDP');
    };

    const findProfiles = async () => {
        if (!conn.host) { toast.error('Informe o IP da câmera'); return; }
        setTesting(true);
        const r = await API.discover.onvif({ host: conn.host.trim(), port: conn.port ?? 80, user: conn.user ?? '', password: conn.password ?? '' });
        setTesting(false);
        if (!r.success) return;
        if (!r.data.profiles.length) { toast.warn('A câmera não respondeu com perfis. Confira IP, porta (geralmente 80, 8000 ou 8080), usuário e senha.'); return; }
        setProfiles(r.data.profiles);
        setManual({ main: r.data.profiles[0].url, sub: r.data.profiles[1]?.url ?? '' });
        setTest(null);
        toast.success(`${r.data.profiles.length} perfil(is) encontrado(s)`);
    };

    const pickDevice = (d: DiscoveredDevice) => {
        const key = d.kinds.includes('onvif') ? 'onvif' : d.kinds.includes('dvrip') ? 'xmeye' : conn.preset === 'onvif' || conn.preset === 'xmeye' ? 'rtsp' : conn.preset;
        const base = withDefaults(key, { host: d.host, user: conn.user || presetByKey(key).defaults.user || '', password: conn.password });
        if (key === 'onvif' && d.port) base.port = d.port;
        if (key === 'rtsp') base.url = `rtsp://${d.host}:554/`;
        setConn(base);
        setManual(null);
        setProfiles(null);
        setTest(null);
        if (!form.name) setF({ name: d.name ? d.name.slice(0, 60) : `Câmera ${d.host}` });
        setScanOpen(false);
        if (key === 'rtsp') toast.info('Câmera com RTSP: escolha a marca (ou complete o endereço) e teste');
    };

    const save = async () => {
        if (!form.name.trim()) { toast.error('Dê um nome para a câmera'); return; }
        if (!sources.main) { toast.error('Preencha os dados de conexão'); return; }
        if (!test?.main.ok && !(await confirm('Salvar sem testar?', 'A conexão não foi testada (ou o teste falhou). Salvar mesmo assim?', { ok: 'Salvar' }))) return;
        setSaving(true);
        const data: CameraSaveData = { ...form, sourceMain: sources.main, sourceSub: sources.sub || null, connection: conn };
        const r = id ? await API.cameras.update(id, data) : await API.cameras.create(data);
        setSaving(false);
        if (r.success) router.push(first ? '/' : '/config/cameras');
    };

    const remove = async () => {
        if (!id) return;
        if ((await API.cameras.remove(id, purge)).success) router.push('/config/cameras');
    };

    if (!loaded) return <Spinner />;
    const events = form.recordMode === 'events';

    return (
        <>
            {node}
            <PageHeader title={id ? `Câmera: ${form.name || '...'}` : 'Adicionar câmera'}
                actions={<Link href="/config/cameras" className="btn btn-ghost"><MdArrowBack /> Câmeras</Link>} />
            {first && <div className="mb-4"><Notice kind="ok">Sistema criado! Agora adicione a primeira câmera. A câmera precisa estar ligada e na mesma rede deste servidor.</Notice></div>}

            <div className="flex flex-col gap-4">
                <Card title="1. Conexão" actions={<button className="btn btn-xs" onClick={() => setScanOpen(true)}><MdManageSearch /> Procurar na rede</button>}>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Marca / tipo" className="sm:col-span-2">
                            <Select value={conn.preset} onChange={changePreset} options={CAMERA_PRESETS.map(p => ({ value: p.key, label: p.label, group: p.group }))} />
                        </Field>
                        {preset.fields.map(f => <ConnField key={f} f={f} conn={conn} setC={setC} />)}
                        {usesRtsp && (
                            <Field label={TRANSPORT_FIELD_LABEL}>
                                <Select value={transportOf(conn)} onChange={v => setC({ transport: v as RtspTransport })} options={RTSP_TRANSPORTS.map(t => ({ value: t, label: RTSP_TRANSPORT_LABEL[t] }))} />
                            </Field>
                        )}
                    </div>
                    {preset.hint && <p className="mt-2 text-[12px] text-ink-faint">{preset.hint}</p>}

                    {conn.preset === 'onvif' && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button className="btn btn-xs" onClick={() => void findProfiles()} disabled={testing}><MdManageSearch /> Buscar perfis</button>
                            {profiles && <span className="text-[12px] text-ink-muted">{profiles.length} perfil(is): escolha em Endereços, se quiser trocar</span>}
                        </div>
                    )}

                    <div className="mt-3 rounded-lg border border-line bg-surface-alt p-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="lbl">Endereços {manual && '(escolhidos à mão)'}</span>
                            <div className="flex gap-1">
                                {manual && <button className="btn btn-ghost btn-xs" onClick={() => { setManual(null); setProfiles(null); }}>Voltar ao automático</button>}
                                <button className="btn btn-ghost btn-xs" onClick={() => setShowSources(s => !s)}><MdEdit /> {showSources ? 'Fechar' : 'Ver / editar'}</button>
                            </div>
                        </div>
                        {!showSources
                            ? (
                                <div className="mt-1 break-all font-mono text-[12px] text-ink-muted">
                                    <div>principal: {sources.main ? redactUrl(sources.main) : '-'}</div>
                                    <div>secundária: {sources.sub ? redactUrl(sources.sub) : 'nenhuma (a grade e o movimento usam a principal)'}</div>
                                </div>
                            )
                            : (
                                <div className="mt-2 flex flex-col gap-2">
                                    {profiles && profiles.length > 1 && (
                                        <div className="grid gap-2 sm:grid-cols-2">
                                            <Field label="Perfil principal"><Select value={sources.main} onChange={v => setManual({ main: v, sub: sources.sub })} options={profiles.map(p => ({ value: p.url, label: p.name ?? redactUrl(p.url) }))} /></Field>
                                            <Field label="Perfil secundário"><Select value={sources.sub} onChange={v => setManual({ main: sources.main, sub: v })} options={[{ value: '', label: 'nenhum' }, ...profiles.map(p => ({ value: p.url, label: p.name ?? redactUrl(p.url) }))]} /></Field>
                                        </div>
                                    )}
                                    <Field label="Principal (gravação)"><Input value={sources.main} onChange={v => setManual({ main: v, sub: sources.sub })} className="font-mono text-[12px]" /></Field>
                                    <Field label="Secundária (grade e movimento, opcional)"><Input value={sources.sub} onChange={v => setManual({ main: sources.main, sub: v })} className="font-mono text-[12px]" /></Field>
                                    <p className="text-[12px] text-ink-faint">Qualquer fonte que o go2rtc aceita (rtsp://, onvif://, dvrip://, http://, ffmpeg:...). ⚠️ Mostra a senha da câmera.</p>
                                </div>
                            )}
                    </div>

                    <div className="mt-3">
                        <button className="btn btn-primary" onClick={() => void runTest()} disabled={testing}><MdNetworkCheck /> {testing ? 'Testando... (até 30 s)' : 'Testar conexão'}</button>
                    </div>
                    {test && isHevc(test.main) && form.transcode === 'copy' && (
                        <div className="mt-3">
                            <Notice kind="info">
                                A imagem principal é H.265: economiza disco. Navegadores de computador que não o decodificam (Chrome e
                                Firefox sem aceleração de vídeo, comum no Linux) tocam as gravações pelo decodificador do próprio app,
                                sem som e usando a CPU do computador. Para som e reprodução leve em qualquer navegador, grave convertendo
                                para H.264 (usa a CPU do servidor).{' '}
                                <button className="btn btn-xs" onClick={() => setF({ transcode: 'h264' })}>Converter para H.264</button>
                            </Notice>
                        </div>
                    )}
                    {test?.udpFallback && (
                        <div className="mt-3">
                            <Notice kind="warn">
                                Por TCP a câmera não respondeu; por UDP funcionou (as fotos abaixo são do teste por UDP).{' '}
                                <button className="btn btn-xs" onClick={applyUdp}>Usar UDP</button>
                            </Notice>
                        </div>
                    )}
                    {test && (
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            <TestBox label="Principal" r={test.main} />
                            {test.sub && <TestBox label="Secundária" r={test.sub} />}
                        </div>
                    )}
                </Card>

                <Card title="2. Identificação">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Nome"><Input value={form.name} onChange={v => setF({ name: v })} placeholder="Ex.: Garagem, Portão, Quintal" maxLength={60} /></Field>
                        <div className="flex items-end"><Checkbox checked={form.enabled} onChange={v => setF({ enabled: v })} label="Ligada" hint="Desligada: não grava nem aparece no ao vivo" /></div>
                    </div>
                </Card>

                <Card title="3. Gravação">
                    <div className="flex flex-col gap-2">
                        {RECORD_MODES.map(m => (
                            <label key={m} className={`panel flex cursor-pointer items-center gap-3 p-3 ${form.recordMode === m ? 'border-accent bg-accent-soft' : 'bg-surface-alt'}`}>
                                <input type="radio" name="mode" className="h-5 w-5 accent-accent" checked={form.recordMode === m} onChange={() => setF({ recordMode: m })} />
                                <span>{RECORD_MODE_LABEL[m]}</span>
                            </label>
                        ))}
                    </div>
                    {form.recordMode !== 'off' && (
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            <Field label="Guardar por (dias)" hint="Vazio = o padrão do sistema"><NumberInput value={form.retentionDays} onChange={v => setF({ retentionDays: v })} min={1} max={3650} placeholder="padrão" /></Field>
                            <Field label="Vídeo"><Select value={form.transcode} onChange={v => setF({ transcode: v })} options={TRANSCODES.map(t => ({ value: t, label: TRANSCODE_LABEL[t] }))} /></Field>
                            <Checkbox checked={form.recordAudio} onChange={v => setF({ recordAudio: v })} label="Gravar o áudio (se a câmera tiver)" />
                        </div>
                    )}
                    {hasSubSource && (
                        <div className="mt-3">
                            <Field label="Imagem principal e secundária" hint={STREAM_MODE_HINT[form.streamMode]}>
                                <Select value={form.streamMode} onChange={v => setF({ streamMode: v })} options={STREAM_MODES.map(m => ({ value: m, label: STREAM_MODE_LABEL[m] }))} />
                            </Field>
                            <p className="mt-1 text-xs text-ink-faint">Em qualquer modo a gravação é uma só e nunca espera: se a imagem preferida não estiver chegando, grava a outra (marcada como baixa definição) e volta assim que ela chegar.</p>
                        </div>
                    )}
                </Card>

                <Card title="4. Movimento">
                    <Checkbox checked={form.motionEnabled || events} disabled={events} onChange={v => setF({ motionEnabled: v })}
                        label="Detectar movimento" hint={events ? 'Obrigatório no modo "gravar só quando houver movimento"' : 'Marca os movimentos na linha do tempo e na tela Eventos'} />
                    {(form.motionEnabled || events) && (
                        <div className="mt-3 grid gap-3 sm:grid-cols-3">
                            <Field label="Como decidir o que grava" className="sm:col-span-3" hint={DETECT_MODE_HINT[form.detectMode]}>
                                <Select value={form.detectMode} onChange={v => setF({ detectMode: v })} options={DETECT_MODES.map(m => ({ value: m, label: DETECT_MODE_LABEL[m] }))} />
                            </Field>
                            {form.detectMode === 'ai' && <Field label="Registrar movimento de" className="sm:col-span-3"
                                hint={form.detectLabels.includes('other')
                                    ? 'A IA identifica o que se moveu e marca cada evento. “Outro” = movimento sem pessoa, veículo nem animal (luz, sombra, folhas, chuva): desmarque para descartar esses alarmes.'
                                    : 'Movimento em que a IA não achar um destes é descartado: não vira evento' + (events ? ' nem fica gravado.' : '.')}>
                                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipos de movimento registrados">
                                    {OBJECT_LABELS.map(l => {
                                        const on = form.detectLabels.includes(l);
                                        const Icon = OBJECT_ICON[l];
                                        return (
                                            <button key={l} type="button" aria-pressed={on} className={`btn ${on ? 'btn-primary' : ''}`}
                                                disabled={on && form.detectLabels.length === 1} title={on && form.detectLabels.length === 1 ? 'Pelo menos um tipo' : undefined}
                                                onClick={() => setF({ detectLabels: on ? form.detectLabels.filter(x => x !== l) : OBJECT_LABELS.filter(x => x === l || form.detectLabels.includes(x)) })}>
                                                <Icon /> {OBJECT_LABEL_NAME[l]}
                                            </button>
                                        );
                                    })}
                                </div>
                            </Field>}
                            <Field label={`Sensibilidade: ${form.motionSensitivity}`} className="sm:col-span-3"
                                hint={form.detectMode === 'ai'
                                    ? 'Tamanho mínimo do que se move. Mudança de luz já é descontada; para alarme de luz, sombra ou folhas, desmarque “Outro” acima em vez de baixar a sensibilidade.'
                                    : 'Tamanho mínimo do que se move. Mudança de luz já é descontada; com alarme demais, baixe a sensibilidade (ligue o registro abaixo para ver o que está disparando).'}>
                                <input type="range" min={1} max={100} value={form.motionSensitivity} onChange={e => setF({ motionSensitivity: Number(e.target.value) })} className="w-full accent-accent" />
                            </Field>
                            {events && <Field label="Segundos antes" hint="Gravados antes do movimento"><NumberInput value={form.preSeconds} onChange={v => setF({ preSeconds: v ?? 5 })} min={0} max={60} /></Field>}
                            <Field label="Segundos depois" hint="Sem movimento por este tempo = fim do evento"><NumberInput value={form.postSeconds} onChange={v => setF({ postSeconds: v ?? 10 })} min={2} max={300} /></Field>
                            <div className="sm:col-span-3">
                                <Checkbox checked={form.motionDebug} onChange={v => setF({ motionDebug: v })} label="Registrar onde foi o movimento (diagnóstico)"
                                    hint="Guarda, junto da gravação, onde o detector viu movimento, o que disparou e o que a IA viu. Ao assistir, aparece por cima do vídeo (botão de grade para esconder); o vídeo não é alterado. Ocupa pouco disco e some com a gravação." />
                            </div>
                        </div>
                    )}
                </Card>

                <PtzCard id={id} ptz={form.ptz} setPtz={ptz => setF({ ptz })} conn={conn} mainSource={sources.main} />

                <div className="flex flex-wrap items-center gap-2">
                    <button className="btn btn-primary btn-lg" onClick={() => void save()} disabled={saving}><MdSave /> {saving ? 'Salvando...' : 'Salvar'}</button>
                    {id && <button className="btn btn-danger ml-auto" onClick={() => setRemoveOpen(true)}><MdDelete /> Remover câmera</button>}
                </div>
            </div>

            <ScanModal open={scanOpen} onClose={() => setScanOpen(false)} onPick={pickDevice} />
            <Modal open={removeOpen} onClose={() => setRemoveOpen(false)} title="Remover câmera?"
                footer={<><button className="btn" onClick={() => setRemoveOpen(false)}>Cancelar</button><button className="btn btn-live" onClick={() => void remove()}>Remover</button></>}>
                <p>A câmera <b>{form.name}</b> para de gravar e sai do ao vivo.</p>
                <div className="mt-3"><Checkbox checked={purge} onChange={setPurge} label="Apagar também todas as gravações dela agora" hint="Sem marcar, as gravações continuam até vencer a retenção" /></div>
            </Modal>
        </>
    );
}

function ConnField({ f, conn, setC }: { f: PresetField, conn: ConnectionValues, setC: (p: Partial<ConnectionValues>) => void }) {
    const label = PRESET_FIELD_LABEL[f];
    if (f === 'port' || f === 'channel') return <Field label={label}><NumberInput value={conn[f]} onChange={v => setC({ [f]: v })} min={1} max={f === 'port' ? 65535 : 256} /></Field>;
    if (f === 'password') return <Field label={label}><Input type="password" value={conn.password} onChange={v => setC({ password: v })} autoComplete="new-password" /></Field>;
    const wide = f === 'url' || f === 'subUrl';
    return (
        <Field label={label} className={wide ? 'sm:col-span-2' : ''}>
            <Input value={conn[f]} onChange={v => setC({ [f]: v })} autoCapitalize="none" autoComplete="off" spellCheck={false}
                placeholder={f === 'host' ? '192.168.0.50' : f === 'url' ? 'rtsp://usuario:senha@192.168.0.50:554/...' : undefined} className={wide ? 'font-mono text-[13px]' : ''} />
        </Field>
    );
}

function TestBox({ label, r }: { label: string, r: StreamTestResult }) {
    return (
        <div className="panel overflow-hidden bg-surface-alt">
            {r.snapshot ? <img src={r.snapshot} alt="" className="aspect-video w-full bg-stage object-contain" /> : <div className="flex aspect-video w-full items-center justify-center bg-stage text-ink-faint">sem imagem</div>}
            <div className="p-2 text-[13px]">
                <div className={`flex items-center gap-1 font-semibold ${r.ok ? 'text-ok' : 'text-danger'}`}>{r.ok ? <MdCheckCircle /> : <MdError />} {label}: {r.ok ? 'funcionando' : 'falhou'}</div>
                {r.error && <div className="mt-0.5 text-ink-muted">{r.error}</div>}
                {r.codecs.length > 0 && <div className="mt-0.5 text-[12px] text-ink-faint">{r.codecs.join(' · ')}</div>}
            </div>
        </div>
    );
}

function ScanModal({ open, onClose, onPick }: { open: boolean, onClose: () => void, onPick: (d: DiscoveredDevice) => void }) {
    const [busy, setBusy] = useState(false);
    const [res, setRes] = useState<{ devices: DiscoveredDevice[], subnets: string[] } | null>(null);
    const scan = async () => {
        setBusy(true);
        setRes(null);
        const r = await API.discover.scan();
        setBusy(false);
        if (r.success) setRes(r.data);
    };
    useEffect(() => { if (open && !res && !busy) void scan(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
    const KIND: Record<string, string> = { onvif: 'ONVIF', dvrip: 'XMeye', rtsp: 'RTSP' };
    return (
        <Modal open={open} onClose={onClose} title="Procurar câmeras na rede" wide
            footer={<button className="btn" onClick={() => void scan()} disabled={busy}>{busy ? 'Procurando...' : 'Procurar de novo'}</button>}>
            {busy && <Spinner label="Procurando câmeras (leva uns 15 segundos)..." />}
            {res && (
                <>
                    {!res.devices.length
                        ? <Notice kind="warn">Nenhuma câmera encontrada{res.subnets.length ? ` em ${res.subnets.map(s => `${s}.x`).join(', ')}` : ''}. Confira se a câmera está ligada e na mesma rede, ou preencha o IP à mão.</Notice>
                        : (
                            <ul className="divide-y divide-line">
                                {res.devices.map(d => (
                                    <li key={d.host} className="flex items-center justify-between gap-2 py-2">
                                        <div className="min-w-0">
                                            <div className="font-mono font-medium">{d.host}</div>
                                            <div className="flex flex-wrap gap-1 pt-0.5">
                                                {d.kinds.map(k => <span key={k} className="chip">{KIND[k]}</span>)}
                                                {d.name && <span className="chip max-w-[16rem] truncate">{d.name}</span>}
                                                {d.knownCameraId && <span className="chip bg-ok-soft text-ok">já cadastrada</span>}
                                            </div>
                                        </div>
                                        <button className="btn btn-xs shrink-0" onClick={() => onPick(d)}>Usar</button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    {res.subnets.length > 0 && <p className="mt-2 text-[12px] text-ink-faint">Redes procuradas: {res.subnets.map(s => `${s}.0/24`).join(', ')}. Outra rede? Defina NVR_DISCOVERY_SUBNETS no .env.</p>}
                </>
            )}
        </Modal>
    );
}

/** a fonte manda H.265/HEVC (pelos codecs do teste) */
const isHevc = (r: StreamTestResult) => r.codecs.some(c => /h\.?265|hevc/i.test(c));

/** host/usuário/senha para o ONVIF: do formulário, ou da URL da fonte (endereço manual) */
function onvifLogin(conn: ConnectionValues, main: string) {
    let host = conn.host?.trim() ?? '', user = conn.preset === 'yoosee' ? 'admin' : conn.user ?? '', password = conn.password ?? '';
    if (!host) {
        try {
            const u = new URL(main.replace(/^[a-z0-9+]+:/i, 'http:'));
            host = u.hostname.replace(/^\[|\]$/g, '');
            user ||= decodeURIComponent(u.username);
            password ||= decodeURIComponent(u.password);
        } catch { /* fonte sem URL */ }
    }
    return { host, user, password };
}

/** 5. PTZ: liga, testa e ajusta (posição padrão e limites são marcados no ao vivo) */
function PtzCard({ id, ptz, setPtz, conn, mainSource }: { id: number | null, ptz: PtzConfig | null, setPtz: (p: PtzConfig) => void, conn: ConnectionValues, mainSource: string }) {
    const [caps, setCaps] = useState<PtzCaps | null>(null);
    const [testing, setTesting] = useState(false);
    const on = !!ptz?.enabled;
    const p = ptz ?? PTZ_DEFAULTS;
    const set = (x: Partial<PtzConfig>) => setPtz({ ...p, ...x });

    // câmera já com PTZ: mostra o que o último teste descobriu
    useEffect(() => {
        if (!id || !on) return;
        void API.ptz.state(id).then(r => { if (r.success && r.data.state.caps) setCaps(c => c ?? r.data.state.caps); });
    }, [id, on]);

    const toggle = (v: boolean) => {
        if (!v) { set({ enabled: false }); return; }
        setPtz({ ...p, enabled: true, port: ptz ? p.port : defaultOnvifPort(conn.preset, conn.port) });
    };

    const runTest = async () => {
        const login = onvifLogin(conn, mainSource);
        if (!login.host) { toast.error('Informe o IP da câmera'); return; }
        setTesting(true);
        const r = await API.ptz.test({ ...login, port: p.port, cameraId: id });
        setTesting(false);
        if (!r.success) return;
        setCaps(r.data.caps);
        if (r.data.caps.ok) toast.success('A câmera respondeu pelo ONVIF');
    };

    const lim = p.limits;
    const limits = lim ? PTZ_LIMIT_SIDES.filter(k => lim[k] !== null).map(k => PTZ_LIMIT_LABEL[k]) : [];
    return (
        <Card title="5. Câmera que gira (PTZ)">
            <Checkbox checked={on} onChange={toggle} label="Controlar o movimento da câmera"
                hint="Joystick no ao vivo, posição padrão, limites e seguir movimento. Pelo ONVIF: a câmera precisa ter o ONVIF ligado (no app dela)." />
            {on && (
                <div className="mt-3 flex flex-col gap-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Porta do ONVIF" hint="Yoosee: 5000. A maioria: 80 (ou 8000, 8080, 8899)"><NumberInput value={p.port} onChange={v => set({ port: v ?? 80 })} min={1} max={65535} /></Field>
                        <div className="flex items-end sm:col-span-2">
                            <button className="btn" onClick={() => void runTest()} disabled={testing} title="Conecta pelo ONVIF e gira a câmera um pouco, ida e volta">
                                <MdOpenWith /> {testing ? 'Testando (a câmera vai girar um pouco)...' : 'Testar PTZ'}
                            </button>
                        </div>
                    </div>
                    {caps && <PtzCapsBox caps={caps} />}
                    <Field label={`Velocidade: ${Math.round(p.speed * 100)}%`} hint="Do joystick no máximo e do seguir movimento. Câmera barata costuma ter uma velocidade só.">
                        <input type="range" min={10} max={100} value={Math.round(p.speed * 100)} onChange={e => set({ speed: Number(e.target.value) / 100 })} className="w-full accent-accent" />
                    </Field>
                    <div className="grid gap-x-4 sm:grid-cols-2">
                        <Checkbox checked={p.lockPan} onChange={v => set({ lockPan: v })} label="Travar o giro para os lados" hint="Nunca gira na horizontal" />
                        <Checkbox checked={p.lockTilt} onChange={v => set({ lockTilt: v })} label="Travar o giro para cima/baixo" hint="Nunca gira na vertical" />
                        <Checkbox checked={p.invertPan} onChange={v => set({ invertPan: v })} label="Inverter esquerda/direita" hint="Câmera instalada de cabeça para baixo ou que gira ao contrário" />
                        <Checkbox checked={p.invertTilt} onChange={v => set({ invertTilt: v })} label="Inverter cima/baixo" />
                        <Checkbox checked={p.viewersCanMove} onChange={v => set({ viewersCanMove: v })} label="Quem não é administrador também pode mover" />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Voltar para a posição padrão depois de (segundos parada)" hint="0 = não volta sozinha. Conta desde o último movimento (joystick ou seguindo).">
                            <NumberInput value={p.returnAfterSeconds} onChange={v => set({ returnAfterSeconds: v ?? 0 })} min={0} max={3600} />
                        </Field>
                        {!caps?.position && (
                            <Field label="Tempo para girar de um extremo ao outro (s)" hint="A câmera não informa onde está: a posição é estimada pelo tempo de giro. Ajuste se a volta para a posição padrão errar sempre para o mesmo lado.">
                                <NumberInput value={p.travelSeconds} onChange={v => set({ travelSeconds: v ?? 20 })} min={2} max={300} />
                            </Field>
                        )}
                    </div>
                    <div className="rounded-lg border border-line bg-surface-alt p-3 text-[13px]">
                        <div><b>Posição padrão:</b> {p.home ? 'marcada' : 'não marcada'} · <b>Limites:</b> {limits.length ? limits.join(', ') : 'nenhum'}</div>
                        <div className="mt-0.5 text-ink-faint">Marque no ao vivo: leve a câmera até o ponto com o joystick e use “Posição padrão aqui” ou “Limite aqui”.</div>
                        {(p.home || limits.length > 0) && <button className="btn btn-ghost btn-xs mt-1" onClick={() => set({ home: null, limits: null })}>Esquecer posição padrão e limites</button>}
                    </div>
                    <div className="panel bg-surface-alt p-3">
                        <Checkbox checked={p.track.enabled} onChange={v => set({ track: { ...p.track, enabled: v } })} label="Seguir movimento"
                            hint="Quando a IA vê o que está marcado abaixo, a câmera gira em passos curtos para manter no meio da imagem (respeita travas e limites). Enquanto gira, a detecção pausa. Ninguém usando o joystick." />
                        {p.track.enabled && (
                            <div className="mt-2 flex flex-col gap-3">
                                <div className="flex flex-wrap gap-1.5" role="group" aria-label="O que seguir">
                                    {PTZ_TRACK_TARGETS.map(t => {
                                        const sel = p.track.targets.includes(t);
                                        return (
                                            <button key={t} type="button" aria-pressed={sel} className={`btn ${sel ? 'btn-primary' : ''}`} disabled={sel && p.track.targets.length === 1}
                                                onClick={() => set({ track: { ...p.track, targets: sel ? p.track.targets.filter(x => x !== t) : PTZ_TRACK_TARGETS.filter(x => x === t || p.track.targets.includes(x)) } })}>
                                                {PTZ_TRACK_TARGET_LABEL[t]}
                                            </button>
                                        );
                                    })}
                                </div>
                                <Field label={`Margem no centro: ${Math.round(p.track.deadZone * 100)}%`} hint="O alvo dentro desta faixa no meio da imagem já está bom: a câmera não mexe. Maior = gira menos vezes.">
                                    <input type="range" min={5} max={60} value={Math.round(p.track.deadZone * 100)} onChange={e => set({ track: { ...p.track, deadZone: Number(e.target.value) / 100 } })} className="w-full accent-accent" />
                                </Field>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </Card>
    );
}

function PtzCapsBox({ caps }: { caps: PtzCaps }) {
    if (!caps.ok) return <Notice kind="danger">{caps.error ?? 'A câmera não respondeu pelo ONVIF.'} Confira a porta e se o ONVIF está ligado na câmera.</Notice>;
    const yes = (v: boolean) => (v ? 'sim' : 'não');
    return (
        <Notice kind="ok">
            A câmera aceita PTZ pelo ONVIF. Giro contínuo: {yes(caps.continuous)} · posição absoluta: {yes(caps.absolute)} · zoom: {yes(caps.zoom)} ·
            informa a posição: {yes(caps.position)} · posição inicial própria: {yes(caps.home)}
            {!caps.position && <span className="mt-1 block">Como ela não informa onde está, a posição é estimada pelo tempo de giro: os limites e a volta para a posição padrão podem errar um pouco com o tempo. Use “Recalibrar” no ao vivo quando a câmera estiver na posição padrão.</span>}
        </Notice>
    );
}
