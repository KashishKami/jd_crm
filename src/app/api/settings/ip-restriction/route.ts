import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '../ipSettingsAuth';
import * as ipService from '../../../../service/ipRestriction.service';

/** Turns the IP restriction on or off: body { enabled: boolean }. */
export async function PUT(request: Request) {
  const auth = await requireSuperAdmin();
  if ('error' in auth) return auth.error;
  const body = await request.json().catch(() => ({}));
  if (typeof body.enabled !== 'boolean') {
    return NextResponse.json({ error: 'enabled must be true or false' }, { status: 400 });
  }
  const saved = await ipService.setRestrictionEnabled(body.enabled, auth.userId, auth.userName);
  return NextResponse.json({ enabled: saved.restrictionEnabled });
}
