/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Variáveis de ambiente do recorder (todas opcionais)
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const models = JSON.parse(fs.readFileSync(new URL('../models.json', import.meta.url), 'utf8')) as { detector: { file: string } };
const int = (v: string | undefined, def: number) => {
    const n = parseInt(v ?? '', 10);
    return Number.isFinite(n) ? n : def;
};

const ENV = {
    GO2RTC_API_PORT: int(process.env.GO2RTC_API_PORT, 1984),
    GO2RTC_RTSP_PORT: int(process.env.GO2RTC_RTSP_PORT, 8554),
    /** WebRTC (vídeo ao vivo com o menor atraso, na rede local / VPN). 0 = desligado */
    GO2RTC_WEBRTC_PORT: int(process.env.GO2RTC_WEBRTC_PORT, 8555),
    /** duração de cada arquivo gravado (s) */
    SEGMENT_SECONDS: Math.min(600, Math.max(10, int(process.env.NVR_SEGMENT_SECONDS, 60))),
    /** quadros por segundo analisados na detecção de movimento */
    MOTION_FPS: Math.min(10, Math.max(1, int(process.env.NVR_MOTION_FPS, 4))),
    FFMPEG: process.env.NVR_FFMPEG_BIN || 'ffmpeg',
    FFPROBE: process.env.NVR_FFPROBE_BIN || 'ffprobe',
    /** argumentos extras de entrada do ffmpeg na conversão para H.264 (ex.: aceleração por hardware) */
    FFMPEG_HWACCEL_ARGS: (process.env.NVR_FFMPEG_HWACCEL_ARGS ?? '').split(' ').filter(Boolean),
    FFMPEG_H264_ENCODER: process.env.NVR_FFMPEG_H264_ENCODER || 'libx264',
    /** identificação por IA (pessoa/veículo/animal): off desliga (todo movimento vira evento, sem rótulo) */
    AI: (process.env.NVR_AI ?? 'on').toLowerCase() !== 'off',
    /** caminho do modelo ONNX (padrão: apps/recorder/models/, onde a imagem Docker e o `npm run models` põem) */
    AI_MODEL: process.env.NVR_AI_MODEL || fileURLToPath(new URL(`../models/${models.detector.file}`, import.meta.url)),
    /** threads da IA (0 = metade dos núcleos, de 1 a 4) */
    AI_THREADS: Math.min(16, Math.max(0, int(process.env.NVR_AI_THREADS, 0))),
};

export default ENV;

export const go2rtcApi = (p: string) => `http://127.0.0.1:${ENV.GO2RTC_API_PORT}${p}`;
export const go2rtcRtsp = (stream: string) => `rtsp://127.0.0.1:${ENV.GO2RTC_RTSP_PORT}/${stream}`;
