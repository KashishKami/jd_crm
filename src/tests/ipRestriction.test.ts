import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  normalizeIp,
  isValidIpOrCidr,
  canonicalIpRange,
  ipMatchesAny,
  getClientIp,
} from '../lib/ip/ipMatch';

vi.mock('../repository/ipRestriction.repository', () => ({
  findSettings: vi.fn(),
  findActiveIpRanges: vi.fn(),
  findUserPermissionNames: vi.fn(),
  createBlockLog: vi.fn(),
  findAllowedIpByRange: vi.fn(),
  createAllowedIp: vi.fn(),
  saveRestrictionEnabled: vi.fn(),
  findAllowedIps: vi.fn(),
  findBlocksPage: vi.fn(),
}));

import * as repo from '../repository/ipRestriction.repository';
import {
  decideIpAccess,
  checkIpAccess,
  invalidateIpRestrictionCache,
  permissionsAllowAnyIp,
  addAllowedIp,
  setRestrictionEnabled,
  logBlocked,
  getOverview,
} from '../service/ipRestriction.service';

const OFFICE = '103.163.224.78';

describe('IP matching', () => {
  it('normalizes addresses', () => {
    expect(normalizeIp(' 103.163.224.78 ')).toBe(OFFICE);
    expect(normalizeIp('::ffff:103.163.224.78')).toBe(OFFICE);
    expect(normalizeIp('103.163.224.78:51234')).toBe(OFFICE);
    expect(normalizeIp('[2401:4900::1]:443')).toBe('2401:4900::1');
    expect(normalizeIp('not-an-ip')).toBeNull();
    expect(normalizeIp('')).toBeNull();
  });

  it('validates single addresses and CIDR ranges', () => {
    expect(isValidIpOrCidr(OFFICE)).toBe(true);
    expect(isValidIpOrCidr('103.163.224.0/24')).toBe(true);
    expect(isValidIpOrCidr('2401:4900::/32')).toBe(true);
    expect(isValidIpOrCidr('103.163.224.0/33')).toBe(false);
    expect(isValidIpOrCidr('999.1.1.1')).toBe(false);
    expect(isValidIpOrCidr('1.2.3.4/24/1')).toBe(false);
    expect(canonicalIpRange('::ffff:103.163.224.78')).toBe(OFFICE);
  });

  it('matches exact addresses and ranges', () => {
    expect(ipMatchesAny(OFFICE, [OFFICE])).toBe(true);
    expect(ipMatchesAny('103.163.224.79', [OFFICE])).toBe(false);
    expect(ipMatchesAny('103.163.224.200', ['103.163.224.0/24'])).toBe(true);
    expect(ipMatchesAny('103.163.225.1', ['103.163.224.0/24'])).toBe(false);
    expect(ipMatchesAny('::ffff:103.163.224.78', [OFFICE])).toBe(true);
    expect(ipMatchesAny('2401:4900::5', ['2401:4900::/32'])).toBe(true);
    expect(ipMatchesAny(OFFICE, [])).toBe(false);
    expect(ipMatchesAny(null, [OFFICE])).toBe(false);
    expect(ipMatchesAny(OFFICE, ['garbage', OFFICE])).toBe(true);
  });

  it('reads the visitor IP from X-Real-Ip first, then the last X-Forwarded-For entry', () => {
    expect(getClientIp(new Headers({ 'x-real-ip': OFFICE, 'x-forwarded-for': '1.1.1.1' }))).toBe(OFFICE);
    // A visitor can put anything at the front of X-Forwarded-For; the nearest proxy appends the real one.
    expect(getClientIp(new Headers({ 'x-forwarded-for': `${OFFICE}, 49.36.10.20` }))).toBe('49.36.10.20');
    expect(getClientIp({ 'x-forwarded-for': '49.36.10.20' })).toBe('49.36.10.20');
    expect(getClientIp(new Headers())).toBeNull();
  });
});

describe('IP access decision', () => {
  const on = { enabled: true, ranges: [OFFICE] };

  it('lets everyone in while the switch is off', () => {
    expect(decideIpAccess({ policy: { enabled: false, ranges: [] }, canUseAnyIp: false, ip: '8.8.8.8' }))
      .toEqual({ allowed: true, reason: 'restriction-off' });
  });

  it('lets users with access:any-ip in from anywhere', () => {
    expect(decideIpAccess({ policy: on, canUseAnyIp: true, ip: '8.8.8.8' }).allowed).toBe(true);
    expect(decideIpAccess({ policy: on, canUseAnyIp: true, ip: null }).allowed).toBe(true);
  });

  it('limits everyone else to the allowed list', () => {
    expect(decideIpAccess({ policy: on, canUseAnyIp: false, ip: OFFICE }))
      .toEqual({ allowed: true, reason: 'ip-allowed' });
    expect(decideIpAccess({ policy: on, canUseAnyIp: false, ip: '8.8.8.8' }))
      .toEqual({ allowed: false, reason: 'ip-not-allowed' });
    expect(decideIpAccess({ policy: on, canUseAnyIp: false, ip: null }))
      .toEqual({ allowed: false, reason: 'ip-unknown' });
  });

  it('blocks everyone without the permission when the list is empty', () => {
    expect(decideIpAccess({ policy: { enabled: true, ranges: [] }, canUseAnyIp: false, ip: OFFICE }).allowed).toBe(false);
  });

  it('treats super-admin and access:any-ip as allowed anywhere', () => {
    expect(permissionsAllowAnyIp(['super-admin'])).toBe(true);
    expect(permissionsAllowAnyIp(['orders:view', 'access:any-ip'])).toBe(true);
    expect(permissionsAllowAnyIp(['orders:view'])).toBe(false);
  });
});

describe('IP restriction service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateIpRestrictionCache();
    vi.mocked(repo.findSettings).mockResolvedValue({ restrictionEnabled: true } as never);
    vi.mocked(repo.findActiveIpRanges).mockResolvedValue([OFFICE]);
  });

  it('reads the role permissions fresh from the database', async () => {
    vi.mocked(repo.findUserPermissionNames).mockResolvedValue(['orders:view']);
    expect((await checkIpAccess({ uid: 5, ip: '8.8.8.8' })).allowed).toBe(false);
    expect((await checkIpAccess({ uid: 5, ip: OFFICE })).allowed).toBe(true);
    // Second call within a minute uses the cache.
    expect(repo.findUserPermissionNames).toHaveBeenCalledTimes(1);
  });

  it('applies a role change straight away once the cache is cleared', async () => {
    vi.mocked(repo.findUserPermissionNames).mockResolvedValue(['orders:view']);
    expect((await checkIpAccess({ uid: 6, ip: '8.8.8.8' })).allowed).toBe(false);
    vi.mocked(repo.findUserPermissionNames).mockResolvedValue(['orders:view', 'access:any-ip']);
    invalidateIpRestrictionCache();
    expect((await checkIpAccess({ uid: 6, ip: '8.8.8.8' })).allowed).toBe(true);
  });

  it('does not look up the user while the switch is off', async () => {
    vi.mocked(repo.findSettings).mockResolvedValue({ restrictionEnabled: false } as never);
    expect((await checkIpAccess({ uid: 7, ip: '8.8.8.8' })).allowed).toBe(true);
    expect(repo.findUserPermissionNames).not.toHaveBeenCalled();
  });

  it('uses the permissions already loaded at sign-in', async () => {
    expect((await checkIpAccess({ uid: 8, ip: '8.8.8.8', knownPermissions: ['super-admin'] })).allowed).toBe(true);
    expect(repo.findUserPermissionNames).not.toHaveBeenCalled();
  });

  it('picks up a switch change immediately', async () => {
    vi.mocked(repo.findUserPermissionNames).mockResolvedValue([]);
    expect((await checkIpAccess({ uid: 9, ip: '8.8.8.8' })).allowed).toBe(false);
    vi.mocked(repo.saveRestrictionEnabled).mockResolvedValue({ restrictionEnabled: false } as never);
    vi.mocked(repo.findSettings).mockResolvedValue({ restrictionEnabled: false } as never);
    await setRestrictionEnabled(false, 1, 'Admin');
    expect((await checkIpAccess({ uid: 9, ip: '8.8.8.8' })).allowed).toBe(true);
  });

  it('rejects invalid and duplicate IPs', async () => {
    await expect(addAllowedIp({ ipRange: 'abc', userId: 1, userName: 'Admin' })).rejects.toThrow(/valid IP/);
    vi.mocked(repo.findAllowedIpByRange).mockResolvedValue({ allowedIpId: 1 } as never);
    await expect(addAllowedIp({ ipRange: OFFICE, userId: 1, userName: 'Admin' })).rejects.toThrow(/already/);
  });

  it('records a repeated block only once per 10 minutes', async () => {
    const entry = { userId: 42, username: 'agent', ip: '8.8.4.4', stage: 'request' as const, path: '/orders' };
    await logBlocked(entry);
    await logBlocked(entry);
    expect(repo.createBlockLog).toHaveBeenCalledTimes(1);
  });

  it('pages the blocked attempts 10 at a time', async () => {
    vi.mocked(repo.findAllowedIps).mockResolvedValue([] as never);
    vi.mocked(repo.findBlocksPage).mockResolvedValue({ rows: [], total: 23 } as never);
    const overview = await getOverview(OFFICE, 3);
    expect(repo.findBlocksPage).toHaveBeenCalledWith(3, 10);
    expect(overview.blocksPage).toBe(3);
    expect(overview.blocksTotalPages).toBe(3);
    await getOverview(OFFICE, -2);
    expect(repo.findBlocksPage).toHaveBeenLastCalledWith(1, 10);
  });
});
