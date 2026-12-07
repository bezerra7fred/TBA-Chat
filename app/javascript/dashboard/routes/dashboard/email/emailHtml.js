import DOMPurify from 'dompurify';

// Second sanitization layer for e-mail bodies already cleaned by the server.
// Images never carry a src here: they are revealed only on request, through the
// authenticated proxy (data-email-src) or from inline data (data-email-inline-src).
export const EMAIL_SANITIZE_OPTIONS = {
  FORBID_TAGS: [
    'style',
    'script',
    'iframe',
    'frame',
    'object',
    'embed',
    'form',
    'input',
    'button',
    'textarea',
    'select',
    'svg',
    'math',
    'link',
    'meta',
    'base',
    'video',
    'audio',
    'source',
  ],
  FORBID_ATTR: [
    'src',
    'srcset',
    'action',
    'formaction',
    'background',
    'poster',
  ],
  ALLOW_DATA_ATTR: false,
  ADD_ATTR: [
    'target',
    'data-email-src',
    'data-email-inline-src',
    'data-email-cid',
  ],
  // Their values are opaque tokens or inline image data, never navigable URLs.
  ADD_URI_SAFE_ATTR: [
    'data-email-src',
    'data-email-inline-src',
    'data-email-cid',
  ],
  RETURN_DOM_FRAGMENT: true,
};

const INLINE_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i;

export const sanitizeEmailHtml = html => {
  const fragment = DOMPurify.sanitize(html || '', EMAIL_SANITIZE_OPTIONS);
  fragment.querySelectorAll('a').forEach(link => {
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer nofollow');
  });
  fragment.querySelectorAll('[data-email-inline-src]').forEach(node => {
    if (!INLINE_IMAGE.test(node.getAttribute('data-email-inline-src'))) {
      node.removeAttribute('data-email-inline-src');
    }
  });
  const container = document.createElement('div');
  container.appendChild(fragment);
  return container.innerHTML;
};

// Loads blocked images inside an already rendered body. Remote images go through
// the proxy as blobs (an <img> cannot send the session headers); inline data
// images are only copied to src. Returns the object URLs for later revocation.
export const revealEmailImages = async (root, loadImage) => {
  const objectUrls = [];
  root.querySelectorAll('img[data-email-inline-src]').forEach(img => {
    const value = img.getAttribute('data-email-inline-src');
    if (INLINE_IMAGE.test(value)) img.setAttribute('src', value);
  });
  const remote = [...root.querySelectorAll('img[data-email-src]')];
  await Promise.all(
    remote.map(async img => {
      try {
        const blob = await loadImage(img.getAttribute('data-email-src'));
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        img.setAttribute('src', url);
      } catch {
        img.setAttribute('data-email-failed', 'true');
      }
    })
  );
  return objectUrls;
};

export const formatBytes = bytes => {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};

export const parseAddressList = value =>
  (value || '')
    .split(/[,;\s]+/)
    .map(address => address.trim())
    .filter(Boolean);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isValidAddress = address =>
  address.length <= 320 && EMAIL.test(address);
