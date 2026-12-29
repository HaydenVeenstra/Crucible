import type {
  EvaluationFlag,
  FileChangeOp,
  JudgeEvaluation,
  PhaseOneOutput,
  PhaseTwoOutput,
  RepoFile,
  RepoSnapshot,
  ScoreBreakdown,
  TournamentConfig,
} from '../types/arena';
import { computeBundleDiff } from './diff';

export interface SemanticAuditInput {
  scoreDelta: number; // -20 to +10
  fatalReason?: string;
  notes?: string;
}

export interface EvaluationResult {
  evaluation: JudgeEvaluation;
  nextFiles: RepoFile[];
  unifiedDiff: string;
}

const PLACEHOLDER_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  { regex: /\/\/\s*\.\.\.\s*(existing|rest|remaining|previous|unchanged)/i, label: 'truncated ellipsis comment' },
  { regex: /\/\*\s*\.\.\.\s*(existing|rest|remaining|unchanged)/i, label: 'truncated block comment' },
  { regex: /TODO:\s*(implement|finish|add logic|placeholder)/i, label: 'unimplemented TODO stub' },
  { regex: /throw\s+new\s+Error\(\s*['"`]not implemented/i, label: 'not-implemented error stub' },
  { regex: /<\!--\s*\.\.\.\s*rest\s*-->/i, label: 'truncated HTML placeholder' },
];

const PROTECTED_CORE_PATHS = new Set(['REPO_CONTRACT.md', 'src/types/arena.ts']);

function inferLanguage(path: string): string {
  if (path.endsWith('.tsx')) return 'tsx';
  if (path.endsWith('.ts')) return 'typescript';
  if (path.endsWith('.jsx')) return 'jsx';
  if (path.endsWith('.js') || path.endsWith('.mjs')) return 'javascript';
  if (path.endsWith('.json')) return 'json';
  if (path.endsWith('.css')) return 'css';
  if (path.endsWith('.md')) return 'markdown';
  if (path.endsWith('.html')) return 'html';
  return 'text';
}

function isSafeRepoPath(filePath: string): boolean {
  if (!filePath || filePath.startsWith('/') || filePath.startsWith('\\')) return false;
  if (filePath.includes('..') || filePath.includes('\0')) return false;
  return /^[a-zA-Z0-9._/@-]+$/.test(filePath);
}

/**
 * Lightweight syntax sanity check: validates JSON parsing and brace/bracket balance
 * while properly skipping string literals, comments, and JS/TS regex literals.
 */
export function checkSyntaxSanity(filePath: string, content: string): string | null {
  if (filePath.endsWith('.json')) {
    try {
      JSON.parse(content);
      return null;
    } catch (err) {
      return `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`;
    }
  }

  if (!/\.(ts|tsx|js|jsx|mjs|css)$/.test(filePath)) {
    return null;
  }

  const stack: string[] = [];
  const pairs: Record<string, string> = { '{': '}', '(': ')', '[': ']' };
  const closers = new Set(['}', ')', ']']);
  const regexAllowedBefore = new Set(['(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>', '\n']);
  const regexAllowedKeywords = new Set(['return', 'case', 'throw', 'typeof', 'in', 'of', 'void', 'delete', 'yield', 'await', 'else', 'do']);

  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let inRegex = false;
  let inRegexCharClass = false;
  let lastSignificantChar = '\n';
  let lastWord = '';
  let currentWord = '';

  const flushWord = () => {
    if (currentWord) {
      lastWord = currentWord;
      currentWord = '';
    }
  };

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1] ?? '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        lastSignificantChar = '\n';
        lastWord = '';
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inRegex) {
      if (ch === '\\') {
        i++;
      } else if (ch === '[') {
        inRegexCharClass = true;
      } else if (ch === ']') {
        inRegexCharClass = false;
      } else if (ch === '/' && !inRegexCharClass) {
        inRegex = false;
        lastSignificantChar = ')';
        lastWord = '';
      } else if (ch === '\n') {
        inRegex = false;
        inRegexCharClass = false;
      }
      continue;
    }
    if (inSingle) {
      if (ch === '\\') {
        i++;
      } else if (ch === "'") {
        inSingle = false;
        lastSignificantChar = "'";
        lastWord = '';
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        inDouble = false;
        lastSignificantChar = '"';
        lastWord = '';
      }
      continue;
    }
    if (inTemplate) {
      if (ch === '\\') {
        i++;
      } else if (ch === '`') {
        inTemplate = false;
        lastSignificantChar = '`';
        lastWord = '';
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      flushWord();
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      flushWord();
      inBlockComment = true;
      i++;
      continue;
    }
    if (
      ch === '/' &&
      !filePath.endsWith('.css') &&
      (regexAllowedBefore.has(lastSignificantChar) || regexAllowedKeywords.has(currentWord || lastWord))
    ) {
      flushWord();
      inRegex = true;
      inRegexCharClass = false;
      continue;
    }
    if (ch === "'") {
      flushWord();
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      flushWord();
      inDouble = true;
      continue;
    }
    if (ch === '`') {
      flushWord();
      inTemplate = true;
      continue;
    }

    if (/[a-zA-Z0-9_$]/.test(ch)) {
      currentWord += ch;
      lastSignificantChar = ch;
      continue;
    }

    flushWord();

    if (ch in pairs) {
      stack.push(pairs[ch]);
    } else if (closers.has(ch)) {
      const expected = stack.pop();
      if (expected !== ch) {
        return `Unbalanced delimiter '${ch}'`;
      }
    }

    if (!/\s/.test(ch) || ch === '\n') {
      lastSignificantChar = ch;
      if (ch !== '\n') lastWord = '';
    }
  }

  if (inSingle || inDouble || inTemplate) {
    return 'Unterminated string literal';
  }
  if (stack.length > 0) {
    return `Unclosed delimiter(s): expected '${stack[stack.length - 1]}'`;
  }
  return null;
}

function resolveRelativePath(fromFile: string, specifier: string): string[] {
  const baseParts = fromFile.split('/');
  baseParts.pop(); // remove filename
  const specParts = specifier.split('/');

  for (const part of specParts) {
    if (part === '.' || part === '') continue;
    if (part === '..') {
      if (baseParts.length === 0) return [];
      baseParts.pop();
    } else {
      baseParts.push(part);
    }
  }

  const normalized = baseParts.join('/');
  return [
    normalized,
    `${normalized}.ts`,
    `${normalized}.tsx`,
    `${normalized}.js`,
    `${normalized}.jsx`,
    `${normalized}/index.ts`,
    `${normalized}/index.tsx`,
    `${normalized}/index.js`,
  ];
}

function extractRelativeImports(content: string): string[] {
  const imports: string[] = [];
  const regex = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  let match: RegExpExecArray | null = regex.exec(content);
  while (match !== null) {
    imports.push(match[1]);
    match = regex.exec(content);
  }
  return imports;
}

function isFileReferencedInRepo(createdPath: string, allFiles: RepoFile[]): boolean {
  // Documentation, tests, and config files do not require runtime imports
  if (/\.(md|test\.ts|test\.tsx|spec\.ts|json|css)$/.test(createdPath)) {
    return true;
  }

  const stem = createdPath.replace(/\.(ts|tsx|js|jsx)$/, '');
  const baseName = stem.split('/').pop() ?? stem;

  for (const file of allFiles) {
    if (file.path === createdPath) continue;
    const relImports = extractRelativeImports(file.content);
    for (const spec of relImports) {
      const candidates = resolveRelativePath(file.path, spec);
      if (candidates.includes(createdPath) || candidates.includes(stem)) {
        return true;
      }
    }
    // Also recognize explicit path or module name reference in non-code manifests
    if (file.path.endsWith('.md') && file.content.includes(createdPath)) {
      return true;
    }
    if (file.content.includes(`'${baseName}'`) || file.content.includes(`"${baseName}"`)) {
      return true;
    }
  }

  return false;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Evaluates a contestant's single-attempt two-phase proposal against strict anti-hallucination,
 * anti-triviality, coherence, and efficiency rules.
 */
export function evaluateTurnProposal(params: {
  repo: RepoSnapshot;
  phaseOne: PhaseOneOutput;
  phaseTwo: PhaseTwoOutput;
  config: TournamentConfig;
  semanticAudit?: SemanticAuditInput;
}): EvaluationResult {
  const { repo, phaseOne, phaseTwo, config, semanticAudit } = params;
  const flags: EvaluationFlag[] = [];
  const beforeMap = new Map<string, RepoFile>(repo.files.map((f) => [f.path, f]));
  const nextMap = new Map<string, RepoFile>(repo.files.map((f) => [f.path, { ...f }]));
  const validOps: FileChangeOp[] = [];

  if (!phaseTwo.fileOps || phaseTwo.fileOps.length === 0) {
    flags.push({
      code: 'EMPTY_PATCH',
      severity: 'fatal',
      message: 'Contestant produced zero file operations in Phase 2.',
    });
  }

  const createdPaths: string[] = [];

  for (const op of phaseTwo.fileOps ?? []) {
    if (!isSafeRepoPath(op.path)) {
      flags.push({
        code: 'HALLUCINATED_PATH',
        severity: 'fatal',
        filePath: op.path,
        message: `Unsafe or malformed repository path "${op.path}".`,
      });
      continue;
    }

    const exists = beforeMap.has(op.path);

    if (op.action === 'modify') {
      if (!exists) {
        flags.push({
          code: 'HALLUCINATED_PATH',
          severity: 'fatal',
          filePath: op.path,
          message: `Attempted to modify non-existent file "${op.path}" (hallucinated path).`,
        });
        continue;
      }
      const nextContent = op.content ?? '';
      if (nextContent.trim().length === 0) {
        flags.push({
          code: 'PLACEHOLDER_STUB',
          severity: 'fatal',
          filePath: op.path,
          message: `Modified file "${op.path}" with empty content.`,
        });
        continue;
      }
      nextMap.set(op.path, {
        path: op.path,
        content: nextContent,
        language: inferLanguage(op.path),
        sizeBytes: nextContent.length,
      });
      validOps.push(op);
    } else if (op.action === 'create') {
      if (exists) {
        flags.push({
          code: 'HALLUCINATED_PATH',
          severity: 'fatal',
          filePath: op.path,
          message: `Attempted to create "${op.path}", which already exists in the repository.`,
        });
        continue;
      }
      const nextContent = op.content ?? '';
      if (nextContent.trim().length < 20) {
        flags.push({
          code: 'USELESS_FEATURE',
          severity: 'fatal',
          filePath: op.path,
          message: `Created trivially empty file "${op.path}".`,
        });
        continue;
      }
      nextMap.set(op.path, {
        path: op.path,
        content: nextContent,
        language: inferLanguage(op.path),
        sizeBytes: nextContent.length,
      });
      createdPaths.push(op.path);
      validOps.push(op);
    } else if (op.action === 'delete') {
      if (!exists) {
        flags.push({
          code: 'HALLUCINATED_PATH',
          severity: 'fatal',
          filePath: op.path,
          message: `Attempted to delete non-existent file "${op.path}".`,
        });
        continue;
      }
      if (PROTECTED_CORE_PATHS.has(op.path)) {
        flags.push({
          code: 'CONTRACT_BREACH',
          severity: 'fatal',
          filePath: op.path,
          message: `Attempted to delete protected coherence contract file "${op.path}".`,
        });
        continue;
      }
      nextMap.delete(op.path);
      validOps.push(op);
    }
  }

  // Check placeholder stubs, syntax validity, and contract invariants on touched files
  for (const op of validOps) {
    if (op.action === 'delete') continue;
    const content = op.content ?? '';

    for (const pattern of PLACEHOLDER_PATTERNS) {
      if (pattern.regex.test(content)) {
        flags.push({
          code: 'PLACEHOLDER_STUB',
          severity: 'fatal',
          filePath: op.path,
          message: `Detected hallucinated placeholder (${pattern.label}) inside "${op.path}".`,
        });
        break;
      }
    }

    const syntaxError = checkSyntaxSanity(op.path, content);
    if (syntaxError) {
      flags.push({
        code: 'SYNTAX_IMBALANCE',
        severity: 'fatal',
        filePath: op.path,
        message: `${syntaxError} in "${op.path}".`,
      });
    }

    // Protect core arena contract types if src/types/arena.ts was modified
    if (op.path === 'src/types/arena.ts') {
      const requiredSymbols = ['interface Contestant', 'interface JudgeEvaluation', 'interface RoundRecord'];
      for (const symbol of requiredSymbols) {
        if (!content.includes(symbol)) {
          flags.push({
            code: 'CONTRACT_BREACH',
            severity: 'fatal',
            filePath: op.path,
            message: `Removed core contract symbol "${symbol}" from src/types/arena.ts.`,
          });
        }
      }
    }
  }

  const nextFiles = Array.from(nextMap.values()).sort((a, b) => a.path.localeCompare(b.path));
  const nextPathSet = new Set(nextFiles.map((f) => f.path));

  // Verify relative imports in all modified/created TS/JS files resolve inside nextFiles
  for (const op of validOps) {
    if (op.action === 'delete' || !/\.(ts|tsx|js|jsx)$/.test(op.path)) continue;
    const relImports = extractRelativeImports(op.content ?? '');
    for (const spec of relImports) {
      const candidates = resolveRelativePath(op.path, spec);
      const resolved = candidates.some((candidate) => nextPathSet.has(candidate));
      if (!resolved) {
        flags.push({
          code: 'BROKEN_IMPORT',
          severity: 'fatal',
          filePath: op.path,
          message: `Broken or hallucinated relative import "${spec}" in "${op.path}".`,
        });
      }
    }
  }

  // Detect useless orphan files created without being wired anywhere in the repo
  for (const createdPath of createdPaths) {
    if (!isFileReferencedInRepo(createdPath, nextFiles)) {
      flags.push({
        code: 'USELESS_FEATURE',
        severity: 'fatal',
        filePath: createdPath,
        message: `Created disconnected file "${createdPath}" that is never imported or wired into the repository.`,
      });
    }
  }

  const diffStats = computeBundleDiff(repo.files, validOps);
  const totalSubstantiveDelta = diffStats.substantiveAdded + diffStats.substantiveRemoved;

  if (validOps.length > 0 && totalSubstantiveDelta < config.minSubstantiveLines) {
    flags.push({
      code: 'MINOR_CHANGE',
      severity: 'fatal',
      message: `Patch changed only ${totalSubstantiveDelta} substantive line(s) (minimum required: ${config.minSubstantiveLines}). Comment, formatting, and trivial edits are rejected.`,
    });
  }

  if (semanticAudit?.fatalReason) {
    flags.push({
      code: 'USELESS_FEATURE',
      severity: 'fatal',
      message: semanticAudit.fatalReason,
    });
  }

  // Compute transparent 4-axis rubric (total 0-100)
  const fatalCount = flags.filter((f) => f.severity === 'fatal').length;
  const warningCount = flags.filter((f) => f.severity === 'warning').length;

  // 1. Impact (0-35): substantive engineering delta + architectural coverage
  const hasNewExportOrFn = validOps.some(
    (op) => op.action !== 'delete' && /export\s+(function|const|class|interface|type)\s+/.test(op.content ?? '')
  );
  const hasTestCoverage = validOps.some((op) => /\.test\.(ts|tsx)$/.test(op.path));
  let impact = Math.min(26, Math.round(Math.sqrt(Math.max(0, totalSubstantiveDelta)) * 5.2));
  if (hasNewExportOrFn && totalSubstantiveDelta >= config.minSubstantiveLines) impact += 5;
  if (hasTestCoverage) impact += 4;
  if (semanticAudit) impact += semanticAudit.scoreDelta;
  if (fatalCount > 0) impact = Math.min(impact, 14);
  impact = clamp(impact, 0, 35);

  // 2. Coherence (0-25): alignment between Phase 1 self-prompt plan and Phase 2 fileOps + clean imports
  const plannedTargets = new Set(phaseOne.targetFiles);
  const matchedTargets = validOps.filter((op) => plannedTargets.has(op.path) || op.action === 'create').length;
  const planAlignment = validOps.length > 0 ? matchedTargets / validOps.length : 0;
  const hasContractOrImportFailure = flags.some(
    (f) => f.code === 'BROKEN_IMPORT' || f.code === 'CONTRACT_BREACH' || f.code === 'USELESS_FEATURE'
  );
  let coherence = hasContractOrImportFailure ? 6 : 16 + Math.round(planAlignment * 9);
  if (phaseOne.selfPrompt.trim().length < 80) coherence -= 5;
  coherence = clamp(coherence, 0, 25);

  // 3. Reliability (0-20): hallucination-free, complete, valid syntax
  const hallucinationFailures = flags.filter(
    (f) => f.code === 'HALLUCINATED_PATH' || f.code === 'PLACEHOLDER_STUB' || f.code === 'SYNTAX_IMBALANCE'
  ).length;
  let reliability = 20 - hallucinationFailures * 12 - warningCount * 3;
  if (flags.some((f) => f.code === 'EMPTY_PATCH' || f.code === 'MINOR_CHANGE')) {
    reliability = Math.min(reliability, 8);
  }
  reliability = clamp(reliability, 0, 20);

  // 4. Efficiency (0-20): value per token, signal-to-noise ratio, and response latency
  const totalTokens = Math.max(100, phaseOne.tokensUsed + phaseTwo.tokensUsed);
  const totalLatencyMs = Math.max(100, phaseOne.latencyMs + phaseTwo.latencyMs);
  const totalChanged = Math.max(1, diffStats.added + diffStats.removed);
  const signalRatio = Math.min(1, totalSubstantiveDelta / totalChanged);
  const efficiencyRatio = Number(((impact / totalTokens) * 1000).toFixed(2));
  const tokenScore = Math.min(10, Math.round((1 - Math.min(totalTokens, 16_000) / 20_000) * 11));
  const speedScore = Math.min(5, totalLatencyMs < 4000 ? 5 : totalLatencyMs < 10000 ? 4 : 2);
  const signalScore = Math.round(signalRatio * 5);
  const efficiency = clamp(fatalCount > 0 ? Math.min(8, tokenScore) : tokenScore + speedScore + signalScore, 0, 20);

  const score: ScoreBreakdown = {
    impact,
    coherence,
    reliability,
    efficiency,
    total: clamp(impact + coherence + reliability + efficiency, 0, 100),
  };

  const strictFailure = config.strictHallucinationElimination && fatalCount > 0;
  const passed = !strictFailure && fatalCount === 0 && score.total >= config.survivalThreshold;

  const reason = passed
    ? `Accepted (+${diffStats.substantiveAdded}/-${diffStats.substantiveRemoved} substantive lines across ${validOps.length} file${validOps.length === 1 ? '' : 's'}). Scored ${score.total}/100 with ${efficiencyRatio} impact pts/1k tokens.`
    : flags.find((f) => f.severity === 'fatal')?.message ??
      `Eliminated: total score ${score.total}/100 fell below survival threshold (${config.survivalThreshold}/100).`;

  return {
    evaluation: {
      passed,
      verdict: passed ? 'accepted' : 'eliminated',
      score,
      flags,
      reason,
      substantiveLinesAdded: diffStats.substantiveAdded,
      substantiveLinesRemoved: diffStats.substantiveRemoved,
      netFilesTouched: validOps.length,
      efficiencyRatio,
      semanticAuditNotes: semanticAudit?.notes,
    },
    nextFiles: passed ? nextFiles : repo.files,
    unifiedDiff: diffStats.diff,
  };
}
