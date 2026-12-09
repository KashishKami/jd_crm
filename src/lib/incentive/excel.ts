import ExcelJS from 'exceljs';
import type { IncentiveMonthEntry, PayoutReportRow } from '../../service/incentive.service';
import { getMonthWeeks, getPayoutDates, parseMonthKey } from './engine';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const USD = '$#,##0.00';
const INR = '"Rs."#,##0.00';

function label(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.height = 32;
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  });
}

/**
 * Workbook laid out like the old incentive calculator: a summary (payout) sheet,
 * a daily sales grid, the weekly breakdown and the refund / chargeback log.
 */
export async function generateIncentiveWorkbook(monthKey: string, entries: IncentiveMonthEntry[]): Promise<Buffer> {
  const { year, month } = parseMonthKey(monthKey);
  const title = `${MONTHS[month - 1]} ${year}`;
  const payouts = getPayoutDates(monthKey);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'JD CRM';
  wb.created = new Date();

  // ── Summary ───────────────────────────────────────────────────────────────
  const summary = wb.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 3 }] });
  summary.addRow([`${title} — Sales incentives`]).font = { bold: true, size: 14 };
  summary.addRow([`Payout dates: daily + weekly ${label(payouts.dailyWeekly)} · monthly ${label(payouts.monthly)}`]);
  const head = summary.addRow([
    'Agent', 'Team', 'Gross score ($)', 'Refunds / CB ($)', 'Adjusted score ($)', 'Status', 'Rate (Rs./$)',
    'Daily inc (Rs.)', 'Weekly inc (Rs.)', `Daily + weekly payable ${label(payouts.dailyWeekly)}`, 'Clawback recovered (Rs.)',
    'Daily + weekly net (Rs.)', `Monthly inc ${label(payouts.monthly)}`, 'Total payout (Rs.)', 'Clawback raised (Rs.)',
    'Daily + weekly paid on', 'Monthly paid on',
  ]);
  styleHeader(head);
  for (const e of entries) {
    const m = e.month;
    summary.addRow([
      e.agent.displayName,
      e.agent.teamName ?? '',
      m.grossUsd,
      m.deductedUsd,
      m.adjustedUsd,
      m.eligible ? 'ELIGIBLE' : 'DISQUALIFIED',
      m.ratePerUsd,
      m.dailyInr,
      m.weeklyInr,
      m.dailyWeeklyPayableInr,
      e.ledger.recoveredInr,
      e.ledger.dailyWeeklyNetInr,
      m.monthlyPayableInr,
      e.ledger.totalNetInr,
      m.clawback?.amountInr ?? 0,
      m.dailyWeeklyPaid ? m.dailyWeeklyPaid.paidOn : 'Not marked',
      m.monthlyPaid ? m.monthlyPaid.paidOn : 'Not marked',
    ]);
  }
  const totalRow = summary.addRow([
    'TOTAL', '',
    ...[3, 4, 5].map((c) => ({ formula: `SUM(${col(c)}4:${col(c)}${3 + entries.length})` })),
    '', '',
    ...[8, 9, 10, 11, 12, 13, 14, 15].map((c) => ({ formula: `SUM(${col(c)}4:${col(c)}${3 + entries.length})` })),
  ]);
  totalRow.font = { bold: true };
  [3, 4, 5].forEach((c) => (summary.getColumn(c).numFmt = USD));
  [8, 9, 10, 11, 12, 13, 14, 15].forEach((c) => (summary.getColumn(c).numFmt = INR));
  summary.getColumn(1).width = 24;
  summary.getColumn(2).width = 14;
  for (let c = 3; c <= 17; c++) summary.getColumn(c).width = 16;

  // ── Daily sales ───────────────────────────────────────────────────────────
  const days = entries[0]?.month.days.map((d) => d.date) ?? [];
  const daily = wb.addWorksheet('Daily sales', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  styleHeader(daily.addRow(['Agent', ...days.map((d) => `${MONTHS[month - 1]} ${Number(d.slice(8))}`), 'Total ($)', 'Daily inc (Rs.)']));
  for (const e of entries) {
    daily.addRow([
      e.agent.displayName,
      ...e.month.days.map((d) => (d.salesUsd ? d.salesUsd : null)),
      e.month.grossUsd,
      e.month.dailyInr,
    ]);
  }
  daily.getColumn(1).width = 24;
  for (let c = 2; c <= days.length + 2; c++) {
    daily.getColumn(c).width = 11;
    daily.getColumn(c).numFmt = USD;
  }
  daily.getColumn(days.length + 3).numFmt = INR;
  daily.getColumn(days.length + 3).width = 14;

  // ── Weekly ────────────────────────────────────────────────────────────────
  const weeks = getMonthWeeks(year, month);
  const weekly = wb.addWorksheet('Weekly');
  styleHeader(
    weekly.addRow([
      'Agent',
      ...weeks.flatMap((w) => [`${w.label} sales ($) ${label(w.start)}–${label(w.end)}`, `${w.label} inc (Rs.)`]),
      'Total weekly (Rs.)',
    ]),
  );
  for (const e of entries) {
    weekly.addRow([e.agent.displayName, ...e.month.weeks.flatMap((w) => [w.salesUsd, w.incentiveInr]), e.month.weeklyInr]);
  }
  weekly.getColumn(1).width = 24;
  weeks.forEach((_, i) => {
    weekly.getColumn(2 + i * 2).numFmt = USD;
    weekly.getColumn(3 + i * 2).numFmt = INR;
    weekly.getColumn(2 + i * 2).width = 18;
    weekly.getColumn(3 + i * 2).width = 13;
  });
  weekly.getColumn(2 + weeks.length * 2).numFmt = INR;
  weekly.getColumn(2 + weeks.length * 2).width = 16;

  // ── Refund / chargeback log ───────────────────────────────────────────────
  const refunds = wb.addWorksheet('Refunds & CB');
  styleHeader(refunds.addRow(['Agent', 'Order', 'Sale date', 'Refund / CB date', 'Type', 'Amount ($)', 'Effect']));
  const effect: Record<string, string> = {
    deducted: 'Deducted',
    'after-window': 'After window — safe',
    'no-date': 'No refund date — skipped',
    'not-yet': 'Not yet',
  };
  for (const e of entries) {
    for (const d of e.month.deductions) {
      refunds.addRow([
        e.agent.displayName,
        d.orderId,
        label(d.saleDate),
        d.date ? label(d.date) : '',
        d.type,
        d.amountUsd,
        effect[d.treatment],
      ]);
    }
  }
  refunds.getColumn(6).numFmt = USD;
  [24, 10, 14, 16, 16, 14, 26].forEach((w, i) => (refunds.getColumn(i + 1).width = w));

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function col(n: number): string {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Payout report for accounts: every payout marked paid in a year. */
export async function generatePayoutReportWorkbook(year: number, rows: PayoutReportRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'JD CRM';
  wb.created = new Date();
  const sheet = wb.addWorksheet('Payouts', { views: [{ state: 'frozen', ySplit: 3 }] });
  sheet.addRow([`Incentive payouts marked paid in ${year}`]).font = { bold: true, size: 14 };
  sheet.addRow([`${rows.length} payout${rows.length === 1 ? '' : 's'} · generated ${label(new Date().toISOString().slice(0, 10))}`]);
  styleHeader(
    sheet.addRow([
      'Paid on', 'Agent', 'Team', 'Sales month', 'Payout', 'Adjusted score ($)', 'Earned (Rs.)', 'Clawback recovered (Rs.)', 'Amount paid (Rs.)', 'Marked by',
    ]),
  );
  for (const r of rows) {
    const [y, m] = r.monthKey.split('-').map(Number);
    sheet.addRow([
      label(r.paidOn),
      r.agent.displayName,
      r.agent.teamName ?? '',
      `${MONTHS[m - 1]} ${y}`,
      r.kind === 'daily-weekly' ? 'Daily + weekly' : 'Monthly',
      r.adjustedUsd,
      r.grossInr,
      r.recoveredInr,
      r.amountInr,
      r.markedByName ?? '',
    ]);
  }
  const total = sheet.addRow([
    'Total', '', '', '', '', '',
    rows.reduce((s, r) => s + r.grossInr, 0),
    rows.reduce((s, r) => s + r.recoveredInr, 0),
    rows.reduce((s, r) => s + r.amountInr, 0),
    '',
  ]);
  total.font = { bold: true };
  sheet.getColumn(6).numFmt = USD;
  [7, 8, 9].forEach((c) => (sheet.getColumn(c).numFmt = INR));
  [13, 20, 12, 12, 15, 16, 14, 18, 16, 18].forEach((w, i) => (sheet.getColumn(i + 1).width = w));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
