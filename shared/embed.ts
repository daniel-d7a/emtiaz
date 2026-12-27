export function embedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      return `https://www.youtube.com/embed/${parsed.pathname.slice(1)}`;
    }
    if (host === 'youtube.com') {
      const id = parsed.searchParams.get('v') ?? parsed.pathname.split('/').filter(Boolean).pop();
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (host === 'vimeo.com') {
      const id = parsed.pathname.split('/').filter(Boolean).pop();
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
    if (host === 'player.vimeo.com' || host === 'iframe.mediadelivery.net' || host === 'youtube-nocookie.com') {
      return parsed.toString();
    }
    if (host === 'loom.com') {
      const parts = parsed.pathname.split('/').filter(Boolean);
      const id = parts[1];
      if (id && (parts[0] === 'share' || parts[0] === 'embed')) {
        return `https://www.loom.com/embed/${id}`;
      }
    }
  } catch {
    return null;
  }
  return null;
}
