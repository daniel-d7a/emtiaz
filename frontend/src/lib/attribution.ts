import type { SignupAttributionDto } from '../../../shared/api';

const ATTR_KEY = 'emtiaz_attribution';

/**
 * Reads UTM and landing-page attribution stored by `/landing/branding.js` or
 * present in the current URL query string.
 */
export function getSignupAttribution(): SignupAttributionDto {
  let stored: Partial<SignupAttributionDto> = {};
  try {
    const raw = localStorage.getItem(ATTR_KEY);
    if (raw) stored = JSON.parse(raw) ?? {};
  } catch {
    // Ignore storage errors
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const utmSource = params.get('utm_source')?.trim() || undefined;
    const utmMedium = params.get('utm_medium')?.trim() || undefined;
    const utmCampaign = params.get('utm_campaign')?.trim() || undefined;
    const landing = params.get('landing')?.trim() || undefined;
    const referrer =
      document.referrer && !document.referrer.startsWith(window.location.origin)
        ? document.referrer.slice(0, 300)
        : undefined;

    return {
      signupSource: utmSource ?? stored.signupSource ?? undefined,
      signupMedium: utmMedium ?? stored.signupMedium ?? undefined,
      signupCampaign: utmCampaign ?? stored.signupCampaign ?? undefined,
      signupLandingPage: landing ?? stored.signupLandingPage ?? undefined,
      signupReferrer: stored.signupReferrer ?? referrer ?? undefined,
    };
  } catch {
    return {};
  }
}

export function clearSignupAttribution(): void {
  try {
    localStorage.removeItem(ATTR_KEY);
  } catch {
    // Ignore storage errors
  }
}
