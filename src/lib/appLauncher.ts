import { AppLink } from '../types/vault';

export function detectMobilePlatform(): 'android' | 'ios' | 'desktop' {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  if (/android/.test(ua)) return 'android';
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  return 'desktop';
}

export function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function hasNativeAppSupport(link: AppLink): boolean {
  return Boolean(link.androidPackage || link.appScheme);
}

export function buildAndroidIntentUrl(link: AppLink): string {
  const cleanHostPath = link.url.replace(/^https?:\/\//i, '');
  const pkgPart = link.androidPackage ? `package=${link.androidPackage};` : '';
  const fallback = encodeURIComponent(link.url);
  return `intent://${cleanHostPath}#Intent;scheme=https;${pkgPart}S.browser_fallback_url=${fallback};end`;
}

export function getPlayStoreUrl(androidPackage: string): string {
  return `https://play.google.com/store/apps/details?id=${encodeURIComponent(androidPackage)}`;
}

export function getAppLaunchHref(link: AppLink): {
  href: string;
  target: '_self' | '_blank';
  usesIntent: boolean;
} {
  const platform = detectMobilePlatform();
  const inIframe = isInsideIframe();

  // Inside an embedded iframe (such as a preview frame), intent:// and top navigation are blocked by browser policy.
  // Opening the HTTPS link in a new tab bypasses iframe restriction and lets mobile OS handle Universal/App Links.
  if (inIframe) {
    return { href: link.url, target: '_blank', usesIntent: false };
  }

  if (platform === 'android' && link.androidPackage) {
    return { href: buildAndroidIntentUrl(link), target: '_self', usesIntent: true };
  }

  if (link.appScheme) {
    return { href: link.appScheme, target: '_self', usesIntent: true };
  }

  return { href: link.url, target: '_blank', usesIntent: false };
}

export function launchNativeApp(link: AppLink): void {
  const { href, target } = getAppLaunchHref(link);
  if (target === '_self') {
    window.location.href = href;
  } else {
    window.open(href, '_blank', 'noopener,noreferrer');
  }
}

export function launchWebLink(link: AppLink): void {
  window.open(link.url, '_blank', 'noopener,noreferrer');
}
