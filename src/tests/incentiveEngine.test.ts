import { describe, it, expect } from 'vitest';
import {
  calculateAgentMonth,
  buildPayoutLedger,
  dailyIncentiveInr,
  weeklyIncentiveInr,
  monthlyRatePerUsd,
  getMonthWeeks,
  getPayoutDates,
  nextDailyWeeklyPayoutAfter,
  paidOnWhenMarked,
  IncentiveOrderInput,
  PayoutRecord,
} from '../lib/incentive/engine';
import { settledBeforeTracking, PAYOUT_TRACKING_FROM } from '../lib/incentive/rules';

let nextId = 1;
function sale(
  saleDate: string,
  profitUsd: number,
  extra: Partial<IncentiveOrderInput> = {},
): IncentiveOrderInput {
  return {
    orderId: nextId++,
    agentId: 7,
    saleDate,
    profitUsd,
    saleStatus: '1',
    refundUsd: 0,
    refundDate: null,
    ...extra,
  };
}

/** One sale per day from a { day: amount } map (as entered in the Excel sheet). */
function salesFromSheet(monthKey: string, days: Record<string, number>): IncentiveOrderInput[] {
  return Object.entries(days).map(([d, amt]) => sale(`${monthKey}-${d.padStart(2, '0')}`, amt));
}

describe('incentive tiers', () => {
  it('daily tiers use the day total', () => {
    expect(dailyIncentiveInr(0)).toBe(0);
    expect(dailyIncentiveInr(349.99)).toBe(0);
    expect(dailyIncentiveInr(350)).toBe(300);
    expect(dailyIncentiveInr(500)).toBe(500);
    expect(dailyIncentiveInr(699.99)).toBe(500);
    expect(dailyIncentiveInr(700)).toBe(1000);
    expect(dailyIncentiveInr(1000)).toBe(1500);
    expect(dailyIncentiveInr(1500)).toBe(2500);
    expect(dailyIncentiveInr(2500)).toBe(4000);
    expect(dailyIncentiveInr(9000)).toBe(4000);
  });

  it('weekly tiers use the week total', () => {
    expect(weeklyIncentiveInr(1999.99)).toBe(0);
    expect(weeklyIncentiveInr(2000)).toBe(3000);
    expect(weeklyIncentiveInr(3000)).toBe(4500);
    expect(weeklyIncentiveInr(4000)).toBe(7000);
    expect(weeklyIncentiveInr(5000)).toBe(9000);
    expect(weeklyIncentiveInr(6000)).toBe(12000);
    expect(weeklyIncentiveInr(20000)).toBe(12000);
  });

  it('monthly rate slabs start just above each boundary', () => {
    expect(monthlyRatePerUsd(4999.99)).toBe(0);
    expect(monthlyRatePerUsd(5000)).toBe(2);
    expect(monthlyRatePerUsd(7000)).toBe(2);
    expect(monthlyRatePerUsd(7000.01)).toBe(3);
    expect(monthlyRatePerUsd(7000.75)).toBe(3);
    expect(monthlyRatePerUsd(8000)).toBe(3);
    expect(monthlyRatePerUsd(8000.5)).toBe(4);
    expect(monthlyRatePerUsd(10000)).toBe(4);
    expect(monthlyRatePerUsd(10001)).toBe(5);
    expect(monthlyRatePerUsd(12500)).toBe(5);
    expect(monthlyRatePerUsd(12501)).toBe(5.5);
    expect(monthlyRatePerUsd(15000)).toBe(5.5);
    expect(monthlyRatePerUsd(15000.01)).toBe(6);
  });
});

describe('weeks and payout dates', () => {
  it('gives a Sunday the 1st to the previous month\'s week (Nov 2026)', () => {
    const weeks = getMonthWeeks(2026, 11);
    expect(weeks.map((w) => `${w.label}:${w.start}..${w.end}`)).toEqual([
      'W1:2026-11-02..2026-11-08',
      'W2:2026-11-09..2026-11-15',
      'W3:2026-11-16..2026-11-22',
      'W4:2026-11-23..2026-11-29',
    ]);
    // 26 Oct – 1 Nov has 6 days in October
    const oct = getMonthWeeks(2026, 10);
    expect(oct[oct.length - 1]).toMatchObject({ start: '2026-10-26', end: '2026-11-01' });
  });

  it('gives a split week to the month with 4 or more of its days', () => {
    // Oct 2026 starts on a Thursday: 28 Sep – 4 Oct has 4 days in October
    expect(getMonthWeeks(2026, 10)[0]).toMatchObject({ start: '2026-09-28', end: '2026-10-04' });
    expect(getMonthWeeks(2026, 9).map((w) => w.end)).not.toContain('2026-10-04');
    // Dec 2026 ends on a Thursday: 28 Dec – 3 Jan stays in December
    const dec = getMonthWeeks(2026, 12);
    expect(dec[dec.length - 1]).toMatchObject({ start: '2026-12-28', end: '2027-01-03' });
    expect(getMonthWeeks(2027, 1)[0]).toMatchObject({ start: '2027-01-04' });
  });

  it('puts every day of a year in exactly one month\'s week', () => {
    const seen = new Map<string, number>();
    for (let m = 1; m <= 12; m++) for (const w of getMonthWeeks(2026, m)) for (const d of w.days) seen.set(d, (seen.get(d) || 0) + 1);
    for (let d = '2026-01-05'; d <= '2026-12-27'; ) {
      expect(seen.get(d)).toBe(1);
      const [y, mo, da] = d.split('-').map(Number);
      d = new Date(Date.UTC(y, mo - 1, da + 1)).toISOString().slice(0, 10);
    }
  });

  it('counts the neighbouring month\'s sales in a split week, only for the weekly', () => {
    // 30 Sep (Wed) and 2 Oct (Fri) are in the week 28 Sep – 4 Oct, which belongs to October
    const orders = [sale('2026-09-30', 1500), sale('2026-10-02', 600), sale('2026-10-12', 5000)];
    const oct = calculateAgentMonth(7, '2026-10', orders, '2026-12-01');
    expect(oct.weeks[0]).toMatchObject({ salesUsd: 2100, otherMonthUsd: 1500, incentiveInr: 3000 });
    expect(oct.grossUsd).toBe(5600);
    const sep = calculateAgentMonth(7, '2026-09', orders, '2026-12-01');
    expect(sep.grossUsd).toBe(1500);
    expect(sep.weeks.reduce((s, w) => s + w.salesUsd, 0)).toBe(0);
    expect(sep.days.find((d) => d.date === '2026-09-30')?.incentiveInr).toBe(2500);
  });

  it('keeps a month in progress until its last week ends', () => {
    expect(calculateAgentMonth(7, '2026-12', [], '2027-01-03').phase).toBe('in-progress');
    expect(calculateAgentMonth(7, '2026-12', [], '2027-01-04').phase).toBe('awaiting-daily-weekly-payout');
    expect(calculateAgentMonth(7, '2026-12', [], '2027-01-04').periodEnd).toBe('2027-01-03');
  });

  it('pays daily + weekly on the 20th next month and monthly on the 30th two months later', () => {
    expect(getPayoutDates('2026-01')).toEqual({ dailyWeekly: '2026-02-20', monthly: '2026-03-30' });
    expect(getPayoutDates('2026-12')).toEqual({ dailyWeekly: '2027-01-20', monthly: '2027-02-28' });
  });

  it('finds the next daily + weekly payout after a date', () => {
    expect(nextDailyWeeklyPayoutAfter('2026-03-05')).toBe('2026-03-20');
    expect(nextDailyWeeklyPayoutAfter('2026-03-20')).toBe('2026-04-20');
    expect(nextDailyWeeklyPayoutAfter('2026-12-25')).toBe('2027-01-20');
  });
});

describe('matches the Excel workbook', () => {
  it('Ethan, Feb 2026: refund within the window is deducted', () => {
    const orders = salesFromSheet('2026-02', {
      2: 452.91, 4: 502.91, 10: 602.91, 17: 652.91, 18: 200, 19: 1170.82,
      20: 902, 23: 985.82, 24: 2185.91, 27: 988.91,
    });
    orders.push(sale('2026-02-11', 400.91, { saleStatus: '2', refundUsd: 400.91, refundDate: '2026-03-10' }));
    const r = calculateAgentMonth(7, '2026-02', orders, '2026-12-01');
    expect(r.grossUsd).toBe(9046.01);
    expect(r.adjustedUsd).toBe(8645.1);
    expect(r.dailyInr).toBe(9100);
    expect(r.weeklyInr).toBe(10000);
    expect(r.monthlyInr).toBe(34580);
    expect(r.dailyWeeklyPayableInr + r.monthlyPayableInr).toBe(53680);
    expect(r.phase).toBe('closed');
  });

  it('Jeremy, Sep 2026: Rs.5.5 slab', () => {
    const orders = salesFromSheet('2026-09', {
      1: 250, 3: 450, 4: 300, 9: 650, 10: 1084.88, 11: 2118.79, 14: 476.91, 16: 500,
      17: 352.91, 18: 1894.91, 21: 1620.91, 23: 700, 24: 400, 25: 353.91, 29: 1227.91, 30: 1017,
    });
    const r = calculateAgentMonth(7, '2026-09', orders, '2026-12-01');
    expect(r.adjustedUsd).toBe(13398.13);
    expect(r.ratePerUsd).toBe(5.5);
    expect(r.dailyInr).toBe(15500);
    // The sheet had 16,500; 29–30 Sep ($2,244.91, Rs.3,000) now belong to the week 28 Sep – 4 Oct, counted in October.
    expect(r.weeklyInr).toBe(13500);
    expect(r.monthlyInr).toBe(73690);
  });

  it('Justin, Feb 2026: two refunds, still eligible', () => {
    const orders = salesFromSheet('2026-02', {
      2: 527.91, 4: 912, 6: 700, 12: 372.91, 13: 300, 17: 689.91, 18: 502.91,
      20: 400, 23: 252.91, 24: 552.91, 26: 200, 27: 577.91,
    });
    orders.push(sale('2026-02-27', 772.91, { saleStatus: '2', refundUsd: 772.91, refundDate: '2026-03-11' }));
    orders.push(sale('2026-02-11', 388.91, { saleStatus: '2', refundUsd: 388.91, refundDate: '2026-03-03' }));
    const r = calculateAgentMonth(7, '2026-02', orders, '2026-12-01');
    expect(r.adjustedUsd).toBe(5989.37);
    expect(r.dailyInr).toBe(6400);
    expect(r.weeklyInr).toBe(6000);
    expect(r.monthlyInr).toBe(11979);
  });
});

describe('qualification and deductions', () => {
  it('disqualifies below $5,000 and pays nothing', () => {
    const orders = [sale('2026-05-04', 2600), sale('2026-05-05', 2399.99)];
    const r = calculateAgentMonth(7, '2026-05', orders, '2026-12-01');
    expect(r.eligible).toBe(false);
    expect(r.shortfallUsd).toBe(0.01);
    expect(r.dailyInr).toBeGreaterThan(0);
    expect(r.dailyWeeklyPayableInr).toBe(0);
    expect(r.monthlyPayableInr).toBe(0);
  });

  it('skips refunds without a date and ignores refunds after the monthly payout date', () => {
    const orders = [
      sale('2026-05-04', 6000),
      sale('2026-05-05', 500, { saleStatus: '2', refundUsd: 500, refundDate: null }),
      sale('2026-05-06', 700, { saleStatus: '3', refundUsd: 700, refundDate: '2026-07-31' }),
    ];
    const r = calculateAgentMonth(7, '2026-05', orders, '2026-12-01');
    expect(r.deductions.map((d) => d.treatment)).toEqual(['no-date', 'after-window']);
    expect(r.adjustedUsd).toBe(7200);
  });

  it('caps a partial refund at the deal profit', () => {
    const orders = [
      sale('2026-05-04', 6000),
      sale('2026-05-05', 400, { saleStatus: '4', refundUsd: 500, refundDate: '2026-05-20' }),
      sale('2026-05-06', 400, { saleStatus: '4', refundUsd: 150, refundDate: '2026-05-20' }),
    ];
    const r = calculateAgentMonth(7, '2026-05', orders, '2026-12-01');
    expect(r.deductedUsd).toBe(550);
    expect(r.adjustedUsd).toBe(6250);
  });

  it('leaves out void, cancelled and uncharged orders', () => {
    const orders = [
      sale('2026-05-04', 6000),
      sale('2026-05-05', 900, { saleStatus: '5' }),
      sale('2026-05-05', 900, { saleStatus: '6' }),
      sale('2026-05-05', 0),
    ];
    const r = calculateAgentMonth(7, '2026-05', orders, '2026-12-01');
    expect(r.grossUsd).toBe(6000);
    expect(r.orders.map((o) => o.treatment)).toEqual(['counted', 'void', 'cancelled', 'not-charged']);
  });

  it('does not use refunds dated after the calculation date', () => {
    const orders = [
      sale('2026-11-02', 6000),
      sale('2026-11-03', 2000, { saleStatus: '2', refundUsd: 2000, refundDate: '2026-12-15' }),
    ];
    const r = calculateAgentMonth(7, '2026-11', orders, '2026-12-09');
    expect(r.adjustedUsd).toBe(8000);
    expect(r.phase).toBe('awaiting-daily-weekly-payout');
  });
});

describe('clawbacks', () => {
  const orders = [
    sale('2026-03-02', 2400), // daily 2500, W1 → 3000
    sale('2026-03-09', 2500), // daily 4000, W2 → 3000
    sale('2026-03-16', 1000, { saleStatus: '2', refundUsd: 1000, refundDate: '2026-04-25' }), // daily 1500; 5900 → 4900
  ];

  it('claws back daily + weekly when a refund after the 20th disqualifies the agent', () => {
    const r = calculateAgentMonth(7, '2026-03', orders, '2026-06-01');
    expect(r.eligibleAtDailyWeeklyPayout).toBe(true);
    expect(r.dailyWeeklyPayableInr).toBe(2500 + 4000 + 1500 + 3000 + 3000);
    expect(r.eligible).toBe(false);
    expect(r.monthlyPayableInr).toBe(0);
    expect(r.clawback).toEqual({ amountInr: 14000, triggeredOn: '2026-04-25', recoverOn: '2026-05-20' });
  });

  it('recovers the clawback from the next daily + weekly payout and carries the rest forward', () => {
    const march = calculateAgentMonth(7, '2026-03', orders, '2026-08-01');
    const aprilOrders = [sale('2026-04-06', 3000), sale('2026-04-13', 2500)];
    const april = calculateAgentMonth(7, '2026-04', aprilOrders, '2026-08-01');
    const mayOrders = [sale('2026-05-04', 2600), sale('2026-05-11', 2600), sale('2026-05-18', 2600)];
    const may = calculateAgentMonth(7, '2026-05', mayOrders, '2026-08-01');

    const ledger = buildPayoutLedger([march, april, may]);
    // April's daily + weekly is paid on 20 May: that is where March's clawback lands.
    expect(april.dailyWeeklyPayableInr).toBe(4000 + 4000 + 4500 + 3000);
    expect(ledger[1]).toMatchObject({ recoveredInr: 14000, dailyWeeklyNetInr: 1500, carryForwardInr: 0 });
    expect(ledger[2].recoveredInr).toBe(0);
  });

  it('carries an uncovered clawback to the following payout', () => {
    const march = calculateAgentMonth(7, '2026-03', orders, '2026-08-01');
    const april = calculateAgentMonth(7, '2026-04', [sale('2026-04-06', 5000)], '2026-08-01'); // 4000 + 9000
    const may = calculateAgentMonth(7, '2026-05', [sale('2026-05-04', 6000)], '2026-08-01'); // 4000 + 12000
    const ledger = buildPayoutLedger([march, april, may]);
    expect(ledger[1]).toMatchObject({ recoveredInr: 13000, dailyWeeklyNetInr: 0, carryForwardInr: 1000 });
    expect(ledger[2]).toMatchObject({ recoveredInr: 1000, dailyWeeklyNetInr: 15000, carryForwardInr: 0 });
  });
});

describe('payouts marked paid', () => {
  const march = [
    sale('2026-03-02', 2400),
    sale('2026-03-09', 2500),
    sale('2026-03-16', 1000, { saleStatus: '2', refundUsd: 1000, refundDate: '2026-04-25' }),
  ];
  const paid = (over: Partial<PayoutRecord>): PayoutRecord => ({
    monthKey: '2026-03',
    kind: 'daily-weekly',
    grossInr: 14000,
    recoveredInr: 0,
    amountInr: 14000,
    paidOn: '2026-04-20',
    markedByName: 'Manager',
    ...over,
  });

  it('claws back exactly what was paid', () => {
    const r = calculateAgentMonth(7, '2026-03', march, '2026-06-01', { dailyWeekly: paid({ grossInr: 12000, amountInr: 12000 }) });
    expect(r.dailyWeeklyPayableInr).toBe(12000);
    expect(r.dailyWeeklyCalculatedInr).toBe(14000);
    expect(r.clawback).toEqual({ amountInr: 12000, triggeredOn: '2026-04-25', recoverOn: '2026-05-20' });
  });

  it('recovers from the next payout after the payment when it was paid after the refund', () => {
    const r = calculateAgentMonth(7, '2026-03', march, '2026-07-01', { dailyWeekly: paid({ paidOn: '2026-05-25' }) });
    expect(r.clawback).toEqual({ amountInr: 14000, triggeredOn: '2026-04-25', recoverOn: '2026-06-20' });
  });

  it('records a month marked after its payout date as paid on that date', () => {
    expect(paidOnWhenMarked('2026-04-20', '2026-12-10')).toBe('2026-04-20');
    expect(paidOnWhenMarked('2026-04-20', '2026-04-20')).toBe('2026-04-20');
    expect(paidOnWhenMarked('2026-04-20', '2026-04-18')).toBe('2026-04-18');
  });

  it('keeps the clawback on the same payout when an old month is marked paid later', () => {
    const before = calculateAgentMonth(7, '2026-03', march, '2026-12-10');
    const after = calculateAgentMonth(7, '2026-03', march, '2026-12-10', {
      dailyWeekly: paid({ paidOn: paidOnWhenMarked(before.payoutDates.dailyWeekly, '2026-12-10') }),
    });
    expect(after.clawback).toEqual(before.clawback);
    expect(after.clawback?.recoverOn).toBe('2026-05-20');
  });

  it('keeps the paid amount when a sale is added to the month later', () => {
    const late = [...march, sale('2026-03-23', 700)];
    const r = calculateAgentMonth(7, '2026-03', late, '2026-04-22', { dailyWeekly: paid({}) });
    expect(r.dailyWeeklyCalculatedInr).toBe(15000);
    expect(r.dailyWeeklyPayableInr).toBe(14000);
    expect(r.clawback).toBeNull();
  });

  it('locks the monthly incentive once marked paid', () => {
    const orders = [sale('2026-03-02', 6000)];
    const r = calculateAgentMonth(7, '2026-03', [...orders, sale('2026-03-20', 1500)], '2026-06-01', {
      monthly: paid({ kind: 'monthly', grossInr: 12000, amountInr: 12000, paidOn: '2026-05-30' }),
    });
    expect(r.monthlyCalculatedInr).toBe(7500 * 3);
    expect(r.monthlyPayableInr).toBe(12000);
  });

  it('keeps what a paid payout recovered and carries the rest forward', () => {
    const m = calculateAgentMonth(7, '2026-03', march, '2026-08-01');
    const april = calculateAgentMonth(7, '2026-04', [sale('2026-04-06', 5000)], '2026-08-01', {
      dailyWeekly: paid({ monthKey: '2026-04', grossInr: 13000, recoveredInr: 10000, amountInr: 3000, paidOn: '2026-05-20' }),
    });
    const may = calculateAgentMonth(7, '2026-05', [sale('2026-05-04', 6000)], '2026-08-01');
    const ledger = buildPayoutLedger([m, april, may]);
    expect(ledger[1]).toMatchObject({ recoveredInr: 10000, dailyWeeklyNetInr: 3000, carryForwardInr: 4000, dailyWeeklyPaidOn: '2026-05-20' });
    expect(ledger[2]).toMatchObject({ recoveredInr: 4000, dailyWeeklyNetInr: 12000, carryForwardInr: 0, dailyWeeklyPaidOn: null });
  });
});

describe('payout tracking start', () => {
  it('treats payouts due before CRM tracking as already settled', () => {
    expect(PAYOUT_TRACKING_FROM).toBe('2026-12-01');
    expect(settledBeforeTracking('2026-11-30')).toBe(true);
    expect(settledBeforeTracking('2026-12-01')).toBe(false);
    expect(settledBeforeTracking('2026-12-20')).toBe(false);
  });

  it('pays the monthly incentive in whole rupees', () => {
    const r = calculateAgentMonth(7, '2026-03', [sale('2026-03-02', 6764.9)], '2026-06-01');
    expect(r.monthlyInr).toBe(13530);
  });
});
