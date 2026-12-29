import { prisma } from '../lib/db';

/**
 * Sends sales to JD Connect, so its lead dashboard can count the website leads that became sales, and the revenue.
 * Every few minutes the whole list for the last 180 days goes out, so a missed run, an edit or a deleted order is
 * always put right by the next one. Refunds and cancellations stay in the CRM: an order is sent the same way
 * whatever its sale status is, with the amount first charged.
 * Card details must never be added here: the query below names each column it reads.
 */
const DAYS = 180;
const EVERY_MS = 5 * 60_000;

const day = (d: Date) => d.toISOString().slice(0, 10);

export function parseAmount(value: string | null): number | null {
  const n = parseFloat((value ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

export async function buildSalesPayload(now = new Date()) {
  const since = day(new Date(now.getTime() - DAYS * 86_400_000));
  const sinceDate = new Date(`${since}T00:00:00.000Z`);
  const orders = await prisma.crmOrders.findMany({
    where: {
      parentOrderId: null, // extra parts belong to the same sale
      OR: [{ orderDate: { gte: sinceDate } }, { orderDate: null, orderCreatedDate: { gte: sinceDate } }],
    },
    select: {
      crmOrderId: true,
      orderAmountCharged: true,
      orderDate: true,
      orderCreatedDate: true,
      customer: {
        select: {
          customerPhone: true,
          customerAlternatePhone1: true,
          customerAlternatePhone2: true,
          customerEmail: true,
        },
      },
    },
    orderBy: { crmOrderId: 'asc' },
  });
  return {
    since,
    sales: orders.map((o) => ({
      id: String(o.crmOrderId),
      phones: [o.customer.customerPhone, o.customer.customerAlternatePhone1, o.customer.customerAlternatePhone2].filter(Boolean),
      email: o.customer.customerEmail,
      amount: parseAmount(o.orderAmountCharged),
      orderDate: o.orderDate ? day(o.orderDate) : null,
      enteredAt: o.orderCreatedDate.toISOString(),
    })),
  };
}

export async function sendSalesToConnect() {
  const url = process.env.CONNECT_SALES_URL;
  const key = process.env.CONNECT_SALES_KEY;
  if (!url || !key) return null; // not switched on
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(await buildSalesPayload()),
    signal: AbortSignal.timeout(30_000),
    redirect: 'error',
  });
  if (!res.ok) throw new Error(`JD Connect answered ${res.status}`);
  return res.json();
}

/** Started once with the server (src/instrumentation.ts). Never affects the CRM itself: a failure is only logged. */
export function startConnectSales() {
  const g = globalThis as unknown as { __connectSales?: NodeJS.Timeout };
  if (g.__connectSales || !process.env.CONNECT_SALES_URL || !process.env.CONNECT_SALES_KEY) return;
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await sendSalesToConnect();
    } catch (error) {
      console.error('Sending sales to JD Connect failed:', (error as Error).message);
    } finally {
      busy = false;
    }
  };
  g.__connectSales = setInterval(run, EVERY_MS);
  setTimeout(run, 15_000);
}
