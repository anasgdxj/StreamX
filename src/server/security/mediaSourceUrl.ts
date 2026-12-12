import { isIP } from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
]);

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }

  if (isIP(host) !== 0) return true;
  if (!host.includes('.') || host.length > 253) return true;

  return host.split('.').some((label) =>
    label.length === 0 ||
    label.length > 63 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
  );
}

/**
 * Validates media source URLs before persistence.
 * Production requires an exact hostname allowlist; fetching/proxying is deliberately
 * not implemented here, so callers must still use a redirect-disabled gateway.
 */
export function isAllowedMediaSourceUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > 1000) return false;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  // URL.port normalizes an explicitly supplied default port (for example :443)
  // to an empty string. Inspect the raw authority as well so the policy really
  // rejects every explicit port and user-info form.
  const authorityMatch = rawUrl.match(/^https:\/\/([^/?#]*)/i);
  const rawAuthority = authorityMatch?.[1] ?? '';
  if (
    !authorityMatch ||
    rawAuthority.includes('@') ||
    rawAuthority.includes(':') ||
    parsed.protocol !== 'https:' ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    parsed.port.length > 0 ||
    parsed.hash.length > 0 ||
    isBlockedHostname(parsed.hostname)
  ) {
    return false;
  }

  if (process.env.NODE_ENV !== 'production') return true;

  const allowedHosts = (process.env.STREAMX_MEDIA_HOSTS || '')
    .split(',')
    .map((host) => host.trim().toLowerCase().replace(/\.$/, ''))
    .filter(Boolean);

  return allowedHosts.length > 0 && allowedHosts.includes(parsed.hostname.toLowerCase().replace(/\.$/, ''));
}
