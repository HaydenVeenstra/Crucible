import { GoogleGenAI } from '@google/genai';
import type {
  Contestant,
  FileChangeOp,
  PhaseOneOutput,
  PhaseTwoOutput,
} from '../src/types/arena';
import type { SemanticAuditInput } from '../src/engine/evaluator';
import { assertPublicHostname, validateExternalApiUrl } from './security';

interface RawModelResponse {
  text: string;
  tokensUsed: number;
  latencyMs: number;
}

let cachedGeminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets or switch to Sandbox mode.'
    );
  }
  if (!cachedGeminiClient) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGeminiClient;
}

export function extractJsonObject<T>(rawText: string): T {
  const trimmed = rawText.trim();
  // Strip optional markdown code fences
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Model response did not contain a valid JSON object.');
  }

  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
}

function estimateTokens(input: string, output: string): number {
  return Math.max(120, Math.round((input.length + output.length) / 4));
}

async function callBuiltInGemini(params: {
  modelId: string;
  systemInstruction: string;
  prompt: string;
  schema: Record<string, unknown>;
}): Promise<RawModelResponse> {
  const ai = getGeminiClient();
  const started = Date.now();
  const model = params.modelId.trim() || 'gemini-helium';

  const interaction = await ai.interactions.create({
    model,
    input: params.prompt,
    system_instruction: params.systemInstruction,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: params.schema,
    },
  });

  const text = interaction.output_text?.trim() ?? '';
  if (!text) {
    throw new Error(`Gemini model "${model}" returned an empty text output.`);
  }

  const latencyMs = Date.now() - started;
  const usageTokens =
    (interaction as unknown as { usage?: { total_tokens?: number } }).usage?.total_tokens ??
    estimateTokens(params.prompt, text);

  return { text, tokensUsed: usageTokens, latencyMs };
}

async function callExternalProvider(params: {
  contestant: Contestant;
  apiKey?: string;
  systemInstruction: string;
  prompt: string;
  phase: 'phase1' | 'phase2';
}): Promise<RawModelResponse> {
  const { contestant, apiKey, systemInstruction, prompt, phase } = params;
  const urlCheck = validateExternalApiUrl(contestant.endpointUrl);
  if (!urlCheck.ok) {
    throw new Error(`Invalid endpoint for ${contestant.name}: ${urlCheck.error}`);
  }
  await assertPublicHostname(urlCheck.url.hostname);

  if (!apiKey) {
    throw new Error(
      `No server-side API key registered for "${contestant.name}". Add its key in Contestants or run in Sandbox mode.`
    );
  }

  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55_000);

  try {
    if (contestant.protocol === 'anthropic') {
      const response = await fetch(urlCheck.url.toString(), {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: contestant.modelId,
          max_tokens: 4096,
          system: systemInstruction,
          messages: [{ role: 'user', content: prompt }],
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(`Anthropic API HTTP ${response.status}: ${errBody.slice(0, 220)}`);
      }

      const data = (await response.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = (data.content ?? [])
        .filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text)
        .join('\n')
        .trim();
      const tokensUsed =
        (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0) ||
        estimateTokens(prompt, text);

      return { text, tokensUsed, latencyMs: Date.now() - started };
    }

    if (contestant.protocol === 'custom-json') {
      const response = await fetch(urlCheck.url.toString(), {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: contestant.modelId,
          phase,
          system: systemInstruction,
          prompt,
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(`Custom API HTTP ${response.status}: ${errBody.slice(0, 220)}`);
      }

      const raw = await response.text();
      return {
        text: raw,
        tokensUsed: estimateTokens(prompt, raw),
        latencyMs: Date.now() - started,
      };
    }

    // Default: OpenAI-compatible chat completions
    const response = await fetch(urlCheck.url.toString(), {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: contestant.modelId,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: prompt },
        ],
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`Provider API HTTP ${response.status}: ${errBody.slice(0, 220)}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) {
      throw new Error(`Provider "${contestant.name}" returned an empty completion.`);
    }

    const tokensUsed = data.usage?.total_tokens ?? estimateTokens(prompt, text);
    return { text, tokensUsed, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timeout);
  }
}

const PHASE_ONE_SCHEMA = {
  type: 'object',
  properties: {
    improvementHypothesis: { type: 'string' },
    targetFiles: { type: 'array', items: { type: 'string' } },
    promptEngineeringStrategy: { type: 'string' },
    selfPrompt: { type: 'string' },
  },
  required: ['improvementHypothesis', 'targetFiles', 'promptEngineeringStrategy', 'selfPrompt'],
};

const PHASE_TWO_SCHEMA = {
  type: 'object',
  properties: {
    commitTitle: { type: 'string' },
    summary: { type: 'string' },
    selfVerificationNotes: { type: 'string' },
    fileOps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['modify', 'create', 'delete'] },
          path: { type: 'string' },
          content: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['action', 'path', 'rationale'],
      },
    },
  },
  required: ['commitTitle', 'summary', 'selfVerificationNotes', 'fileOps'],
};

export async function executeLivePhaseOne(params: {
  contestant: Contestant;
  apiKey?: string;
  briefing: string;
}): Promise<PhaseOneOutput> {
  const systemInstruction =
    'You are an autonomous software architect competing in Crucible, an elimination coding gauntlet. Produce ONLY valid JSON matching the requested schema. Your selfPrompt will be reinjected directly into you in Phase 2.';

  const raw =
    params.contestant.protocol === 'builtin-gemini'
      ? await callBuiltInGemini({
          modelId: params.contestant.modelId,
          systemInstruction,
          prompt: params.briefing,
          schema: PHASE_ONE_SCHEMA,
        })
      : await callExternalProvider({
          contestant: params.contestant,
          apiKey: params.apiKey,
          systemInstruction,
          prompt: params.briefing,
          phase: 'phase1',
        });

  const parsed = extractJsonObject<{
    improvementHypothesis?: string;
    targetFiles?: string[];
    promptEngineeringStrategy?: string;
    selfPrompt?: string;
  }>(raw.text);

  return {
    improvementHypothesis: String(parsed.improvementHypothesis ?? '').trim() || 'Improve repository architecture.',
    targetFiles: Array.isArray(parsed.targetFiles)
      ? parsed.targetFiles.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
      : [],
    promptEngineeringStrategy:
      String(parsed.promptEngineeringStrategy ?? '').trim() || 'Structured single-attempt constraints.',
    selfPrompt: String(parsed.selfPrompt ?? '').trim(),
    tokensUsed: raw.tokensUsed,
    latencyMs: raw.latencyMs,
  };
}

export async function executeLivePhaseTwo(params: {
  contestant: Contestant;
  apiKey?: string;
  reinjectedPrompt: string;
}): Promise<PhaseTwoOutput> {
  const systemInstruction =
    'Execute your own Phase 1 self-engineered prompt strictly in one attempt. Emit COMPLETE file contents with zero ellipsis placeholders and zero broken imports. Return ONLY valid JSON matching the schema.';

  const raw =
    params.contestant.protocol === 'builtin-gemini'
      ? await callBuiltInGemini({
          modelId: params.contestant.modelId,
          systemInstruction,
          prompt: params.reinjectedPrompt,
          schema: PHASE_TWO_SCHEMA,
        })
      : await callExternalProvider({
          contestant: params.contestant,
          apiKey: params.apiKey,
          systemInstruction,
          prompt: params.reinjectedPrompt,
          phase: 'phase2',
        });

  const parsed = extractJsonObject<{
    commitTitle?: string;
    summary?: string;
    selfVerificationNotes?: string;
    fileOps?: FileChangeOp[];
  }>(raw.text);

  const fileOps: FileChangeOp[] = Array.isArray(parsed.fileOps)
    ? parsed.fileOps
        .filter((op) => op && typeof op.path === 'string')
        .map((op) => ({
          action: op.action === 'create' || op.action === 'delete' ? op.action : 'modify',
          path: String(op.path).trim(),
          content: typeof op.content === 'string' ? op.content : undefined,
          rationale: String(op.rationale ?? '').trim() || 'Repository improvement',
        }))
    : [];

  return {
    commitTitle: String(parsed.commitTitle ?? '').trim() || 'Repository upgrade',
    summary: String(parsed.summary ?? '').trim() || 'Applied single-attempt repository patch.',
    selfVerificationNotes: String(parsed.selfVerificationNotes ?? '').trim(),
    fileOps,
    tokensUsed: raw.tokensUsed,
    latencyMs: raw.latencyMs,
  };
}

/**
 * Optional semantic judge using server-side Gemini (gemini-helium) to detect subtle
 * useless features or low-value changes that pass static structural checks.
 */
export async function runSemanticAuditWithGemini(params: {
  commitTitle: string;
  summary: string;
  unifiedDiff: string;
}): Promise<SemanticAuditInput | undefined> {
  if (!process.env.GEMINI_API_KEY || !params.unifiedDiff.trim()) {
    return undefined;
  }

  try {
    const raw = await callBuiltInGemini({
      modelId: 'gemini-helium',
      systemInstruction:
        'You are a strict principal engineer judging whether a code diff is a genuine, useful improvement or a useless/minor/gimmicky change. Return JSON only.',
      prompt: [
        `Commit: ${params.commitTitle}`,
        `Summary: ${params.summary}`,
        `Unified Diff (truncated to 6000 chars):`,
        params.unifiedDiff.slice(0, 6000),
        `Respond with JSON: { "isUselessOrTrivial": boolean, "scoreDelta": integer between -15 and 8, "notes": "1 concise sentence explaining engineering value" }`,
      ].join('\n\n'),
      schema: {
        type: 'object',
        properties: {
          isUselessOrTrivial: { type: 'boolean' },
          scoreDelta: { type: 'integer' },
          notes: { type: 'string' },
        },
        required: ['isUselessOrTrivial', 'scoreDelta', 'notes'],
      },
    });

    const parsed = extractJsonObject<{
      isUselessOrTrivial?: boolean;
      scoreDelta?: number;
      notes?: string;
    }>(raw.text);

    return {
      scoreDelta: Math.max(-15, Math.min(8, Number(parsed.scoreDelta ?? 0))),
      fatalReason: parsed.isUselessOrTrivial
        ? `Semantic judge deemed change trivial or useless: ${parsed.notes ?? 'Low practical engineering value.'}`
        : undefined,
      notes: parsed.notes,
    };
  } catch {
    return undefined;
  }
}
