import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '../ipSettingsAuth';
import { getClientIp } from '../../../../lib/ip/ipMatch';
import * as ipService from '../../../../service/ipRestriction.service';

export async function GET(request: Request) {
  const auth = await requireSuperAdmin();
  if ('error' in auth) return auth.error;
  const blocksPage = Number(new URL(request.url).searchParams.get('blocksPage') ?? '1');
  const overview = await ipService.getOverview(getClientIp(request.headers), blocksPage);
  return NextResponse.json(overview);
}

export async function POST(request: Request) {
  const auth = await requireSuperAdmin();
  if ('error' in auth) return auth.error;
  try {
    const { ipRange, label } = await request.json();
    const created = await ipService.addAllowedIp({
      ipRange: String(ipRange ?? ''),
      label: typeof label === 'string' ? label : '',
      userId: auth.userId,
      userName: auth.userName,
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error: unknown) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
