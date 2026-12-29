import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { UpdateState } from '../shared/api.js';

const REPOSITORY = 'y4gizbey/CoFly';
const ASSET = 'CoFly-Setup-x64.exe';
const MAX_SIZE = 400 * 1024 * 1024;
const NOTES_LIMIT = 12_000;
const CHECK_TIMEOUT_MS = 15_000;
const STALL_MS = 30_000;
const PROGRESS_STEP_MS = 200;

export interface Release { version: string; notes: string; page: string; url: string; size: number; sha256: string; protocol: string | null }
export interface Signature { status: string; publisher: string | null }
export interface UpdaterOptions {
  version: string;
  protocol: string;
  /** Kurulum dosyası ve bekleyen güncelleme kaydı burada tutulur. */
  dir: string;
  executable: string;
  fetch(url: string, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<Response>;
  signatureOf?(file: string): Promise<Signature>;
  /** Kurulum programını uygulamadan bağımsız başlatır; başlatılamazsa reddeder. Program kapandığında onExit çağrılır. */
  launch?(file: string, onExit: () => void): Promise<void>;
  onChange(): void;
}

export class UpdateError extends Error {
  constructor(readonly code: string) { super(code); }
}

export function parseVersion(text: string): [number, number, number] | null {
  const m = /^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})(?:\+[\w.-]+)?$/.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** Ön sürüm etiketleri kararlı sürüm sayılmaz ve hiçbir zaman yeni kabul edilmez. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** GitHub yanıtından yalnızca beklenen depodaki, özeti bilinen kurulum dosyası kabul edilir. */
export function parseRelease(raw: unknown): Release {
  const r = raw as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; body?: unknown; assets?: unknown } | null;
  if (typeof r?.tag_name !== 'string' || !parseVersion(r.tag_name) || r.draft === true || r.prerelease === true || !Array.isArray(r.assets)) throw new UpdateError('update.badResponse');
  const asset = (r.assets as { name?: unknown; size?: unknown; digest?: unknown; browser_download_url?: unknown }[]).find((a) => a?.name === ASSET);
  if (!asset) throw new UpdateError('update.noInstaller');
  const digest = typeof asset.digest === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(asset.digest) : null;
  if (!digest) throw new UpdateError('update.noDigest');
  const url = `https://github.com/${REPOSITORY}/releases/download/${r.tag_name}/${ASSET}`;
  if (asset.browser_download_url !== url || !Number.isInteger(asset.size) || (asset.size as number) <= 0 || (asset.size as number) > MAX_SIZE) throw new UpdateError('update.badResponse');
  const body = typeof r.body === 'string' ? r.body : '';
  return {
    version: parseVersion(r.tag_name)!.join('.'), notes: body.replace(/<!--[\s\S]*?-->/g, '').trim().slice(0, NOTES_LIMIT),
    page: `https://github.com/${REPOSITORY}/releases/tag/${r.tag_name}`, url, size: asset.size as number, sha256: digest[1].toLowerCase(),
    protocol: /<!--\s*protocol:\s*(\d+\.\d+)\s*-->/.exec(body)?.[1] ?? null,
  };
}

/** Uygulama güncellemesi: denetler, indirir, doğrular ve kullanıcı istediğinde kurulumu başlatır. Kendiliğinden hiçbir şey kurmaz. */
export class Updater {
  state: UpdateState;
  private release: Release | null = null;
  private abort: AbortController | null = null;
  private checking: Promise<void> | null = null;

  constructor(private readonly options: UpdaterOptions) {
    this.state = { phase: 'idle', version: null, notes: '', page: null, size: 0, received: 0, compatible: true, signed: null, error: null, installed: null };
  }

  private get marker(): string { return join(this.options.dir, 'pending.json'); }
  private file(version: string): string { return join(this.options.dir, `CoFly-Setup-${version}.exe`); }
  private set(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    this.options.onChange();
  }

  /** Önceki kurulumun sonucunu okur: sürüm değiştiyse başarılıdır, değişmediyse kurulum tamamlanmamıştır. */
  recover(): 'installed' | 'failed' | null {
    let target: unknown = null;
    try { target = (JSON.parse(readFileSync(this.marker, 'utf8')) as { to?: unknown }).to; } catch { /* Kayıt yoksa bekleyen kurulum da yoktur. */ }
    this.clean();
    if (typeof target !== 'string' || !parseVersion(target)) return null;
    if (!isNewer(target, this.options.version)) {
      this.set({ installed: this.options.version });
      return 'installed';
    }
    this.set({ phase: 'failed', version: target, error: 'update.notInstalled' });
    return 'failed';
  }

  /** @param quiet Açılıştaki denetim: ağ yoksa kullanıcı rahatsız edilmez. */
  check(quiet = false): Promise<void> {
    if (['downloading', 'verifying', 'ready', 'installing'].includes(this.state.phase)) return Promise.resolve();
    return (this.checking ??= this.runCheck(quiet).finally(() => { this.checking = null; }));
  }
  private async runCheck(quiet: boolean): Promise<void> {
    const before = this.state;
    if (!quiet) this.set({ phase: 'checking', error: null });
    try {
      const response = await this.options.fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'CoFly', 'x-github-api-version': '2022-11-28' }, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      });
      if (response.status === 403 || response.status === 429) throw new UpdateError('update.rateLimited');
      if (!response.ok) throw new UpdateError('update.unavailable');
      const release = parseRelease(await response.json().catch(() => null));
      if (!isNewer(release.version, this.options.version)) {
        this.release = null;
        return this.set({ phase: 'current', version: null, notes: '', page: release.page, error: null });
      }
      this.release = release;
      this.set({
        phase: 'available', version: release.version, notes: release.notes, page: release.page, size: release.size, received: 0, signed: null,
        compatible: release.protocol === null || release.protocol.split('.')[0] === this.options.protocol.split('.')[0], error: before.phase === 'failed' ? before.error : null,
      });
    } catch (error) {
      if (quiet) return this.set({ phase: before.phase, error: before.error });
      this.set({ phase: 'failed', error: error instanceof UpdateError ? error.code : 'update.unavailable' });
    }
  }

  async download(): Promise<void> {
    if (!this.release && !this.abort) await this.check();
    const { release } = this;
    if (!release || !['available', 'failed'].includes(this.state.phase)) return;
    const abort = new AbortController();
    this.abort = abort;
    this.set({ phase: 'downloading', received: 0, error: null });
    const target = this.file(release.version);
    const part = `${target}.part`;
    try {
      mkdirSync(this.options.dir, { recursive: true });
      this.clean();
      await this.fetchTo(part, release, abort);
      this.set({ phase: 'verifying' });
      const signed = await this.verifySignature(part);
      if (abort.signal.aborted) throw new UpdateError('cancelled');
      await rename(part, target);
      this.set({ phase: 'ready', signed });
    } catch (error) {
      await rm(part, { force: true }).catch(() => {});
      if (abort.signal.aborted && !(abort.signal.reason instanceof UpdateError)) this.set({ phase: 'available', received: 0 });
      else this.set({ phase: 'failed', error: (abort.signal.reason ?? error) instanceof UpdateError ? ((abort.signal.reason ?? error) as UpdateError).code : codeOf(error) });
    } finally {
      this.abort = null;
    }
  }
  cancel(): void { this.abort?.abort(); }

  private async fetchTo(part: string, release: Release, abort: AbortController): Promise<void> {
    // Yavaş hat kabul edilir, tamamen duran indirme edilmez.
    let stalled = setTimeout(() => abort.abort(new UpdateError('update.interrupted')), STALL_MS);
    const file = await open(part, 'w');
    try {
      const response = await this.options.fetch(release.url, { headers: { accept: 'application/octet-stream', 'user-agent': 'CoFly' }, signal: abort.signal });
      if (!response.ok || !response.body) throw new UpdateError('update.unavailable');
      const hash = createHash('sha256');
      let received = 0;
      let shown = 0;
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(stalled);
        stalled = setTimeout(() => abort.abort(new UpdateError('update.interrupted')), STALL_MS);
        received += chunk.length;
        if (received > release.size) throw new UpdateError('update.corrupt');
        hash.update(chunk);
        await file.write(chunk);
        if (Date.now() - shown >= PROGRESS_STEP_MS) {
          shown = Date.now();
          this.set({ received });
        }
      }
      if (received < release.size) throw new UpdateError('update.interrupted');
      if (hash.digest('hex') !== release.sha256) throw new UpdateError('update.corrupt');
      await file.sync();
      this.set({ received });
    } finally {
      clearTimeout(stalled);
      await file.close();
    }
  }

  /** İmzasız sürüm yalnızca kurulu uygulama da imzasızsa kabul edilir; bozuk veya başka yayıncıya ait imza hiçbir zaman edilmez. */
  private async verifySignature(file: string): Promise<boolean> {
    const read = this.options.signatureOf ?? signatureOf;
    const [next, current] = await Promise.all([read(file), read(this.options.executable)]);
    if (next.status === 'Valid') {
      if (current.status === 'Valid' && current.publisher !== next.publisher) throw new UpdateError('update.badSignature');
      return true;
    }
    if (next.status !== 'NotSigned' || current.status === 'Valid') throw new UpdateError('update.badSignature');
    return false;
  }

  /**
   * Dosya diskte beklerken değişmiş olabileceği için kurulumdan hemen önce yeniden doğrulanır.
   * Uygulamayı kurulum programı kapatır: yönetici izni verilmezse CoFly açık kalır ve yeniden denenebilir.
   */
  async install(): Promise<boolean> {
    const { release } = this;
    if (!release || this.state.phase !== 'ready') return false;
    const file = this.file(release.version);
    this.set({ phase: 'installing', error: null });
    try {
      if (await sha256Of(file) !== release.sha256) throw new UpdateError('update.corrupt');
      writeFileSync(this.marker, JSON.stringify({ from: this.options.version, to: release.version }));
      await (this.options.launch ?? launchInstaller)(file, () => {
        if (this.state.phase !== 'installing') return;
        rmSync(this.marker, { force: true });
        this.set({ phase: 'ready', error: 'update.notInstalled' });
      });
      return true;
    } catch (error) {
      this.clean();
      this.set({ phase: 'failed', error: error instanceof UpdateError ? error.code : 'update.launchFailed' });
      return false;
    }
  }

  dispose(): void { this.cancel(); }

  private clean(): void {
    if (!existsSync(this.options.dir)) return;
    for (const name of readdirSync(this.options.dir)) {
      if (!/^(pending\.json|CoFly-Setup-[\d.]+\.exe(\.part)?)$/.test(name)) continue;
      // Yeni sürüm açılırken kurulum programı hâlâ kapanıyor olabilir; kilitli dosya sonraki açılışta silinir.
      try { rmSync(join(this.options.dir, name), { force: true }); } catch { /* Kilitli dosya açılışı engellememeli. */ }
    }
  }
}

function codeOf(error: unknown): string {
  if (error instanceof UpdateError) return error.code;
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOSPC' ? 'update.diskFull' : code === 'EACCES' || code === 'EPERM' ? 'file.writeFailed' : 'update.interrupted';
}
async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
/** Dosya yolu komut metnine katılmaz, ortam değişkeniyle verilir. */
export function signatureOf(file: string): Promise<Signature> {
  const script = '$s = Get-AuthenticodeSignature -LiteralPath $env:COFLY_FILE; [Console]::OutputEncoding = [Text.Encoding]::UTF8; "$($s.Status)|$($s.SignerCertificate.Subject)"';
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // PowerShell 7'den açılan süreçler onun modül yolunu devralır; Windows PowerShell o modülleri yükleyemez ve imzayı okuyamaz.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PSMODULEPATH'));
  return new Promise((resolve, reject) => {
    execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...env, COFLY_FILE: file }, windowsHide: true, timeout: 60_000 }, (error, stdout) => {
      const [status, ...publisher] = stdout.trim().split('|');
      if (error || !status) reject(new UpdateError('update.badSignature'));
      else resolve({ status, publisher: publisher.join('|') || null });
    });
  });
}
function launchInstaller(file: string, onExit: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('exit', onExit);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
