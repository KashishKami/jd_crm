import { prisma } from '../lib/db';

export async function findSettings() {
  return prisma.crmIpSettings.findUnique({ where: { id: 1 } });
}

export async function saveRestrictionEnabled(enabled: boolean, userId: number | null, userName: string | null) {
  const data = {
    restrictionEnabled: enabled,
    updatedById: userId,
    updatedByName: userName,
    updatedAt: new Date(),
  };
  return prisma.crmIpSettings.upsert({
    where: { id: 1 },
    update: data,
    create: { id: 1, ...data },
  });
}

export async function findAllowedIps() {
  return prisma.crmAllowedIps.findMany({ orderBy: { createdAt: 'asc' } });
}

export async function findActiveIpRanges(): Promise<string[]> {
  const rows = await prisma.crmAllowedIps.findMany({
    where: { isActive: true },
    select: { ipRange: true },
  });
  return rows.map((r) => r.ipRange);
}

export async function findAllowedIpByRange(ipRange: string) {
  return prisma.crmAllowedIps.findUnique({ where: { ipRange } });
}

export async function findAllowedIpById(allowedIpId: number) {
  return prisma.crmAllowedIps.findUnique({ where: { allowedIpId } });
}

export async function createAllowedIp(data: {
  ipRange: string;
  label: string;
  createdById: number | null;
  createdByName: string | null;
}) {
  return prisma.crmAllowedIps.create({ data });
}

export async function updateAllowedIp(allowedIpId: number, data: { label?: string; isActive?: boolean }) {
  return prisma.crmAllowedIps.update({ where: { allowedIpId }, data });
}

export async function deleteAllowedIp(allowedIpId: number) {
  return prisma.crmAllowedIps.delete({ where: { allowedIpId } });
}

/** Permission names of the user's current role, read fresh from the database. */
export async function findUserPermissionNames(uid: number): Promise<string[] | null> {
  const user = await prisma.users.findUnique({
    where: { uid },
    select: {
      role: {
        select: {
          permissions: { select: { permission: { select: { permissionName: true } } } },
        },
      },
    },
  });
  if (!user) return null;
  return (user.role?.permissions ?? [])
    .map((rp) => rp.permission?.permissionName)
    .filter((name): name is string => Boolean(name));
}

export async function createBlockLog(data: {
  userId: number | null;
  username: string | null;
  ip: string;
  stage: 'login' | 'request';
  path: string;
}) {
  return prisma.crmIpBlockLog.create({ data });
}

/** One page of blocked attempts, newest first. */
export async function findBlocksPage(page: number, pageSize: number) {
  const [rows, total] = await Promise.all([
    prisma.crmIpBlockLog.findMany({
      orderBy: [{ createdAt: 'desc' }, { blockId: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.crmIpBlockLog.count(),
  ]);
  return { rows, total };
}
