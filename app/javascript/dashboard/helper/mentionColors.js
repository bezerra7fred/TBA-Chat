// The mention chip pairs a light blue background with the darkest blue text in
// each theme. These are the palette values from the dashboard theme; the spec
// keeps the pair above the 4.5:1 required for readable text.
export const MENTION_CONTRAST = {
  light: {
    background: [233, 243, 255], // blue-3
    text: [11, 50, 101], // blue-12
  },
  dark: {
    background: [15, 40, 68], // blue-4
    text: [205, 227, 255], // blue-12
  },
};

const channelToLinear = channel => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

export const relativeLuminance = rgb =>
  0.2126 * channelToLinear(rgb[0]) +
  0.7152 * channelToLinear(rgb[1]) +
  0.0722 * channelToLinear(rgb[2]);

export const contrastRatio = (foreground, background) => {
  const lighter = Math.max(
    relativeLuminance(foreground),
    relativeLuminance(background)
  );
  const darker = Math.min(
    relativeLuminance(foreground),
    relativeLuminance(background)
  );
  return (lighter + 0.05) / (darker + 0.05);
};

export const mentionContrastRatio = theme => {
  const pair = MENTION_CONTRAST[theme];
  return contrastRatio(pair.text, pair.background);
};
