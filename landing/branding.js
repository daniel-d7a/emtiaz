(async () => {
  try {
    const res = await fetch('/api/public/site');
    if (!res.ok) return;
    const { branding, support } = await res.json();
    const root = document.documentElement;
    if (branding?.primaryColor) {
      root.style.setProperty('--primary', branding.primaryColor);
      root.style.setProperty('--primary-dark', `color-mix(in srgb, ${branding.primaryColor} 70%, black)`);
      root.style.setProperty('--primary-light', `color-mix(in srgb, ${branding.primaryColor} 14%, white)`);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', branding.primaryColor);
    }
    if (branding?.secondaryColor) {
      root.style.setProperty('--secondary', branding.secondaryColor);
      root.style.setProperty('--secondary-light', `color-mix(in srgb, ${branding.secondaryColor} 14%, white)`);
    }
    if (branding?.logoUrl) {
      root.style.setProperty('--site-logo', `url("${branding.logoUrl}")`);
      root.classList.add('has-site-logo');
    }
    const footer = document.querySelector('.footer-inner');
    if (footer && support) {
      const links = [
        support.email && ['mailto:' + support.email, support.email],
        support.phone && ['tel:' + support.phone, support.phone],
        support.whatsapp && ['https://wa.me/' + support.whatsapp.replace(/\D/g, ''), 'WhatsApp'],
      ].filter(Boolean);
      if (links.length) {
        const box = document.createElement('div');
        box.className = 'footer-support';
        for (const [href, label] of links) {
          const a = document.createElement('a');
          a.href = href;
          a.textContent = label;
          if (href.startsWith('https://')) { a.target = '_blank'; a.rel = 'noreferrer'; }
          box.appendChild(a);
        }
        footer.appendChild(box);
      }
    }
  } catch {
    // Branding is progressive enhancement; static defaults stay.
  }

  // Landing & signup UTM attribution + visit beacon
  try {
    const ATTR_KEY = 'emtiaz_attribution';
    const params = new URLSearchParams(window.location.search);
    const utmSource = params.get('utm_source')?.trim() || null;
    const utmMedium = params.get('utm_medium')?.trim() || null;
    const utmCampaign = params.get('utm_campaign')?.trim() || null;
    const path = window.location.pathname || '/';
    const referrer = document.referrer && !document.referrer.startsWith(window.location.origin)
      ? document.referrer.slice(0, 300)
      : null;

    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem(ATTR_KEY) || 'null');
    } catch {}

    const next = {
      signupSource: utmSource || stored?.signupSource || null,
      signupMedium: utmMedium || stored?.signupMedium || null,
      signupCampaign: utmCampaign || stored?.signupCampaign || null,
      signupLandingPage: stored?.signupLandingPage || path,
      signupReferrer: stored?.signupReferrer || referrer,
    };
    try {
      localStorage.setItem(ATTR_KEY, JSON.stringify(next));
    } catch {}

    // Forward UTMs onto /register links so cross-origin links retain attribution too.
    if (next.signupSource || next.signupMedium || next.signupCampaign) {
      document.querySelectorAll('a[href*="/register"]').forEach((anchor) => {
        try {
          const url = new URL(anchor.getAttribute('href'), window.location.origin);
          if (next.signupSource && !url.searchParams.has('utm_source')) url.searchParams.set('utm_source', next.signupSource);
          if (next.signupMedium && !url.searchParams.has('utm_medium')) url.searchParams.set('utm_medium', next.signupMedium);
          if (next.signupCampaign && !url.searchParams.has('utm_campaign')) url.searchParams.set('utm_campaign', next.signupCampaign);
          if (!url.searchParams.has('landing')) url.searchParams.set('landing', path);
          anchor.setAttribute('href', url.origin === window.location.origin ? url.pathname + url.search + url.hash : url.toString());
        } catch {}
      });
    }

    const visitKey = `emtiaz_visit:${path}:${utmSource || ''}:${utmCampaign || ''}`;
    if (!sessionStorage.getItem(visitKey)) {
      sessionStorage.setItem(visitKey, '1');
      fetch('/api/public/analytics/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          path,
          utmSource: utmSource || undefined,
          utmMedium: utmMedium || undefined,
          utmCampaign: utmCampaign || undefined,
          referrer: referrer || undefined,
        }),
      }).catch(() => {});
    }
  } catch {
    // Analytics must never break landing page rendering.
  }
})();
