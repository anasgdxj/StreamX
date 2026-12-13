import crypto from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import { isIP } from 'node:net';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface PlaybackResourceClaims {
  mode: 'resource' | 'base';
  sessionId: string;
  upstreamUrl: string;
  expiresAt: number;
}

const RESOURCE_TOKEN_VERSION = 'v1';
const MAX_RESOURCE_TOKEN_LENGTH = 12_000;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_SEGMENT_BYTES = 128 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 15_000;

const blockedIpv4Cidrs: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const blockedIpv6Cidrs: Array<[string, number]> = [
  ['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['3fff::', 20],
  ['100::', 64], ['2001:db8::', 32], ['2001::', 23], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
];

function ipv4ToBigInt(address: string): bigint | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  let result = 0n;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    result = (result << 8n) | BigInt(octet);
  }
  return result;
}

function ipv6ToBigInt(address: string): bigint | null {
  let input = address.toLowerCase();
  if (input.includes('.')) {
    const lastColon = input.lastIndexOf(':');
    if (lastColon < 0) return null;
    const ipv4 = ipv4ToBigInt(input.slice(lastColon + 1));
    if (ipv4 === null) return null;
    input = input.slice(0, lastColon) + ':' +
      ((ipv4 >> 16n) & 0xffffn).toString(16) + ':' + (ipv4 & 0xffffn).toString(16);
  }
  if ((input.match(/::/g) || []).length > 1) return null;
  const [leftText, rightText = ''] = input.split('::');
  const left = leftText ? leftText.split(':') : [];
  const right = rightText ? rightText.split(':') : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (input.includes('::') ? missing < 1 : missing !== 0)) return null;
  const words = [...left, ...Array(missing).fill('0'), ...right];
  if (words.length !== 8 || words.some((word) => !/^[0-9a-f]{1,4}$/.test(word))) return null;
  return words.reduce((value, word) => (value << 16n) | BigInt('0x' + word), 0n);
}

function matchesCidr(value: bigint, network: bigint, bits: number, prefix: number): boolean {
  const shift = BigInt(bits - prefix);
  return (value >> shift) === (network >> shift);
}

function gatewaySecret(): Buffer {
  const configuredSecret = process.env.PLAYBACK_GATEWAY_SECRET?.trim() || '';
  const signingSecret = process.env.PLAYBACK_SIGNING_SECRET?.trim() || '';
  const secret = configuredSecret
    || (process.env.NODE_ENV === 'production' ? '' : signingSecret);
  if (secret.length < 32) throw new Error('PLAYBACK_GATEWAY_SECRET_NOT_CONFIGURED');
  if (configuredSecret && signingSecret && configuredSecret === signingSecret) {
    throw new Error('PLAYBACK_GATEWAY_SECRET_MUST_BE_DISTINCT');
  }
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

function allowedHosts(): Set<string> {
  return new Set((process.env.STREAMX_MEDIA_HOSTS || '')
    .split(',')
    .map((host) => host.trim().toLowerCase().replace(/\.$/, ''))
    .filter(Boolean));
}

export function isAllowedGatewayUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > 4096) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  const authority = rawUrl.match(/^https:\/\/([^/?#]*)/i)?.[1] || '';
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const hosts = allowedHosts();
  return Boolean(
    parsed.protocol === 'https:' &&
    !parsed.username &&
    !parsed.password &&
    !parsed.port &&
    !parsed.hash &&
    !authority.includes('@') &&
    !authority.includes(':') &&
    isIP(host) === 0 &&
    host.includes('.') &&
    !host.endsWith('.localhost') &&
    !host.endsWith('.local') &&
    !host.endsWith('.internal') &&
    hosts.has(host),
  );
}

export function isPublicMediaIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const value = ipv4ToBigInt(address);
    if (value === null) return false;
    return !blockedIpv4Cidrs.some(([network, prefix]) => {
      const parsedNetwork = ipv4ToBigInt(network);
      return parsedNetwork !== null && matchesCidr(value, parsedNetwork, 32, prefix);
    });
  }
  if (family === 6) {
    const value = ipv6ToBigInt(address);
    const globalNetwork = ipv6ToBigInt('2000::');
    if (value === null || globalNetwork === null || !matchesCidr(value, globalNetwork, 128, 3)) return false;
    return !blockedIpv6Cidrs.some(([network, prefix]) => {
      const parsedNetwork = ipv6ToBigInt(network);
      return parsedNetwork !== null && matchesCidr(value, parsedNetwork, 128, prefix);
    });
  }
  return false;
}

export function signPlaybackResource(claims: PlaybackResourceClaims): string {
  if (
    !claims.sessionId ||
    !/^[a-f0-9-]{36}$/i.test(claims.sessionId) ||
    (claims.mode !== 'resource' && claims.mode !== 'base') ||
    !Number.isSafeInteger(claims.expiresAt) ||
    claims.expiresAt <= Date.now() ||
    claims.expiresAt > Date.now() + 2 * 60 * 60 * 1000 ||
    !isAllowedGatewayUrl(claims.upstreamUrl)
  ) throw new Error('INVALID_PLAYBACK_RESOURCE_CLAIMS');

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', gatewaySecret(), iv);
  cipher.setAAD(Buffer.from(RESOURCE_TOKEN_VERSION, 'utf8'));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(claims), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    RESOURCE_TOKEN_VERSION,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

export function verifyPlaybackResource(token: string): PlaybackResourceClaims | null {
  if (typeof token !== 'string' || token.length > MAX_RESOURCE_TOKEN_LENGTH) return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== RESOURCE_TOKEN_VERSION) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', gatewaySecret(), iv);
    decipher.setAAD(Buffer.from(RESOURCE_TOKEN_VERSION, 'utf8'));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext) as PlaybackResourceClaims;
    if (
      !parsed ||
      (parsed.mode !== 'resource' && parsed.mode !== 'base') ||
      typeof parsed.sessionId !== 'string' ||
      !/^[a-f0-9-]{36}$/i.test(parsed.sessionId) ||
      typeof parsed.upstreamUrl !== 'string' ||
      !Number.isSafeInteger(parsed.expiresAt) ||
      parsed.expiresAt <= Date.now() ||
      parsed.expiresAt > Date.now() + 2 * 60 * 60 * 1000 ||
      !isAllowedGatewayUrl(parsed.upstreamUrl)
    ) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isPlaybackGatewayConfigured(): boolean {
  try {
    const hosts = allowedHosts();
    const secret = process.env.PLAYBACK_GATEWAY_SECRET?.trim() || '';
    const signingSecret = process.env.PLAYBACK_SIGNING_SECRET?.trim() || '';
    const apiOrigin = new URL(process.env.STREAMX_PUBLIC_API_URL?.trim() || '');
    return Boolean(
      hosts.size > 0 &&
      secret.length >= 32 &&
      (!signingSecret || secret !== signingSecret) &&
      apiOrigin.protocol === 'https:' &&
      apiOrigin.hostname.includes('.') &&
      isIP(apiOrigin.hostname) === 0 &&
      !apiOrigin.hostname.endsWith('.localhost') &&
      !apiOrigin.hostname.endsWith('.local') &&
      !apiOrigin.hostname.endsWith('.internal') &&
      !apiOrigin.username &&
      !apiOrigin.password &&
      !apiOrigin.port &&
      apiOrigin.pathname === '/' &&
      !apiOrigin.search &&
      !apiOrigin.hash,
    );
  } catch {
    return false;
  }
}

export function buildPlaybackGatewayUrl(path: string): string {
  const configured = process.env.STREAMX_PUBLIC_API_URL?.trim();
  if (!configured) return path;
  return new URL(path, configured).toString();
}

function resourcePath(token: string): string {
  return '/api/v1/playback/resource/' + token;
}

function basePath(token: string): string {
  return '/api/v1/playback/base/' + token + '/';
}

function rewriteResourceReference(
  reference: string,
  baseUrl: string,
  sessionId: string,
  expiresAt: number,
  apiOrigin: string,
): string {
  const decoded = reference.trim();
  if (!decoded) throw new Error('EMPTY_MEDIA_RESOURCE_REFERENCE');
  const resolved = new URL(decoded, baseUrl);
  const token = signPlaybackResource({
    mode: 'resource',
    sessionId,
    upstreamUrl: resolved.toString(),
    expiresAt,
  });
  return new URL(resourcePath(token), apiOrigin).toString();
}

export function rewriteHlsManifest(
  manifest: string,
  manifestUrl: string,
  sessionId: string,
  expiresAt: number,
  apiOrigin: string,
): string {
  if (/^#EXT-X-CONTENT-STEERING:/mi.test(manifest)) {
    throw new Error('HLS_CONTENT_STEERING_UNSUPPORTED');
  }
  const normalizedManifest = manifest.replace(/^\uFEFF/, '');
  if (!normalizedManifest.trimStart().startsWith('#EXTM3U')) throw new Error('INVALID_HLS_MANIFEST');
  const lines = normalizedManifest.split(/\r?\n/);
  const rewritten = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith('#')) {
      return line.replace(/(\b(?:URI|SERVER-URI)\s*=\s*)(["'])(.*?)\2/gi, (_match, prefix: string, quote: string, value: string) => {
        const url = rewriteResourceReference(value, manifestUrl, sessionId, expiresAt, apiOrigin);
        return prefix + quote + url + quote;
      });
    }
    const leading = line.match(/^\s*/)?.[0] || '';
    const trailing = line.match(/\s*$/)?.[0] || '';
    const reference = line.slice(leading.length, line.length - trailing.length);
    return leading + rewriteResourceReference(reference, manifestUrl, sessionId, expiresAt, apiOrigin) + trailing;
  });
  return rewritten.join('\n');
}

function decodeXml(value: string): string {
  return value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function encodeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function rewriteDashAbsoluteReference(
  reference: string,
  manifestUrl: string,
  sessionId: string,
  expiresAt: number,
  apiOrigin: string,
): string {
  const resolved = new URL(reference, manifestUrl);
  if (reference.includes('$Number') || reference.includes('$Time') || reference.includes('$RepresentationID') || reference.includes('$Bandwidth')) {
    const directory = new URL('.', resolved);
    const token = signPlaybackResource({
      mode: 'base',
      sessionId,
      upstreamUrl: directory.toString(),
      expiresAt,
    });
    const suffix = resolved.pathname.slice(directory.pathname.length) + resolved.search;
    return new URL(basePath(token) + suffix, apiOrigin).toString();
  }
  return rewriteResourceReference(reference, manifestUrl, sessionId, expiresAt, apiOrigin);
}

export function rewriteDashManifest(
  manifest: string,
  manifestUrl: string,
  sessionId: string,
  expiresAt: number,
  apiOrigin: string,
): string {
  if (/\bxml:base\s*=/i.test(manifest)) throw new Error('DASH_XML_BASE_UNSUPPORTED');
  const upperManifest = manifest.toUpperCase();
  if (!(upperManifest.includes('<MPD ') || upperManifest.includes('<MPD>') || upperManifest.includes('<MPD\n') || upperManifest.includes('<MPD\t'))) throw new Error('INVALID_DASH_MANIFEST');
  const lowerManifest = manifest.toLowerCase();
  if (lowerManifest.includes('<contentprotection') || lowerManifest.includes('<laurl') || lowerManifest.includes('<licenseurl') || lowerManifest.includes('cenc:pssh')) {
    throw new Error('DASH_DRM_UNSUPPORTED');
  }
  const baseMatches = [...manifest.matchAll(/<BaseURL(?:\s[^>]*)?>([\s\S]*?)<\/BaseURL>/gi)];
  if (baseMatches.length > 1) throw new Error('DASH_MULTIPLE_BASE_URLS_UNSUPPORTED');

  let baseUrl: string;
  try {
    baseUrl = baseMatches.length
      ? new URL(decodeXml(baseMatches[0][1].trim()), manifestUrl).toString()
      : new URL('.', manifestUrl).toString();
    if (baseUrl.includes('$')) throw new Error('DASH_DYNAMIC_BASE_URL_UNSUPPORTED');
    const parsedBaseUrl = new URL(baseUrl);
    if (!parsedBaseUrl.pathname.endsWith('/')) parsedBaseUrl.pathname += '/';
    baseUrl = parsedBaseUrl.toString();
  } catch {
    throw new Error('INVALID_DASH_BASE_URL');
  }

  const baseToken = signPlaybackResource({
    mode: 'base',
    sessionId,
    upstreamUrl: baseUrl,
    expiresAt,
  });
  const proxyBase = new URL(basePath(baseToken), apiOrigin).toString();

  let rewritten = manifest;
  if (baseMatches.length === 1) {
    const match = baseMatches[0];
    rewritten = rewritten.replace(match[0], '<BaseURL>' + encodeXml(proxyBase) + '</BaseURL>');
  } else {
    rewritten = rewritten.replace(/(<MPD\b[^>]*>)/i, '$1<BaseURL>' + encodeXml(proxyBase) + '</BaseURL>');
  }

  rewritten = rewritten.replace(
    /\b(media|initialization|sourceURL|index|href|value)\s*=\s*(["'])(.*?)\2/gi,
    (match, name: string, quote: string, rawValue: string) => {
      const value = decodeXml(rawValue.trim());
      if (/^(?:https?:)?\/\//i.test(value)) {
        const url = rewriteDashAbsoluteReference(value, manifestUrl, sessionId, expiresAt, apiOrigin);
        return name + '=' + quote + encodeXml(url) + quote;
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(value)) throw new Error('DASH_RESOURCE_SCHEME_UNSUPPORTED');
      let decodedPath = '';
      try {
        decodedPath = decodeURIComponent(value.split('?')[0]);
      } catch {
        throw new Error('DASH_RESOURCE_PATH_ENCODING_INVALID');
      }
      if (decodedPath.includes('\\') || decodedPath.split('/').some((part) => part === '..')) {
        throw new Error('DASH_RELATIVE_PATH_TRAVERSAL_UNSUPPORTED');
      }
      return match;
    },
  );

  rewritten = rewritten.replace(
    /<(Location|PatchLocation)>([\s\S]*?)<\/\1>/gi,
    (_match, tag: string, rawValue: string) => {
      const value = decodeXml(rawValue.trim());
      const url = rewriteResourceReference(value, manifestUrl, sessionId, expiresAt, apiOrigin);
      return '<' + tag + '>' + encodeXml(url) + '</' + tag + '>';
    },
  );

  return rewritten;
}

async function resolvePinnedAddress(hostname: string): Promise<{ address: string; family: 4 | 6 }> {
  const records = await dnsLookup(hostname, { all: true, verbatim: true });
  if (records.length === 0 || records.some((record) => !isPublicMediaIp(record.address))) {
    throw new Error('UPSTREAM_DNS_ADDRESS_BLOCKED');
  }
  const selected = records.find((record) => record.family === 4) || records[0];
  return { address: selected.address, family: selected.family as 4 | 6 };
}

function requestUpstream(
  url: URL,
  method: 'GET' | 'HEAD',
  range: string | undefined,
): Promise<IncomingMessage> {
  return resolvePinnedAddress(url.hostname).then((pinned) => new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      'Accept-Encoding': 'identity',
      'User-Agent': 'StreamX-Playback-Gateway/1.0',
    };
    if (range && /^bytes=\d*-\d*(,\d*-\d*)*$/.test(range) && range.length <= 128) headers.Range = range;
    const request = https.request({
      protocol: 'https:',
      hostname: url.hostname,
      port: 443,
      method,
      path: url.pathname + url.search,
      headers,
      servername: url.hostname,
      rejectUnauthorized: true,
      lookup: ((_hostname: string, options: unknown, callback?: (...args: unknown[]) => void) => {
        const done = (typeof options === 'function' ? options : callback) as (...args: unknown[]) => void;
        const wantsAll = typeof options === 'object' && options !== null &&
          'all' in options && Boolean((options as { all?: boolean }).all);
        if (wantsAll) done(null, [{ address: pinned.address, family: pinned.family }]);
        else done(null, pinned.address, pinned.family);
      }) as never,
    }, resolve);
    request.setTimeout(UPSTREAM_TIMEOUT_MS, () => request.destroy(new Error('UPSTREAM_TIMEOUT')));
    request.once('error', reject);
    request.end();
  }));
}

function copySafeHeaders(upstream: IncomingMessage, response: ServerResponse): void {
  const contentType = upstream.headers['content-type'];
  if (contentType) response.setHeader('Content-Type', contentType);
  for (const name of ['content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
    const value = upstream.headers[name];
    if (typeof value === 'string' && value.length < 512) response.setHeader(name, value);
  }
  response.setHeader('Cache-Control', 'private, no-store, max-age=0');
  response.setHeader('X-Content-Type-Options', 'nosniff');
}

async function readManifest(upstream: IncomingMessage): Promise<string> {
  const contentLength = Number(upstream.headers['content-length'] || 0);
  if (contentLength > MAX_MANIFEST_BYTES) throw new Error('UPSTREAM_MANIFEST_TOO_LARGE');
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of upstream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_MANIFEST_BYTES) {
      upstream.destroy();
      throw new Error('UPSTREAM_MANIFEST_TOO_LARGE');
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function detectPlaybackManifestKind(
  url: URL,
  contentType: string | undefined,
  prefix: Buffer,
): 'hls' | 'dash' | null {
  const pathname = url.pathname.toLowerCase();
  const type = (contentType || '').toLowerCase();
  const text = prefix.toString('utf8').trimStart();
  const upperText = text.toUpperCase();
  if (pathname.endsWith('.m3u8') || type.includes('mpegurl') || type.includes('vnd.apple.mpegurl') || text.startsWith('#EXTM3U')) return 'hls';
  if (pathname.endsWith('.mpd') || type.includes('dash+xml') || upperText.includes('<MPD ') || upperText.includes('<MPD>') || upperText.includes('<MPD\n') || upperText.includes('<MPD\t')) return 'dash';
  return null;
}

async function peekFirstChunk(upstream: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      upstream.removeListener('data', onData);
      upstream.removeListener('end', onEnd);
      upstream.removeListener('error', onError);
    };
    const onData = (chunk: Buffer | string) => {
      cleanup();
      upstream.pause();
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      upstream.unshift(buffer);
      resolve(buffer.subarray(0, 8192));
    };
    const onEnd = () => {
      cleanup();
      resolve(Buffer.alloc(0));
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    upstream.once('data', onData);
    upstream.once('end', onEnd);
    upstream.once('error', onError);
  });
}

export function resolvePlaybackBaseResourceUrl(baseUrl: string, suffix: string, rawQuery = ''): string {
  if (
    suffix.length > 2048 ||
    suffix.startsWith('/') ||
    suffix.includes('\\') ||
    suffix.includes('\0') ||
    /%(?:2f|5c|00)/i.test(suffix)
  ) {
    throw new Error('INVALID_MEDIA_RESOURCE_PATH');
  }
  const base = new URL(baseUrl);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const inheritedQuery = new URLSearchParams(base.search);
  const resolved = new URL(suffix + rawQuery, base);
  if (resolved.origin !== base.origin || !resolved.pathname.startsWith(base.pathname)) {
    throw new Error('MEDIA_RESOURCE_PATH_OUTSIDE_BASE');
  }
  for (const [key, value] of inheritedQuery) {
    const suppliedValues = resolved.searchParams.getAll(key);
    if (suppliedValues.some((supplied) => supplied !== value)) {
      throw new Error('MEDIA_RESOURCE_QUERY_OVERRIDE_BLOCKED');
    }
    if (suppliedValues.length === 0) resolved.searchParams.append(key, value);
  }
  return resolved.toString();
}

export async function proxyPlaybackResource(options: {
  upstreamUrl: string;
  sessionId: string;
  expiresAt: number;
  apiOrigin: string;
  requestMethod: 'GET' | 'HEAD';
  range?: string;
  response: ServerResponse;
  baseSuffix?: string;
  rawQuery?: string;
}): Promise<void> {
  let url: URL;
  try {
    url = new URL(options.upstreamUrl);
    if (options.baseSuffix !== undefined) {
      url = new URL(resolvePlaybackBaseResourceUrl(url.toString(), options.baseSuffix, options.rawQuery || ''));
    }
  } catch {
    options.response.statusCode = 400;
    options.response.end('INVALID_MEDIA_RESOURCE');
    return;
  }

  if (!isAllowedGatewayUrl(url.toString())) {
    options.response.statusCode = 403;
    options.response.end('MEDIA_HOST_NOT_ALLOWED');
    return;
  }

  let upstream: IncomingMessage;
  try {
    upstream = await requestUpstream(url, options.requestMethod, options.range);
  } catch {
    options.response.statusCode = 502;
    options.response.end('MEDIA_UPSTREAM_UNAVAILABLE');
    return;
  }

  if (upstream.statusCode && upstream.statusCode >= 300 && upstream.statusCode < 400) {
    upstream.destroy();
    options.response.statusCode = 502;
    options.response.end('UPSTREAM_REDIRECT_BLOCKED');
    return;
  }
  const contentEncoding = upstream.headers['content-encoding'];
  if (contentEncoding && contentEncoding.toLowerCase() !== 'identity') {
    upstream.destroy();
    options.response.statusCode = 502;
    options.response.end('UPSTREAM_CONTENT_ENCODING_UNSUPPORTED');
    return;
  }
  if (upstream.statusCode !== 200 && upstream.statusCode !== 206) {
    const status = upstream.statusCode === 404 ? 404 : 502;
    upstream.destroy();
    options.response.statusCode = status;
    options.response.end(status === 404 ? 'MEDIA_RESOURCE_NOT_FOUND' : 'MEDIA_UPSTREAM_REJECTED');
    return;
  }

  let manifestType: 'hls' | 'dash' | null = null;
  if (options.requestMethod === 'GET') {
    try {
      const prefix = await peekFirstChunk(upstream);
      manifestType = detectPlaybackManifestKind(url, upstream.headers['content-type'], prefix);
      if (!manifestType) {
        const length = Number(upstream.headers['content-length'] || 0);
        if (length > MAX_SEGMENT_BYTES) {
          upstream.destroy();
          options.response.statusCode = 413;
          options.response.end('MEDIA_SEGMENT_TOO_LARGE');
          return;
        }
        options.response.statusCode = upstream.statusCode || 200;
        copySafeHeaders(upstream, options.response);
        let streamed = 0;
        upstream.on('data', (chunk: Buffer) => {
          streamed += chunk.length;
          if (streamed > MAX_SEGMENT_BYTES) {
            upstream.destroy(new Error('MEDIA_SEGMENT_TOO_LARGE'));
            if (!options.response.headersSent) options.response.statusCode = 413;
            else options.response.destroy();
          }
        });
        upstream.once('error', () => {
          if (!options.response.headersSent) {
            options.response.statusCode = 502;
            options.response.end('MEDIA_UPSTREAM_UNAVAILABLE');
          } else {
            options.response.destroy();
          }
        });
        options.response.once('close', () => upstream.destroy());
        upstream.pipe(options.response);
        return;
      }
    } catch {
      upstream.destroy();
      options.response.statusCode = 502;
      options.response.end('MEDIA_RESPONSE_INSPECTION_FAILED');
      return;
    }
  } else {
    manifestType = detectPlaybackManifestKind(url, upstream.headers['content-type'], Buffer.alloc(0));
  }
  if (manifestType && options.requestMethod === 'GET') {
    try {
      const body = await readManifest(upstream);
      const rewritten = manifestType === 'hls'
        ? rewriteHlsManifest(body, url.toString(), options.sessionId, options.expiresAt, options.apiOrigin)
        : rewriteDashManifest(body, url.toString(), options.sessionId, options.expiresAt, options.apiOrigin);
      options.response.statusCode = 200;
      options.response.setHeader('Content-Type', manifestType === 'hls' ? 'application/vnd.apple.mpegurl' : 'application/dash+xml');
      options.response.setHeader('Cache-Control', 'private, no-store, max-age=0');
      options.response.setHeader('X-Content-Type-Options', 'nosniff');
      options.response.end(rewritten);
      return;
    } catch (error) {
      upstream.destroy();
      options.response.statusCode = 502;
      options.response.end(error instanceof Error && error.message === 'DASH_MULTIPLE_BASE_URLS_UNSUPPORTED'
        ? 'DASH_MANIFEST_LAYOUT_UNSUPPORTED'
        : 'MEDIA_MANIFEST_REWRITE_FAILED');
      return;
    }
  }

  if (options.requestMethod === 'HEAD') {
    options.response.statusCode = upstream.statusCode || 200;
    copySafeHeaders(upstream, options.response);
    upstream.destroy();
    options.response.end();
  }
}
