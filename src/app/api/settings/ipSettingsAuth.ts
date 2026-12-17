import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '../auth/[...nextauth]/route';
import { hasPermission } from '../../../service/permission.service';

/** Allowed IP settings are Super Admin only. Returns the session user or an error response. */
export async function requireSuperAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  if (!hasPermission(session.user.userPermissions, 'super-admin')) {
    return { error: NextResponse.json({ error: 'Forbidden: Super Admin only' }, { status: 403 }) };
  }
  const user = session.user as { id?: string; nickname?: string; name?: string | null };
  return {
    userId: user.id ? Number(user.id) : null,
    userName: user.nickname || user.name || null,
  };
}
