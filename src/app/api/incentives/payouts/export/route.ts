import { NextResponse } from 'next/server';
import { getPayoutReport } from '../../../../../service/incentive.service';
import { generatePayoutReportWorkbook } from '../../../../../lib/incentive/excel';
import { getIncentiveContext, serverError } from '../../_shared';

/** Excel report of every payout marked paid in a year (by paid-on date). Managers and admins only. */
export async function GET(request: Request) {
  const result = await getIncentiveContext(request);
  if ('error' in result) return result.error;
  const { ctx } = result;
  if (!ctx.canViewAll) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const yearParam = Number(new URL(request.url).searchParams.get('year'));
  const year = Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100 ? yearParam : Number(ctx.today.slice(0, 4));
  try {
    const rows = await getPayoutReport(year);
    const buffer = await generatePayoutReportWorkbook(year, rows);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="incentive-payouts-${year}.xlsx"`,
      },
    });
  } catch (error) {
    return serverError(error);
  }
}
