import * as repo from '../repository/ipRestriction.repository';
import { canonicalIpRange, ipMatchesAny, normalizeIp } from '../lib/ip/ipMatch';

/**
 * IP restriction.
 *
 * When the switch is on, a signed-in user may use the CRM only from an IP on
 * the allowed list, unless their role has 'access:any-ip' (Super Admin always
 * passes). The check runs at sign-in and on every page and API request.
 *
 * To keep requests fast, the switch + list and each user's answer are cached
 * in memory for CACHE_TTL_MS. Any change made through this service clears the
 * cache straight away; changes to roles clear it too (see role.service).
 */

export const ANY_IP_PERMISSION = 'access:any-ip';
export const IP_BLOCKED_CODE = 'IP_NOT_ALLOWED';
/** Response header the browser uses to recognise an IP block on an API call. */
export const IP_BLOCKED_HEADER = 'x-ip-restricted';

const CACHE_TTL_MS = 60_000;
const BLOCK_LOG_THROTTLE_MS = 10 * 60_000;

interface Policy {
  enabled: boolean;
  ranges: string[];
}

interface CacheState {
  policy: { value: Policy; expires: number } | null;
  bypass: Map<number, { value: boolean; expires: number }>;
  lastBlockLog: Map<string, number>;
}

// Kept on globalThis so the request proxy and the API routes share one cache.
const globalStore = globalThis as unknown as { __ipRestrictionCache?: CacheState };
function cache(): CacheState {
  if (!globalStore.__ipRestrictionCache) {
    globalStore.__ipRestrictionCache = { policy: null, bypass: new Map(), lastBlockLog: new Map() };
  }
  return globalStore.__ipRestrictionCache;
}

/** Clears every cached answer; the next request reads the database again. */
export function invalidateIpRestrictionCache() {
  const c = cache();
  c.policy = null;
  c.bypass.clear();
}

export async function getPolicy(): Promise<Policy> {
  const c = cache();
  const now = Date.now();
  if (c.policy && c.policy.expires > now) return c.policy.value;
  const [settings, ranges] = await Promise.all([repo.findSettings(), repo.findActiveIpRanges()]);
  const value = { enabled: Boolean(settings?.restrictionEnabled), ranges };
  c.policy = { value, expires: now + CACHE_TTL_MS };
  return value;
}

export function permissionsAllowAnyIp(permissionNames: string[]): boolean {
  return permissionNames.includes('super-admin') || permissionNames.includes(ANY_IP_PERMISSION);
}

/** Whether the user's role, as it is now in the database, may skip the IP list. */
export async function userCanUseAnyIp(uid: number): Promise<boolean> {
  const c = cache();
  const now = Date.now();
  const hit = c.bypass.get(uid);
  if (hit && hit.expires > now) return hit.value;
  const names = await repo.findUserPermissionNames(uid);
  const value = names ? permissionsAllowAnyIp(names) : false;
  c.bypass.set(uid, { value, expires: now + CACHE_TTL_MS });
  return value;
}

export type IpDecision =
  | { allowed: true; reason: 'restriction-off' | 'any-ip-permission' | 'ip-allowed' }
  | { allowed: false; reason: 'ip-not-allowed' | 'ip-unknown' };

/** Pure decision, given everything already looked up. */
export function decideIpAccess(input: {
  policy: Policy;
  canUseAnyIp: boolean;
  ip: string | null;
}): IpDecision {
  if (!input.policy.enabled) return { allowed: true, reason: 'restriction-off' };
  if (input.canUseAnyIp) return { allowed: true, reason: 'any-ip-permission' };
  if (!input.ip) return { allowed: false, reason: 'ip-unknown' };
  if (ipMatchesAny(input.ip, input.policy.ranges)) return { allowed: true, reason: 'ip-allowed' };
  return { allowed: false, reason: 'ip-not-allowed' };
}

/**
 * Full check for a signed-in user. `knownPermissions` (e.g. at sign-in, where
 * they were just loaded) saves a database read.
 */
export async function checkIpAccess(input: {
  uid: number;
  ip: string | null;
  knownPermissions?: string[];
}): Promise<IpDecision> {
  const policy = await getPolicy();
  if (!policy.enabled) return { allowed: true, reason: 'restriction-off' };
  const canUseAnyIp = input.knownPermissions
    ? permissionsAllowAnyIp(input.knownPermissions)
    : await userCanUseAnyIp(input.uid);
  return decideIpAccess({ policy, canUseAnyIp, ip: input.ip });
}

/** Records a refused sign-in or request, at most once per user, IP and stage every 10 minutes. */
export async function logBlocked(entry: {
  userId: number | null;
  username: string | null;
  ip: string | null;
  stage: 'login' | 'request';
  path: string;
}) {
  const c = cache();
  const key = `${entry.userId ?? '-'}|${entry.ip ?? '-'}|${entry.stage}`;
  const now = Date.now();
  const last = c.lastBlockLog.get(key);
  if (last && now - last < BLOCK_LOG_THROTTLE_MS) return;
  c.lastBlockLog.set(key, now);
  try {
    await repo.createBlockLog({
      userId: entry.userId,
      username: entry.username,
      ip: entry.ip ?? 'unknown',
      stage: entry.stage,
      path: entry.path.slice(0, 255),
    });
  } catch (error) {
    // Logging must never break the block itself.
    console.error('Could not record IP block', error);
  }
}

// ─── Settings page ────────────────────────────────────────────

export const BLOCKS_PAGE_SIZE = 10;

export async function getOverview(currentIp: string | null, blocksPage = 1) {
  const page = Number.isInteger(blocksPage) && blocksPage > 0 ? blocksPage : 1;
  const [settings, entries, blocks] = await Promise.all([
    repo.findSettings(),
    repo.findAllowedIps(),
    repo.findBlocksPage(page, BLOCKS_PAGE_SIZE),
  ]);
  const activeRanges = entries.filter((e) => e.isActive).map((e) => e.ipRange);
  return {
    enabled: Boolean(settings?.restrictionEnabled),
    updatedByName: settings?.updatedByName ?? null,
    updatedAt: settings?.updatedAt ?? null,
    currentIp,
    currentIpAllowed: ipMatchesAny(currentIp, activeRanges),
    entries,
    blocks: blocks.rows,
    blocksPage: page,
    blocksTotal: blocks.total,
    blocksTotalPages: Math.max(1, Math.ceil(blocks.total / BLOCKS_PAGE_SIZE)),
  };
}

export async function setRestrictionEnabled(enabled: boolean, userId: number | null, userName: string | null) {
  const saved = await repo.saveRestrictionEnabled(enabled, userId, userName);
  invalidateIpRestrictionCache();
  return saved;
}

export async function addAllowedIp(input: {
  ipRange: string;
  label?: string;
  userId: number | null;
  userName: string | null;
}) {
  const ipRange = canonicalIpRange(input.ipRange ?? '');
  if (!ipRange) {
    throw new Error('Enter a valid IP address (e.g. 103.163.224.78) or range (e.g. 103.163.224.0/24).');
  }
  if (await repo.findAllowedIpByRange(ipRange)) {
    throw new Error(`${ipRange} is already in the list.`);
  }
  const created = await repo.createAllowedIp({
    ipRange,
    label: (input.label ?? '').trim().slice(0, 100),
    createdById: input.userId,
    createdByName: input.userName,
  });
  invalidateIpRestrictionCache();
  return created;
}

export async function updateAllowedIp(allowedIpId: number, data: { label?: string; isActive?: boolean }) {
  if (!(await repo.findAllowedIpById(allowedIpId))) throw new Error('IP entry not found.');
  const update: { label?: string; isActive?: boolean } = {};
  if (typeof data.label === 'string') update.label = data.label.trim().slice(0, 100);
  if (typeof data.isActive === 'boolean') update.isActive = data.isActive;
  const updated = await repo.updateAllowedIp(allowedIpId, update);
  invalidateIpRestrictionCache();
  return updated;
}

export async function removeAllowedIp(allowedIpId: number) {
  if (!(await repo.findAllowedIpById(allowedIpId))) throw new Error('IP entry not found.');
  await repo.deleteAllowedIp(allowedIpId);
  invalidateIpRestrictionCache();
}

export { normalizeIp };
