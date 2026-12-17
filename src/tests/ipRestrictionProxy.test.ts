import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next-auth/jwt', () => ({ getToken: vi.fn() }));
vi.mock('../service/ipRestriction.service', () => ({
  checkIpAccess: vi.fn(),
  logBlocked: vi.fn(),
  IP_BLOCKED_CODE: 'IP_NOT_ALLOWED',
  IP_BLOCKED_HEADER: 'x-ip-restricted',
}));

import { getToken } from 'next-auth/jwt';
import { checkIpAccess, logBlocked } from '../service/ipRestriction.service';
import { middlewareHandler } from '../proxy';

const agentToken = { uid: '12', nickname: 'agent', userPermissions: 'orders:view' };

function request(path: string, ip = '49.36.10.20') {
  return new NextRequest(`http://localhost:3080${path}`, { headers: { 'x-real-ip': ip } });
}

describe('IP restriction on every request', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getToken).mockResolvedValue(agentToken as never);
  });

  it('sends a blocked page request to /ip-restricted', async () => {
    vi.mocked(checkIpAccess).mockResolvedValue({ allowed: false, reason: 'ip-not-allowed' });
    const res = await middlewareHandler(request('/orders'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3080/ip-restricted');
    expect(checkIpAccess).toHaveBeenCalledWith({ uid: 12, ip: '49.36.10.20' });
    expect(logBlocked).toHaveBeenCalledWith(expect.objectContaining({ userId: 12, stage: 'request', path: '/orders' }));
  });

  it('answers a blocked API call with 403 and the IP header', async () => {
    vi.mocked(checkIpAccess).mockResolvedValue({ allowed: false, reason: 'ip-not-allowed' });
    const res = await middlewareHandler(request('/api/orders'));
    expect(res.status).toBe(403);
    expect(res.headers.get('x-ip-restricted')).toBe('1');
    const body = await res.json();
    expect(body.code).toBe('IP_NOT_ALLOWED');
    expect(body.ip).toBe('49.36.10.20');
  });

  it('lets an allowed request continue to the normal permission checks', async () => {
    vi.mocked(checkIpAccess).mockResolvedValue({ allowed: true, reason: 'ip-allowed' });
    const res = await middlewareHandler(request('/orders', '103.163.224.78'));
    expect(res.headers.get('location')).toBeNull();
    expect(res.status).toBe(200);
  });

  it('still lets Super Admin in if the check itself fails', async () => {
    vi.mocked(getToken).mockResolvedValue({ uid: '1', userPermissions: 'super-admin' } as never);
    vi.mocked(checkIpAccess).mockRejectedValue(new Error('db down'));
    const res = await middlewareHandler(request('/'));
    expect(res.headers.get('location')).toBeNull();
  });

  it('blocks other users if the check itself fails', async () => {
    vi.mocked(checkIpAccess).mockRejectedValue(new Error('db down'));
    const res = await middlewareHandler(request('/'));
    expect(res.headers.get('location')).toBe('http://localhost:3080/ip-restricted');
  });
});
