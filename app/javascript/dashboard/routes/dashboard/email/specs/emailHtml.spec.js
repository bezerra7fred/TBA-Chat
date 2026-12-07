import {
  sanitizeEmailHtml,
  revealEmailImages,
  parseAddressList,
  isValidAddress,
  formatBytes,
} from '../emailHtml';

describe('sanitizeEmailHtml', () => {
  it('strips scripts, handlers and active content even if the server missed them', () => {
    /* eslint-disable no-script-url */
    const html = sanitizeEmailHtml(`
      <p onclick="steal()">Olá</p><script>alert(1)</script>
      <img src="https://track.example/p.gif" onerror="alert(2)">
      <svg onload="alert(3)"></svg><iframe src="https://evil.example"></iframe>
      <style>body{display:none}</style><a href="javascript:alert(4)">x</a>
      <form><input name="password"></form>
    `);
    /* eslint-enable no-script-url */

    expect(html).toContain('Olá');
    expect(html).not.toMatch(
      /<script|onerror|onclick|onload|<svg|<iframe|<style|<form|<input/i
    );
    // eslint-disable-next-line no-script-url
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('track.example');
  });

  it('keeps proxy tokens but never an image src', () => {
    const html = sanitizeEmailHtml(
      '<img data-email-src="token-123" alt="logo"><img data-email-inline-src="data:image/png;base64,AAAA">'
    );
    const root = document.createElement('div');
    root.innerHTML = html;
    const images = root.querySelectorAll('img');

    expect(images[0].getAttribute('data-email-src')).toBe('token-123');
    expect(images[0].hasAttribute('src')).toBe(false);
    expect(images[1].getAttribute('data-email-inline-src')).toBe(
      'data:image/png;base64,AAAA'
    );
  });

  it('drops inline data that is not a raster image', () => {
    const html = sanitizeEmailHtml(
      '<img data-email-inline-src="data:text/html;base64,PHNjcmlwdD4=">'
    );

    expect(html).not.toContain('data:text/html');
  });

  it('opens links in a new tab without opener', () => {
    const html = sanitizeEmailHtml('<a href="https://example.test">site</a>');

    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });
});

describe('revealEmailImages', () => {
  it('loads remote images through the given loader and inline images directly', async () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<img data-email-src="tok-1"><img data-email-inline-src="data:image/png;base64,AAAA">';
    const createObjectURL = vi.fn(() => 'blob:local/1');
    global.URL.createObjectURL = createObjectURL;
    const loader = vi.fn().mockResolvedValue(new Blob(['x']));

    const urls = await revealEmailImages(root, loader);

    expect(loader).toHaveBeenCalledWith('tok-1');
    expect(urls).toEqual(['blob:local/1']);
    const [remote, inline] = root.querySelectorAll('img');
    expect(remote.getAttribute('src')).toBe('blob:local/1');
    expect(inline.getAttribute('src')).toBe('data:image/png;base64,AAAA');
  });

  it('marks images that fail to load instead of throwing', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<img data-email-src="tok-2">';

    await revealEmailImages(root, vi.fn().mockRejectedValue(new Error('404')));

    expect(root.querySelector('img').getAttribute('data-email-failed')).toBe(
      'true'
    );
    expect(root.querySelector('img').hasAttribute('src')).toBe(false);
  });
});

describe('address helpers', () => {
  it('splits and validates recipient lists', () => {
    expect(parseAddressList('a@x.test, b@y.test; c@z.test')).toEqual([
      'a@x.test',
      'b@y.test',
      'c@z.test',
    ]);
    expect(isValidAddress('a@x.test')).toBe(true);
    expect(isValidAddress('not-an-address')).toBe(false);
  });

  it('formats attachment sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });
});
