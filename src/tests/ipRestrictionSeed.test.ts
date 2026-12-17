import { describe, it, expect } from 'vitest';
import { prisma } from '../lib/db';

describe('IP restriction seeding', () => {
  it('gives access:any-ip to Super Admin only', async () => {
    const permission = await prisma.crmPermissions.findFirst({
      where: { permissionName: 'access:any-ip' },
      include: { roles: { include: { role: true } } },
    });
    expect(permission).not.toBeNull();
    const roleNames = permission!.roles.map((rp) => rp.role.roleName);
    expect(roleNames).toEqual(['Super Admin']);
  });
});
