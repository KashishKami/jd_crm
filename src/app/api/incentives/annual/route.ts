import { NextResponse } from 'next/server';
import { getIncentiveAnnualSummary } from '../../../../service/incentive.service';
import { getIncentiveContext, serverError } from '../_shared';

/** Net incentive per agent per month for a year. Managers and admins only. */
export async function GET(request: Request) {
  const result = await getIncentiveContext(request);
  if ('error' in result) return result.error;
  const { ctx } = result;
  if (!ctx.canViewAll) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const year = parseInt(new URL(request.url).searchParams.get('year') || '', 10) || Number(ctx.today.slice(0, 4));
  try {
    const data = await getIncentiveAnnualSummary(year, ctx.today);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return serverError(error);
  }
}
