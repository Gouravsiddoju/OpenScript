import crypto from 'node:crypto';
import {
  AdminTargetDescriptor,
  AdminTargetKind,
  AdminTargetKindSchema,
  PlatformRole,
  isPlatformAdminRole,
} from '@openscript/screenplay-schema';
import { z } from 'zod';

export interface ConfiguredAdminTarget {
  id: string;
  label: string;
  kind: AdminTargetKind;
  url: string; // 'self' for current API instance, or full origin e.g. https://openscript-api-dev.onrender.com
}

export interface BridgedActorIdentity {
  actorId: string;
  actorEmail: string;
  actorDisplayName: string;
  platformRole: Exclude<PlatformRole, 'user'>;
  sourceEnv: string;
}

const ConfiguredTargetEntrySchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/),
  label: z.string().trim().min(1).max(60),
  kind: AdminTargetKindSchema.optional(),
  url: z.string().trim().min(1),
});

const BRIDGE_HEADER_PREFIX = 'x-admin-bridge-';
export const BRIDGE_HEADERS = {
  timestamp: `${BRIDGE_HEADER_PREFIX}timestamp`,
  actorId: `${BRIDGE_HEADER_PREFIX}actor-id`,
  actorEmail: `${BRIDGE_HEADER_PREFIX}actor-email`,
  actorName: `${BRIDGE_HEADER_PREFIX}actor-name`,
  actorRole: `${BRIDGE_HEADER_PREFIX}actor-role`,
  sourceEnv: `${BRIDGE_HEADER_PREFIX}source-env`,
  signature: `${BRIDGE_HEADER_PREFIX}signature`,
} as const;

const BRIDGE_MAX_SKEW_MS = 30_000;

function inferTargetKind(id: string, explicit?: AdminTargetKind): AdminTargetKind {
  if (explicit) return explicit;
  const lower = id.toLowerCase();
  if (lower === 'prod' || lower === 'production') return 'production';
  if (lower.includes('stag')) return 'staging';
  if (lower.includes('local')) return 'local';
  return 'dev';
}

function defaultLabelForEnv(envId: string): string {
  const lower = envId.toLowerCase();
  if (lower === 'production' || lower === 'prod') return 'Production';
  if (lower === 'staging') return 'Staging';
  if (lower === 'local') return 'Local';
  return 'Dev Sandbox';
}

export function getCurrentEnvName(): string {
  const raw = (process.env.ADMIN_ENV_NAME || '').trim().toLowerCase();
  if (raw && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(raw)) return raw;
  return process.env.NODE_ENV === 'production' ? 'production' : 'dev';
}

export function getBridgeSecret(): string {
  return (process.env.ADMIN_BRIDGE_SECRET || '').trim();
}

/**
 * Strict one-way trust boundary: Production NEVER accepts inbound bridge
 * signatures from remote environments (including Dev).
 */
export function canAcceptInboundBridge(): boolean {
  const current = getCurrentEnvName();
  if (current === 'production' || current === 'prod') return false;
  if (process.env.ADMIN_ALLOW_INBOUND_BRIDGE !== 'true') return false;
  return getBridgeSecret().length >= 16;
}

/**
 * Resolves configured targets dynamically from env vars so new environments
 * (e.g. staging, eu-prod) can be added purely via config.
 */
export function getConfiguredTargets(): ConfiguredAdminTarget[] {
  const currentEnv = getCurrentEnvName();
  const rawJson = (process.env.ADMIN_TARGETS_JSON || '').trim();

  const list: ConfiguredAdminTarget[] = [];
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const valid = ConfiguredTargetEntrySchema.safeParse(item);
          if (valid.success) {
            list.push({
              id: valid.data.id.toLowerCase(),
              label: valid.data.label,
              kind: inferTargetKind(valid.data.id, valid.data.kind),
              url: valid.data.url.replace(/\/+$/, ''),
            });
          }
        }
      }
    } catch {
      console.warn('[AdminTargets] Invalid ADMIN_TARGETS_JSON; falling back to default environment config.');
    }
  }

  // Ensure current instance is always registered as 'self' if missing
  if (!list.some((t) => t.id === currentEnv || t.url === 'self')) {
    list.unshift({
      id: currentEnv,
      label: defaultLabelForEnv(currentEnv),
      kind: inferTargetKind(currentEnv),
      url: 'self',
    });
  }

  // Optional shorthand for connecting Primary Production -> Remote Dev API
  const remoteDevUrl = (process.env.ADMIN_REMOTE_DEV_API_URL || '').trim().replace(/\/+$/, '');
  if (remoteDevUrl && currentEnv !== 'dev' && !list.some((t) => t.id === 'dev')) {
    list.push({
      id: 'dev',
      label: 'Dev Sandbox',
      kind: 'dev',
      url: remoteDevUrl,
    });
  }

  return list;
}

export function findConfiguredTarget(targetId?: string | null): ConfiguredAdminTarget | null {
  const targets = getConfiguredTargets();
  if (!targetId || !targetId.trim()) {
    return targets.find((t) => t.url === 'self') || targets[0] || null;
  }
  const clean = targetId.trim().toLowerCase();
  return targets.find((t) => t.id === clean) || null;
}

export function getPublicTargetDescriptors(): AdminTargetDescriptor[] {
  const currentEnv = getCurrentEnvName();
  const hasSecret = getBridgeSecret().length >= 16;
  return getConfiguredTargets().map((t) => ({
    id: t.id,
    label: t.label,
    kind: t.kind,
    isCurrent: t.id === currentEnv || t.url === 'self',
    canBridgeFromPrimary: t.url !== 'self' && hasSecret,
  }));
}

function buildCanonicalPayload(params: {
  timestamp: string;
  method: string;
  pathWithQuery: string;
  actorId: string;
  actorEmail: string;
  actorRole: string;
  sourceEnv: string;
}): string {
  return [
    params.timestamp,
    params.method.toUpperCase(),
    params.pathWithQuery,
    params.actorId,
    params.actorEmail.toLowerCase(),
    params.actorRole,
    params.sourceEnv,
  ].join('\n');
}

export function signBridgeHeaders(params: {
  method: string;
  pathWithQuery: string;
  actorId: string;
  actorEmail: string;
  actorDisplayName: string;
  actorRole: Exclude<PlatformRole, 'user'>;
}): Record<string, string> {
  const secret = getBridgeSecret();
  if (secret.length < 16) {
    throw new Error('ADMIN_BRIDGE_SECRET (min 16 chars) must be set to bridge requests across environments.');
  }
  const timestamp = String(Date.now());
  const sourceEnv = getCurrentEnvName();
  const canonical = buildCanonicalPayload({
    timestamp,
    method: params.method,
    pathWithQuery: params.pathWithQuery,
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    sourceEnv,
  });
  const signature = crypto.createHmac('sha256', secret).update(canonical).digest('hex');

  return {
    [BRIDGE_HEADERS.timestamp]: timestamp,
    [BRIDGE_HEADERS.actorId]: params.actorId,
    [BRIDGE_HEADERS.actorEmail]: params.actorEmail.toLowerCase(),
    [BRIDGE_HEADERS.actorName]: encodeURIComponent(params.actorDisplayName || params.actorEmail),
    [BRIDGE_HEADERS.actorRole]: params.actorRole,
    [BRIDGE_HEADERS.sourceEnv]: sourceEnv,
    [BRIDGE_HEADERS.signature]: signature,
  };
}

export function verifyBridgeHeaders(params: {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  pathWithQuery: string;
}): { valid: true; actor: BridgedActorIdentity } | { valid: false; reason: string } {
  if (!canAcceptInboundBridge()) {
    return { valid: false, reason: 'Inbound admin bridge disabled on this environment' };
  }

  const readHeader = (name: string): string => {
    const val = params.headers[name];
    return Array.isArray(val) ? (val[0] || '') : (val || '');
  };

  const timestamp = readHeader(BRIDGE_HEADERS.timestamp);
  const actorId = readHeader(BRIDGE_HEADERS.actorId);
  const actorEmail = readHeader(BRIDGE_HEADERS.actorEmail).trim().toLowerCase();
  const actorNameRaw = readHeader(BRIDGE_HEADERS.actorName);
  const actorRole = readHeader(BRIDGE_HEADERS.actorRole).trim();
  const sourceEnv = readHeader(BRIDGE_HEADERS.sourceEnv).trim().toLowerCase();
  const signature = readHeader(BRIDGE_HEADERS.signature).trim();

  if (!timestamp || !actorId || !actorEmail || !actorRole || !sourceEnv || !signature) {
    return { valid: false, reason: 'Incomplete bridge authentication headers' };
  }

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > BRIDGE_MAX_SKEW_MS) {
    return { valid: false, reason: 'Bridge signature expired or clock skewed' };
  }

  if (!isPlatformAdminRole(actorRole)) {
    return { valid: false, reason: 'Invalid bridged platform role' };
  }

  const secret = getBridgeSecret();
  const expectedCanonical = buildCanonicalPayload({
    timestamp,
    method: params.method,
    pathWithQuery: params.pathWithQuery,
    actorId,
    actorEmail,
    actorRole,
    sourceEnv,
  });
  const expectedHex = crypto.createHmac('sha256', secret).update(expectedCanonical).digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedHex, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'Bridge signature verification failed' };
  }

  let decodedName = actorEmail;
  if (actorNameRaw) {
    try {
      decodedName = decodeURIComponent(actorNameRaw);
    } catch {
      decodedName = actorEmail;
    }
  }

  return {
    valid: true,
    actor: {
      actorId,
      actorEmail,
      actorDisplayName: decodedName,
      platformRole: actorRole,
      sourceEnv,
    },
  };
}

export async function forwardAdminHttpRequest(params: {
  target: ConfiguredAdminTarget;
  method: string;
  pathWithQuery: string;
  body?: unknown;
  bearerToken?: string | null;
  bridgeActor?: {
    id: string;
    email: string;
    displayName: string;
    platformRole: Exclude<PlatformRole, 'user'>;
  } | null;
  timeoutMs?: number;
}): Promise<{
  status: number;
  contentType: string;
  contentDisposition?: string;
  bodyBuffer: Buffer;
}> {
  const upstreamUrl = `${params.target.url.replace(/\/+$/, '')}${params.pathWithQuery}`;
  const headers: Record<string, string> = {};

  if (params.bridgeActor) {
    Object.assign(
      headers,
      signBridgeHeaders({
        method: params.method,
        pathWithQuery: params.pathWithQuery,
        actorId: params.bridgeActor.id,
        actorEmail: params.bridgeActor.email,
        actorDisplayName: params.bridgeActor.displayName,
        actorRole: params.bridgeActor.platformRole,
      })
    );
  } else if (params.bearerToken) {
    headers.Authorization = `Bearer ${params.bearerToken}`;
  }

  const hasBody =
    params.method.toUpperCase() !== 'GET' &&
    params.method.toUpperCase() !== 'HEAD' &&
    params.body !== undefined &&
    params.body !== null;

  let encodedBody: string | undefined;
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
    encodedBody = typeof params.body === 'string' ? params.body : JSON.stringify(params.body);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 15_000);
  try {
    const res = await fetch(upstreamUrl, {
      method: params.method.toUpperCase(),
      headers,
      body: encodedBody,
      signal: controller.signal,
    });
    const arr = await res.arrayBuffer();
    return {
      status: res.status,
      contentType: res.headers.get('content-type') || 'application/json; charset=utf-8',
      contentDisposition: res.headers.get('content-disposition') || undefined,
      bodyBuffer: Buffer.from(arr),
    };
  } finally {
    clearTimeout(timer);
  }
}
