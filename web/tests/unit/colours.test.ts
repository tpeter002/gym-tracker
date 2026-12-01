import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The stylesheet promises text at 4.5:1 against whatever it sits on. This
// works the ratios out from the colour tokens, light and dark, so a token
// can't be nudged below that without a test saying so. It also holds the
// colours named outside the stylesheet — the page's and the manifest's — to it.

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const css = read('src/styles.css');

type Tokens = Record<string, string>;
const tokensIn = (block: string): Tokens =>
  Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));

const light = tokensIn(/:root \{([\s\S]*?)\n\}/.exec(css)![1]);
const dark = { ...light, ...tokensIn(/prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\n {2}\}/.exec(css)![1]) };

type Colour = [red: number, green: number, blue: number, alpha: number];

function parse(value: string): Colour {
  if (value.startsWith('#')) return [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16)).concat(1) as Colour;
  const [red, green, blue, alpha = 1] = /rgba?\(([^)]+)\)/.exec(value)![1].split(',').map(Number);
  return [red, green, blue, alpha];
}

/** A see-through colour as it looks on top of a solid one. */
const over = ([red, green, blue, alpha]: Colour, under: Colour): Colour =>
  [red * alpha + under[0] * (1 - alpha), green * alpha + under[1] * (1 - alpha), blue * alpha + under[2] * (1 - alpha), 1];

function luminance([red, green, blue]: Colour): number {
  const channel = (value: number) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

/** The contrast of `text` on `layers`: a solid colour first, then whatever see-through fills lie on it. */
function contrast(theme: Tokens, text: string, layers: string[]): number {
  const background = layers.slice(1).reduce((under, layer) => over(parse(theme[layer]), under), parse(theme[layers[0]]));
  const [lighter, darker] = [luminance(over(parse(theme[text]), background)), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Every pairing of a text colour with a background that the stylesheet uses for words, and where. */
const TEXT: [what: string, text: string, layers: string[]][] = [
  ['secondary text on the page', 'text-2', ['bg']],
  ['secondary text on a card', 'text-2', ['surface']],
  ['a tab bar label', 'text-2', ['bg', 'bar-bg']],
  ['the current tab', 'accent', ['bg', 'bar-bg']],
  ['a link on the page', 'accent', ['bg']],
  ['a link on a card', 'accent', ['surface']],
  ['a tinted button on the page', 'accent', ['bg', 'accent-soft']],
  ['a badge on a card', 'accent', ['surface', 'accent-soft']],
  ['a pill or a dialog button', 'accent', ['surface', 'fill']],
  ['a search field on the page', 'text-2-on-fill', ['bg', 'fill-2']],
  ['a search field on a card', 'text-2-on-fill', ['surface', 'fill-2']],
  ["a set cell's placeholder", 'text-2-on-fill', ['surface', 'fill']],
  ["last time's numbers in a ticked row", 'text-2-on-fill', ['surface', 'green-soft']],
  ['a chip', 'text', ['bg', 'fill-2']],
  ['a filled button', 'on-accent', ['accent-fill']],
  ['green text on a card', 'green', ['surface']],
  ['green text on the page', 'green', ['bg']],
  ['"Rest over"', 'green', ['bg', 'green-soft']],
  ['red text on a card', 'red', ['surface']],
  ['red text on the page', 'red', ['bg']],
  ['a destructive dialog button', 'red', ['surface', 'fill']],
  ['a warm-up label on a card', 'warm', ['surface']],
  ['a warm-up label in a ticked row', 'warm', ['surface', 'green-soft']],
];

describe.each([['light', light], ['dark', dark]] as const)('text in the %s theme', (_, theme) => {
  it.each(TEXT)('%s reads at 4.5:1 or better', (_what, text, layers) => {
    expect(contrast(theme, text, layers)).toBeGreaterThanOrEqual(4.5);
  });

  it('a tick on its green button is a shape, held to 3:1', () => {
    expect(contrast(theme, 'on-accent', ['green-fill'])).toBeGreaterThanOrEqual(3);
  });
});

describe('the sums', () => {
  it('agree with known ratios', () => {
    const plain = { black: '#000000', white: '#ffffff', grey: '#767676', veil: 'rgba(0, 0, 0, 0.5)' };
    expect(contrast(plain, 'black', ['white'])).toBeCloseTo(21, 5);
    expect(contrast(plain, 'grey', ['white'])).toBeCloseTo(4.54, 2); // the well-known lightest grey that passes on white
    expect(contrast(plain, 'white', ['white', 'veil'])).toBeCloseTo(3.98, 2); // white on mid-grey (#808080)
  });
});

describe('the colours named outside the stylesheet', () => {
  const page = read('index.html');
  const manifest = JSON.parse(read('public/manifest.webmanifest')) as { theme_color: string; background_color: string };
  const themeColour = (scheme: string) => new RegExp(`name="theme-color" content="(#\\w+)" media="\\(prefers-color-scheme: ${scheme}\\)"`).exec(page)?.[1];

  it("are the page's own background, in each theme", () => {
    expect(themeColour('light')).toBe(light.bg);
    expect(themeColour('dark')).toBe(dark.bg);
  });

  it('are the same in the manifest, which knows only the light theme', () => {
    expect(manifest.theme_color).toBe(light.bg);
    expect(manifest.background_color).toBe(light.bg);
  });

  it('are painted light or dark before the stylesheet has loaded', () => {
    expect(page).toContain('<meta name="color-scheme" content="light dark" />');
  });
});
