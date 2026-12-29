const DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{10,128}$/;
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

export function embedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return null;
    }
    const rawHost = parsed.hostname.toLowerCase();
    if (rawHost === 'drive.google.com') {
      const match = parsed.pathname.match(/^\/file\/d\/([^/]+)(?:\/(?:view|preview|edit))?\/?$/);
      const id = match?.[1];
      if (!id || !DRIVE_FILE_ID_RE.test(id)) {
        return null;
      }
      return `https://drive.google.com/file/d/${id}/preview`;
    }
    if (rawHost === 'player.vimeo.com') {
      return /^\/video\/\d+\/?$/.test(parsed.pathname) ? parsed.toString() : null;
    }
    if (rawHost === 'iframe.mediadelivery.net') {
      return /^\/embed\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname)
        ? parsed.toString()
        : null;
    }
    if (rawHost === 'youtube-nocookie.com') {
      return /^\/embed\/[A-Za-z0-9_-]{6,20}\/?$/.test(parsed.pathname)
        ? parsed.toString()
        : null;
    }
    const host = rawHost.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const match = parsed.pathname.match(/^\/([^/]+)\/?$/);
      const id = match?.[1];
      return id && YOUTUBE_ID_RE.test(id) ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (host === 'youtube.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam !== null) {
        return YOUTUBE_ID_RE.test(vParam) ? `https://www.youtube.com/embed/${vParam}` : null;
      }
      const match = parsed.pathname.match(/^\/(?:embed|shorts)\/([^/]+)\/?$/);
      const id = match?.[1];
      return id && YOUTUBE_ID_RE.test(id) ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (host === 'vimeo.com') {
      const match = parsed.pathname.match(/^\/(\d+)\/?$/);
      const id = match?.[1];
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
    if (host === 'loom.com') {
      const match = parsed.pathname.match(/^\/(?:share|embed)\/([A-Za-z0-9]+)\/?$/);
      const id = match?.[1];
      return id ? `https://www.loom.com/embed/${id}` : null;
    }
  } catch {
    return null;
  }
  return null;
}
