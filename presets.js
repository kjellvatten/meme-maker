// Everything the pickers offer.
// Boxes: x and y are the middle of the box; x, y, w and h are fractions of the whole meme.

export const TEXT = {
  text: '', hint: 'Your text', x: .5, y: .5, w: .8, h: .2, rot: 0, font: 'impact', size: 14, case: 'upper',
  color: '#ffffff', edge: '#000000', outline: 6, align: 'center', bg: '', move: 'None', from: 0, to: 1,
};
export const STICKER = { x: .5, y: .5, w: .3, rot: 0, move: 'None', from: 0, to: 1 };

export const FONTS = {
  impact: ['Impact', '% Impact, Anton, sans-serif'],
  sans: ['Arial', 'bold % Arial, Helvetica, sans-serif'],
  serif: ['Times', '% "Times New Roman", Times, serif'],
  comic: ['Comic Sans', '% "Comic Sans MS", "Comic Sans", "Chalkboard SE", cursive'],
  mono: ['Typewriter', 'bold % "Courier New", monospace'],
};

export const CASES = {
  upper: ['CAPITALS', s => s.toUpperCase()],
  none: ['As typed', s => s],
  mock: ['mOcKiNg', s => [...s].map((c, i) => i % 2 ? c.toUpperCase() : c.toLowerCase()).join('')],
};

// Sliders for the picture: label, lowest, highest, and the value that changes nothing.
export const FX = {
  bright: ['Brightness', 0, 200, 100],
  contrast: ['Contrast', 0, 300, 100],
  sat: ['Colour', 0, 400, 100],
  hue: ['Hue', -180, 180, 0],
  blur: ['Blur', 0, 100, 0],
  sharp: ['Sharpen', 0, 100, 0],
  noise: ['Noise', 0, 100, 0],
  pixel: ['Pixelate', 0, 100, 0],
  jpeg: ['JPEG damage', 0, 100, 0],
};

// Layouts place the text. `pad` is empty space around the picture (top, right, bottom, left) in picture widths.
// A box with `bar` is measured inside that empty space instead of the whole meme.
export const LAYOUTS = {
  classic: {
    name: 'Top and bottom text',
    text: [{ y: .11, w: .96, h: .18, hint: 'Top text' }, { y: .89, w: .96, h: .18, hint: 'Bottom text' }],
  },
  reaction: {
    name: 'Reaction image', pad: [.24, 0, 0, 0],
    text: [{ bar: 'top', w: .94, h: .86, font: 'sans', case: 'none', color: '#000000', outline: 0, hint: 'When it works on the first try' }],
  },
  poster: {
    name: 'Demotivational poster', pad: [.07, .07, .27, .07], bg: '#000000', line: '#ffffff',
    text: [
      { bar: 'bottom', y: .42, w: .86, h: .42, font: 'serif', size: 20, outline: 0, hint: 'Teamwork' },
      { bar: 'bottom', y: .78, w: .86, h: .24, font: 'serif', case: 'none', outline: 0, hint: 'So everyone else can do it for you.' },
    ],
  },
  news: {
    name: 'Breaking news',
    text: [
      { y: .84, w: 1, h: .16, font: 'sans', case: 'none', color: '#000000', outline: 0, bg: '#ffffff', hint: 'Local cat refuses to comment' },
      { y: .96, w: 1, h: .08, font: 'sans', case: 'none', color: '#000000', outline: 0, bg: '#ffd60a', hint: 'More at eleven, if the cat allows it' },
      { x: .2, y: .72, w: .4, h: .08, font: 'sans', outline: 0, bg: '#cc0000', text: 'Breaking news' },
      { x: .9, y: .07, w: .14, h: .08, font: 'sans', outline: 0, bg: '#cc0000', text: 'Live' },
    ],
  },
};

// Looks are slider settings. `all` also applies them to the text and stickers.
export const LOOKS = {
  plain: { name: 'Plain' },
  fried: { name: 'Deep-fried', bright: 108, contrast: 190, sat: 330, sharp: 60, noise: 25, jpeg: 60, all: true },
  jpeg: { name: 'Needs more JPEG', jpeg: 78, all: true },
  gray: { name: 'Black and white', sat: 0, contrast: 130 },
  pixel: { name: 'Pixels', pixel: 25, sat: 130 },
};

const svg = (w, h, body, scale = 3) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
export const STICKERS = {
  'Deal with it': svg(28, 5, '<path shape-rendering="crispEdges" d="M0 0h28v2H0zM3 2h10v1H3zm1 1h8v1H4zm1 1h6v1H5zM16 2h10v1H16zm1 1h8v1h-8zm1 1h6v1h-6z"/><path fill="#fff" shape-rendering="crispEdges" d="M5 1h1v1H5zm2 0h1v1H7zM6 2h1v1H6zm2 0h1v1H8zM7 3h1v1H7zm11-2h1v1h-1zm2 0h1v1h-1zm-1 1h1v1h-1zm2 0h1v1h-1zm-1 1h1v1h-1z"/>', 24),
  'Laser eye': svg(200, 100, '<radialGradient id="g"><stop stop-color="#fff"/><stop offset=".25" stop-color="#ff9d8f"/><stop offset=".5" stop-color="red" stop-opacity=".8"/><stop offset="1" stop-color="red" stop-opacity="0"/></radialGradient><ellipse cx="100" cy="50" rx="100" ry="10" fill="url(#g)"/><circle cx="100" cy="50" r="46" fill="url(#g)"/>'),
  'Red circle': svg(200, 130, '<ellipse cx="100" cy="65" rx="92" ry="57" fill="none" stroke="red" stroke-width="10"/>'),
  'Red arrow': svg(200, 120, '<path fill="red" d="M5 42h110V12l80 48-80 48V78H5z"/>'),
  'Speech bubble': svg(300, 200, '<path fill="#fff" stroke="#000" stroke-width="5" d="M25 8h250q18 0 18 18v96q0 18-18 18H125l-62 52 14-52H25q-18 0-18-18V26Q7 8 25 8z"/>'),
  'Censor bar': svg(300, 60, '<path d="M0 0h300v60H0z"/>'),
};

export const EMOJI = '😂 🤣 😭 💀 🔥 💯 👌 🤡 🗿 😎 🥶 🤔 😳 👀 🙏 💪 🧠 👑 🚨 ❤️ ✨ 💩 🐸 👍 👎 🤌 🫡 🤯 😤 🥹 🎉 ⚠️'.split(' ');
