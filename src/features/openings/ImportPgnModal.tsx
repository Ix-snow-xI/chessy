import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Upload, X, AlertTriangle } from 'lucide-react';
import type { BoardColor } from '../../core/validation/schemas';
import { importRepertoireFromPgn, type ImportRepertoireOutput } from '../../data/local/db';

interface ImportPgnModalProps {
  onClose: () => void;
  onImported: (result: ImportRepertoireOutput) => void;
}

export function ImportPgnModal({ onClose, onImported }: ImportPgnModalProps) {
  const [title, setTitle] = useState('');
  const [color, setColor] = useState<BoardColor>('w');
  const [description, setDescription] = useState('');
  const [pgn, setPgn] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflictResult, setConflictResult] = useState<ImportRepertoireOutput | null>(null);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setPgn(text);
    if (!title) {
      setTitle(file.name.replace(/\.pgn$/i, ''));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!pgn.trim()) {
      setError('Paste a PGN or upload a .pgn file first.');
      return;
    }
    setBusy(true);
    try {
      const result = await importRepertoireFromPgn({
        title: title || 'Imported Opening',
        color,
        pgn,
        description,
      });
      if (result.conflicts.length > 0 || result.warnings.length > 0) {
        setConflictResult(result);
      } else {
        onImported(result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import PGN.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-zinc-100">Import Opening PGN</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {conflictResult ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 text-sm text-amber-200">
              <div className="mb-1 flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                Imported "{conflictResult.repertoire.title}" with notices
              </div>
              <p className="text-xs text-amber-200/80">
                {conflictResult.nodeCount} moves, {conflictResult.newCardCount} new FSRS cards.
              </p>
            </div>

            {conflictResult.conflicts.length > 0 && (
              <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-rose-400">
                  Repertoire Conflicts ({conflictResult.conflicts.length})
                </div>
                <p className="text-xs text-zinc-400">
                  Same position has multiple moves for your color. Trim duplicates in your PGN for cleanest drills:
                </p>
                {conflictResult.conflicts.map((c, idx) => (
                  <div
                    key={c.positionKey}
                    className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5 text-xs"
                  >
                    <div className="font-semibold text-zinc-200">
                      Conflict #{idx + 1}:{' '}
                      <span className="font-mono text-rose-300">
                        {c.moves.map((m) => m.san).join(' vs ')}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
                      {c.positionKey}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {conflictResult.warnings.length > 0 && (
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs text-amber-300">
                <div className="font-semibold">Warnings ({conflictResult.warnings.length})</div>
                {conflictResult.warnings.map((w, i) => (
                  <div key={i}>{w}</div>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onImported(conflictResult)}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Open Imported Opening
              </button>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-400">Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Caro-Kann Defense"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">Play As</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(['w', 'b'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                      color === c
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {c === 'w' ? 'White' : 'Black'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">
              Short Description (optional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Core ideas and sidelines"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-400">
                PGN (Lichess Study exports with comments &amp; arrows supported)
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300">
                <Upload className="h-3.5 w-3.5" />
                Upload .pgn
                <input type="file" accept=".pgn,.txt" onChange={handleFile} className="hidden" />
              </label>
            </div>
            <textarea
              rows={7}
              value={pgn}
              onChange={(e) => setPgn(e.target.value)}
              placeholder="1. e4 c6 2. d4 d5 { Fight for the center immediately... }"
              className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {busy ? 'Importing...' : 'Import Opening'}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
