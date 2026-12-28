import { randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import { RELAY_MAX_FRAME, type FrameChannel } from '@cofly/protocol';
import { Client } from 'ssh2';
import { WebSocketServer } from 'ws';
import { wsChannel } from './wsChannel.js';

/** address: servisin çıktısında tünelin http(s) adresini bulan kalıp. */
export interface TunnelProvider { host: string; port: number; user: string; address: RegExp }
/** Hesap ve kurulum istemeyen tünel servisleri; sırayla denenir. */
export const DEFAULT_TUNNELS: TunnelProvider[] = [
  { host: 'serveo.net', port: 22, user: 'cofly', address: /https:\/\/[a-z0-9-]+\.(?:serveousercontent\.com|serveo\.net)/ },
  { host: 'a.pinggy.io', port: 443, user: 'free', address: /https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:pinggy\.net|pinggy\.link|pinggy-free\.link)/ },
];
const OPEN_TIMEOUT_MS = 12_000;
const MAX_CLIENTS = 8;

/**
 * Host'un bilgisayarında çalışan ve dışarıya giden tek bir bağlantı üzerinden ulaşılabilen yedek sunucu.
 * Port yönlendirme gerektirmez. Tünel servisi yalnızca uçtan uca şifreli çerçeveleri görür.
 */
export class TunnelHost {
  /** Adresi rastgele tarayanlar şifreli el sıkışmasına bile ulaşamasın diye yolun parçasıdır. */
  private readonly token = randomBytes(16).toString('hex');
  private server: WebSocketServer | null = null;
  private ssh: Client | null = null;
  private current: Promise<string | null> | null = null;
  private url: string | null = null;
  private next = 0;
  private closed = false;

  constructor(private readonly providers: TunnelProvider[], private readonly onPeer: (channel: FrameChannel) => void) {}

  /** Açık tünelin adresi; yoksa ilk istekte açılır. `broken`, katılan tarafın ulaşamadığı adrestir. */
  address(broken?: string): Promise<string | null> {
    if (broken && broken === this.url) {
      this.next++;
      this.drop();
    }
    this.current ??= this.open().then((url) => {
      if (!url) this.current = null;
      return url;
    });
    return this.current;
  }

  close(): void {
    this.closed = true;
    this.drop();
    for (const client of this.server?.clients ?? []) client.close();
    this.server?.close();
  }

  private drop(): void {
    this.current = null;
    this.url = null;
    this.ssh?.end();
    this.ssh = null;
  }

  private async open(): Promise<string | null> {
    const port = await this.listen();
    for (let i = 0; i < this.providers.length && !this.closed; i++) {
      const origin = await this.dial(this.providers[this.next % this.providers.length], port);
      if (origin) return (this.url = `${origin.replace(/^http/, 'ws')}/${this.token}`);
      this.next++;
    }
    return null;
  }

  private async listen(): Promise<number> {
    if (!this.server) {
      const server = new WebSocketServer({
        host: '127.0.0.1', port: 0, maxPayload: RELAY_MAX_FRAME, perMessageDeflate: false,
        verifyClient: ({ req }: { req: { url?: string } }) => req.url === `/${this.token}`,
      });
      await new Promise<void>((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
      });
      server.on('connection', (socket) => {
        if (server.clients.size > MAX_CLIENTS) socket.terminate();
        else this.onPeer(wsChannel(socket, 'relay'));
      });
      this.server = server;
    }
    return (this.server.address() as { port: number }).port;
  }

  private dial(provider: TunnelProvider, port: number): Promise<string | null> {
    return new Promise((resolve) => {
      const ssh = new Client();
      this.ssh = ssh;
      let output = '';
      const finish = (origin: string | null): void => {
        clearTimeout(timer);
        if (!origin) ssh.end();
        resolve(origin);
      };
      const timer = setTimeout(() => finish(null), OPEN_TIMEOUT_MS);
      const read = (data: Buffer): void => {
        output = (output + data.toString('utf8')).slice(-8192);
        const origin = provider.address.exec(output)?.[0];
        if (origin) finish(origin);
      };
      ssh.on('tcp connection', (_info, accept) => {
        const remote = accept();
        const local = connect(port, '127.0.0.1');
        local.setNoDelay(true);
        remote.on('error', () => local.destroy());
        local.on('error', () => remote.end());
        remote.pipe(local).pipe(remote);
      });
      ssh.on('keyboard-interactive', (_name, _text, _lang, prompts, reply) => reply(prompts.map(() => '')));
      ssh.on('error', () => finish(null));
      ssh.on('close', () => {
        finish(null);
        if (this.ssh === ssh) this.drop();
      });
      ssh.on('ready', () => ssh.forwardIn('', 80, (error) => {
        if (error) return finish(null);
        ssh.shell(false, (failure, stream) => {
          if (failure) return finish(null);
          stream.on('data', read);
          stream.stderr.on('data', read);
        });
      }));
      // Sunucu anahtarı doğrulanmaz: araya giren biri de tünel servisi kadar, yalnızca şifreli çerçeveleri görür.
      ssh.connect({ host: provider.host, port: provider.port, username: provider.user, password: '', tryKeyboard: true, readyTimeout: 8000, keepaliveInterval: 15_000 });
    });
  }
}
