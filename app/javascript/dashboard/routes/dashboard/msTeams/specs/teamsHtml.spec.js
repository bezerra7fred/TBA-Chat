import { sanitizeTeamsHtml, loadTeamsImages, safeLink } from '../teamsHtml';

// Built at runtime so the linter does not read it as a script URL in source.
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':');

describe('sanitizeTeamsHtml', () => {
  it('applies the e-mail DOMPurify rules and hardens links', () => {
    const html = sanitizeTeamsHtml(
      '<p onclick="x()">Oi<script>alert(1)</script><iframe src="https://evil.test"></iframe>' +
        '<a href="javascript:alert(1)">a</a><a href="https://example.test">b</a></p>'
    );

    expect(html).not.toMatch(/script|onclick|iframe|javascript/);
    expect(html).toContain('href="https://example.test"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('target="_blank"');
  });

  it('keeps only the opaque proxy token of images, never a src', () => {
    const html = sanitizeTeamsHtml(
      '<img src="https://evil.test/x.png" data-teams-src="signed--token">' +
        '<img data-email-src="other"><span data-foo="1">x</span>'
    );

    expect(html).toContain('data-teams-src="signed--token"');
    expect(html).not.toMatch(/src="https|data-email-src|data-foo/);
  });
});

describe('loadTeamsImages', () => {
  beforeEach(() => {
    global.URL.createObjectURL = vi.fn(() => 'blob:teams-1');
  });

  it('loads each image once through the proxy and marks failures', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<img data-teams-src="ok"><img data-teams-src="bad">';
    const loadImage = vi.fn(token =>
      token === 'ok'
        ? Promise.resolve(new Blob(['x']))
        : Promise.reject(new Error('404'))
    );

    const urls = await loadTeamsImages(root, loadImage);
    await loadTeamsImages(root, loadImage);

    const [ok, bad] = root.querySelectorAll('img');
    expect(urls).toEqual(['blob:teams-1']);
    expect(ok.getAttribute('src')).toBe('blob:teams-1');
    expect(bad.getAttribute('data-teams-state')).toBe('failed');
    expect(bad.hasAttribute('src')).toBe(false);
    expect(loadImage).toHaveBeenCalledTimes(2);
  });
});

describe('safeLink', () => {
  it('accepts https links only', () => {
    expect(safeLink('https://tenant.sharepoint.com/a.docx')).toBe(
      'https://tenant.sharepoint.com/a.docx'
    );
    expect(safeLink(SCRIPT_URL)).toBeNull();
    expect(safeLink('http://example.test')).toBeNull();
    expect(safeLink('not a url')).toBeNull();
  });
});
