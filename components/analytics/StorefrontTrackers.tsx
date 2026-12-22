"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

/**
 * Routes third-party trackers must never see: the admin console, and the
 * password-reset page, whose URL carries the emailed one-time token
 * (`/reset-password#token=…`) that GA and the Pixel would read.
 */
const UNTRACKED_PATH = /^\/(admin|reset-password)(\/|$)/;

/** Set once the tracking scripts have been injected into this document. */
let trackersInDocument = false;

const gaSnippet = (id: string) => `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
Object.defineProperty(window, ${JSON.stringify(`ga-disable-${id}`)}, {
  configurable: true,
  get: function () { return ${UNTRACKED_PATH}.test(location.pathname); }
});
gtag('js', new Date());
gtag('config', ${JSON.stringify(id)});
`;

/*
 * Meta's standard base code. The component sends PageView on route changes, so
 * the Pixel's own history listener is switched off (it would double count) and
 * repeat PageViews are allowed (by default only the first one is sent).
 */
const pixelSnippet = (id: string) => `
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq.disablePushState = true;
fbq.allowDuplicatePageViews = true;
fbq('init', ${JSON.stringify(id)});
fbq('track', 'PageView');
`;

/**
 * Google Analytics 4 and Meta Pixel for the storefront. Each is rendered only
 * when its ID is configured, and neither runs on an untracked route.
 */
export function StorefrontTrackers({ gaId, pixelId }: { gaId: string; pixelId: string }) {
  const pathname = usePathname();
  const tracked = Boolean(gaId || pixelId) && !UNTRACKED_PATH.test(pathname);
  const lastPageView = useRef<string | null>(null);

  useEffect(() => {
    if (!tracked) {
      // Loaded scripts can't be removed, so a client-side move onto an
      // untracked route (e.g. the "Admin Console" link) gets a fresh document.
      if (trackersInDocument) window.location.reload();
      return;
    }
    trackersInDocument = true;
    // The base code sends the first PageView itself; send one for each later route.
    if (lastPageView.current !== null && lastPageView.current !== pathname) {
      window.fbq?.("track", "PageView");
    }
    lastPageView.current = pathname;
  }, [pathname, tracked]);

  if (!tracked) return null;

  return (
    <>
      {gaId && (
        <>
          <Script id="ga4-init" strategy="afterInteractive">
            {gaSnippet(gaId)}
          </Script>
          <Script
            id="ga4-library"
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`}
            strategy="afterInteractive"
          />
        </>
      )}
      {pixelId && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {pixelSnippet(pixelId)}
        </Script>
      )}
    </>
  );
}
