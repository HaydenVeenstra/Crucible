import type { FileChangeOp, RepoFile } from '../types/arena';

export interface DiffStats {
  diff: string;
  added: number;
  removed: number;
  substantiveAdded: number;
  substantiveRemoved: number;
}

/**
 * Determines whether a source line represents substantive logic/structure rather than
 * whitespace, comments, or isolated punctuation/logging noise.
 */
export function isSubstantiveCodeLine(rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line) return false;
  if (line.startsWith('//') || line.startsWith('#') || line.startsWith('/*') || line.startsWith('*') || line.startsWith('*/')) {
    return false;
  }
  if (/^[{}()[\];,]+$/.test(line)) {
    return false;
  }
  if (/^console\.(log|debug|info)\s*\(/.test(line)) {
    return false;
  }
  return true;
}

/**
 * Computes a concise git-style unified diff between two versions of a file using LCS.
 */
export function computeFileDiff(filePath: string, oldText: string, newText: string): DiffStats {
  const oldLines = oldText === '' ? [] : oldText.split('\n');
  const newLines = newText === '' ? [] : newText.split('\n');

  // Guard LCS memory for very large files by falling back to prefix/suffix diffing
  if (oldLines.length * newLines.length > 250_000) {
    return computeLinearDiff(filePath, oldLines, newLines);
  }

  const m = oldLines.length;
  const n = newLines.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  type Op = { type: 'ctx' | 'del' | 'add'; line: string; oldNum: number; newNum: number };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let substantiveAdded = 0;
  let substantiveRemoved = 0;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ type: 'ctx', line: oldLines[i], oldNum: i + 1, newNum: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'del', line: oldLines[i], oldNum: i + 1, newNum: j + 1 });
      removed++;
      if (isSubstantiveCodeLine(oldLines[i])) substantiveRemoved++;
      i++;
    } else {
      ops.push({ type: 'add', line: newLines[j], oldNum: i + 1, newNum: j + 1 });
      added++;
      if (isSubstantiveCodeLine(newLines[j])) substantiveAdded++;
      j++;
    }
  }

  while (i < m) {
    ops.push({ type: 'del', line: oldLines[i], oldNum: i + 1, newNum: j + 1 });
    removed++;
    if (isSubstantiveCodeLine(oldLines[i])) substantiveRemoved++;
    i++;
  }

  while (j < n) {
    ops.push({ type: 'add', line: newLines[j], oldNum: i + 1, newNum: j + 1 });
    added++;
    if (isSubstantiveCodeLine(newLines[j])) substantiveAdded++;
    j++;
  }

  if (added === 0 && removed === 0) {
    return { diff: '', added: 0, removed: 0, substantiveAdded: 0, substantiveRemoved: 0 };
  }

  // Format unified hunks with 2 lines of context
  const context = 2;
  const changedIndices: number[] = [];
  ops.forEach((op, idx) => {
    if (op.type !== 'ctx') changedIndices.push(idx);
  });

  const out: string[] = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
  ];

  let groupStart = Math.max(0, changedIndices[0] - context);
  let groupEnd = Math.min(ops.length - 1, changedIndices[0] + context);

  const flushHunk = (start: number, end: number) => {
    const slice = ops.slice(start, end + 1);
    const oldStart = slice[0]?.oldNum ?? 1;
    const newStart = slice[0]?.newNum ?? 1;
    const oldCount = slice.filter((x) => x.type !== 'add').length;
    const newCount = slice.filter((x) => x.type !== 'del').length;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const item of slice) {
      const prefix = item.type === 'add' ? '+' : item.type === 'del' ? '-' : ' ';
      out.push(`${prefix}${item.line}`);
    }
  };

  for (let k = 1; k < changedIndices.length; k++) {
    const nextStart = Math.max(0, changedIndices[k] - context);
    const nextEnd = Math.min(ops.length - 1, changedIndices[k] + context);
    if (nextStart <= groupEnd + 1) {
      groupEnd = Math.max(groupEnd, nextEnd);
    } else {
      flushHunk(groupStart, groupEnd);
      groupStart = nextStart;
      groupEnd = nextEnd;
    }
  }
  flushHunk(groupStart, groupEnd);

  return {
    diff: out.join('\n'),
    added,
    removed,
    substantiveAdded,
    substantiveRemoved,
  };
}

function computeLinearDiff(filePath: string, oldLines: string[], newLines: string[]): DiffStats {
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const removedSlice = oldLines.slice(prefix, oldLines.length - suffix);
  const addedSlice = newLines.slice(prefix, newLines.length - suffix);

  if (removedSlice.length === 0 && addedSlice.length === 0) {
    return { diff: '', added: 0, removed: 0, substantiveAdded: 0, substantiveRemoved: 0 };
  }

  const out: string[] = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -${prefix + 1},${removedSlice.length} +${prefix + 1},${addedSlice.length} @@`,
    ...removedSlice.map((l) => `-${l}`),
    ...addedSlice.map((l) => `+${l}`),
  ];

  return {
    diff: out.join('\n'),
    added: addedSlice.length,
    removed: removedSlice.length,
    substantiveAdded: addedSlice.filter(isSubstantiveCodeLine).length,
    substantiveRemoved: removedSlice.filter(isSubstantiveCodeLine).length,
  };
}

export function computeBundleDiff(beforeFiles: RepoFile[], fileOps: FileChangeOp[]): DiffStats {
  const fileMap = new Map(beforeFiles.map((f) => [f.path, f.content]));
  const chunks: string[] = [];
  let added = 0;
  let removed = 0;
  let substantiveAdded = 0;
  let substantiveRemoved = 0;

  for (const op of fileOps) {
    const prev = fileMap.get(op.path) ?? '';
    const next = op.action === 'delete' ? '' : (op.content ?? '');
    const stats = computeFileDiff(op.path, prev, next);
    if (stats.diff) {
      chunks.push(stats.diff);
    }
    added += stats.added;
    removed += stats.removed;
    substantiveAdded += stats.substantiveAdded;
    substantiveRemoved += stats.substantiveRemoved;
  }

  return {
    diff: chunks.join('\n\n'),
    added,
    removed,
    substantiveAdded,
    substantiveRemoved,
  };
}
