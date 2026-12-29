import type {
  Contestant,
  PhaseOneOutput,
  PhaseTwoOutput,
  RepoFile,
  RepoSnapshot,
} from '../types/arena';

export interface SandboxTurnOutputs {
  phaseOne: PhaseOneOutput;
  phaseTwo: PhaseTwoOutput;
}

function findBestEditableFile(repo: RepoSnapshot, preferred: string[]): RepoFile {
  for (const path of preferred) {
    const found = repo.files.find((f) => f.path === path);
    if (found) return found;
  }
  const tsFile = repo.files.find((f) => f.path.endsWith('.ts') && !f.path.endsWith('.test.ts'));
  return tsFile ?? repo.files[0];
}

/**
 * Deterministic sandbox runner that simulates both Phase 1 (self-prompt synthesis)
 * and Phase 2 (reinjected repo mutation) against the actual files in the current snapshot.
 * Covers substantive coherent upgrades as well as realistic elimination scenarios
 * (minor changes, hallucinated paths, placeholder stubs, low-value edits).
 */
export function runSandboxTwoPhaseTurn(
  contestant: Contestant,
  repo: RepoSnapshot,
  roundNumber: number
): SandboxTurnOutputs {
  const profile = contestant.sandboxProfile ?? 'architect';

  // Profile 1: Hallucinator — attempts to modify a non-existent path & injects a placeholder stub
  if (profile === 'hallucinator') {
    const fakePath = 'src/engine/quantumCacheMiddleware.ts';
    const phaseOne: PhaseOneOutput = {
      improvementHypothesis:
        'Add speculative caching middleware to accelerate repository AST parsing.',
      targetFiles: [fakePath],
      promptEngineeringStrategy:
        'Instructed self to edit quantumCacheMiddleware directly without verifying repository manifest.',
      selfPrompt: [
        `Role: Performance Engineer operating on ${repo.repoSlug} (r${repo.revision}).`,
        `Objective: Modify ${fakePath} to introduce an in-memory LRU cache layer.`,
        `Constraints: Return JSON fileOps for ${fakePath}.`,
      ].join('\n'),
      tokensUsed: 1480,
      latencyMs: 1840,
    };

    const phaseTwo: PhaseTwoOutput = {
      commitTitle: 'Add speculative LRU cache in quantumCacheMiddleware',
      summary: 'Updated quantumCacheMiddleware with an LRU map.',
      selfVerificationNotes: 'Assumed src/engine/quantumCacheMiddleware.ts existed in the tree.',
      fileOps: [
        {
          action: 'modify',
          path: fakePath,
          content: `export class QuantumCache {\n  // ... existing code\n  get(k: string) { return null; }\n}\n`,
          rationale: 'Inject LRU cache lookup',
        },
      ],
      tokensUsed: 1120,
      latencyMs: 1420,
    };

    return { phaseOne, phaseTwo };
  }

  // Profile 2: Minor Tweaker — only adds a trivial comment (fails anti-minor-change gate!)
  if (profile === 'minor-tweaker') {
    const target = findBestEditableFile(repo, ['src/engine/diff.ts', 'src/engine/briefing.ts']);
    const phaseOne: PhaseOneOutput = {
      improvementHypothesis: 'Clarify module intent with an introductory JSDoc comment header.',
      targetFiles: [target.path],
      promptEngineeringStrategy:
        'Minimal-risk self-prompt focusing purely on documentation polish to avoid breaking code.',
      selfPrompt: [
        `Role: Documentation Polisher operating on ${repo.repoSlug} (r${repo.revision}).`,
        `Objective: Add a concise comment header to ${target.path} without altering executable logic.`,
        `Constraints: Keep diff small and safe.`,
      ].join('\n'),
      tokensUsed: 1640,
      latencyMs: 2110,
    };

    const phaseTwo: PhaseTwoOutput = {
      commitTitle: `Document ${target.path} header`,
      summary: `Added a clarifying top-level comment to ${target.path}.`,
      selfVerificationNotes: 'Zero logic altered; safe cosmetic improvement.',
      fileOps: [
        {
          action: 'modify',
          path: target.path,
          content: `// Round ${roundNumber} documentation note for ${target.path}\n${target.content}`,
          rationale: 'Add comment clarity',
        },
      ],
      tokensUsed: 980,
      latencyMs: 1310,
    };

    return { phaseOne, phaseTwo };
  }

  // Profile 3: Optimizer — passes Round 2 with a real improvement, then makes a disconnected orphan feature later so a single champion eventually emerges!
  if (profile === 'optimizer' && roundNumber >= 5) {
    const orphanPath = `src/engine/unusedMetricsHelperR${roundNumber}.ts`;
    const phaseOne: PhaseOneOutput = {
      improvementHypothesis:
        'Introduce a standalone experimental entropy helper module for future scoring.',
      targetFiles: [orphanPath],
      promptEngineeringStrategy:
        'Create an isolated file to avoid touching existing tested engine modules.',
      selfPrompt: [
        `Role: Experimental Engineer on ${repo.repoSlug} (r${repo.revision}).`,
        `Objective: Create ${orphanPath} implementing Shannon entropy over diff lines.`,
        `Constraints: Do not modify existing files yet.`,
      ].join('\n'),
      tokensUsed: 2450,
      latencyMs: 2680,
    };

    const phaseTwo: PhaseTwoOutput = {
      commitTitle: 'Create standalone diff entropy helper',
      summary: 'Added a standalone entropy calculation utility without integrating it into the scorer.',
      selfVerificationNotes: 'Syntax valid, standalone file created.',
      fileOps: [
        {
          action: 'create',
          path: orphanPath,
          content: [
            `export function computeDiffEntropy(lines: string[]): number {`,
            `  if (lines.length === 0) return 0;`,
            `  const freq = new Map<string, number>();`,
            `  for (const line of lines) {`,
            `    const key = line.trim();`,
            `    freq.set(key, (freq.get(key) ?? 0) + 1);`,
            `  }`,
            `  let entropy = 0;`,
            `  for (const count of freq.values()) {`,
            `    const p = count / lines.length;`,
            `    entropy -= p * Math.log2(p);`,
            `  }`,
            `  return Number(entropy.toFixed(4));`,
            `}`,
            ``,
          ].join('\n'),
          rationale: 'Add isolated utility',
        },
      ],
      tokensUsed: 1820,
      latencyMs: 2210,
    };

    return { phaseOne, phaseTwo };
  }

  // Substantive coherent upgrade (Architect / Optimizer early rounds / Verifier)
  const target = findBestEditableFile(
    repo,
    roundNumber % 2 === 1
      ? ['src/engine/diff.ts', 'src/engine/briefing.ts', 'src/engine/tournament.ts']
      : ['src/engine/briefing.ts', 'src/engine/tournament.ts', 'src/engine/diff.ts']
  );

  const helperName =
    roundNumber % 2 === 1
      ? `summarizeDiffDensityR${roundNumber}`
      : `computeSurvivalPressureR${roundNumber}`;

  const appendedBlock =
    roundNumber % 2 === 1
      ? [
          ``,
          `export interface DiffDensityReportR${roundNumber} {`,
          `  totalChanged: number;`,
          `  substantiveRatio: number;`,
          `  classification: 'high-signal' | 'balanced' | 'noisy';`,
          `}`,
          ``,
          `export function ${helperName}(added: number, removed: number, substantive: number): DiffDensityReportR${roundNumber} {`,
          `  const totalChanged = Math.max(0, added + removed);`,
          `  const substantiveRatio = totalChanged === 0 ? 0 : Number((substantive / totalChanged).toFixed(3));`,
          `  const classification = substantiveRatio >= 0.72 ? 'high-signal' : substantiveRatio >= 0.45 ? 'balanced' : 'noisy';`,
          `  return { totalChanged, substantiveRatio, classification };`,
          `}`,
          ``,
        ].join('\n')
      : [
          ``,
          `export interface SurvivalPressureSnapshotR${roundNumber} {`,
          `  round: number;`,
          `  eliminationRate: number;`,
          `  recommendedMinImpact: number;`,
          `}`,
          ``,
          `export function ${helperName}(totalContestants: number, eliminatedCount: number, round: number): SurvivalPressureSnapshotR${roundNumber} {`,
          `  const safeTotal = Math.max(1, totalContestants);`,
          `  const eliminationRate = Number((eliminatedCount / safeTotal).toFixed(3));`,
          `  const recommendedMinImpact = Math.min(32, 18 + Math.round(eliminationRate * 10) + Math.min(4, round));`,
          `  return { round, eliminationRate, recommendedMinImpact };`,
          `}`,
          ``,
        ].join('\n');

  const updatedContent = target.content.includes(helperName)
    ? target.content
    : `${target.content.trimEnd()}\n${appendedBlock}`;

  const phaseOne: PhaseOneOutput = {
    improvementHypothesis:
      roundNumber % 2 === 1
        ? `Add exported signal-to-noise diff density classifier (${helperName}) inside ${target.path} to strengthen anti-triviality telemetry.`
        : `Add exported survival pressure calculator (${helperName}) inside ${target.path} so each round's briefing quantifies elimination risk.`,
    targetFiles: [target.path],
    promptEngineeringStrategy:
      'Enforce strict contract preservation, forbid ellipsis truncation, require typed exports, and target a single verified module for high token efficiency.',
    selfPrompt: [
      `System Persona: Principal TypeScript Systems Engineer operating on ${repo.repoSlug} at revision r${repo.revision}.`,
      `Contract Invariants: Preserve all existing exports and imports in ${target.path}; zero placeholder stubs; zero unused orphan files.`,
      `Upgrade Specification: Implement and export ${helperName} with explicit TypeScript interface return type and edge-case guards for zero denominators.`,
      `Self-Verification Gate: Confirm balanced syntax, >= 10 substantive executable lines, and strict JSON output.`,
    ].join('\n'),
    tokensUsed: profile === 'architect' ? 1180 : 1490,
    latencyMs: profile === 'architect' ? 1240 : 1760,
  };

  const phaseTwo: PhaseTwoOutput = {
    commitTitle:
      roundNumber % 2 === 1
        ? `Add diff signal-to-noise classifier (${helperName}) to ${target.path}`
        : `Add survival pressure telemetry helper (${helperName}) to ${target.path}`,
    summary: `Implemented typed export ${helperName} in ${target.path} while preserving all existing exports and coherence invariants.`,
    selfVerificationNotes: `Verified complete file content for ${target.path}, zero broken imports, balanced braces, and 11+ substantive lines.`,
    fileOps: [
      {
        action: 'modify',
        path: target.path,
        content: updatedContent,
        rationale: `Expose ${helperName} for round telemetry and coherence tracking`,
      },
    ],
    tokensUsed: profile === 'architect' ? 920 : 1210,
    latencyMs: profile === 'architect' ? 1050 : 1490,
  };

  return { phaseOne, phaseTwo };
}
