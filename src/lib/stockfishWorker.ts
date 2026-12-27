import {
  parseUciInfoLine,
  ScanCancelledError,
  type EngineEvaluator,
  type MultiPvLine,
} from '../core/engine/stockfishWorker';
import { assertSafeUciFen } from '../core/validation/security';

/**
 * Browser Web Worker wrapper around Stockfish 19 Lite single-threaded WASM.
 */
export class StockfishWorkerEngine implements EngineEvaluator {
  private worker: Worker;
  private readyPromise: Promise<void>;
  private terminated = false;
  private readyReject: ((reason?: unknown) => void) | null = null;
  private activeReject: ((reason?: unknown) => void) | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(workerUrl = '/engine/stockfish-19-lite-single.js') {
    this.worker = new Worker(workerUrl);
    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.readyReject = reject;
      const cleanupInit = () => {
        this.worker.removeEventListener('message', onMsg);
        this.worker.removeEventListener('message', onReady);
        this.worker.removeEventListener('error', onErr);
        if (this.readyReject === reject) {
          this.readyReject = null;
        }
      };
      const onReady = (ev: MessageEvent) => {
        if (String(ev.data ?? '').includes('readyok')) {
          cleanupInit();
          resolve();
        }
      };
      const onMsg = (e: MessageEvent) => {
        const text = String(e.data ?? '');
        if (text.includes('uciok')) {
          this.worker.removeEventListener('message', onMsg);
          this.worker.postMessage('isready');
          this.worker.addEventListener('message', onReady);
        }
      };
      const onErr = (err: ErrorEvent) => {
        cleanupInit();
        reject(err.error instanceof Error ? err.error : new Error(err.message || 'Stockfish worker failed to start.'));
      };
      this.worker.addEventListener('message', onMsg);
      this.worker.addEventListener('error', onErr, { once: true });
      this.worker.postMessage('uci');
    });
    // Prevent unhandled rejection if terminate() is called before evaluate() awaits readyPromise
    this.readyPromise.catch(() => {});
  }

  evaluate(
    fen: string,
    opts: { depth: number; multiPv: number },
  ): Promise<MultiPvLine[]> {
    const run = this.queue.then(() => this.evaluateSingle(fen, opts));
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async evaluateSingle(
    fen: string,
    opts: { depth: number; multiPv: number },
  ): Promise<MultiPvLine[]> {
    if (this.terminated) {
      throw new ScanCancelledError();
    }
    await this.readyPromise;
    if (this.terminated) {
      throw new ScanCancelledError();
    }

    const safeFen = assertSafeUciFen(fen);
    const safeDepth = Math.max(1, Math.min(30, Math.trunc(opts.depth)));
    const safeMultiPv = Math.max(1, Math.min(10, Math.trunc(opts.multiPv)));

    return new Promise<MultiPvLine[]>((resolve, reject) => {
      const latestByPv = new Map<number, MultiPvLine>();

      const cleanup = () => {
        this.worker.removeEventListener('message', onMsg);
        this.worker.removeEventListener('error', onErr);
        this.activeReject = null;
      };

      const onMsg = (e: MessageEvent) => {
        const text = String(e.data ?? '');
        if (text.startsWith('info ')) {
          const parsed = parseUciInfoLine(text);
          if (parsed) {
            latestByPv.set(parsed.multipv, parsed);
          }
        } else if (text.startsWith('bestmove ')) {
          cleanup();
          const sorted = Array.from(latestByPv.values()).sort((a, b) => a.multipv - b.multipv);
          resolve(sorted);
        }
      };

      const onErr = (err: ErrorEvent) => {
        cleanup();
        reject(err.error instanceof Error ? err.error : new Error(err.message || 'Stockfish worker error.'));
      };

      this.activeReject = (reason?: unknown) => {
        cleanup();
        reject(reason);
      };

      this.worker.addEventListener('message', onMsg);
      this.worker.addEventListener('error', onErr, { once: true });
      this.worker.postMessage(`setoption name MultiPV value ${safeMultiPv}`);
      this.worker.postMessage(`position fen ${safeFen}`);
      this.worker.postMessage(`go depth ${safeDepth}`);
    });
  }

  terminate(): void {
    if (this.terminated) return;
    this.terminated = true;
    const cancelErr = new ScanCancelledError();
    if (this.readyReject) {
      const rej = this.readyReject;
      this.readyReject = null;
      rej(cancelErr);
    }
    if (this.activeReject) {
      this.activeReject(cancelErr);
    }
    this.worker.terminate();
  }
}
