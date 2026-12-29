export type AIProviderProtocol =
  | 'builtin-gemini'
  | 'openai-compatible'
  | 'anthropic'
  | 'custom-json';

export type ContestantStatus = 'surviving' | 'eliminated' | 'champion';

export type ExecutionMode = 'sandbox' | 'live';

export interface Contestant {
  id: string;
  name: string;
  protocol: AIProviderProtocol;
  endpointUrl: string;
  modelId: string;
  /** True when a secret key is stored in server-side volatile memory (or server env for builtin-gemini). */
  hasServerKey: boolean;
  maskedKey: string;
  status: ContestantStatus;
  eliminatedRound?: number;
  eliminationReason?: string;
  roundsSurvived: number;
  totalScore: number;
  averageScore: number;
  totalTokensUsed: number;
  averageLatencyMs: number;
  efficiencyIndex: number;
  /** Optional profile hint used only during deterministic sandbox simulations. */
  sandboxProfile?: 'architect' | 'optimizer' | 'hallucinator' | 'minor-tweaker' | 'verifier';
}

export interface RepoFile {
  path: string;
  content: string;
  language: string;
  sizeBytes: number;
}

export interface RepoRevision {
  revision: number;
  timestamp: string;
  authorContestantId: string;
  authorName: string;
  summary: string;
  filesChanged: number;
  linesAdded: number;
  linesRemoved: number;
  unifiedDiff: string;
}

export interface RepoSnapshot {
  sourceType: 'self' | 'github';
  repoSlug: string;
  branch: string;
  revision: number;
  files: RepoFile[];
  history: RepoRevision[];
}

export type FileOpAction = 'modify' | 'create' | 'delete';

export interface FileChangeOp {
  action: FileOpAction;
  path: string;
  content?: string;
  rationale: string;
}

export interface PhaseOneOutput {
  selfPrompt: string;
  targetFiles: string[];
  improvementHypothesis: string;
  promptEngineeringStrategy: string;
  tokensUsed: number;
  latencyMs: number;
}

export interface PhaseTwoOutput {
  commitTitle: string;
  summary: string;
  fileOps: FileChangeOp[];
  selfVerificationNotes: string;
  tokensUsed: number;
  latencyMs: number;
}

export interface EvaluationFlag {
  code:
    | 'HALLUCINATED_PATH'
    | 'BROKEN_IMPORT'
    | 'PLACEHOLDER_STUB'
    | 'SYNTAX_IMBALANCE'
    | 'MINOR_CHANGE'
    | 'USELESS_FEATURE'
    | 'CONTRACT_BREACH'
    | 'EMPTY_PATCH'
    | 'API_FAILURE';
  severity: 'fatal' | 'warning';
  message: string;
  filePath?: string;
}

export interface ScoreBreakdown {
  impact: number;       // 0-35
  coherence: number;    // 0-25
  reliability: number;  // 0-20
  efficiency: number;   // 0-20
  total: number;        // 0-100
}

export interface JudgeEvaluation {
  passed: boolean;
  verdict: 'accepted' | 'eliminated';
  score: ScoreBreakdown;
  flags: EvaluationFlag[];
  reason: string;
  substantiveLinesAdded: number;
  substantiveLinesRemoved: number;
  netFilesTouched: number;
  efficiencyRatio: number; // impact points per 1k tokens
  semanticAuditNotes?: string;
}

export interface RoundRecord {
  roundNumber: number;
  timestamp: string;
  contestantId: string;
  contestantName: string;
  modelId: string;
  protocol: AIProviderProtocol;
  executionMode: ExecutionMode;
  repoRevisionBefore: number;
  repoRevisionAfter: number;
  briefingSent: string;
  phaseOne: PhaseOneOutput;
  phaseTwo: PhaseTwoOutput;
  unifiedDiff: string;
  evaluation: JudgeEvaluation;
  totalTokens: number;
  totalLatencyMs: number;
}

export interface TournamentConfig {
  survivalThreshold: number; // Minimum total score to survive (default 65)
  minSubstantiveLines: number; // Minimum non-comment/non-blank changed lines (default 6)
  executionMode: ExecutionMode;
  strictHallucinationElimination: boolean;
  enableAiSemanticAudit: boolean;
}

export interface TournamentState {
  status: 'idle' | 'running' | 'completed';
  currentRound: number;
  activeTurnIndex: number;
  championId: string | null;
  config: TournamentConfig;
  contestants: Contestant[];
  repo: RepoSnapshot;
  rounds: RoundRecord[];
}
