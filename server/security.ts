import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

export type UrlValidationResult =
  | { ok: true; url: URL }
  | { ok: false; error: string };

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  '0.0.0.0',
  '::1',
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.replace(/^\[|\]$/g, '').toLowerCase();

  // IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }

  const version = net.isIP(normalized);
  if (version === 4) {
    const octets = normalized.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (version === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // unique local fc00::/7
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    return false;
  }

  return false;
}

/**
 * Validates an external AI API endpoint URL synchronously against SSRF risks.
 */
export function validateExternalApiUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'API endpoint URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Endpoint must be a valid HTTPS URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS API endpoints are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials in the endpoint URL are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, error: 'Endpoint hostname is missing.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return { ok: false, error: `Local or internal hostname "${host}" is blocked.` };
  }

  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    return { ok: false, error: `Private or loopback IP address "${host}" is blocked.` };
  }

  return { ok: true, url: parsed };
}

/**
 * Resolves DNS for a validated external hostname and blocks private/loopback answers
 * to prevent DNS rebinding SSRF before issuing outbound fetches.
 */
export async function assertPublicHostname(hostname: string): Promise<void> {
  const cleanHost = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost)) {
    if (isPrivateOrReservedIp(cleanHost)) {
      throw new Error(`Blocked outbound request to private IP "${cleanHost}".`);
    }
    return;
  }

  const records = await dns.lookup(cleanHost, { all: true });
  if (records.length === 0) {
    throw new Error(`Could not resolve hostname "${cleanHost}".`);
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error(`Blocked outbound request: "${cleanHost}" resolved to private address.`);
    }
  }
}

export function validateGitHubSlug(rawSlug: string): { ok: true; owner: string; repo: string; slug: string } | { ok: false; error: string } {
  const cleaned = rawSlug
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');

  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(cleaned) || cleaned.includes('..')) {
    return {
      ok: false,
      error: 'Enter a valid GitHub repository as "owner/repo" or full github.com URL.',
    };
  }

  const [owner, repo] = cleaned.split('/');
  return { ok: true, owner, repo, slug: `${owner}/${repo}` };
}

export function resolveConfinedPath(baseDir: string, relativePath: string): string | null {
  if (!relativePath || relativePath.includes('\0') || path.isAbsolute(relativePath)) {
    return null;
  }
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, relativePath);
  if (resolved === normalizedBase || !resolved.startsWith(normalizedBase + path.sep)) {
    return null;
  }
  return resolved;
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return 'Not set';
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}

/**
 * Volatile in-memory server vault for user-registered external AI provider keys.
 * Keys never touch disk, localStorage, logs, or outbound browser responses.
 */
export class VolatileCredentialVault {
  private readonly store = new Map<string, string>();

  set(contestantId: string, secret: string): { hasServerKey: boolean; maskedKey: string } {
    const cleanId = contestantId.trim();
    const cleanSecret = secret.trim();
    if (!cleanId) {
      throw new Error('Contestant ID is required.');
    }
    if (!cleanSecret) {
      this.store.delete(cleanId);
      return { hasServerKey: false, maskedKey: 'Not set (Sandbox ready)' };
    }
    this.store.set(cleanId, cleanSecret);
    return { hasServerKey: true, maskedKey: maskSecret(cleanSecret) };
  }

  get(contestantId: string): string | undefined {
    return this.store.get(contestantId.trim());
  }

  remove(contestantId: string): void {
    this.store.delete(contestantId.trim());
  }

  status(contestantId: string): { hasServerKey: boolean; maskedKey: string } {
    const val = this.store.get(contestantId.trim());
    if (!val) return { hasServerKey: false, maskedKey: 'Not set (Sandbox ready)' };
    return { hasServerKey: true, maskedKey: maskSecret(val) };
  }
}
