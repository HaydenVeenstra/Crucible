import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface DiffViewerProps {
  diff: string;
  emptyLabel?: string;
}

export function DiffViewer({ diff, emptyLabel = 'No diff produced for this turn.' }: DiffViewerProps) {
  const [copied, setCopied] = useState(false);

  if (!diff.trim()) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-500">
        {emptyLabel}
      </div>
    );
  }

  const lines = diff.split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(diff);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2">
        <span className="font-mono text-xs text-slate-400">Unified Patch</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-blue-500"
          aria-label="Copy unified diff"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <div className="max-h-96 overflow-auto p-3 font-mono text-xs leading-relaxed">
        {lines.map((line, index) => {
          let rowClass = 'text-slate-300';
          if (line.startsWith('+++') || line.startsWith('---')) {
            rowClass = 'font-semibold text-slate-200 bg-slate-900/80';
          } else if (line.startsWith('@@')) {
            rowClass = 'text-blue-300 bg-blue-950/40';
          } else if (line.startsWith('+')) {
            rowClass = 'text-emerald-300 bg-emerald-950/40';
          } else if (line.startsWith('-')) {
            rowClass = 'text-rose-300 bg-rose-950/40';
          }

          return (
            <div key={index} className={`whitespace-pre px-2 py-0.5 ${rowClass}`}>
              {line || ' '}
            </div>
          );
        })}
      </div>
    </div>
  );
}
