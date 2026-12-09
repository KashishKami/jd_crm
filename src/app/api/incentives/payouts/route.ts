import { NextResponse } from 'next/server';
import {
  IncentivePayoutError,
  markPayoutsPaid,
  unmarkPayoutPaid,
} from '../../../../service/incentive.service';
import type { PayoutKind } from '../../../../lib/incentive/engine';
import { getIncentiveContext, serverError } from '../_shared';

const KINDS: PayoutKind[] = ['daily-weekly', 'monthly'];

function parseKind(value: unknown): PayoutKind | null {
  return KINDS.includes(value as PayoutKind) ? (value as PayoutKind) : null;
}

/** The month must be named explicitly: never default to the current one when writing. */
function monthMissing(request: Request, monthKey: string) {
  const { searchParams } = new URL(request.url);
  const y = Number(searchParams.get('year'));
  const m = Number(searchParams.get('month'));
  return !y || !m || `${y}-${String(m).padStart(2, '0')}` !== monthKey;
}

function payoutError(error: unknown) {
  if (error instanceof IncentivePayoutError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return serverError(error);
}

/**
 * Marks a month's payout as paid. Managers and admins only.
 * Query: year, month. Body: { kind, agentIds?: number[], expectedInr?: number }.
 * Without agentIds, every agent with that payout due is marked.
 */
export async function POST(request: Request) {
  const result = await getIncentiveContext(request);
  if ('error' in result) return result.error;
  const { ctx } = result;
  if (!ctx.canViewAll) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (monthMissing(request, ctx.monthKey)) {
    return NextResponse.json({ error: 'A valid year and month are required' }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const kind = parseKind(body?.kind);
  if (!kind) {
    return NextResponse.json({ error: 'kind must be daily-weekly or monthly' }, { status: 400 });
  }
  let agentIds: number[] | undefined;
  if (body?.agentIds !== undefined) {
    if (!Array.isArray(body.agentIds) || body.agentIds.length === 0 || !body.agentIds.every((id: unknown) => Number.isInteger(id) && (id as number) > 0)) {
      return NextResponse.json({ error: 'agentIds must be a list of agent ids' }, { status: 400 });
    }
    agentIds = body.agentIds;
  }
  const expectedInr = typeof body?.expectedInr === 'number' && Number.isFinite(body.expectedInr) ? body.expectedInr : undefined;

  try {
    const data = await markPayoutsPaid({
      monthKey: ctx.monthKey,
      kind,
      agentIds,
      expectedInr,
      asOf: ctx.today,
      markedById: ctx.uid,
      markedByName: ctx.name,
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return payoutError(error);
  }
}

/** Undoes "mark paid" for one agent. Query: year, month, agentId, kind. */
export async function DELETE(request: Request) {
  const result = await getIncentiveContext(request);
  if ('error' in result) return result.error;
  const { ctx } = result;
  if (!ctx.canViewAll) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (monthMissing(request, ctx.monthKey)) {
    return NextResponse.json({ error: 'A valid year and month are required' }, { status: 400 });
  }
  const { searchParams } = new URL(request.url);
  const agentId = parseInt(searchParams.get('agentId') || '', 10);
  const kind = parseKind(searchParams.get('kind'));
  if (!agentId || !kind) {
    return NextResponse.json({ error: 'agentId and kind are required' }, { status: 400 });
  }
  try {
    await unmarkPayoutPaid(agentId, ctx.monthKey, kind);
    return NextResponse.json({ success: true });
  } catch (error) {
    return payoutError(error);
  }
}
