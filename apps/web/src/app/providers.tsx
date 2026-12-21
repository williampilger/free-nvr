'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Providers do client: estado do app + toasts + service worker
 * 2026.12.21 - AlarmListener: alarme/aviso que chega com o app aberto
 */
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { AccountProvider } from '@/components/Account';
import AlarmListener from '@/components/AlarmListener';
import ServiceWorker from '@/components/pwa/ServiceWorker';

export default function Providers({ children }: { children: React.ReactNode }) {
    return (
        <AccountProvider>
            {children}
            <ServiceWorker />
            <AlarmListener />
            <ToastContainer position="top-center" autoClose={3500} newestOnTop hideProgressBar closeOnClick theme="dark" />
        </AccountProvider>
    );
}
