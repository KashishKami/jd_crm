import { afterEach, describe, expect, it, vi } from 'vitest';

const findMany = vi.hoisted(() => vi.fn());
vi.mock('../lib/db', () => ({ prisma: { crmOrders: { findMany } } }));

import { buildSalesPayload, parseAmount, sendSalesToConnect } from '../service/connectSales.service';

const order = {
  crmOrderId: 7,
  orderAmountCharged: '$1,450.00',
  orderDate: new Date('2026-12-28T00:00:00Z'),
  orderCreatedDate: new Date('2026-12-28T18:20:00Z'),
  customer: { customerPhone: '214-555-0142', customerAlternatePhone1: null, customerAlternatePhone2: '', customerEmail: 'm@x.com' },
};

describe('sales sent to JD Connect', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    findMany.mockReset();
  });

  it('sends the sale and never reads card details', async () => {
    findMany.mockResolvedValue([order]);
    const payload = await buildSalesPayload(new Date('2026-12-29T00:00:00Z'));
    expect(payload).toEqual({
      since: '2026-07-02',
      sales: [
        {
          id: '7', phones: ['214-555-0142'], email: 'm@x.com', amount: 1450, orderDate: '2026-12-28', enteredAt: '2026-12-28T18:20:00.000Z',
        },
      ],
    });
    const query = findMany.mock.calls[0][0];
    expect(query.include).toBeUndefined();
    expect(JSON.stringify(query)).not.toMatch(/card|cvv|status/i);
    expect(query.where.parentOrderId).toBeNull();
  });

  it('reads amounts typed as text', () => {
    expect(parseAmount('1,200.50')).toBe(1200.5);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount(null)).toBeNull();
  });

  it('does nothing until it is switched on, and reports a refusal', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('CONNECT_SALES_URL', '');
    expect(await sendSalesToConnect()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv('CONNECT_SALES_URL', 'https://connect.test/api/v1/sales');
    vi.stubEnv('CONNECT_SALES_KEY', 'k');
    findMany.mockResolvedValue([]);
    await expect(sendSalesToConnect()).rejects.toThrow('401');
  });
});
