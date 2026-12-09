import { NextResponse } from 'next/server';
import { getIncentiveOverview } from '../../../service/incentive.service';
import { getIncentiveContext, serverError } from './_shared';

/** All sales agents' incentives for a month. Managers and admins only. */
export async function GET(request: Request) {
  const result = await getIncentiveContext(request);
  if ('error' in result) return result.error;
  const { ctx } = result;
  if (!ctx.canViewAll) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    const data = await getIncentiveOverview(ctx.monthKey, ctx.today);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return serverError(error);
  }
}
