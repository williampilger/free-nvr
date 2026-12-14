/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Tipos do player do go2rtc (video-rtc.js), só o que o app usa
 */
export class VideoRTC extends HTMLElement {
    mode: string;
    media: string;
    background: boolean;
    visibilityCheck: boolean;
    visibilityThreshold: number;
    video: HTMLVideoElement;
    wsState: number;
    pcState: number;
    src: string | URL;
    oninit(): void;
    onconnect(): boolean;
    ondisconnect(): void;
    onopen(): string[];
    onclose(): boolean;
    play(): void;
}
