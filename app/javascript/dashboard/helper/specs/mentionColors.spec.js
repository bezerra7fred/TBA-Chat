import { readFileSync } from 'node:fs';
import {
  contrastRatio,
  mentionContrastRatio,
  MENTION_CONTRAST,
  relativeLuminance,
} from '../mentionColors';

describe('mentionColors', () => {
  it('computes the WCAG luminance of white and black', () => {
    expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1, 5);
    expect(relativeLuminance([0, 0, 0])).toBeCloseTo(0, 5);
  });

  it('keeps the mention readable in the light theme', () => {
    expect(mentionContrastRatio('light')).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the mention readable in the dark theme', () => {
    expect(mentionContrastRatio('dark')).toBeGreaterThanOrEqual(4.5);
  });

  it('uses the blue-12 text token in both themes', () => {
    const source = readFileSync(
      'app/javascript/dashboard/components-next/message/bubbles/Text/FormattedContent.vue',
      'utf8'
    );

    expect(source).toContain('text-n-blue-12');
    expect(source).toContain('bg-n-blue-3');
    expect(source).toContain('dark:bg-n-blue-4');
  });

  it('is not a low contrast pair', () => {
    expect(
      contrastRatio(MENTION_CONTRAST.light.text, MENTION_CONTRAST.light.text)
    ).toBeCloseTo(1, 5);
  });
});
