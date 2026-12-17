import { BlockList, isIP } from 'net';

/**
 * IP address helpers for the IP restriction.
 *
 * Entries in the allowed list are a single IPv4/IPv6 address or a CIDR range
 * ('103.163.224.78', '103.163.224.0/24', '2401:4900::/32').
 */

/** Strips the IPv4-mapped IPv6 prefix ('::ffff:1.2.3.4' -> '1.2.3.4') and spaces. */
export function normalizeIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let ip = raw.trim();
  // '[::1]:443' or '1.2.3.4:5678' style values with a port
  const bracketed = ip.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketed) ip = bracketed[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.split(':')[0];
  if (ip.toLowerCase().startsWith('::ffff:') && isIP(ip.slice(7)) === 4) {
    ip = ip.slice(7);
  }
  return isIP(ip) ? ip.toLowerCase() : null;
}

interface ParsedRange {
  address: string;
  prefix: number | null;
  family: 'ipv4' | 'ipv6';
}

function parseRange(value: string): ParsedRange | null {
  const [addrPart, prefixPart, extra] = value.trim().split('/');
  if (extra !== undefined) return null;
  const address = normalizeIp(addrPart);
  if (!address) return null;
  const family = isIP(address) === 4 ? 'ipv4' : 'ipv6';
  if (prefixPart === undefined) return { address, prefix: null, family };
  if (!/^\d{1,3}$/.test(prefixPart)) return null;
  const prefix = Number(prefixPart);
  const max = family === 'ipv4' ? 32 : 128;
  if (prefix < 0 || prefix > max) return null;
  return { address, prefix, family };
}

/** True for a valid single address or CIDR range. */
export function isValidIpOrCidr(value: string): boolean {
  return parseRange(value) !== null;
}

/** Tidies an entry for storage: '::ffff:1.2.3.4' -> '1.2.3.4', '1.2.3.4/32' kept as typed. */
export function canonicalIpRange(value: string): string | null {
  const parsed = parseRange(value);
  if (!parsed) return null;
  return parsed.prefix === null ? parsed.address : `${parsed.address}/${parsed.prefix}`;
}

/** True when `ip` is inside any of the given addresses/ranges. Invalid entries are ignored. */
export function ipMatchesAny(ip: string | null | undefined, ranges: string[]): boolean {
  const address = normalizeIp(ip);
  if (!address) return false;
  const family = isIP(address) === 4 ? 'ipv4' : 'ipv6';
  const list = new BlockList();
  let added = 0;
  for (const range of ranges) {
    const parsed = parseRange(range);
    if (!parsed) continue;
    if (parsed.prefix === null) list.addAddress(parsed.address, parsed.family);
    else list.addSubnet(parsed.address, parsed.prefix, parsed.family);
    added++;
  }
  if (added === 0) return false;
  return list.check(address, family);
}

type HeaderSource = Headers | Record<string, string | string[] | undefined> | null | undefined;

function readHeader(headers: HeaderSource, name: string): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name);
  const value = (headers as Record<string, string | string[] | undefined>)[name];
  if (Array.isArray(value)) return value[value.length - 1] ?? null;
  return value ?? null;
}

/**
 * The visitor's IP as seen by the server.
 *
 * In production the app is only reachable through Traefik, which sets
 * X-Real-Ip to the address the connection came from. X-Forwarded-For is the
 * fallback; its last entry is the one added by the nearest proxy, so a value
 * a visitor types into the header themselves is never the one used.
 */
export function getClientIp(headers: HeaderSource): string | null {
  const realIp = normalizeIp(readHeader(headers, 'x-real-ip'));
  if (realIp) return realIp;
  const forwarded = readHeader(headers, 'x-forwarded-for');
  if (forwarded) {
    const parts = forwarded.split(',').map((p) => p.trim()).filter(Boolean);
    const last = normalizeIp(parts[parts.length - 1]);
    if (last) return last;
  }
  return null;
}
