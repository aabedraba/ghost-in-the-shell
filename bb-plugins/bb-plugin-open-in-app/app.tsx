import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import {
  definePluginApp,
  experimental_getApplicationLinkApprovals as getApplicationLinkApprovals,
  useBbNavigate,
} from '@get-bb/plugin-sdk/app';
import { launch, type Launcher } from './launch';
import { appLinkFor, platformOf, type AppLink } from './links';

const APP_FOCUS_TIMEOUT_MS = 2_000;
const TOAST_DURATION_MS = 20_000;

type DesktopBridge = { openApplicationUrl?: (url: string) => Promise<void> };

function desktopOpener(): Launcher['openOnDesktop'] {
  const desktop = (window as { bbDesktop?: DesktopBridge }).bbDesktop;
  return desktop?.openApplicationUrl ? (url) => desktop.openApplicationUrl!(url) : null;
}

function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function clickedAnchor(event: MouseEvent): HTMLAnchorElement | null {
  const anchor = event.composedPath().find((node) => node instanceof HTMLAnchorElement);
  return anchor && !anchor.isContentEditable && !anchor.hasAttribute('download') ? anchor : null;
}

// A browser does not report a missing app, but an app that opens takes the focus from the window.
function windowLosesFocus(): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (lost: boolean) => {
      clearTimeout(timer);
      window.removeEventListener('blur', onBlur);
      resolve(lost);
    };
    const onBlur = () => finish(true);
    const timer = setTimeout(() => finish(!document.hasFocus()), APP_FOCUS_TIMEOUT_MS);
    window.addEventListener('blur', onBlur);
  });
}

function AppLinks() {
  const navigate = useBbNavigate();
  const latestNavigate = useRef(navigate);
  latestNavigate.current = navigate;

  useEffect(() => {
    const platform = platformOf(navigator);
    const openUrl = (url: string) => latestNavigate.current.openUrl(url);
    let replaying = false;

    const openOriginal = (anchor: HTMLAnchorElement) => {
      if (!anchor.isConnected) {
        openUrl(anchor.href);
        return;
      }
      replaying = true;
      try {
        anchor.click();
      } finally {
        replaying = false;
      }
    };

    const askAndOpen = (link: AppLink, openInBrowser: () => void) => {
      openUrl(link.url);
      const id = toast(`Open this link in ${link.app}`, {
        description: `To open all ${link.app} links in the app, select "Always allow" in the dialog.`,
        duration: TOAST_DURATION_MS,
        action: { label: 'Open in browser', onClick: openInBrowser },
        onDismiss: () => window.removeEventListener('blur', dismiss),
        onAutoClose: () => window.removeEventListener('blur', dismiss),
      });
      const dismiss = () => toast.dismiss(id);
      window.addEventListener('blur', dismiss, { once: true });
    };

    const interceptLinkClick = (event: MouseEvent) => {
      if (replaying || event.defaultPrevented || !isPlainClick(event)) return;
      const anchor = clickedAnchor(event);
      const link = anchor && appLinkFor(anchor.href, platform);
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      void launch(link, {
        isApproved: async (scheme) => (await getApplicationLinkApprovals()).includes(scheme),
        askAndOpen: () => askAndOpen(link, () => openOriginal(anchor)),
        openOnDesktop: desktopOpener(),
        openInWebClient: async (url) => {
          const lostFocus = windowLosesFocus();
          openUrl(url);
          return { opened: await lostFocus };
        },
        openOriginal: () => openOriginal(anchor),
      });
    };

    window.addEventListener('click', interceptLinkClick, true);
    return () => window.removeEventListener('click', interceptLinkClick, true);
  }, []);

  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({ id: 'app-links', component: AppLinks });
});
