import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTurnProposal } from './evaluator';
import { DEFAULT_TOURNAMENT_CONFIG } from './tournament';
import type { PhaseOneOutput, PhaseTwoOutput, RepoSnapshot } from '../types/arena';

const SAMPLE_REPO: RepoSnapshot = {
  sourceType: 'self',
  repoSlug: 'self/crucible-orchestrator',
  branch: 'main',
  revision: 0,
  history: [],
  files: [
    {
      path: 'REPO_CONTRACT.md',
      language: 'markdown',
      sizeBytes: 120,
      content: '# Crucible Contract\nPreserve all exports and pure engine logic.',
    },
    {
      path: 'src/engine/math.ts',
      language: 'typescript',
      sizeBytes: 90,
      content: 'export function add(a: number, b: number): number {\n  return a + b;\n}\n',
    },
  ],
};

const BASE_PHASE_ONE: PhaseOneOutput = {
  selfPrompt:
    'Role: Systems Engineer. Upgrade src/engine/math.ts with safe statistical helpers while preserving existing exports and zero placeholders.',
  targetFiles: ['src/engine/math.ts'],
  improvementHypothesis: 'Add safe mean and variance helpers to src/engine/math.ts',
  promptEngineeringStrategy: 'Strict JSON contract with full file emission',
  tokensUsed: 1100,
  latencyMs: 1200,
};

test('eliminates contestant on hallucinated file path', () => {
  const phaseTwo: PhaseTwoOutput = {
    commitTitle: 'Update nonexistent file',
    summary: 'Edits ghost file',
    selfVerificationNotes: 'none',
    tokensUsed: 900,
    latencyMs: 1000,
    fileOps: [
      {
        action: 'modify',
        path: 'src/engine/ghostModule.ts',
        content: 'export const x = 1;\nexport const y = 2;\nexport const z = 3;\nexport const w = 4;\nexport const k = 5;\nexport const m = 6;\n',
        rationale: 'Modify missing file',
      },
    ],
  };

  const result = evaluateTurnProposal({
    repo: SAMPLE_REPO,
    phaseOne: BASE_PHASE_ONE,
    phaseTwo,
    config: DEFAULT_TOURNAMENT_CONFIG,
  });

  assert.equal(result.evaluation.passed, false);
  assert.equal(result.evaluation.verdict, 'eliminated');
  assert.ok(result.evaluation.flags.some((f) => f.code === 'HALLUCINATED_PATH'));
  assert.deepEqual(result.nextFiles, SAMPLE_REPO.files);
});

test('eliminates contestant on minor comment-only change', () => {
  const phaseTwo: PhaseTwoOutput = {
    commitTitle: 'Add comment',
    summary: 'Adds a comment only',
    selfVerificationNotes: 'safe',
    tokensUsed: 800,
    latencyMs: 900,
    fileOps: [
      {
        action: 'modify',
        path: 'src/engine/math.ts',
        content: '// Helpful comment\n// Another comment\nexport function add(a: number, b: number): number {\n  return a + b;\n}\n',
        rationale: 'Document math helper',
      },
    ],
  };

  const result = evaluateTurnProposal({
    repo: SAMPLE_REPO,
    phaseOne: BASE_PHASE_ONE,
    phaseTwo,
    config: DEFAULT_TOURNAMENT_CONFIG,
  });

  assert.equal(result.evaluation.passed, false);
  assert.ok(result.evaluation.flags.some((f) => f.code === 'MINOR_CHANGE'));
});

test('eliminates contestant on placeholder ellipsis stub', () => {
  const phaseTwo: PhaseTwoOutput = {
    commitTitle: 'Truncated update',
    summary: 'Uses ellipsis',
    selfVerificationNotes: 'short',
    tokensUsed: 900,
    latencyMs: 950,
    fileOps: [
      {
        action: 'modify',
        path: 'src/engine/math.ts',
        content: [
          '// ... existing code',
          'export function multiply(a: number, b: number): number {',
          '  const result = a * b;',
          '  if (!Number.isFinite(result)) return 0;',
          '  return result;',
          '}',
          'export function divide(a: number, b: number): number {',
          '  if (b === 0) return 0;',
          '  return a / b;',
          '}',
        ].join('\n'),
        rationale: 'Add arithmetic',
      },
    ],
  };

  const result = evaluateTurnProposal({
    repo: SAMPLE_REPO,
    phaseOne: BASE_PHASE_ONE,
    phaseTwo,
    config: DEFAULT_TOURNAMENT_CONFIG,
  });

  assert.equal(result.evaluation.passed, false);
  assert.ok(result.evaluation.flags.some((f) => f.code === 'PLACEHOLDER_STUB'));
});

test('eliminates contestant on broken relative import', () => {
  const phaseTwo: PhaseTwoOutput = {
    commitTitle: 'Import missing module',
    summary: 'Imports non-existent helper',
    selfVerificationNotes: 'checked',
    tokensUsed: 1000,
    latencyMs: 1100,
    fileOps: [
      {
        action: 'modify',
        path: 'src/engine/math.ts',
        content: [
          "import { imaginary } from './doesNotExist';",
          'export function add(a: number, b: number): number {',
          '  return a + b;',
          '}',
          'export function weightedMean(values: number[]): number {',
          '  if (values.length === 0) return imaginary();',
          '  const total = values.reduce((sum, v) => sum + v, 0);',
          '  return total / values.length;',
          '}',
        ].join('\n'),
        rationale: 'Add mean',
      },
    ],
  };

  const result = evaluateTurnProposal({
    repo: SAMPLE_REPO,
    phaseOne: BASE_PHASE_ONE,
    phaseTwo,
    config: DEFAULT_TOURNAMENT_CONFIG,
  });

  assert.equal(result.evaluation.passed, false);
  assert.ok(result.evaluation.flags.some((f) => f.code === 'BROKEN_IMPORT'));
});

test('accepts coherent substantive improvement with high score and updated files', () => {
  const updatedMath = [
    'export function add(a: number, b: number): number {',
    '  return a + b;',
    '}',
    '',
    'export interface NumericSummary {',
    '  count: number;',
    '  mean: number;',
    '  variance: number;',
    '}',
    '',
    'export function summarizeSeries(values: number[]): NumericSummary {',
    '  if (values.length === 0) {',
    '    return { count: 0, mean: 0, variance: 0 };',
    '  }',
    '  const sum = values.reduce((acc, value) => acc + value, 0);',
    '  const mean = sum / values.length;',
    '  const variance = values.reduce((acc, value) => acc + (value - mean) ** 2, 0) / values.length;',
    '  return { count: values.length, mean, variance };',
    '}',
    '',
  ].join('\n');

  const phaseTwo: PhaseTwoOutput = {
    commitTitle: 'Add statistical summary utility to math.ts',
    summary: 'Implemented typed summarizeSeries helper with empty-array guard.',
    selfVerificationNotes: 'Preserved add(), zero placeholders, balanced syntax.',
    tokensUsed: 950,
    latencyMs: 1100,
    fileOps: [
      {
        action: 'modify',
        path: 'src/engine/math.ts',
        content: updatedMath,
        rationale: 'Provide typed numeric statistics',
      },
    ],
  };

  const result = evaluateTurnProposal({
    repo: SAMPLE_REPO,
    phaseOne: BASE_PHASE_ONE,
    phaseTwo,
    config: DEFAULT_TOURNAMENT_CONFIG,
  });

  assert.equal(result.evaluation.passed, true);
  assert.equal(result.evaluation.verdict, 'accepted');
  assert.ok(result.evaluation.score.total >= DEFAULT_TOURNAMENT_CONFIG.survivalThreshold);
  assert.equal(result.evaluation.flags.length, 0);
  const nextMath = result.nextFiles.find((f) => f.path === 'src/engine/math.ts');
  assert.ok(nextMath?.content.includes('summarizeSeries'));
});

test('handles regex literals containing brackets and braces without false syntax imbalance', async () => {
  const { checkSyntaxSanity } = await import('./evaluator');
  const codeWithRegex = [
    'export function isPunct(line: string): boolean {',
    '  if (/^[{}()[\\];,]+$/.test(line)) {',
    '    return true;',
    '  }',
    '  return /^console\\.(log|info)\\s*\\(/.test(line);',
    '}',
  ].join('\n');
  assert.equal(checkSyntaxSanity('src/engine/diff.ts', codeWithRegex), null);
});
