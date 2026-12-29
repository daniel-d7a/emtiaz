import { describe, expect, it } from 'vitest';
import { embedUrl } from './embed';

describe('embedUrl', () => {
  it('converts valid Google Drive file URLs to canonical /preview embed URL', () => {
    const id = '1AbC_dEf-1234567890XYZ';
    expect(embedUrl(`https://drive.google.com/file/d/${id}/view`)).toBe(
      `https://drive.google.com/file/d/${id}/preview`,
    );
    expect(embedUrl(`https://drive.google.com/file/d/${id}/view?usp=sharing`)).toBe(
      `https://drive.google.com/file/d/${id}/preview`,
    );
    expect(embedUrl(`https://drive.google.com/file/d/${id}/preview`)).toBe(
      `https://drive.google.com/file/d/${id}/preview`,
    );
    expect(embedUrl(`https://drive.google.com/file/d/${id}/edit`)).toBe(
      `https://drive.google.com/file/d/${id}/preview`,
    );
    expect(embedUrl(`https://drive.google.com/file/d/${id}`)).toBe(
      `https://drive.google.com/file/d/${id}/preview`,
    );
  });

  it('rejects spoofed subdomains, non-HTTPS, javascript:, and invalid Google Drive IDs', () => {
    const id = '1AbC_dEf-1234567890XYZ';
    expect(embedUrl(`https://drive.google.com.evil.com/file/d/${id}/view`)).toBeNull();
    expect(embedUrl(`https://evil-drive.google.com/file/d/${id}/view`)).toBeNull();
    expect(embedUrl(`https://www.drive.google.com/file/d/${id}/view`)).toBeNull();
    expect(embedUrl(`http://drive.google.com/file/d/${id}/view`)).toBeNull();
    expect(embedUrl('javascript:alert(1)')).toBeNull();
    expect(embedUrl('https://drive.google.com/file/d/short/view')).toBeNull();
    expect(embedUrl(`https://drive.google.com/file/d/${id}/view/extra`)).toBeNull();
    expect(embedUrl('https://drive.google.com/file/d/../../etc/passwd/view')).toBeNull();
    expect(embedUrl('https://drive.google.com/open?id=1AbC_dEf-1234567890XYZ')).toBeNull();
    expect(embedUrl('not-a-url')).toBeNull();
  });

  it('continues supporting YouTube, Vimeo, Bunny Stream, and Loom over HTTPS', () => {
    expect(embedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    );
    expect(embedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    );
    expect(embedUrl('https://vimeo.com/123456789')).toBe(
      'https://player.vimeo.com/video/123456789',
    );
    expect(embedUrl('https://iframe.mediadelivery.net/embed/123/abc-def')).toBe(
      'https://iframe.mediadelivery.net/embed/123/abc-def',
    );
    expect(embedUrl('https://www.loom.com/share/abc123def456')).toBe(
      'https://www.loom.com/embed/abc123def456',
    );
    expect(embedUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    );
    expect(embedUrl('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    );
    expect(embedUrl('https://player.vimeo.com/video/123456789')).toBe(
      'https://player.vimeo.com/video/123456789',
    );
    expect(embedUrl('https://youtube-nocookie.com/embed/dQw4w9WgXcQ')).toBe(
      'https://youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
  });

  it('rejects YouTube path-injection bypasses, empty youtu.be/, userinfo, ports, and invalid Vimeo/Loom IDs', () => {
    expect(embedUrl('https://youtu.be/')).toBeNull();
    expect(embedUrl('https://youtu.be/../../etc/passwd')).toBeNull();
    expect(embedUrl('https://www.youtube.com/watch?v=../../etc/passwd')).toBeNull();
    expect(embedUrl('https://www.youtube.com/embed/../../etc/passwd')).toBeNull();
    expect(embedUrl('https://www.youtube.com/shorts/../../etc/passwd')).toBeNull();
    expect(embedUrl('https://www.youtube.com/channel/UC12345678')).toBeNull();
    expect(embedUrl('https://user:pass@youtu.be/dQw4w9WgXcQ')).toBeNull();
    expect(embedUrl('https://user@iframe.mediadelivery.net/embed/123/abc-def')).toBeNull();
    expect(embedUrl('https://iframe.mediadelivery.net:8443/embed/123/abc-def')).toBeNull();
    expect(embedUrl('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')).toBeNull();
    expect(embedUrl('https://www.player.vimeo.com/video/123456789')).toBeNull();
    expect(embedUrl('https://player.vimeo.com/api/123456789')).toBeNull();
    expect(embedUrl('https://iframe.mediadelivery.net/play/123/abc-def')).toBeNull();
    expect(embedUrl('https://vimeo.com/abc123')).toBeNull();
    expect(embedUrl('https://vimeo.com/123/extra')).toBeNull();
    expect(embedUrl('https://www.loom.com/share/abc-def_123')).toBeNull();
    expect(embedUrl('https://www.loom.com/share/')).toBeNull();
  });
});
