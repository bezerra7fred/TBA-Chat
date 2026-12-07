import DOMPurify from 'dompurify';
import { EMAIL_SANITIZE_OPTIONS } from '../email/emailHtml';

// Second sanitization layer for Teams message bodies already cleaned by the
// server: the very same DOMPurify rules as e-mail. Images never carry a src
// here; inline images of the message come through the authenticated proxy from
// an opaque, signed token (data-teams-src).
const OPTIONS = {
  ...EMAIL_SANITIZE_OPTIONS,
  ADD_ATTR: ['target', 'data-teams-src'],
  ADD_URI_SAFE_ATTR: ['data-teams-src'],
};

export const sanitizeTeamsHtml = html => {
  const fragment = DOMPurify.sanitize(html || '', OPTIONS);
  fragment.querySelectorAll('a').forEach(link => {
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer nofollow');
  });
  const container = document.createElement('div');
  container.appendChild(fragment);
  return container.innerHTML;
};

// Loads the inline images of rendered messages through the proxy as blobs (an
// <img> cannot send the session headers). Each token is fetched once; returns
// the object URLs created, for later revocation.
export const loadTeamsImages = async (root, loadImage) => {
  const objectUrls = [];
  const pending = [
    ...root.querySelectorAll('img[data-teams-src]:not([data-teams-state])'),
  ];
  await Promise.all(
    pending.map(async img => {
      img.setAttribute('data-teams-state', 'loading');
      try {
        const blob = await loadImage(img.getAttribute('data-teams-src'));
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        img.setAttribute('src', url);
        img.setAttribute('data-teams-state', 'loaded');
      } catch {
        img.setAttribute('data-teams-state', 'failed');
      }
    })
  );
  return objectUrls;
};

// Only https links reach the UI from the server; this guards the href again.
export const safeLink = url => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
};
