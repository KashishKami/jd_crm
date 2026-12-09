import { NextResponse } from 'next/server';
import { getAgentIncentiveDetail } from '../../../../../service/incentive.service';
import { getIncentiveContext, serverError } from '../../_shared';

/** One agent's incentives. Managers and admins, or the agent themself. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const result = await getIncentiveContext(request);
  if ('error' in result) return result.error;
  const { ctx } = result;
  const { id } = await params;
  const agentId = parseInt(id, 10);
  if (!agentId) {
    return NextResponse.json({ error: 'Invalid agent id' }, { status: 400 });
  }
  if (!ctx.canViewAll && agentId !== ctx.uid) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    const data = await getAgentIncentiveDetail(agentId, ctx.monthKey, ctx.today);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return serverError(error);
  }
}
