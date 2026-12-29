import type { Contestant, PhaseOneOutput, RepoSnapshot, TournamentState } from '../types/arena';

/**
 * Generates the round briefing supplied to the active AI in Phase 1.
 * Includes scoring rubric, live efficiency standings, eliminated rivals' failure causes,
 * and repository contract invariants so the AI understands exact survival criteria.
 */
export function buildRoundBriefing(state: TournamentState, activeContestant: Contestant): string {
  const survivors = state.contestants.filter((c) => c.status === 'surviving' || c.status === 'champion');
  const eliminated = state.contestants.filter((c) => c.status === 'eliminated');
  const contractFile = state.repo.files.find((f) => f.path === 'REPO_CONTRACT.md');
  const recentCommits = state.repo.history.slice(-4);

  const standingsLines = state.contestants.map((c) => {
    const tag = c.id === activeContestant.id ? ' [YOU]' : '';
    const statusText =
      c.status === 'eliminated'
        ? `ELIMINATED (Round ${c.eliminatedRound ?? '?'}: ${c.eliminationReason ?? 'Failed rubric'})`
        : `${c.status.toUpperCase()} | avg ${c.averageScore}/100 | eff ${c.efficiencyIndex} pts/1k tok | ${c.averageLatencyMs}ms`;
    return `- ${c.name} (${c.modelId})${tag}: ${statusText}`;
  });

  const fileIndexLines = state.repo.files.map(
    (f) => `- ${f.path} (${f.language}, ${f.sizeBytes} bytes)`
  );

  const historyLines =
    recentCommits.length === 0
      ? ['- Rev 0: Initial baseline seed (no AI commits accepted yet).']
      : recentCommits.map(
          (rev) =>
            `- Rev ${rev.revision} by ${rev.authorName}: ${rev.summary} (+${rev.linesAdded}/-${rev.linesRemoved} across ${rev.filesChanged} file(s))`
        );

  return [
    `# CRUCIBLE ROUND ${state.currentRound} BRIEFING`,
    ``,
    `Target Repository: ${state.repo.repoSlug} (branch: ${state.repo.branch}, revision: r${state.repo.revision})`,
    `Active Contestant: ${activeContestant.name} (${activeContestant.modelId})`,
    `Survivors Remaining: ${survivors.length} of ${state.contestants.length} | Eliminated: ${eliminated.length}`,
    `Survival Threshold: >= ${state.config.survivalThreshold}/100 total score AND >= ${state.config.minSubstantiveLines} substantive lines changed.`,
    ``,
    `## Elimination Rules (One Attempt Only)`,
    `1. Hallucinated file paths, broken relative imports, or truncated placeholder code (TODO/ellipsis) result in IMMEDIATE ELIMINATION.`,
    `2. Minor changes (whitespace, comments, cosmetic renames) or disconnected useless features result in IMMEDIATE ELIMINATION.`,
    `3. Breaking exported types or coherence invariants in REPO_CONTRACT.md results in IMMEDIATE ELIMINATION.`,
    `4. Score rubric: Impact (0-35) + Coherence (0-25) + Reliability (0-20) + Efficiency (0-20) = 100.`,
    ``,
    `## Current Tournament Standings & Efficiency Metrics`,
    ...standingsLines,
    ``,
    `## Recent Accepted Repository Revisions`,
    ...historyLines,
    ``,
    `## Available Repository Files (${state.repo.files.length} files)`,
    ...fileIndexLines,
    ``,
    contractFile
      ? `## Repository Coherence Contract (REPO_CONTRACT.md)\n${contractFile.content.slice(0, 1800)}`
      : `## Repository Coherence Guidelines\nPreserve all existing module exports, imports, and data structures while delivering one high-impact improvement.`,
    ``,
    `## Phase 1 Task (Meta-Prompt Synthesis)`,
    `Analyze the repository above and output STRICT JSON with keys:`,
    `- "improvementHypothesis": concise technical rationale for one substantive upgrade`,
    `- "targetFiles": array of 1-3 exact existing file paths from the repository list above`,
    `- "promptEngineeringStrategy": how you structured your self-prompt to avoid hallucinations and maximize efficiency`,
    `- "selfPrompt": the COMPLETE prompt that will be reinjected directly into you in Phase 2 to implement the exact file edits.`,
  ].join('\n');
}

/**
 * Constructs the Phase 2 execution prompt by reinjecting the contestant's own
 * Phase 1 self-engineered prompt together with the exact current contents of target files.
 */
export function buildPhaseTwoReinjectionPrompt(
  phaseOne: PhaseOneOutput,
  repo: RepoSnapshot
): string {
  const requestedSet = new Set(phaseOne.targetFiles);
  const selectedFiles = repo.files.filter((f) => requestedSet.has(f.path));

  // Always include up to 4 files bounded in size so context stays focused and efficient
  const contextFiles =
    selectedFiles.length > 0 ? selectedFiles.slice(0, 4) : repo.files.slice(0, 3);

  const fileBlocks = contextFiles.map(
    (f) => `### FILE: ${f.path}\n\`\`\`${f.language}\n${f.content}\n\`\`\``
  );

  return [
    `# PHASE 2 — REINJECTED SELF-PROMPT EXECUTION`,
    ``,
    `## Your Self-Engineered Prompt (from Phase 1)`,
    phaseOne.selfPrompt,
    ``,
    `## Current Target Repository Files (Revision r${repo.revision})`,
    ...fileBlocks,
    ``,
    `## Mandatory Phase 2 Output Schema (STRICT JSON ONLY)`,
    `Return a single valid JSON object with keys:`,
    `- "commitTitle": short imperative title`,
    `- "summary": 1-2 sentences describing the concrete improvement`,
    `- "selfVerificationNotes": checklist confirming zero broken imports, zero placeholders, and full file integrity`,
    `- "fileOps": array of { "action": "modify" | "create" | "delete", "path": "exact/repo/path", "content": "FULL complete file content for modify/create", "rationale": "why this file changed" }`,
    `NEVER use ellipsis placeholders or partial snippets in "content". Emit complete working files.`,
  ].join('\n');
}
