/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Push no aparelho: o que dá (navegador, iPhone instalado), inscrever, endereço deste aparelho
 */
import { BASE_PATH } from './basePath';

export type PushSupport =
    | { ok: true }
    | { ok: false, why: 'insecure' | 'no-sw' | 'ios-not-installed' | 'unsupported' };

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** este aparelho pode receber push? */
export function pushSupport(): PushSupport {
    if (!window.isSecureContext) return { ok: false, why: 'insecure' };
    if (!('serviceWorker' in navigator)) return { ok: false, why: 'no-sw' };
    if (isIos() && !standalone()) return { ok: false, why: 'ios-not-installed' };
    if (!('PushManager' in window) || !('Notification' in window)) return { ok: false, why: 'unsupported' };
    return { ok: true };
}

export const PUSH_WHY: Record<Exclude<PushSupport, { ok: true }>['why'], string> = {
    insecure: 'Avisos só funcionam com o site em https.',
    'no-sw': 'Este navegador não permite avisos (service worker desligado ou modo privado).',
    'ios-not-installed': 'No iPhone/iPad, os avisos só funcionam com o app instalado na tela inicial (Compartilhar → Adicionar à Tela de Início), iOS 16.4 ou mais novo. Depois, abra pelo ícone e ative aqui.',
    unsupported: 'Este navegador não suporta avisos por push.',
};

async function registration(): Promise<ServiceWorkerRegistration> {
    const existing = await navigator.serviceWorker.getRegistration(BASE_PATH || '/');
    if (existing) return existing;
    return navigator.serviceWorker.ready;
}

/** inscrição atual deste aparelho (null = não recebe) */
export async function currentSubscription(): Promise<PushSubscription | null> {
    if (!pushSupport().ok) return null;
    const reg = await registration().catch(() => null);
    return reg ? reg.pushManager.getSubscription() : null;
}

const fromB64u = (s: string) => {
    const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
};

/** pede permissão e inscreve. Erro = mensagem para a tela */
export async function subscribePush(publicKey: string): Promise<PushSubscription> {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'As notificações estão bloqueadas para este site. Libere nas configurações do navegador/aparelho.' : 'Permissão de notificação não concedida.');
    const reg = await registration();
    const old = await reg.pushManager.getSubscription();
    // chave do servidor mudou (backup restaurado em outro servidor): refaz
    if (old) {
        const k = old.options.applicationServerKey;
        const same = k && btoa(String.fromCharCode(...new Uint8Array(k))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === publicKey;
        if (same) return old;
        await old.unsubscribe().catch(() => { });
    }
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(publicKey) });
}

export function subscriptionJson(s: PushSubscription) {
    const j = s.toJSON();
    return { endpoint: j.endpoint ?? s.endpoint, keys: { p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '' } };
}
