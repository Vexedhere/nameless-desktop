import React from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { TOOL_MAP } from '../../services/toolCatalog.ts';
import type { ToolCallInvocation } from '../../types/index.ts';

interface ToolExecutionCardProps {
  invocation: ToolCallInvocation;
  onApprove?: () => void;
  onDeny?: () => void;
}

export const ToolExecutionCard: React.FC<ToolExecutionCardProps> = ({
  invocation,
  onApprove,
  onDeny,
}) => {
  const def = TOOL_MAP[invocation.toolName];
  const label = def?.label || invocation.toolName;

  const statusLabel =
    invocation.status === 'pending_approval'
      ? 'Awaiting Approval'
      : invocation.status === 'running'
        ? 'Executing'
        : invocation.status === 'completed'
          ? 'Completed'
          : invocation.status === 'denied'
            ? 'Denied'
            : 'Failed';

  const statusColor =
    invocation.status === 'pending_approval'
      ? 'text-amber-500 dark:text-amber-300'
      : invocation.status === 'running'
        ? 'text-[var(--accent)]'
        : invocation.status === 'completed'
          ? 'text-emerald-600 dark:text-emerald-400'
          : invocation.status === 'denied'
            ? 'text-[var(--text-muted)]'
            : 'text-red-500 dark:text-red-400';

  const resultObj =
    invocation.result && typeof invocation.result === 'object'
      ? (invocation.result as Record<string, unknown>)
      : null;

  const validatedUrl =
    (invocation.toolName === 'open_website' || invocation.toolName === 'open_and_search') &&
    typeof resultObj?.validatedUrl === 'string'
      ? resultObj.validatedUrl
      : null;

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {invocation.risk === 'sensitive' || invocation.risk === 'elevated' ? (
            <ShieldAlert className="h-4 w-4 text-amber-500 dark:text-amber-300" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-[var(--text-secondary)]" />
          )}
          <span className="font-display text-sm font-medium text-[var(--text-primary)]">
            {label}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="capitalize text-[var(--text-muted)]">{invocation.risk}</span>
          <span aria-hidden="true" className="text-[var(--border-strong)]">·</span>
          <span className={`font-medium ${statusColor}`}>{statusLabel}</span>
          {typeof invocation.durationMs === 'number' && (
            <>
              <span aria-hidden="true" className="text-[var(--border-strong)]">·</span>
              <span className="font-mono tabular-nums text-[var(--text-muted)]">
                {invocation.durationMs}ms
              </span>
            </>
          )}
        </div>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
        {invocation.previewSummary}
      </p>

      {Object.keys(invocation.args || {}).length > 0 && (
        <div className="mt-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
          {JSON.stringify(invocation.args)}
        </div>
      )}

      {invocation.status === 'pending_approval' && (
        <div className="mt-3.5 flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            onClick={onDeny}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-transparent px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            <X className="h-3.5 w-3.5" />
            Deny
          </button>
          <button
            type="button"
            onClick={onApprove}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--btn-primary-fg)] transition-colors hover:bg-[var(--btn-primary-hover)] whitespace-nowrap shrink-0"
          >
            <Check className="h-3.5 w-3.5" />
            Approve & Execute
          </button>
        </div>
      )}

      {invocation.status === 'running' && (
        <div className="mt-3 flex items-center gap-2 text-xs text-[var(--accent)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Executing validated tool action...</span>
        </div>
      )}

      {invocation.status === 'failed' && invocation.error && (
        <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500 dark:text-red-300">
          {invocation.error}
        </div>
      )}

      {invocation.status === 'completed' && invocation.result !== undefined && (
        <div className="mt-3 space-y-2 border-t border-[var(--border-subtle)] pt-3">
          {validatedUrl && (
            <a
              href={validatedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open {validatedUrl}
            </a>
          )}

          <div className="max-h-52 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Terminal className="h-3 w-3" />
              <span>Output</span>
            </div>
            <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
              {typeof invocation.result === 'string'
                ? invocation.result
                : JSON.stringify(invocation.result, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
