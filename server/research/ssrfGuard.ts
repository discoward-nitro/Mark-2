/**
 * Hardened SSRF Protection Guard for SENTINEL v2.
 * Validates user-supplied and search-discovered URLs before any server-side fetch.
 * Enforces http/https only, blocks credentials, blocks localhost/private/link-local/metadata
 * hostnames & IPs, and checks resolved DNS records to prevent DNS rebinding.
 */
import dns from 'node:dns/promises';
import net from 'node:net';

export interface UrlSafetyResult {
  safe: boolean;
  reason?: string;
  normalizedUrl?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'metadata.goog',
  '169.254.169.254',
]);

export function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark reserved
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower === '0:0:0:0:0:0:0:1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // fc00::/7 unique local
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // fe80::/10 link-local
  }
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIP(mapped) === 4) {
      return isPrivateIPv4(mapped);
    }
  }
  return false;
}

export function isSafePublicUrl(rawUrl: string): UrlSafetyResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { safe: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Only http:// and https:// URLs are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: 'Embedded credentials in URLs are blocked.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return { safe: false, reason: 'Internal or loopback hostnames are blocked.' };
  }

  // Block raw numeric/decimal/octal IP obfuscations that don't have a dot or look suspicious
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { safe: false, reason: 'Numeric host obfuscation is blocked.' };
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4 && isPrivateIPv4(host)) {
    return { safe: false, reason: 'Private or loopback IPv4 addresses are blocked.' };
  }
  if (ipVersion === 6 && isPrivateIPv6(host)) {
    return { safe: false, reason: 'Private or loopback IPv6 addresses are blocked.' };
  }

  return { safe: true, normalizedUrl: parsed.toString() };
}

/**
 * Full async SSRF verification including DNS resolution check.
 * Rejects any hostname whose resolved A/AAAA records point to private/internal networks.
 */
export async function assertSafePublicUrl(rawUrl: string): Promise<UrlSafetyResult> {
  const staticCheck = isSafePublicUrl(rawUrl);
  if (!staticCheck.safe || !staticCheck.normalizedUrl) {
    return staticCheck;
  }

  const parsed = new URL(staticCheck.normalizedUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (net.isIP(host) !== 0) {
    return staticCheck;
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { safe: false, reason: 'Hostname could not be resolved.' };
    }
    for (const rec of records) {
      if (rec.family === 4 && isPrivateIPv4(rec.address)) {
        return { safe: false, reason: 'Blocked: hostname resolves to a private IPv4 address.' };
      }
      if (rec.family === 6 && isPrivateIPv6(rec.address)) {
        return { safe: false, reason: 'Blocked: hostname resolves to a private IPv6 address.' };
      }
    }
  } catch {
    return { safe: false, reason: 'Could not resolve hostname safely.' };
  }

  return staticCheck;
}
