import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import loadConfig from 'tailwindcss/loadConfig';
import sidebar from '../../sidebar/Sidebar.vue?raw';
import sidePanel from '../SidePanel.vue?raw';
import spinner from '../../spinner/Spinner.vue?raw';

const baseStyles = readFileSync(
  'app/javascript/dashboard/assets/scss/_base.scss',
  'utf8'
);

const sidebarClasses = sidebar.match(
  /class="(bg-n-background flex flex-col[^"]+)"/
)[1];
const sidebarTransition = sidebar.match(/'(transition-transform[^']+)':/)[1];
const panelClasses = sidePanel.match(
  /class="(fixed z-50 flex flex-col[^"]+)"/
)[1];
const panelTransition = sidePanel.match(
  /enter-active-class="(transition-transform[^"]+)"/
)[1];
const buttonRule = baseStyles.match(/button \{[\s\S]*?\n\}/)[0];

const markup = `<aside id="motion-sidebar" class="${sidebarClasses} ${sidebarTransition} duration-fast">
  <button id="motion-control" class="transition-all duration-100">Search</button>
  <span id="motion-spinner" data-loading-indicator class="animate-spin"></span>
  <span id="motion-decoration" class="animate-bounce"></span>
</aside>
<aside id="motion-panel" class="${panelClasses} ${panelTransition}"><button id="motion-close">Close</button></aside>`;

let css;
const applicableStyles = async (reduced, width) => {
  vi.stubGlobal('matchMedia', query => ({
    matches: query.includes('prefers-reduced-motion')
      ? reduced
      : width >= Number(query.match(/min-width:\s*([\d.]+)px/)?.[1] || 0),
  }));
  if (!css) {
    const config = loadConfig(`${process.cwd()}/tailwind.config.js`);
    css = (
      await postcss([
        tailwind({
          ...config,
          plugins: [],
          safelist: [],
          content: [{ raw: markup, extension: 'html' }],
        }),
      ]).process(
        `@tailwind base;@tailwind components;@tailwind utilities;${buttonRule}`,
        { from: undefined }
      )
    ).css;
  }
  // jsdom does not implement this CSS cascade. Check the generated declarations
  // and their priority; computed styles are exercised separately in Chromium.
  const rules = [];
  postcss.parse(css).walkRules(rule => {
    let parent = rule.parent;
    while (parent) {
      if (
        parent.type === 'atrule' &&
        parent.name === 'media' &&
        !matchMedia(parent.params).matches
      )
        return;
      parent = parent.parent;
    }
    rules.push(rule);
  });
  return (token, property) => {
    const selector = '.' + token;
    const rule = rules.find(candidate =>
      candidate.selector
        .replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, hex, character) =>
          hex ? String.fromCodePoint(parseInt(hex, 16)) : character
        )
        .includes(selector)
    );
    return rule?.nodes.find(node => node.prop === property);
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('project CSS reduced motion cascade', () => {
  it('retains the normal durations for the desktop sidebar, drawer and controls', async () => {
    const declaration = await applicableStyles(false, 1440);
    expect(declaration('md:duration-200', 'transition-duration').value).toBe(
      '200ms'
    );
    expect(declaration('duration-fast', 'transition-duration').value).toBe(
      '250ms'
    );
    expect(declaration('duration-100', 'transition-duration').value).toBe(
      '100ms'
    );
    expect(
      declaration('motion-reduce:!duration-0', 'transition-duration')
    ).toBeUndefined();
  });

  it.each([390, 1440])(
    'zeros surface and descendant transitions at %i px with matchMedia true',
    async width => {
      const declaration = await applicableStyles(true, width);
      expect(matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
      ['', '[&_*]:'].forEach(scope => {
        const durationToken = `motion-reduce:${scope}!duration-0`;
        const transitionToken = `motion-reduce:${scope}!transition-none`;
        [sidebarClasses, panelClasses].forEach(classes => {
          expect(classes.split(' ')).toContain(durationToken);
          expect(classes.split(' ')).toContain(transitionToken);
        });
        expect(declaration(durationToken, 'transition-duration')).toMatchObject(
          { value: '0s', important: true }
        );
        expect(
          declaration(transitionToken, 'transition-property')
        ).toMatchObject({ value: 'none', important: true });
      });
      if (width >= 768)
        expect(
          declaration('md:duration-200', 'transition-duration').important
        ).toBeFalsy();
      expect(declaration('animate-spin', 'animation').value).toBe(
        'spin 1s linear infinite'
      );
      const decorative =
        'motion-reduce:[&_*:not([data-loading-indicator],[data-loading-indicator]_*,.spinner,.spinner_*)]:!animate-none';
      [sidebarClasses, panelClasses].forEach(classes => {
        expect(classes.split(' ')).toContain(decorative);
      });
      expect(declaration(decorative, 'animation')).toMatchObject({
        value: 'none',
        important: true,
      });
      expect(spinner).toContain('data-loading-indicator');
    }
  );

  it('responds when the preference changes during the session', async () => {
    let declaration = await applicableStyles(false, 1440);
    expect(
      declaration('motion-reduce:!duration-0', 'transition-duration')
    ).toBeUndefined();
    declaration = await applicableStyles(true, 1440);
    expect(
      declaration('motion-reduce:!duration-0', 'transition-duration').value
    ).toBe('0s');
    declaration = await applicableStyles(false, 1440);
    expect(
      declaration('motion-reduce:!duration-0', 'transition-duration')
    ).toBeUndefined();
  });
});
