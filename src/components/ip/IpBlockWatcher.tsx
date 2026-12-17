'use client';

import { useEffect } from 'react';

/** Must match IP_BLOCKED_HEADER in service/ipRestriction.service.ts */
const IP_BLOCKED_HEADER = 'x-ip-restricted';

/**
 * Watches every fetch the app makes. When the server refuses an API call
 * because of the IP restriction, the user is sent to the friendly
 * /ip-restricted screen instead of seeing a failed or empty page.
 */
export default function IpBlockWatcher() {
  useEffect(() => {
    const w = window as typeof window & { __ipBlockWatcher?: boolean };
    if (w.__ipBlockWatcher) return;
    w.__ipBlockWatcher = true;
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await originalFetch(...args);
      if (
        response.status === 403 &&
        response.headers.get(IP_BLOCKED_HEADER) === '1' &&
        window.location.pathname !== '/ip-restricted'
      ) {
        // A full page load on purpose: it drops whatever the blocked page was showing.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign('/ip-restricted');
      }
      return response;
    };
  }, []);
  return null;
}
