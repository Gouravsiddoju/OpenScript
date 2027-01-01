import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Check, Copy, KeyRound, Loader2, Plus, Trash2, AlertCircle } from 'lucide-react';

export interface PatListItem {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  allowedProjectIds: string[] | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface ProjectOption {
  id: string;
  name: string;
}

type PermissionPreset = 'safe' | 'readonly' | 'full';

const PRESET_SCOPES: Record<PermissionPreset, string[]> = {
  safe: ['scripts:read', 'notes:write', 'takes:write'],
  readonly: ['scripts:read', 'notes:write'],
  full: ['scripts:read', 'notes:write', 'takes:write', 'scripts:write'],
};

interface McpAccessPanelProps {
  authToken?: string | null;
}

export const McpAccessPanel: React.FC<McpAccessPanelProps> = ({ authToken }) => {
  const [tokens, setTokens] = useState<PatListItem[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tokenName, setTokenName] = useState('');
  const [preset, setPreset] = useState<PermissionPreset>('safe');
  const [restrictProjects, setRestrictProjects] = useState(false);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [expiresInDays, setExpiresInDays] = useState<number | ''>(90);

  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'token' | 'config' | 'openapi' | null>(null);

  const loadData = useCallback(async () => {
    if (!authToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [tokRes, projRes] = await Promise.all([
        fetch('/api/v1/tokens', { headers }),
        fetch('/api/v1/projects', { headers }),
      ]);
      if (tokRes.ok) {
        const data = await tokRes.json();
        setTokens(Array.isArray(data.tokens) ? data.tokens : []);
      }
      if (projRes.ok) {
        const pData = await projRes.json();
        setProjects(Array.isArray(pData.projects) ? pData.projects : []);
      }
    } catch {
      setError('Could not load AI & MCP tokens.');
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    setCreating(true);
    setError(null);
    setRevealedToken(null);
    try {
      const res = await fetch('/api/v1/tokens', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: tokenName.trim() || 'AI Assistant',
          scopes: PRESET_SCOPES[preset],
          allowedProjectIds: restrictProjects && selectedProjectIds.length > 0 ? selectedProjectIds : null,
          expiresInDays: typeof expiresInDays === 'number' ? expiresInDays : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Failed to create token.');
        return;
      }
      setRevealedToken(data.token);
      setTokenName('');
      setSelectedProjectIds([]);
      setRestrictProjects(false);
      await loadData();
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (!authToken) return;
    const res = await fetch(`/api/v1/tokens/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.ok) {
      await loadData();
    }
  };

  const copyText = async (text: string, which: 'token' | 'config' | 'openapi') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(which);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {}
  };

  if (!authToken) {
    return (
      <div className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Sign in to create Personal Access Tokens for AI / MCP assistants.
      </div>
    );
  }

  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://openscript.ssnpictures.in';
  const mcpEndpoint = `${baseOrigin}/api/v1/mcp`;
  const openApiUrl = `${baseOrigin}/api/v1/ai/openapi.json`;
  const mcpConfigJson = revealedToken
    ? JSON.stringify(
        {
          mcpServers: {
            openscript: {
              url: mcpEndpoint,
              headers: {
                Authorization: `Bearer ${revealedToken}`,
              },
            },
          },
        },
        null,
        2
      )
    : '';

  return (
    <div className="space-y-4">
      <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-start gap-2.5 text-xs">
        <Bot className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" />
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
          Connect external AI tools (Antigravity, Claude, Cursor) via MCP. On empty scripts, AI can write directly; on scenes you already wrote, edits arrive as reviewable <strong>Scene Takes</strong> by default.
        </p>
      </div>

      {error && (
        <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-500 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {revealedToken && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5">
          <div className="text-xs font-mono font-bold text-emerald-400">
            Copy your token now — it will not be shown again:
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-2.5 py-1.5 rounded bg-black/30 text-[11px] font-mono text-emerald-200 break-all">
              {revealedToken}
            </code>
            <button
              type="button"
              onClick={() => copyText(revealedToken, 'token')}
              className="px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-mono flex items-center gap-1 cursor-pointer"
            >
              {copiedKey === 'token' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'token' ? 'Copied' : 'Token'}</span>
            </button>
            <button
              type="button"
              onClick={() => copyText(mcpConfigJson, 'config')}
              className="px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-mono flex items-center gap-1 cursor-pointer"
            >
              {copiedKey === 'config' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'config' ? 'Copied' : 'MCP JSON'}</span>
            </button>
            <button
              type="button"
              onClick={() => copyText(openApiUrl, 'openapi')}
              title="Copy OpenAPI URL for ChatGPT Custom GPT Actions (Bearer Auth)"
              className="px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-mono flex items-center gap-1 cursor-pointer"
            >
              {copiedKey === 'openapi' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'openapi' ? 'Copied' : 'GPT OpenAPI'}</span>
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant space-y-3"
      >
        <div className="text-xs font-mono font-bold text-light-on-surface dark:text-dark-on-surface flex items-center gap-1.5">
          <KeyRound className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
          <span>Create New AI Token</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="text"
            value={tokenName}
            onChange={(e) => setTokenName(e.target.value)}
            placeholder="Token name (e.g. Claude, Antigravity)"
            className="px-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none"
          />
          <select
            value={expiresInDays}
            onChange={(e) => setExpiresInDays(e.target.value ? Number(e.target.value) : '')}
            className="px-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none"
          >
            <option value="30">Expires in 30 days</option>
            <option value="90">Expires in 90 days</option>
            <option value="365">Expires in 1 year</option>
            <option value="">No expiration</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Permission Preset
          </label>
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value as PermissionPreset)}
            className="w-full px-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none"
          >
            <option value="safe">Safe Co-Writer (Recommended) — Read + Notes + Empty-page write / Scene Takes</option>
            <option value="readonly">Read-Only Reviewer — Read scripts + Add notes</option>
            <option value="full">Full Direct Edit — Allows direct overwrite with revision check</option>
          </select>
        </div>

        {projects.length > 0 && (
          <div className="space-y-1.5">
            <label className="inline-flex items-center gap-2 text-xs text-light-on-surface dark:text-dark-on-surface cursor-pointer">
              <input
                type="checkbox"
                checked={restrictProjects}
                onChange={(e) => setRestrictProjects(e.target.checked)}
              />
              <span>Restrict to specific scripts only</span>
            </label>
            {restrictProjects && (
              <div className="max-h-28 overflow-y-auto p-2 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant space-y-1">
                {projects.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-xs text-light-on-surface dark:text-dark-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedProjectIds.includes(p.id)}
                      onChange={(e) => {
                        setSelectedProjectIds((prev) =>
                          e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id)
                        );
                      }}
                    />
                    <span className="truncate">{p.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-mono font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          <span>Generate Token</span>
        </button>
      </form>

      <div className="space-y-2">
        <div className="text-[11px] font-mono uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Your Tokens ({tokens.length})
        </div>
        {loading ? (
          <div className="py-4 flex items-center justify-center text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Loading tokens…</span>
          </div>
        ) : tokens.length === 0 ? (
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No AI tokens created yet.
          </p>
        ) : (
          <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant rounded-xl border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden">
            {tokens.map((tok) => (
              <div
                key={tok.id}
                className="p-3 bg-light-surface-container-low dark:bg-dark-surface-container flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
                      {tok.name}
                    </span>
                    <code className="text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {tok.tokenPrefix}…
                    </code>
                    {tok.revokedAt && (
                      <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 text-[10px] font-mono">
                        Revoked
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    Scopes: {tok.scopes.join(', ')}
                    {tok.allowedProjectIds ? ` · ${tok.allowedProjectIds.length} script(s)` : ' · All scripts'}
                  </div>
                </div>
                {!tok.revokedAt && (
                  <button
                    type="button"
                    onClick={() => handleRevoke(tok.id)}
                    className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10 cursor-pointer"
                    title="Revoke token"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
