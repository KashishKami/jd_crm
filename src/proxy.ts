import { getToken } from 'next-auth/jwt';
import { NextResponse, type NextRequest } from 'next/server';
import { hasPermission, hasReportsAccess } from './service/permission.service';
import { getClientIp } from './lib/ip/ipMatch';
import {
  checkIpAccess,
  logBlocked,
  IP_BLOCKED_CODE,
  IP_BLOCKED_HEADER,
} from './service/ipRestriction.service';

export function isAuthorized({ token }: { token: any }) {
  return !!(token && token.uid);
}

export async function middlewareHandler(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (!isAuthorized({ token })) {
    return NextResponse.redirect(new URL('/login', req.url));
  }
  const pathname = req.nextUrl.pathname;

  // IP restriction: checked on every page and API request.
  const ipBlock = await ipRestrictionResponse(req, token, pathname);
  if (ipBlock) return ipBlock;

  // Mapping of paths to their required navigation permission code
  const routePermissionMap: Record<string, string> = {
    '/vendors': 'vendors:view',
    '/agents': 'agents:view',
    '/customers': 'customers:view',
    '/gateways': 'gateways:view',
    '/orders': 'orders:view',
    '/follow-ups': 'follow-ups:view',
    '/call-dispositions': 'call-dispositions:view',
    '/pending/booking': 'orders:view-pending-booking',
    '/pending/shipment': 'orders:view-pending-shipment',
    '/pending/delivery': 'orders:view-pending-delivery',
    '/pending/feedback': 'orders:view-pending-feedback',
    '/pending/resolutions': 'orders:view-pending-resolutions',
    '/pending/returned': 'orders:view-returned',
    '/pending/cancelled': 'orders:view-cancelled',
    '/reports': 'reports',
    '/settings/data-management': 'super-admin',
    '/settings/allowed-ips': 'super-admin',
  };

  // Check if the current route matches any protected path prefix
  const matchedPath = Object.keys(routePermissionMap).find((path) =>
    pathname.startsWith(path)
  );

  if (matchedPath) {
    const requiredPermission = routePermissionMap[matchedPath];
    const userPermissions = token?.userPermissions as string | undefined;

    // Special case: /orders path allows orders:view or orders:create
    if (matchedPath === '/orders') {
      const canView = hasPermission(userPermissions, 'orders:view');
      const canCreate = hasPermission(userPermissions, 'orders:create');
      if (!canView && !canCreate) {
        return NextResponse.redirect(new URL('/access-denied', req.url));
      }
    } else if (matchedPath === '/reports') {
      const canViewReports = hasReportsAccess(userPermissions, token?.roleId);
      if (!canViewReports) {
        return NextResponse.redirect(new URL('/access-denied', req.url));
      }
    } else if (matchedPath === '/follow-ups') {
      const canViewAll = hasPermission(userPermissions, 'follow-ups:view-all');
      const canViewTeam = hasPermission(userPermissions, 'follow-ups:view-team');
      const canCreate = hasPermission(userPermissions, 'follow-ups:create');
      if (!canViewAll && !canViewTeam && !canCreate) {
        return NextResponse.redirect(new URL('/access-denied', req.url));
      }
    } else if (matchedPath === '/call-dispositions') {
      const canView = hasPermission(userPermissions, 'call-dispositions:view');
      const canCreate = hasPermission(userPermissions, 'call-dispositions:create');
      if (!canView && !canCreate) {
        return NextResponse.redirect(new URL('/access-denied', req.url));
      }
    } else {
      // If user lacks permissions, redirect to access-denied
      if (!hasPermission(userPermissions, requiredPermission)) {
        return NextResponse.redirect(new URL('/access-denied', req.url));
      }
    }
  }

  return NextResponse.next();
}

/**
 * Returns the response for a request refused by the IP restriction, or null
 * when the request may go on. Pages go to the friendly /ip-restricted screen;
 * API calls get a 403 the browser recognises by its header.
 */
async function ipRestrictionResponse(req: NextRequest, token: any, pathname: string) {
  const uid = Number(token?.uid);
  const ip = getClientIp(req.headers);
  let decision;
  try {
    decision = await checkIpAccess({ uid, ip });
  } catch (error) {
    // If the check itself fails (e.g. database down), refuse rather than let
    // everyone through; the rest of the CRM would not work then anyway.
    // Super Admin is still let through, so it can never be locked out.
    console.error('IP restriction check failed', error);
    if (hasPermission(token?.userPermissions as string | undefined, 'super-admin')) return null;
    decision = { allowed: false as const, reason: 'ip-unknown' as const };
  }
  if (decision.allowed) return null;

  await logBlocked({
    userId: Number.isFinite(uid) ? uid : null,
    username: (token?.nickname as string) ?? null,
    ip,
    stage: 'request',
    path: pathname,
  });

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      {
        error: 'JD CRM is only available from the office network.',
        code: IP_BLOCKED_CODE,
        ip,
      },
      { status: 403, headers: { [IP_BLOCKED_HEADER]: '1' } }
    );
  }
  return NextResponse.redirect(new URL('/ip-restricted', req.url));
}

export default async function proxy(req: NextRequest) {
  return middlewareHandler(req);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - api/auth (NextAuth API routes)
     * - login (standalone sign-in page)
     * - access-denied (standalone error page)
     * - ip-restricted (shown to users blocked by the IP restriction)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - next.svg, vercel.svg (public images)
     */
    '/((?!api/auth|login|access-denied|ip-restricted|_next/static|_next/image|favicon.ico|next.svg|vercel.svg).*)',
  ],
};
