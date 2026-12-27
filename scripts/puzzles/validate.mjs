#!/usr/bin/env node
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');
const SRC_ROOT_URL = pathToFileURL(SRC_ROOT).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.startsWith(SRC_ROOT_URL) &&
      specifier.startsWith('.') &&
      !path.extname(specifier)
    ) {
      const candidate = path.resolve(path.dirname(fileURLToPath(context.parentURL)), `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(SRC_ROOT_URL) && url.endsWith('.ts')) {
      const filePath = fileURLToPath(url);
      const { outputText } = ts.transpileModule(fs.readFileSync(filePath, 'utf8'), {
        fileName: filePath,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          isolatedModules: true,
        },
      });
      return { format: 'module', shortCircuit: true, source: outputText };
    }
    return nextLoad(url, context);
  },
});

const { validateAndNormalizePuzzlePack, validatePuzzleCandidate } = await import(
  '../../src/core/puzzles/puzzlePack.ts'
);
const { PuzzlePackFileSchema, PuzzlePackFilePuzzleSchema } = await import(
  '../../src/core/validation/schemas.ts'
);
const { MAX_PUZZLE_PACK_BYTES, isSafeUciFen, safeJsonParse } = await import(
  '../../src/core/validation/security.ts'
);

export function validatePack(raw) {
  const total = Array.isArray(raw?.puzzles) ? raw.puzzles.length : 0;
  const result = validateAndNormalizePuzzlePack(raw, { source: 'imported' });
  return result.ok
    ? { ok: true, total: result.puzzles.length, errors: [] }
    : { ok: false, total, errors: result.errors };
}

function printErrorTable(filePath, errors) {
  console.error(`✗ Validation failed for ${filePath}`);
  const rows = errors.map((e) => ({
    puzzle: e.puzzleNumber > 0 ? `#${e.puzzleNumber}` : 'Pack',
    page: e.pageRef ?? '-',
    reason: e.reason,
  }));
  const pWidth = Math.max(6, ...rows.map((r) => r.puzzle.length));
  const pgWidth = Math.max(4, ...rows.map((r) => r.page.length));
  console.error(`${'Puzzle'.padEnd(pWidth)} | ${'Page'.padEnd(pgWidth)} | Reason`);
  console.error(`${'-'.repeat(pWidth)}-+-${'-'.repeat(pgWidth)}-+--------`);
  for (const r of rows) {
    console.error(`${r.puzzle.padEnd(pWidth)} | ${r.page.padEnd(pgWidth)} | ${r.reason}`);
  }
}

function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  if (args.length === 0) {
    console.error('Usage: node scripts/puzzles/validate.mjs <puzzle-pack.json> [...]');
    process.exit(1);
  }

  let hasError = false;
  for (const target of args) {
    const resolved = path.resolve(process.cwd(), target);
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      console.error(`✗ File not found: ${target}`);
      hasError = true;
      continue;
    }

    if (stat.size > MAX_PUZZLE_PACK_BYTES) {
      console.error(`✗ File exceeds ${MAX_PUZZLE_PACK_BYTES} byte limit: ${target}`);
      hasError = true;
      continue;
    }

    let parsedJson;
    try {
      const rawText = fs.readFileSync(resolved, 'utf8');
      parsedJson = safeJsonParse(rawText);
    } catch (err) {
      console.error(
        `✗ Invalid JSON in ${target}: ${err instanceof Error ? err.message : String(err)}`,
      );
      hasError = true;
      continue;
    }

    const result = validatePack(parsedJson);
    if (result.ok) {
      console.log(`✓ ${result.total}/${result.total} puzzles valid (${target})`);
    } else {
      printErrorTable(target, result.errors);
      hasError = true;
    }
  }

  if (hasError) {
    process.exit(1);
  }
}

export {
  safeJsonParse,
  isSafeUciFen,
  PuzzlePackFileSchema,
  PuzzlePackFilePuzzleSchema,
  validatePuzzleCandidate,
};

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main();
}
