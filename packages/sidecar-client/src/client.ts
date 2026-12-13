import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { SidecarEnvelope, SidecarMeta, SidecarMethod, SidecarResult } from '../../protocol/src/index.ts';

export function resolveDefaultPythonBin(): string {
  const override = process.env.COMPANION_PYTHON_BIN?.trim();
  if (override) return override;
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA?.trim();
    if (localAppData) {
      const candidate = join(localAppData, 'Python', 'bin', 'python.exe');
      if (existsSync(candidate)) return candidate;
    }
    return 'python';
  }
  return 'python3';
}

export interface SidecarClientOptions {
  readonly baseUrl: string;
  readonly authToken?: string;
  readonly onTransportError?: (errMsg: string) => void;
  readonly onTransportSuccess?: () => void;
}

export class SidecarClient {
  private readonly baseUrl: string;
  private readonly authToken: string;
  private readonly onTransportError?: (errMsg: string) => void;
  private readonly onTransportSuccess?: () => void;

  constructor(opts: SidecarClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.authToken = opts.authToken ?? '';
    this.onTransportError = opts.onTransportError;
    this.onTransportSuccess = opts.onTransportSuccess;
  }

  get url(): string {
    return this.baseUrl;
  }

  async callWithFallback<TParams, TData>(
    method: SidecarMethod,
    meta: SidecarMeta,
    payload: TParams,
    fallbackFn: (errorMessage?: string) => TData,
  ): Promise<SidecarResult<TData>> {
    const t0 = performance.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), Math.max(10, meta.budgetMs));

    const envelope: SidecarEnvelope<TParams> = {
      jsonrpc: '2.0',
      id: randomUUID(),
      method,
      params: { meta, payload },
    };

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (this.authToken) {
        headers['X-Sidecar-Token'] = this.authToken;
      }

      const response = await fetch(`${this.baseUrl}/rpc`, {
        method: 'POST',
        headers,
        body: JSON.stringify(envelope),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Sidecar HTTP ${response.status}`);
      }
      const decoded = (await response.json()) as {
        result?: SidecarResult<TData>;
        error?: { code: number; message: string };
      };
      if (decoded.error) {
        throw new Error(`Sidecar RPC ${decoded.error.code}: ${decoded.error.message}`);
      }
      if (!decoded.result) {
        throw new Error('Sidecar returned empty result');
      }
      this.onTransportSuccess?.();
      return decoded.result;
    } catch (error) {
      const elapsed = Math.round((performance.now() - t0) * 1000) / 1000;
      const errMsg = error instanceof Error ? error.message : String(error);
      this.onTransportError?.(errMsg);
      return {
        data: fallbackFn(errMsg),
        provenance: {
          algorithmId: `${meta.algorithmId}.ts_fallback`,
          algorithmVersion: 'fallback-1.0.0',
          computeMs: elapsed,
          fallbackUsed: true,
          diagnostics: {
            error: errMsg,
            method,
          },
        },
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

export interface SpawnSidecarOptions {
  readonly pythonBin: string;
  readonly pythonRootDir: string;
  readonly host?: string;
  readonly port?: number;
  readonly authToken?: string;
  readonly externalAlgoDir?: string;
  readonly startupTimeoutMs?: number;
  readonly onUnexpectedExit?: (info: {
    readonly code: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stderr: string;
  }) => void;
}

export class SidecarProcessManager {
  private child: ChildProcess | null = null;
  private boundUrl = '';
  private stopping = false;

  get url(): string {
    return this.boundUrl;
  }

  isAlive(): boolean {
    return this.child !== null && this.child.exitCode === null && !this.child.killed;
  }

  async start(opts: SpawnSidecarOptions): Promise<string> {
    if (this.child !== null) return this.boundUrl;
    const host = opts.host ?? '127.0.0.1';
    const port = opts.port ?? 0;
    const startupTimeoutMs = Math.max(500, opts.startupTimeoutMs ?? 10_000);
    this.stopping = false;

    return await new Promise<string>((resolve, reject) => {
      const env: Record<string, string | undefined> = {
        ...process.env,
        PYTHONPATH: opts.pythonRootDir,
        PYTHONIOENCODING: 'utf-8',
      };
      if (opts.authToken) env.COMPANION_SIDECAR_TOKEN = opts.authToken;
      if (opts.externalAlgoDir) env.COMPANION_EXTERNAL_ALGO_DIR = opts.externalAlgoDir;

      let proc: ChildProcess;
      try {
        proc = spawn(
          opts.pythonBin,
          ['-m', 'companion_lab.server', '--host', host, '--port', String(port)],
          {
            cwd: opts.pythonRootDir,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        reject(
          new Error(
            `Failed to spawn Python Sidecar (${opts.pythonBin}): ${msg} | 启动 Python Sidecar 失败，已自动降级为纯 TypeScript 引擎。`,
          ),
        );
        return;
      }
      this.child = proc;

      let settled = false;
      let stdoutBuf = '';
      let stderrBuf = '';

      const startupTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.stop();
          reject(
            new Error(
              `Sidecar startup timed out after ${startupTimeoutMs}ms. stderr=${stderrBuf.trim().slice(0, 400)} | Python Sidecar 启动超时，已自动降级为纯 TypeScript 引擎。`,
            ),
          );
        }
      }, startupTimeoutMs);

      proc.on('error', (err: NodeJS.ErrnoException) => {
        clearTimeout(startupTimer);
        this.child = null;
        this.boundUrl = '';
        if (!settled) {
          settled = true;
          if (err.code === 'ENOENT') {
            reject(
              new Error(
                `Python executable not found (${opts.pythonBin}, ENOENT). Install Python 3.10+ or set COMPANION_PYTHON_BIN. | 未检测到 Python 可执行文件 (${opts.pythonBin}, ENOENT)，已自动降级为纯 TypeScript 引擎。`,
              ),
            );
          } else {
            reject(
              new Error(
                `Sidecar process error (${opts.pythonBin}): ${err.message} | Python Sidecar 进程异常，已自动降级为纯 TypeScript 引擎。`,
              ),
            );
          }
        } else if (!this.stopping) {
          opts.onUnexpectedExit?.({
            code: null,
            signal: null,
            stderr: err.message,
          });
        }
      });

      proc.stdout?.on('data', (chunk: Buffer) => {
        stdoutBuf += chunk.toString('utf-8');
        const idx = stdoutBuf.indexOf('\n');
        if (idx >= 0 && !settled) {
          const line = stdoutBuf.slice(0, idx).trim();
          if (line.startsWith('READY ')) {
            try {
              const info = JSON.parse(line.slice(6)) as { host: string; port: number };
              clearTimeout(startupTimer);
              settled = true;
              this.boundUrl = `http://${info.host}:${info.port}`;
              resolve(this.boundUrl);
            } catch (parseErr) {
              clearTimeout(startupTimer);
              settled = true;
              this.stop();
              reject(
                new Error(
                  `Sidecar emitted malformed READY handshake: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
                ),
              );
            }
          }
        }
      });

      proc.stderr?.on('data', (chunk: Buffer) => {
        if (stderrBuf.length < 4096) {
          stderrBuf += chunk.toString('utf-8');
        }
      });

      proc.on('exit', (code, signal) => {
        clearTimeout(startupTimer);
        if (this.child === proc) {
          this.child = null;
        }
        this.boundUrl = '';
        if (!settled) {
          settled = true;
          reject(
            new Error(
              `Sidecar exited early (code=${code}, signal=${signal}): ${stderrBuf.trim().slice(0, 400)}`,
            ),
          );
        } else if (!this.stopping) {
          opts.onUnexpectedExit?.({
            code,
            signal,
            stderr: stderrBuf.trim().slice(0, 400),
          });
        }
      });
    });
  }

  stop(): void {
    this.stopping = true;
    if (this.child !== null) {
      const proc = this.child;
      this.child = null;
      this.boundUrl = '';
      try {
        proc.stdout?.destroy();
        proc.stderr?.destroy();
        proc.kill();
        proc.unref?.();
      } catch {
        // ignore if already exited
      }
    }
  }

  async stopGracefully(timeoutMs = 1500): Promise<void> {
    this.stopping = true;
    if (this.child === null) {
      this.boundUrl = '';
      return;
    }
    const proc = this.child;
    this.child = null;
    this.boundUrl = '';

    if (proc.exitCode !== null || proc.killed) {
      try {
        proc.stdout?.destroy();
        proc.stderr?.destroy();
      } catch {
        // ignore
      }
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        // A sent TERM is not an exit. Escalate only for this owned ChildProcess.
        if (proc.exitCode === null && proc.signalCode === null) {
          try { proc.kill('SIGKILL'); } catch { /* already gone */ }
        }
        done();
      }, timeoutMs);
      timer.unref?.();
      proc.once('close', done);
      proc.once('exit', done);
      try {
        proc.stdout?.destroy();
        proc.stderr?.destroy();
        proc.kill();
      } catch {
        done();
      }
    });
  }
}
