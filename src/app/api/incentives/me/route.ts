import { NextResponse } from 'next/server';
import { getAgentIncentiveDetail } from '../../../../service/incentive.service';
import { getIncentiveContext, serverError } from '../_shared';

/** The signed-in user's own incentives. Always scoped to the session user. */
export async function GET(request: Request) {
  const result = await getIncentiveContext(request);
  if ('error' in result) return result.error;
  const { ctx } = result;
  try {
    const data = await getAgentIncentiveDetail(ctx.uid, ctx.monthKey, ctx.today);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return serverError(error);
  }
}
