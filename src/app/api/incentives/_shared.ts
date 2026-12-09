import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '../auth/[...nextauth]/route';
import { canViewAllIncentives, resolveMonthKey } from '../../../service/incentive.service';
import { businessDateKey } from '../../../repository/incentive.repository';

export interface IncentiveRequestContext {
  uid: number;
  name: string | null;
  canViewAll: boolean;
  today: string;
  monthKey: string;
}

/** Resolves the signed-in user and the requested month, or returns an error response. */
export async function getIncentiveContext(
  request: Request,
): Promise<{ ctx: IncentiveRequestContext } | { error: NextResponse }> {
  const session = await getServerSession(authOptions);
  if (!session || !session.user) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  const user = session.user as {
    id?: string;
    name?: string | null;
    nickname?: string | null;
    userPermissions?: string | null;
    roleId?: number | null;
  };
  const uid = Number(user.id);
  if (!uid) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }

  const { searchParams } = new URL(request.url);
  const year = parseInt(searchParams.get('year') || '', 10);
  const month = parseInt(searchParams.get('month') || '', 10);
  const today = businessDateKey();

  return {
    ctx: {
      uid,
      name: user.nickname || user.name || null,
      canViewAll: canViewAllIncentives(user.userPermissions, user.roleId),
      today,
      monthKey: resolveMonthKey(year || undefined, month || undefined, today),
    },
  };
}

export function serverError(error: unknown) {
  const err = error as Error;
  console.error('[incentives]', err);
  return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
}
