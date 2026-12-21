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
 * 2026.12.21 - 6. Zonas (desenhadas na foto; detectar só nelas), 7. Avisos e alarme (o que avisa, em que zonas, horários
 *   armados, sirene/luz da câmera no alarme), 8. Luz, sirene e falar (descobrir pelo ONVIF e escolher o comando).
 * 2026.12.21 - "Apagar gravações": todas as desta câmera (com prévia), sem remover a câmera.
 */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { MdArrowBack, MdCheckCircle, MdDelete, MdDeleteSweep, MdEdit, MdError, MdManageSearch, MdNetworkCheck, MdOpenWith, MdSave } from 'react-icons/md';
import { toast } from 'react-toastify';
import {
    DETECT_MODE_HINT, DETECT_MODE_LABEL, DETECT_MODES, OBJECT_LABEL_NAME, OBJECT_LABELS,
    CAMERA_PRESETS, STREAM_MODE_HINT, STREAM_MODE_LABEL, STREAM_MODES, PRESET_FIELD_LABEL, RECORD_MODE_LABEL, RECORD_MODES, RTSP_TRANSPORT_LABEL, RTSP_TRANSPORTS, TRANSCODE_LABEL, TRANSCODES,
    TRANSPORT_FIELD_LABEL, buildSources, presetByKey, presetUsesRtsp, redactUrl, transportOf, withRtspTransport,
    PTZ_DEFAULTS, PTZ_LIMIT_LABEL, PTZ_LIMIT_SIDES, PTZ_TRACK_TARGET_LABEL, PTZ_TRACK_TARGETS, defaultOnvifPort,
    ALARM_DEFAULTS, ALERTS_DEFAULTS, EXTRAS_DEFAULTS, OBJECT_ALERT_TEXT, guessAux,
    type AlarmRules, type AlertRules, type CameraAction, type CameraExtras, type CameraFeatures, type CameraSaveData, type PtzCaps, type PtzConfig, type Zone, type RtspTransport, type CameraTestResult, type ConnectionValues, type DiscoveredDevice, type PresetField, type StreamTestResult,
} from '@nvr/shared';
import API from '@/api';
import { OBJECT_ICON } from '@/components/ObjectLabel';
import ZoneEditor from '@/components/ZoneEditor';
import DeleteRecordings, { type DeleteRecordingsTarget } from '@/components/DeleteRecordings';
import { Card, Checkbox, Field, Input, Modal, Notice, NumberInput, PageHeader, Select, Spinner, useConfirm } from '@/components/ui';

const DEFAULT_FORM: Omit<CameraSaveData, 'sourceMain' | 'sourceSub' | 'connection'> = {
    name: '', enabled: true, recordMode: 'continuous', recordAudio: true, transcode: 'copy', streamMode: 'standard', retentionDays: null,
    motionEnabled: true, motionSensitivity: 50, detectLabels: [...OBJECT_LABELS], detectMode: 'ai', motionDebug: false, preSeconds: 5, postSeconds: 10,
    ptz: null, zones: [], motionInZonesOnly: false, alerts: null, alarm: null, extras: null,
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
    const [wipe, setWipe] = useState<DeleteRecordingsTarget | null>(null);
    const [purge, setPurge] = useState(false);
    const { confirm, node } = useConfirm();

    useEffect(() => {
        if (!id) return;
        void API.cameras.get(id).then(r => {
            if (!r.success) { router.replace('/config/cameras'); return; }
            const c = r.data.camera;
            setForm({ name: c.name, enabled: c.enabled, recordMode: c.recordMode, recordAudio: c.recordAudio, transcode: c.transcode, streamMode: c.streamMode, retentionDays: c.retentionDays, motionEnabled: c.motionEnabled, motionSensitivity: c.motionSensitivity, detectLabels: c.detectLabels, detectMode: c.detectMode, motionDebug: c.motionDebug, preSeconds: c.preSeconds, postSeconds: c.postSeconds, ptz: c.ptzConfig, zones: c.zones, motionInZonesOnly: c.motionInZonesOnly, alerts: c.alerts, alarm: c.alarm, extras: c.extrasConfig });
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
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="lbl">Endereços {manual && '(escolhidos à mão)'}</span>
                            <div className="flex flex-wrap gap-1">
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

                <Card title="6. Zonas">
                    <p className="mb-2 text-[13px] text-ink-muted">Áreas da imagem para os avisos e o alarme (ex.: o portão, a calçada). Opcionalmente, a detecção passa a olhar só dentro delas: o que mexe fora (árvore, plástico, rua) é ignorado.</p>
                    <ZoneEditor cameraId={id} zones={form.zones} onChange={zones => setF({ zones, motionInZonesOnly: zones.length ? form.motionInZonesOnly : false })} />
                    {form.zones.length > 0 && (
                        <div className="mt-3"><Checkbox checked={form.motionInZonesOnly} onChange={v => setF({ motionInZonesOnly: v })} label="Detectar movimento só dentro das zonas"
                            hint="Vale para gravar (modo só com movimento), eventos, avisos e alarme. Fora das zonas, nada dispara." /></div>
                    )}
                </Card>

                <AlertsCard alerts={form.alerts} alarm={form.alarm} zones={form.zones} hasExtras={{ siren: !!form.extras?.siren, light: !!form.extras?.light }}
                    setAlerts={alerts => setF({ alerts })} setAlarm={alarm => setF({ alarm })} />

                <ExtrasCard id={id} extras={form.extras} setExtras={extras => setF({ extras })} conn={conn} mainSource={sources.main} ptzPort={form.ptz?.enabled ? form.ptz.port : null} />

                <div className="flex flex-wrap items-center gap-2">
                    <button className="btn btn-primary btn-lg" onClick={() => void save()} disabled={saving}><MdSave /> {saving ? 'Salvando...' : 'Salvar'}</button>
                    {id && (
                        <div className="ml-auto flex flex-wrap gap-2">
                            <button className="btn btn-danger" onClick={() => setWipe({ cameras: [{ id, name: form.name }], startAt: Date.UTC(2000, 0, 1), endAt: Date.now() + 86_400_000, what: 'Todas as gravações' })}><MdDeleteSweep /> Apagar gravações</button>
                            <button className="btn btn-danger" onClick={() => setRemoveOpen(true)}><MdDelete /> Remover câmera</button>
                        </div>
                    )}
                </div>
            </div>

            <DeleteRecordings target={wipe} onClose={() => setWipe(null)} />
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
                        <Field label="Voltar à posição padrão após (s)" hint="Segundos parada. 0 = não volta sozinha. Conta desde o último movimento (joystick ou seguindo).">
                            <NumberInput value={p.returnAfterSeconds} onChange={v => set({ returnAfterSeconds: v ?? 0 })} min={0} max={3600} />
                        </Field>
                        {!caps?.position && (
                            <Field label="Tempo de giro ponta a ponta (s)" hint="De um extremo ao outro. A câmera não informa onde está: a posição é estimada pelo tempo de giro. Ajuste se a volta para a posição padrão errar sempre para o mesmo lado.">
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

const DAY = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** escolher zonas (vazio = imagem inteira) */
function ZonePicker({ zones, value, onChange }: { zones: Zone[], value: string[], onChange: (v: string[]) => void }) {
    if (!zones.length) return <div className="text-[12px] text-ink-faint">Imagem inteira (desenhe zonas em “6. Zonas” para limitar)</div>;
    return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Zonas">
            <button type="button" aria-pressed={!value.length} className={`btn btn-xs ${!value.length ? 'btn-primary' : ''}`} onClick={() => onChange([])}>Imagem inteira</button>
            {zones.map(z => {
                const sel = value.includes(z.id);
                return <button key={z.id} type="button" aria-pressed={sel} className={`btn btn-xs ${sel ? 'btn-primary' : ''}`} onClick={() => onChange(sel ? value.filter(x => x !== z.id) : [...value, z.id])}>{z.name}</button>;
            })}
        </div>
    );
}

/** escolher o que avisa (rótulos) */
function TargetPicker({ value, onChange }: { value: AlertRules['targets'], onChange: (v: AlertRules['targets']) => void }) {
    return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="O que avisa">
            {OBJECT_LABELS.map(l => {
                const sel = value.includes(l);
                return <button key={l} type="button" aria-pressed={sel} title={sel && value.length === 1 ? 'Escolha ao menos um' : undefined} className={`btn btn-xs ${sel ? 'btn-primary' : ''}`}
                    onClick={() => sel && value.length === 1 ? undefined : onChange(sel ? value.filter(x => x !== l) : OBJECT_LABELS.filter(x => x === l || value.includes(x)))}>{l === 'other' ? 'Outro movimento' : OBJECT_ALERT_TEXT[l]}</button>;
            })}
        </div>
    );
}

/** 7. Avisos e alarme */
function AlertsCard({ alerts, alarm, zones, hasExtras, setAlerts, setAlarm }: {
    alerts: AlertRules | null, alarm: AlarmRules | null, zones: Zone[], hasExtras: { siren: boolean, light: boolean },
    setAlerts: (a: AlertRules) => void, setAlarm: (a: AlarmRules) => void,
}) {
    const a = alerts ?? ALERTS_DEFAULTS;
    const al = alarm ?? ALARM_DEFAULTS;
    const setA = (x: Partial<AlertRules>) => setAlerts({ ...a, ...x });
    const setAl = (x: Partial<AlarmRules>) => setAlarm({ ...al, ...x });
    const setSched = (i: number, x: Partial<AlarmRules['schedules'][number]>) => setAl({ schedules: al.schedules.map((s, j) => (j === i ? { ...s, ...x } : s)) });
    return (
        <Card title="7. Avisos e alarme">
            <p className="mb-2 text-[13px] text-ink-muted">Os avisos chegam nos aparelhos que ativaram em <b>Minha conta → Avisos neste aparelho</b> (e que podem ver esta câmera).</p>
            <div className="panel bg-surface-alt p-3">
                <Checkbox checked={a.enabled} onChange={v => setA({ enabled: v })} label="Avisar quando houver movimento" hint="Notificação no celular/computador, a qualquer hora." />
                {a.enabled && (
                    <div className="mt-2 flex flex-col gap-3">
                        <Field label="O que avisa"><TargetPicker value={a.targets} onChange={targets => setA({ targets })} /></Field>
                        <Field label="Onde"><ZonePicker zones={zones} value={a.zones} onChange={z => setA({ zones: z })} /></Field>
                        <Field label="Intervalo entre avisos (s)" hint="No máximo um aviso a cada tantos segundos. Evita uma enxurrada de avisos com alguém andando na frente da câmera">
                            <NumberInput value={a.cooldownSeconds} onChange={v => setA({ cooldownSeconds: v ?? 60 })} min={0} max={3600} />
                        </Field>
                    </div>
                )}
            </div>
            <div className="panel mt-3 bg-surface-alt p-3">
                <Checkbox checked={al.enabled} onChange={v => setAl({ enabled: v })} label="Alarme nos horários programados"
                    hint="Nos horários armados (ou com o alarme “Armado agora”), o que entrar nas zonas dispara o ALARME: notificação que fica na tela, vibração longa e, com o app aberto, sirene." />
                {al.enabled && (
                    <div className="mt-2 flex flex-col gap-3">
                        <Field label="Horários armados" hint="Horário que passa da meia-noite (22:00 às 06:00) termina no dia seguinte.">
                            <div className="flex flex-col gap-2">
                                {al.schedules.map((sc, i) => (
                                    <div key={i} className="flex flex-wrap items-center gap-1.5">
                                        {DAY.map((d, k) => {
                                            const sel = sc.days.includes(k);
                                            return <button key={k} type="button" aria-pressed={sel} disabled={sel && sc.days.length === 1} className={`btn btn-xs ${sel ? 'btn-primary' : ''}`}
                                                onClick={() => setSched(i, { days: sel ? sc.days.filter(x => x !== k) : [...sc.days, k].sort() })}>{d}</button>;
                                        })}
                                        <input type="time" className="inp h-8 w-28" value={sc.start} onChange={e => setSched(i, { start: e.target.value })} aria-label="Início" />
                                        <span className="text-ink-muted">até</span>
                                        <input type="time" className="inp h-8 w-28" value={sc.end} onChange={e => setSched(i, { end: e.target.value })} aria-label="Fim" />
                                        {al.schedules.length > 1 && <button type="button" className="btn btn-ghost btn-xs" aria-label="Remover horário" onClick={() => setAl({ schedules: al.schedules.filter((_, j) => j !== i) })}><MdDelete /></button>}
                                    </div>
                                ))}
                                {al.schedules.length < 14 && <div><button type="button" className="btn btn-xs" onClick={() => setAl({ schedules: [...al.schedules, { days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' }] })}>+ Horário</button></div>}
                            </div>
                        </Field>
                        <Field label="O que dispara"><TargetPicker value={al.targets} onChange={targets => setAl({ targets })} /></Field>
                        <Field label="Onde"><ZonePicker zones={zones} value={al.zones} onChange={z => setAl({ zones: z })} /></Field>
                        <div className="grid gap-x-4 sm:grid-cols-2">
                            <Checkbox checked={al.cameraSiren} onChange={v => setAl({ cameraSiren: v })} label="Tocar a sirene da câmera" disabled={!hasExtras.siren}
                                hint={hasExtras.siren ? undefined : 'Configure a sirene em “8. Luz, sirene e falar”'} />
                            <Checkbox checked={al.cameraLight} onChange={v => setAl({ cameraLight: v })} label="Acender a luz da câmera" disabled={!hasExtras.light}
                                hint={hasExtras.light ? undefined : 'Configure a luz em “8. Luz, sirene e falar”'} />
                        </div>
                        {(al.cameraSiren || al.cameraLight) && (
                            <Field label="Por quantos segundos"><NumberInput value={al.cameraSeconds} onChange={v => setAl({ cameraSeconds: v ?? 30 })} min={5} max={300} /></Field>
                        )}
                    </div>
                )}
            </div>
        </Card>
    );
}

/** um comando da câmera como opção de <select>: "aux:<cmd>" / "relay:<token>" */
const actionKey = (a: CameraAction | null) => (!a ? '' : a.kind === 'aux' ? `aux:${a.on}` : `relay:${a.token}`);

/** 8. Luz, sirene e falar */
function ExtrasCard({ id, extras, setExtras, conn, mainSource, ptzPort }: { id: number | null, extras: CameraExtras | null, setExtras: (x: CameraExtras | null) => void, conn: ConnectionValues, mainSource: string, ptzPort: number | null }) {
    const [feat, setFeat] = useState<CameraFeatures | null>(null);
    const [busy, setBusy] = useState(false);
    const x = extras ?? { ...EXTRAS_DEFAULTS, port: ptzPort ?? defaultOnvifPort(conn.preset, conn.port) };
    const set = (p: Partial<CameraExtras>) => setExtras({ ...x, ...p });

    const discover = async () => {
        const login = onvifLogin(conn, mainSource);
        if (!login.host) { toast.error('Informe o IP da câmera'); return; }
        setBusy(true);
        const r = await API.features({ ...login, port: x.port, cameraId: id });
        setBusy(false);
        if (!r.success) return;
        const f = r.data.features;
        setFeat(f);
        if (!f.ok) return;
        // sugestões pelos nomes (o administrador confere)
        const light = x.light ?? (guessAux(f.auxCommands, 'light') ? { kind: 'aux' as const, ...guessAux(f.auxCommands, 'light')! } : null);
        const siren = x.siren ?? (guessAux(f.auxCommands, 'siren') ? { kind: 'aux' as const, ...guessAux(f.auxCommands, 'siren')! } : null);
        set({ light, siren, talk: x.talk || f.audioOutput });
    };

    const options = (f: CameraFeatures | null, cur: CameraAction | null) => {
        const list: { key: string, label: string, action: CameraAction }[] = [];
        for (const c of f?.auxCommands ?? []) list.push({ key: `aux:${c}`, label: `Comando ${c}`, action: { kind: 'aux', on: c, off: f!.auxCommands.find(o => o !== c && o.replace(/on$/i, '') === c.replace(/on$/i, '') && /off$/i.test(o)) ?? null } });
        for (const r of f?.relays ?? []) list.push({ key: `relay:${r.token}`, label: `Relé ${r.token}${r.mode ? ` (${r.mode})` : ''}`, action: { kind: 'relay', token: r.token } });
        if (cur && !list.some(o => o.key === actionKey(cur))) list.push({ key: actionKey(cur), label: cur.kind === 'aux' ? `Comando ${cur.on}` : `Relé ${cur.token}`, action: cur });
        return list;
    };

    const pick = (which: 'light' | 'siren') => {
        const cur = x[which];
        const opts = options(feat, cur);
        return (
            <select className="inp" value={actionKey(cur)} onChange={e => set({ [which]: opts.find(o => o.key === e.target.value)?.action ?? null })}
                aria-label={which === 'light' ? 'Comando da luz' : 'Comando da sirene'}>
                <option value="">Nenhum</option>
                {opts.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
        );
    };

    const test = async (which: 'light' | 'siren', on: boolean) => {
        if (!id) { toast.info('Salve a câmera antes de testar'); return; }
        const r = await API.output(id, which, on);
        if (r.success) toast.success(`${which === 'light' ? 'Luz' : 'Sirene'} ${on ? 'ligada' : 'desligada'}`);
    };

    return (
        <Card title="8. Luz, sirene e falar">
            <p className="mb-2 text-[13px] text-ink-muted">Pelo ONVIF, quando a câmera oferece: luz branca e sirene (por comando auxiliar ou relé) e falar pelo alto-falante dela. Muitas câmeras baratas só fazem isso pelo app do fabricante.</p>
            <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Porta do ONVIF"><NumberInput value={x.port} onChange={v => set({ port: v ?? 80 })} min={1} max={65535} /></Field>
                <div className="flex items-end sm:col-span-2">
                    <button type="button" className="btn" disabled={busy} onClick={() => void discover()}><MdManageSearch /> {busy ? 'Procurando...' : 'Descobrir o que a câmera oferece'}</button>
                </div>
            </div>
            {feat && (!feat.ok
                ? <div className="mt-2"><Notice kind="danger">{feat.error ?? 'A câmera não respondeu pelo ONVIF.'}</Notice></div>
                : <div className="mt-2"><Notice kind={feat.auxCommands.length || feat.relays.length || feat.audioOutput ? 'ok' : 'warn'}>
                    {feat.auxCommands.length ? `Comandos: ${feat.auxCommands.join(', ')}. ` : 'Nenhum comando auxiliar. '}
                    {feat.relays.length ? `Relés: ${feat.relays.map(r => r.token).join(', ')}. ` : 'Nenhum relé. '}
                    {feat.audioOutput ? 'Tem alto-falante.' : 'Não declara alto-falante.'}
                    {!feat.auxCommands.length && !feat.relays.length && ' Luz e sirene não estão disponíveis pelo ONVIF nesta câmera.'}
                </Notice></div>)}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Luz branca">
                    <div className="flex gap-1.5">{pick('light')}
                        {x.light && <><button type="button" className="btn btn-xs" onClick={() => void test('light', true)}>Ligar</button><button type="button" className="btn btn-xs" onClick={() => void test('light', false)}>Desligar</button></>}</div>
                </Field>
                <Field label="Sirene">
                    <div className="flex gap-1.5">{pick('siren')}
                        {x.siren && <><button type="button" className="btn btn-xs" onClick={() => void test('siren', true)}>Tocar</button><button type="button" className="btn btn-xs" onClick={() => void test('siren', false)}>Parar</button></>}</div>
                </Field>
            </div>
            <div className="mt-3">
                <Checkbox checked={x.talk} onChange={v => set({ talk: v })} label="Falar pela câmera (botão Falar no ao vivo)"
                    hint="Usa o microfone do aparelho pelo WebRTC: funciona na rede de casa ou por VPN, não pelo túnel do Cloudflare. A câmera precisa aceitar áudio de volta pelo RTSP/ONVIF (não funciona com câmera lida por UDP/ffmpeg, como a Yoosee)." />
            </div>
        </Card>
    );
}
