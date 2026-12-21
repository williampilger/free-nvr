/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Cliente ONVIF do PTZ (packages/db/src/onvif.ts) contra uma câmera falsa: senha (digest com o relógio
 *   da câmera), endereços informados com IP interno, perfil com PTZ, mover/parar/posição, erros em linguagem de gente
 * 2026.12.21 - HTTP torto (Yoosee): fim de linha só com \n, sem Content-Length, chunked
 * 2026.12.21 - câmera que fecha no relógio e exige o cabeçalho wsse: (formato do go2rtc)
 * 2026.12.21 - pedido num pacote só, sem Connection: close (a Yoosee lê só o primeiro pacote)
 */
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { httpPostLenient, OnvifPtz, testOnvifPtz, xmlAttr, xmlTag, xmlTags } from '../../../packages/db/src/onvif';

const PASS = 's3nh@!';
/** relógio da câmera 1 h atrasado */
const CAM_OFFSET = -3_600_000;
const calls: string[] = [];
let moves: { x: number, y: number }[] = [];
let pos = { x: 0.1, y: -0.2 };
let server: http.Server;
let port = 0;

function authOk(body: string) {
    const nonce = xmlTag(body, 'Nonce'), created = xmlTag(body, 'Created'), digest = xmlTag(body, 'Password');
    if (!nonce || !created || !digest) return false;
    const want = crypto.createHash('sha1').update(Buffer.concat([Buffer.from(nonce, 'base64'), Buffer.from(created), Buffer.from(PASS)])).digest('base64');
    // carimbo no relógio da câmera (tolerância de 30 s)
    return want === digest && Math.abs(new Date(created).getTime() - (Date.now() + CAM_OFFSET)) < 30_000;
}

const env = (b: string) => `<?xml version="1.0"?><SOAP-ENV:Envelope xmlns:SOAP-ENV="http://www.w3.org/2003/05/soap-envelope" xmlns:tt="http://www.onvif.org/ver10/schema"><SOAP-ENV:Body>${b}</SOAP-ENV:Body></SOAP-ENV:Envelope>`;
const fault = (sub: string, text: string) => env(`<SOAP-ENV:Fault><SOAP-ENV:Code><SOAP-ENV:Value>SOAP-ENV:Sender</SOAP-ENV:Value><SOAP-ENV:Subcode><SOAP-ENV:Value>${sub}</SOAP-ENV:Value></SOAP-ENV:Subcode></SOAP-ENV:Code><SOAP-ENV:Reason><SOAP-ENV:Text xml:lang="en">${text}</SOAP-ENV:Text></SOAP-ENV:Reason></SOAP-ENV:Fault>`);

beforeAll(async () => {
    server = http.createServer((req, res) => {
        let body = '';
        req.on('data', c => { body += c; });
        req.on('end', () => {
            const op = /<s:Body>\s*<(?:\w+:)?(\w+)/.exec(body)?.[1] ?? '?';
            calls.push(`${req.url} ${op}`);
            const send = (xml: string, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/soap+xml' }); res.end(xml); };
            if (op === 'GetSystemDateAndTime') {
                const d = new Date(Date.now() + CAM_OFFSET);
                return send(env(`<tds:GetSystemDateAndTimeResponse xmlns:tds="x"><tds:SystemDateAndTime><tt:UTCDateTime><tt:Time><tt:Hour>${d.getUTCHours()}</tt:Hour><tt:Minute>${d.getUTCMinutes()}</tt:Minute><tt:Second>${d.getUTCSeconds()}</tt:Second></tt:Time><tt:Date><tt:Year>${d.getUTCFullYear()}</tt:Year><tt:Month>${d.getUTCMonth() + 1}</tt:Month><tt:Day>${d.getUTCDate()}</tt:Day></tt:Date></tt:UTCDateTime></tds:SystemDateAndTime></tds:GetSystemDateAndTimeResponse>`));
            }
            if (!authOk(body)) return send(fault('ter:NotAuthorized', 'Sender not authorized'), 400);
            switch (op) {
                case 'GetCapabilities':
                    // IP interno de outra rede: o cliente tem que usar o host/porta que funcionam
                    return send(env('<tds:GetCapabilitiesResponse xmlns:tds="x"><tds:Capabilities><tt:Media><tt:XAddr>http://10.9.9.9:5000/onvif/Media</tt:XAddr></tt:Media><tt:PTZ><tt:XAddr>http://10.9.9.9:5000/onvif/PTZ</tt:XAddr></tt:PTZ></tds:Capabilities></tds:GetCapabilitiesResponse>'));
                case 'GetProfiles':
                    return send(env('<trt:GetProfilesResponse xmlns:trt="x"><trt:Profiles token="P0" fixed="true"><tt:Name>main</tt:Name></trt:Profiles><trt:Profiles token="P1"><tt:Name>ptz</tt:Name><tt:PTZConfiguration token="ptz0"/></trt:Profiles></trt:GetProfilesResponse>'));
                case 'GetNodes':
                    return send(env('<tptz:GetNodesResponse xmlns:tptz="x"><tptz:PTZNode token="n0"><tt:SupportedPTZSpaces><tt:ContinuousPanTiltVelocitySpace/><tt:AbsolutePanTiltPositionSpace/></tt:SupportedPTZSpaces><tt:MaximumNumberOfPresets>8</tt:MaximumNumberOfPresets><tt:HomeSupported>true</tt:HomeSupported></tptz:PTZNode></tptz:GetNodesResponse>'));
                case 'ContinuousMove': {
                    if (xmlTag(body, 'ProfileToken') !== 'P1') return send(fault('ter:NoProfile', 'no profile'), 400);
                    const pt = xmlTags(body, 'PanTilt')[0];
                    const v = { x: Number(xmlAttr(pt.attrs, 'x')), y: Number(xmlAttr(pt.attrs, 'y')) };
                    moves.push(v);
                    pos = { x: pos.x + v.x * 0.1, y: pos.y + v.y * 0.1 };
                    return send(env('<tptz:ContinuousMoveResponse xmlns:tptz="x"/>'));
                }
                case 'Stop': return send(env('<tptz:StopResponse xmlns:tptz="x"/>'));
                case 'GetStatus':
                    return send(env(`<tptz:GetStatusResponse xmlns:tptz="x"><tptz:PTZStatus><tt:Position><tt:PanTilt x="${pos.x}" y="${pos.y}" space="x"/><tt:Zoom x="0"/></tt:Position></tptz:PTZStatus></tptz:GetStatusResponse>`));
                case 'GotoHomePosition': return send(fault('ter:ActionNotSupported', 'Not supported'), 400);
                default: return send(fault('ter:ActionNotSupported', op), 400);
            }
        });
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as AddressInfo).port;
});
afterAll(() => { server.close(); });

describe('ONVIF PTZ', () => {
    it('conecta: relógio da câmera, endereço corrigido, perfil com PTZ, o que suporta', async () => {
        calls.length = 0;
        const c = await OnvifPtz.connect({ host: '127.0.0.1', port, user: 'admin', password: PASS });
        expect(c.info).toMatchObject({ profileToken: 'P1', continuous: true, absolute: true, zoom: false, home: true, maxPresets: 8 });
        expect(c.info.ptzUrl).toBe(`http://127.0.0.1:${port}/onvif/PTZ`);
        expect(calls).toContain('/onvif/Media GetProfiles');
    });

    it('mover, parar e posição', async () => {
        moves = [];
        const c = await OnvifPtz.connect({ host: '127.0.0.1', port, user: 'admin', password: PASS });
        await c.continuousMove(0.5, -0.25);
        await c.stop();
        expect(moves).toEqual([{ x: 0.5, y: -0.25 }]);
        const p = await c.position();
        expect(p?.pan).toBeCloseTo(pos.x);
        expect(p?.tilt).toBeCloseTo(pos.y);
    });

    it('senha errada: mensagem clara, sem a senha', async () => {
        const err = await OnvifPtz.connect({ host: '127.0.0.1', port, user: 'admin', password: 'errada' }).catch(e => e as Error);
        expect(err).toBeInstanceOf(Error);
        expect((err as Error).message).toMatch(/senha/i);
        expect((err as Error).message).not.toContain('errada');
    });

    it('comando que a câmera não tem: avisa que não suporta', async () => {
        const c = await OnvifPtz.connect({ host: '127.0.0.1', port, user: 'admin', password: PASS });
        await expect(c.gotoHome()).rejects.toThrow(/não suporta/);
    });

    it('teste completo: gira ida e volta e vê que a posição muda (informa a posição)', async () => {
        const caps = await testOnvifPtz({ host: '127.0.0.1', port, user: 'admin', password: PASS });
        expect(caps).toMatchObject({ ok: true, position: true, continuous: true });
    }, 10_000);

    it('câmera fora do ar: erro de rede, sem lançar no teste', async () => {
        const caps = await testOnvifPtz({ host: '127.0.0.1', port: 1, user: 'admin', password: PASS }, false);
        expect(caps.ok).toBe(false);
        expect(caps.error).toMatch(/conexão|respondeu/);
    });

    it('HTTP torto (só \\n, sem Content-Length / chunked): lê assim mesmo', async () => {
        const replies = [
            'HTTP/1.1 200 OK\nContent-Type:application/soap+xml\nServer: gSOAP\n\n<ok>1</ok>',
            'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n4\r\n<ok>\r\n6\r\n2</ok>\r\n0\r\n\r\n',
        ];
        const srv = net.createServer(sock => {
            sock.once('data', () => sock.end(replies.shift() ?? ''));
        });
        await new Promise<void>(r => srv.listen(0, '127.0.0.1', () => r()));
        const p = (srv.address() as AddressInfo).port;
        const a = await httpPostLenient(`http://127.0.0.1:${p}/onvif/device_service`, 'application/soap+xml', '<x/>', 2000);
        expect(a).toEqual({ status: 200, text: '<ok>1</ok>' });
        const b = await httpPostLenient(`http://127.0.0.1:${p}/onvif/device_service`, 'application/soap+xml', '<x/>', 2000);
        expect(b.text).toBe('<ok>2</ok>');
        srv.close();
        await expect(httpPostLenient('http://127.0.0.1:1/x', 'text/xml', '', 2000)).rejects.toThrow(/recusou a conexão/);
    });

    it('câmera estilo Yoosee: fecha no pedido do relógio e sem <wsse:Username>, e mesmo assim conecta', async () => {
        const seen: string[] = [];
        const srv = http.createServer((req, res) => {
            let body = '';
            req.on('data', c => { body += c; });
            req.on('end', () => {
                const op = /<s:Body>\s*<(?:\w+:)?(\w+)/.exec(body)?.[1] ?? '?';
                seen.push(op);
                if (op === 'GetSystemDateAndTime' || !body.includes('<wsse:Username>admin</wsse:Username>')) return req.socket.destroy();
                res.writeHead(200, { 'Content-Type': 'application/soap+xml' });
                if (op === 'GetCapabilities') return res.end(env('<tds:GetCapabilitiesResponse><tds:Capabilities><tt:Media><tt:XAddr>http://192.168.1.5:5000/onvif/Media</tt:XAddr></tt:Media></tds:Capabilities></tds:GetCapabilitiesResponse>'));
                if (op === 'GetProfiles') return res.end(env('<trt:GetProfilesResponse><trt:Profiles token="IPCProfilesToken0"><tt:Name>stream0</tt:Name><tt:PTZConfiguration token="ptz"/></trt:Profiles></trt:GetProfilesResponse>'));
                res.end(env('<x/>'));
            });
        });
        await new Promise<void>(r => srv.listen(0, '127.0.0.1', () => r()));
        const p = (srv.address() as AddressInfo).port;
        const c = await OnvifPtz.connect({ host: '127.0.0.1', port: p, user: 'admin', password: '' });
        expect(c.info.profileToken).toBe('IPCProfilesToken0');
        expect(seen.slice(0, 3)).toEqual(['GetSystemDateAndTime', 'GetCapabilities', 'GetProfiles']);
        srv.close();
    });

    it('servidor que lê um pacote só (Yoosee): pedido inteiro no primeiro pacote; resposta sem Content-Length e conexão aberta', async () => {
        const body = `<?xml version="1.0"?><s:Envelope><s:Body>${'x'.repeat(1500)}</s:Body></s:Envelope>`;
        let first = '';
        const srv = net.createServer(sock => {
            sock.once('data', c => {
                first = c.toString('latin1');
                if (!first.includes('</s:Envelope>') || /connection:\s*close/i.test(first)) return sock.destroy();
                // responde e NÃO fecha (keep-alive), sem Content-Length
                sock.write('HTTP/1.1 200 OK\r\nContent-Type: application/soap+xml\r\n\r\n<SOAP-ENV:Envelope><ok/></SOAP-ENV:Envelope>');
            });
        });
        await new Promise<void>(r => srv.listen(0, '127.0.0.1', () => r()));
        const p = (srv.address() as AddressInfo).port;
        const t0 = Date.now();
        const a = await httpPostLenient(`http://127.0.0.1:${p}/onvif/device_service`, 'application/soap+xml;charset=utf-8', body, 3000);
        expect(a.text).toContain('<ok/>');
        expect(Date.now() - t0).toBeLessThan(1000);
        expect(first).toMatch(/^POST \/onvif\/device_service HTTP\/1\.1\r\nHost: 127\.0\.0\.1:\d+\r\nUser-Agent: Go-http-client\/1\.1\r\n/);
        srv.close();
    });
});
