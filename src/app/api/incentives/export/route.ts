import { NextResponse } from 'next/server';
import { getIncentiveMonthEntries } from '../../../../service/incentive.service';
import { generateIncentiveWorkbook } from '../../../../lib/incentive/excel';
import { getIncentiveContext, serverError } from '../_shared';

/** Excel workbook of all agents' incentives for a month. Managers and admins only. */
export async function GET(request: Request) {
  const result = await getIncentiveContext(request);
  if ('error' in result) return result.error;
  const { ctx } = result;
  if (!ctx.canViewAll) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    const entries = await getIncentiveMonthEntries(ctx.monthKey, ctx.today);
    const buffer = await generateIncentiveWorkbook(ctx.monthKey, entries);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="incentives-${ctx.monthKey}.xlsx"`,
      },
    });
  } catch (error) {
    return serverError(error);
  }
}
