import { useState, type FormEvent } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import type { AIProviderProtocol, Contestant } from '../types/arena';

interface ContestantsViewProps {
  contestants: Contestant[];
  geminiConfigured: boolean;
  onAddContestant: (input: {
    name: string;
    protocol: AIProviderProtocol;
    endpointUrl: string;
    modelId: string;
    apiKey: string;
    sandboxProfile: Contestant['sandboxProfile'];
  }) => Promise<{ ok: boolean; error?: string }>;
  onRemoveContestant: (id: string) => void;
  onUpdateServerKey: (contestantId: string, apiKey: string) => Promise<{ ok: boolean; error?: string }>;
}

const PROTOCOL_PRESETS: Record<
  AIProviderProtocol,
  { label: string; defaultEndpoint: string; defaultModel: string }
> = {
  'openai-compatible': {
    label: 'OpenAI-Compatible (OpenAI, OpenRouter, Groq, DeepSeek)',
    defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o',
  },
  anthropic: {
    label: 'Anthropic Messages API',
    defaultEndpoint: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-3-7-sonnet-latest',
  },
  'custom-json': {
    label: 'Custom HTTPS JSON Endpoint',
    defaultEndpoint: 'https://api.example.com/v1/complete',
    defaultModel: 'custom-model-v1',
  },
  'builtin-gemini': {
    label: 'Built-in Gemini (Server Environment)',
    defaultEndpoint: 'server://gemini/interactions',
    defaultModel: 'gemini-helium',
  },
};

export function ContestantsView({
  contestants,
  geminiConfigured,
  onAddContestant,
  onRemoveContestant,
  onUpdateServerKey,
}: ContestantsViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [protocol, setProtocol] = useState<AIProviderProtocol>('openai-compatible');
  const [endpointUrl, setEndpointUrl] = useState(PROTOCOL_PRESETS['openai-compatible'].defaultEndpoint);
  const [modelId, setModelId] = useState(PROTOCOL_PRESETS['openai-compatible'].defaultModel);
  const [apiKey, setApiKey] = useState('');
  const [sandboxProfile, setSandboxProfile] =
    useState<Contestant['sandboxProfile']>('architect');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [keyFeedback, setKeyFeedback] = useState<string | null>(null);

  const handleProtocolChange = (next: AIProviderProtocol) => {
    setProtocol(next);
    setEndpointUrl(PROTOCOL_PRESETS[next].defaultEndpoint);
    setModelId(PROTOCOL_PRESETS[next].defaultModel);
    if (next === 'builtin-gemini') {
      setApiKey('');
    }
    setFormError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError('Enter a contestant name.');
      return;
    }
    if (!modelId.trim()) {
      setFormError('Enter a model identifier.');
      return;
    }
    if (protocol !== 'builtin-gemini' && !endpointUrl.trim()) {
      setFormError('Enter an HTTPS API endpoint URL.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onAddContestant({
        name: name.trim(),
        protocol,
        endpointUrl: protocol === 'builtin-gemini' ? 'server://gemini/interactions' : endpointUrl.trim(),
        modelId: modelId.trim(),
        apiKey: protocol === 'builtin-gemini' ? '' : apiKey.trim(),
        sandboxProfile,
      });

      if (!result.ok) {
        setFormError(result.error ?? 'Could not register contestant.');
        return;
      }

      setName('');
      setApiKey('');
      setShowForm(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveKey = async (contestantId: string) => {
    setKeyFeedback(null);
    const res = await onUpdateServerKey(contestantId, keyDraft);
    if (!res.ok) {
      setKeyFeedback(res.error ?? 'Failed to store credential.');
      return;
    }
    setKeyDraft('');
    setEditingKeyId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            AI Contestants
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Register any AI by HTTPS API endpoint and model ID. External keys are kept strictly in server RAM for the active session and never saved in the browser.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowForm((v) => !v);
            setFormError(null);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          <span>{showForm ? 'Close Form' : 'Add AI Contestant'}</span>
        </button>
      </div>

      {/* Add Contestant Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Register New AI Contestant
            </h2>
            <span className="text-xs text-slate-500">Server-side proxy · HTTPS enforced</span>
          </div>

          {formError && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="contestant-name" className="block text-xs font-semibold text-slate-700">
                Contestant Name
              </label>
              <input
                id="contestant-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Mistral Large 2"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="contestant-protocol" className="block text-xs font-semibold text-slate-700">
                Provider Protocol
              </label>
              <select
                id="contestant-protocol"
                value={protocol}
                onChange={(e) => handleProtocolChange(e.target.value as AIProviderProtocol)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {Object.entries(PROTOCOL_PRESETS).map(([key, cfg]) => (
                  <option key={key} value={key}>
                    {cfg.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="contestant-model" className="block text-xs font-semibold text-slate-700">
                Model ID
              </label>
              <input
                id="contestant-model"
                type="text"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                placeholder="e.g. mistral-large-latest"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            {protocol !== 'builtin-gemini' ? (
              <div>
                <label htmlFor="contestant-endpoint" className="block text-xs font-semibold text-slate-700">
                  API Endpoint URL (HTTPS)
                </label>
                <input
                  id="contestant-endpoint"
                  type="url"
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1/chat/completions"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>
            ) : (
              <div className="flex items-end">
                <div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  Uses the server environment credential automatically ({geminiConfigured ? 'Configured' : 'Set in Settings > Secrets'}).
                </div>
              </div>
            )}

            {protocol !== 'builtin-gemini' && (
              <div>
                <label htmlFor="contestant-key" className="block text-xs font-semibold text-slate-700">
                  External Provider API Key (Optional for Sandbox)
                </label>
                <input
                  id="contestant-key"
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Stored only in server RAM for Live mode"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="contestant-profile" className="block text-xs font-semibold text-slate-700">
                Sandbox Simulation Profile
              </label>
              <select
                id="contestant-profile"
                value={sandboxProfile}
                onChange={(e) =>
                  setSandboxProfile(e.target.value as Contestant['sandboxProfile'])
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="architect">Coherent Architect (high-impact typed upgrades)</option>
                <option value="optimizer">Iterative Optimizer (upgrades then over-engineers)</option>
                <option value="minor-tweaker">Minor Tweaker (comment-only edits, eliminated)</option>
                <option value="hallucinator">Hallucinator (non-existent file paths, eliminated)</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {submitting ? 'Validating...' : 'Register Contestant'}
            </button>
          </div>
        </form>
      )}

      {/* Contestants Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">Contestant</th>
                <th className="px-5 py-3">Endpoint & Protocol</th>
                <th className="px-5 py-3">Server Credential</th>
                <th className="px-5 py-3 text-right">Standing</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contestants.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="font-mono text-xs text-slate-500">{c.modelId}</div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="text-xs font-medium text-slate-700">{c.protocol}</div>
                    <div className="max-w-xs truncate font-mono text-xs text-slate-500" title={c.endpointUrl}>
                      {c.endpointUrl}
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    {editingKeyId === c.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          aria-label={`API key for ${c.name}`}
                          value={keyDraft}
                          onChange={(e) => setKeyDraft(e.target.value)}
                          placeholder="Enter provider key"
                          className="w-40 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveKey(c.id)}
                          className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKeyId(null);
                            setKeyDraft('');
                          }}
                          className="text-xs text-slate-500 hover:text-slate-800"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs">
                        <ShieldCheck
                          className={`h-4 w-4 shrink-0 ${
                            c.hasServerKey ? 'text-emerald-600' : 'text-slate-400'
                          }`}
                        />
                        <span className="font-mono text-slate-700">{c.maskedKey}</span>
                      </div>
                    )}
                    {keyFeedback && editingKeyId === c.id && (
                      <div className="mt-1 text-xs text-rose-700">{keyFeedback}</div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums">
                    <div
                      className={
                        c.status === 'champion'
                          ? 'font-semibold text-emerald-700'
                          : c.status === 'eliminated'
                            ? 'font-medium text-rose-700'
                            : 'text-slate-700'
                      }
                    >
                      {c.status === 'eliminated'
                        ? `Eliminated · R${c.eliminatedRound ?? '?'}`
                        : c.status === 'champion'
                          ? 'Champion'
                          : 'Surviving'}
                    </div>
                    <div className="text-slate-500">
                      {c.averageScore > 0 ? `${c.averageScore}/100 · ${c.efficiencyIndex} eff` : 'No turns yet'}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      {c.protocol !== 'builtin-gemini' && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKeyId(c.id);
                            setKeyDraft('');
                            setKeyFeedback(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          aria-label={`Set API key for ${c.name}`}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Key</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveContestant(c.id)}
                        disabled={contestants.length <= 2}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-xs text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label={`Remove ${c.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
