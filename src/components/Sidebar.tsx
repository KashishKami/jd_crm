'use client';

import React, { forwardRef } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { hasPermission, hasReportsAccess } from '../service/permission.service';

interface SidebarProps {
  onToggle?: () => void;
}

const Sidebar = forwardRef<HTMLElement, SidebarProps>(function Sidebar({ onToggle }, ref) {
  const { data: session, status } = useSession();
  const pathname = usePathname();

  if (status === 'unauthenticated') {
    return null;
  }

  if (status === 'loading' || !session?.user) {
    return <aside ref={ref} className="sidebar" aria-label="Loading Navigation" />;
  }

  const permissions = session.user.userPermissions;

  // Helper to determine if link is active
  const isActive = (path: string) => pathname === path;

  const handleLinkClick = () => {
    if (typeof window !== 'undefined' && window.innerWidth <= 1399 && onToggle) {
      onToggle();
    }
  };

  return (
    <aside ref={ref} className="sidebar" style={{ display: 'flex', flexDirection: 'column' }}>
      {/* Drawer Header with Logo and Close Button */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="logo-icon" style={{ width: '28px', height: '28px', fontSize: '0.85rem' }}>JD</span>
          <span className="logo-text" style={{ color: '#ffffff', fontSize: '1rem', fontWeight: 700 }}>CRM</span>
        </div>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Close Navigation Drawer"
            className="sidebar-close-btn"
            style={{ color: '#94a3b8', background: 'transparent', border: 'none', cursor: 'pointer', padding: '6px' }}
          >
            <svg style={{ width: '18px', height: '18px' }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      <nav className="sidebar-nav" style={{ padding: '20px 16px', flex: 1 }}>
        <div className="nav-section-title" style={{ color: '#ffffff', opacity: 0.6, fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '16px', paddingLeft: '12px', fontWeight: 600 }}>
          Menu
        </div>
        <ul className="nav-list" style={{ display: 'flex', flexDirection: 'column', gap: '12px', listStyle: 'none', margin: 0, padding: 0 }}>
          {/* Dashboard is always available to logged-in users */}
          <li className="nav-item">
            <Link
              href="/"
              prefetch={false}
              className={`nav-link ${isActive('/') ? 'active' : ''}`}
              onClick={handleLinkClick}
              style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
            >
              <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                <rect x="3" y="3" width="7" height="9" rx="1" />
                <rect x="14" y="3" width="7" height="5" rx="1" />
                <rect x="14" y="12" width="7" height="9" rx="1" />
                <rect x="3" y="16" width="7" height="5" rx="1" />
              </svg>
              <span>Dashboard</span>
            </Link>
          </li>
 
          {/* Conditional Orders Navigation */}
          {(hasPermission(permissions, 'orders:view') || hasPermission(permissions, 'orders:create')) && (
            <li className="nav-item">
              <Link
                href="/orders"
                prefetch={false}
                className={`nav-link ${isActive('/orders') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
                <span>Orders</span>
              </Link>
            </li>
          )}

          {/* Conditional Follow Ups Navigation */}
          {(hasPermission(permissions, 'follow-ups:view-all') || hasPermission(permissions, 'follow-ups:view-team') || hasPermission(permissions, 'follow-ups:create')) && (
            <li className="nav-item">
              <Link
                href="/follow-ups"
                prefetch={false}
                className={`nav-link ${isActive('/follow-ups') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>Follow Ups</span>
              </Link>
            </li>
          )}

          {/* Conditional Call Dispositions Navigation */}
          {(hasPermission(permissions, 'call-dispositions:view') || hasPermission(permissions, 'call-dispositions:create')) && (
            <li className="nav-item">
              <Link
                href="/call-dispositions"
                prefetch={false}
                className={`nav-link ${isActive('/call-dispositions') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.94.725l.548 2.2a1 1 0 01-.321.988l-1.305.98a10.582 10.582 0 004.872 4.872l.98-1.305a1 1 0 01.988-.321l2.2.548a1 1 0 01.725.94V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                </svg>
                <span>Call Dispositions</span>
              </Link>
            </li>
          )}
 
          {/* Conditional Vendors Navigation */}
          {hasPermission(permissions, 'vendors:view') && (
            <li className="nav-item">
              <Link
                href="/vendors"
                prefetch={false}
                className={`nav-link ${isActive('/vendors') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                <span>Vendors</span>
              </Link>
            </li>
          )}
 
          {/* Conditional Agents Navigation */}
          {hasPermission(permissions, 'agents:view') && (
            <li className="nav-item">
              <Link
                href="/agents"
                prefetch={false}
                className={`nav-link ${isActive('/agents') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span>Agents</span>
              </Link>
            </li>
          )}
 
          {/* Conditional Gateways Navigation */}
          {hasPermission(permissions, 'gateways:view') && (
            <li className="nav-item">
              <Link
                href="/gateways"
                prefetch={false}
                className={`nav-link ${isActive('/gateways') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M12 2v9m-4-6h8" />
                </svg>
                <span>Gateways</span>
              </Link>
            </li>
          )}

          {/* Conditional Reports Navigation */}
          {hasReportsAccess(permissions, (session?.user as any)?.roleId) && (
            <li className="nav-item">
              <Link
                href="/reports"
                prefetch={false}
                className={`nav-link ${isActive('/reports') ? 'active' : ''}`}
                onClick={() => {
                  handleLinkClick();
                  sessionStorage.removeItem('coming_from_detail');
                  sessionStorage.removeItem('REPORT_MATRIX_STATE');
                  sessionStorage.removeItem('REPORT_SCROLL_POS');
                  sessionStorage.removeItem('REPORT_SCROLL_X');
                }}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
                <span>Reports</span>
              </Link>
            </li>
          )}

          {/* My Incentives: sales people (anyone who enters orders) see their own */}
          {hasPermission(permissions, 'orders:create') && (
            <li className="nav-item">
              <Link
                href="/incentives"
                prefetch={false}
                className={`nav-link ${isActive('/incentives') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span>My Incentives</span>
              </Link>
            </li>
          )}

          {/* Sales Incentives: managers and admins see every agent */}
          {(hasPermission(permissions, 'incentives:view-all') || (session?.user as any)?.roleId === 1) && (
            <li className="nav-item">
              <Link
                href="/incentives/team"
                prefetch={false}
                className={`nav-link ${pathname?.startsWith('/incentives/team') || pathname?.startsWith('/incentives/agents') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                <span>Sales Incentives</span>
              </Link>
            </li>
          )}

          {/* Conditional Settings Navigation */}
          {hasPermission(permissions, 'settings:manage-permissions') && (
            <li className="nav-item">
              <Link
                href="/settings/roles"
                prefetch={false}
                className={`nav-link ${pathname?.startsWith('/settings/roles') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span>Roles and Permissions</span>
              </Link>
            </li>
          )}

          {/* Allowed IPs: Super Admin only */}
          {hasPermission(permissions, 'super-admin') && (
            <li className="nav-item">
              <Link
                href="/settings/allowed-ips"
                prefetch={false}
                className={`nav-link ${pathname?.startsWith('/settings/allowed-ips') ? 'active' : ''}`}
                onClick={handleLinkClick}
                style={{ textDecoration: 'none', color: '#ffffff', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '18px', height: '18px' }}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <span>Allowed IPs</span>
              </Link>
            </li>
          )}
        </ul>
      </nav>
    </aside>
  );
});

export default Sidebar;
