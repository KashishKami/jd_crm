import { prisma } from '../lib/db';
import type { IncentiveOrderInput, PayoutKind, PayoutRecord } from '../lib/incentive/engine';

/** Statuses whose date of change is the refund / chargeback date. */
const REFUND_STATUSES = new Set(['2', '3', '4']);

const num = (v: string | null | undefined) => {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) ? n : 0;
};

/**
 * Same conversion the deal screens use: CAD deals store a CAD→USD rate below 1;
 * everything else is already in USD.
 */
function toUsdFactor(currency: string | null, rate: string | null): number {
  const r = num(rate);
  return currency === 'CAD' && r > 0 && r < 1 ? r : 1;
}

/** A stored DATE column comes back as midnight UTC: its UTC date is the calendar date. */
function dateColumnKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Business calendar date (US Eastern, like the rest of the CRM) for a timestamp. */
export function businessDateKey(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  return parts; // en-CA formats as YYYY-MM-DD
}

/**
 * Loads every deal (parent order) with a sales agent and a sale date up to `to`
 * (inclusive), in the shape the incentive engine needs. Child parts are folded
 * into their parent deal.
 */
export async function getIncentiveOrders(params: { to: Date; agentId?: number }): Promise<IncentiveOrderInput[]> {
  const rows = await prisma.crmOrders.findMany({
    where: {
      parentOrderId: null,
      orderSalesAgentId: params.agentId ?? { not: null },
      orderDate: { not: null, lte: params.to },
    },
    select: {
      crmOrderId: true,
      orderSalesAgentId: true,
      orderDate: true,
      orderAmountCharged: true,
      orderRefundAmount: true,
      orderCurrency: true,
      orderExchangeRate: true,
      saleStatus: true,
      childOrders: { select: { orderAmountCharged: true, orderRefundAmount: true } },
      saleStatusHistory: {
        select: { newValue: true, changedAt: true },
        orderBy: { changedAt: 'desc' },
      },
    },
  });

  return rows.map((o) => {
    const factor = toUsdFactor(o.orderCurrency, o.orderExchangeRate);
    const charged =
      num(o.orderAmountCharged) + o.childOrders.reduce((s, c) => s + num(c.orderAmountCharged), 0);
    const refund = num(o.orderRefundAmount) + o.childOrders.reduce((s, c) => s + num(c.orderRefundAmount), 0);
    const status = o.saleStatus ? String(o.saleStatus).trim() : null;

    let refundDate: string | null = null;
    if (status && REFUND_STATUSES.has(status)) {
      const change = o.saleStatusHistory.find((h) => String(h.newValue).trim() === status);
      refundDate = change ? businessDateKey(change.changedAt) : null;
    }

    return {
      orderId: o.crmOrderId,
      agentId: o.orderSalesAgentId as number,
      saleDate: dateColumnKey(o.orderDate as Date),
      profitUsd: Math.round(charged * factor * 100) / 100,
      saleStatus: status,
      refundUsd: Math.round(refund * factor * 100) / 100,
      refundDate,
    };
  });
}

export interface IncentiveAgentInfo {
  uid: number;
  name: string;
  displayName: string;
  teamId: number | null;
  teamName: string | null;
  designation: string | null;
  status: number;
}

export async function getAgentsByIds(ids: number[]): Promise<IncentiveAgentInfo[]> {
  if (ids.length === 0) return [];
  const users = await prisma.users.findMany({
    where: { uid: { in: ids } },
    select: {
      uid: true,
      name: true,
      nickname: true,
      teamId: true,
      designation: true,
      status: true,
      team: { select: { teamName: true } },
    },
  });
  return users.map((u) => ({
    uid: u.uid,
    name: u.name,
    displayName: u.nickname || u.name,
    teamId: u.teamId ?? null,
    teamName: u.team?.teamName ?? null,
    designation: u.designation ?? null,
    status: u.status ?? 1,
  }));
}

// ─── Payouts marked as paid ──────────────────────────────────────────────────

export interface StoredPayout extends PayoutRecord {
  agentId: number;
  adjustedUsd: number;
}

/** Every payout marked paid, optionally for one agent. */
export async function getPaidPayouts(params: { agentId?: number } = {}): Promise<StoredPayout[]> {
  const rows = await prisma.crmIncentivePayouts.findMany({
    where: params.agentId ? { agentId: params.agentId } : undefined,
    orderBy: [{ agentId: 'asc' }, { salesMonth: 'asc' }],
  });
  return rows.map((r) => ({
    agentId: r.agentId,
    monthKey: r.salesMonth,
    kind: r.payoutKind as PayoutKind,
    grossInr: Number(r.grossInr),
    recoveredInr: Number(r.recoveredInr),
    amountInr: Number(r.amountInr),
    adjustedUsd: Number(r.adjustedUsd),
    paidOn: dateColumnKey(r.paidOn),
    markedByName: r.markedByName ?? null,
  }));
}

export interface NewPayout {
  agentId: number;
  monthKey: string;
  kind: PayoutKind;
  grossInr: number;
  recoveredInr: number;
  amountInr: number;
  adjustedUsd: number;
  paidOn: string;
  markedById: number;
  markedByName: string | null;
}

/** Records payouts as paid. Ones already marked are left as they are. Returns how many were added. */
export async function createPaidPayouts(payouts: NewPayout[]): Promise<number> {
  if (payouts.length === 0) return 0;
  const result = await prisma.crmIncentivePayouts.createMany({
    data: payouts.map((p) => ({
      agentId: p.agentId,
      salesMonth: p.monthKey,
      payoutKind: p.kind,
      grossInr: p.grossInr,
      recoveredInr: p.recoveredInr,
      amountInr: p.amountInr,
      adjustedUsd: p.adjustedUsd,
      paidOn: new Date(`${p.paidOn}T00:00:00Z`),
      markedById: p.markedById,
      markedByName: p.markedByName,
    })),
    skipDuplicates: true,
  });
  return result.count;
}

/** Undoes "mark paid" for one payout. Returns false when it was not marked. */
export async function deletePaidPayout(agentId: number, monthKey: string, kind: PayoutKind): Promise<boolean> {
  const result = await prisma.crmIncentivePayouts.deleteMany({
    where: { agentId, salesMonth: monthKey, payoutKind: kind },
  });
  return result.count > 0;
}
