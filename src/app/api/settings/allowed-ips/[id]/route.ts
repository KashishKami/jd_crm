import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '../../ipSettingsAuth';
import * as ipService from '../../../../../service/ipRestriction.service';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireSuperAdmin();
  if ('error' in auth) return auth.error;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
  try {
    const body = await request.json();
    const updated = await ipService.updateAllowedIp(id, {
      label: typeof body.label === 'string' ? body.label : undefined,
      isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
    });
    return NextResponse.json(updated);
  } catch (error: unknown) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  const auth = await requireSuperAdmin();
  if ('error' in auth) return auth.error;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
  try {
    await ipService.removeAllowedIp(id);
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
