import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ScanCancelledError,
  scanGameForBlunders,
  type EngineEvaluator,
} from '../../src/core/engine/stockfishWorker';
import { StockfishWorkerEngine } from '../../src/lib/stockfishWorker';

class FakeWorker {
  posted: string[] = [];
  terminated = false;
  private listeners = new Map<string, Set<(ev: unknown) => void>>();

  addEventListener(type: string, fn: (ev: unknown) => void, opts?: { once?: boolean }) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    const wrapped = opts?.once
      ? (ev: unknown) => {
          this.removeEventListener(type, wrapped);
          fn(ev);
        }
      : fn;
    this.listeners.get(type)!.add(wrapped);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void) {
    this.listeners.get(type)?.delete(fn);
  }

  postMessage(msg: string) {
    this.posted.push(msg);
    if (msg === 'uci') {
      queueMicrotask(() => this.emit('message', { data: 'uciok' }));
    } else if (msg === 'isready') {
      queueMicrotask(() => this.emit('message', { data: 'readyok' }));
    }
  }

  emit(type: string, ev: unknown) {
    for (const fn of Array.from(this.listeners.get(type) ?? [])) {
      fn(ev);
    }
  }

  terminate() {
    this.terminated = true;
  }
}

const FEN_1 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const FEN_2 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

describe('StockfishWorkerEngine', () => {
  let workers: FakeWorker[] = [];

  beforeEach(() => {
    workers = [];
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          const w = new FakeWorker();
          workers.push(w);
          return w as unknown as Worker;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serializes concurrent evaluate() calls so lines never mix across FENs', async () => {
    const engine = new StockfishWorkerEngine();
    const worker = workers[0];

    const p1 = engine.evaluate(FEN_1, { depth: 8, multiPv: 1 });
    const p2 = engine.evaluate(FEN_2, { depth: 10, multiPv: 2 });

    await vi.waitFor(() => {
      expect(worker.posted).toContain('go depth 8');
    });
    expect(worker.posted.some((m) => m.includes(FEN_2))).toBe(false);

    worker.emit('message', { data: 'info depth 8 multipv 1 score cp 25 pv e7e5' });
    worker.emit('message', { data: 'bestmove e7e5' });

    const res1 = await p1;
    expect(res1).toEqual([{ multipv: 1, scoreCp: 25, bestMoveUci: 'e7e5', pvUcis: ['e7e5'] }]);

    await vi.waitFor(() => {
      expect(worker.posted).toContain('go depth 10');
    });
    worker.emit('message', { data: 'info depth 10 multipv 1 score cp 40 pv g1f3' });
    worker.emit('message', { data: 'bestmove g1f3' });

    const res2 = await p2;
    expect(res2).toEqual([{ multipv: 1, scoreCp: 40, bestMoveUci: 'g1f3', pvUcis: ['g1f3'] }]);
  });

  it('rejects invalid FEN before arming activeReject and keeps queue usable', async () => {
    const engine = new StockfishWorkerEngine();
    const worker = workers[0];

    await expect(engine.evaluate('invalid-fen\nquit', { depth: 8, multiPv: 1 })).rejects.toThrow();

    const p2 = engine.evaluate(FEN_1, { depth: 6, multiPv: 1 });
    await vi.waitFor(() => {
      expect(worker.posted).toContain('go depth 6');
    });
    worker.emit('message', { data: 'info depth 6 multipv 1 score cp 10 pv c7c5' });
    worker.emit('message', { data: 'bestmove c7c5' });

    await expect(p2).resolves.toEqual([
      { multipv: 1, scoreCp: 10, bestMoveUci: 'c7c5', pvUcis: ['c7c5'] },
    ]);
  });

  it('rejects queued calls with ScanCancelledError on terminate()', async () => {
    const engine = new StockfishWorkerEngine();
    const worker = workers[0];

    const p1 = engine.evaluate(FEN_1, { depth: 8, multiPv: 1 });
    const p2 = engine.evaluate(FEN_2, { depth: 8, multiPv: 1 });

    await vi.waitFor(() => {
      expect(worker.posted).toContain('go depth 8');
    });
    engine.terminate();

    await expect(p1).rejects.toBeInstanceOf(ScanCancelledError);
    await expect(p2).rejects.toBeInstanceOf(ScanCancelledError);
  });
});

describe('scanGameForBlunders uciToSan fallback', () => {
  it('falls back to raw uci if engine returns an illegal bestMoveUci', async () => {
    const engine: EngineEvaluator = {
      evaluate: async (_fen, opts) => {
        if (opts.multiPv === 3) {
          return [{ multipv: 1, scoreCp: 300, bestMoveUci: 'a1h8', pvUcis: ['a1h8'] }];
        }
        return [{ multipv: 1, scoreCp: 200, bestMoveUci: 'e7e5', pvUcis: ['e7e5'] }];
      },
      terminate: () => {},
    };

    const findings = await scanGameForBlunders(
      {
        id: 'g1',
        source: 'lichess',
        title: 'W vs B',
        userColor: 'w',
        pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 a6',
        playedAt: '2026-01-01T00:00:00.000Z',
        result: '*',
      },
      engine,
      { blunderThresholdCp: 200 },
    );

    expect(findings).toHaveLength(1);
    expect(findings[0].bestSan).toBe('a1h8');
  });
});
