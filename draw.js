// Draws one moment of a meme. The preview and every export use draw(), so what you see is what you save.
import { CASES, FONTS, FX } from './presets.js';

const wave = (t, perSecond = 1) => Math.sin(2 * Math.PI * perSecond * t);   // whole turns per second, so clips loop cleanly
const part = n => Math.min(1, Math.max(0, n));

// Where a text or sticker is, t seconds after it appears: x and y in fractions of the meme, r degrees, s scale, a opacity.
// d is how many seconds it shows, n how many letters it has.
export const MOVES = {
  None: () => ({}),
  Shake: t => ({ x: .008 * wave(t, 9), y: .008 * wave(t + .04, 7), r: 2 * wave(t, 8) }),
  Pulse: t => ({ s: 1 + .12 * wave(t) }),
  Swing: t => ({ r: 14 * wave(t) }),
  Bounce: t => ({ y: -.06 * Math.abs(wave(t)) }),
  Spin: t => ({ r: 360 * t }),
  Blink: t => ({ a: t % .5 < .25 ? 1 : 0 }),
  'Fade in': t => ({ a: part(t * 2) }),
  'Pop in': t => { const p = part(t * 3); return { s: p * (1 + .6 * Math.sin(Math.PI * p)) }; },
  'Slide in': t => ({ x: -((1 - part(t * 2)) ** 3) }),
  Typewriter: (t, d, n) => ({ chars: t * Math.max(15, 1.3 * n / d) }),     // faster in a short clip, or the end would be missing
};

// The same for the picture itself; d is the length of the clip. The scale stays above 1 so that no edge shows.
export const PICTURE_MOVES = {
  None: () => ({}),
  'Slow zoom in': (t, d) => ({ s: 1 + .4 * t / d }),
  'Slow zoom out': (t, d) => ({ s: 1.4 - .4 * t / d }),
  'Dramatic zoom': (t, d) => ({ s: 1 + .5 * Math.min(2, Math.floor(3 * t / d)) }),
  'Pan across': (t, d) => ({ s: 1.25, x: .125 - .25 * t / d }),
  Shake: t => ({ s: 1.08, x: .02 * wave(t, 9), y: .02 * wave(t + .04, 7), r: .6 * wave(t, 8) }),
  Pulse: t => ({ s: 1.06 + .06 * wave(t) }),
};

export const duration = m => m.base.video ? (m.trim[1] - m.trim[0]) / m.speed : m.dur;
export const isMoving = m => !!m.base.dur || m.move !== 'None'
  || m.layers.some(l => l.media?.dur || l.move !== 'None' || l.from > 0 || l.to < 1);

// Pixel sizes of the whole meme (W, H) and of the picture inside it. `max` is the longest side.
export function layout(m, max = 1920) {
  const { w, h } = m.base, [top, right, bottom, left] = m.pad;
  const fullW = w * (1 + left + right), fullH = h + w * (top + bottom), long = Math.max(fullW, fullH);
  const k = Math.min(max, Math.max(800, long)) / long;            // small pictures grow, so that text stays sharp
  const even = n => 2 * Math.max(1, Math.round(n * k / 2));       // video needs even sizes
  const W = even(fullW), H = even(fullH), px = n => Math.round(n * w * k);
  return { W, H, x: px(left), y: px(top), w: W - px(left) - px(right), h: H - px(top) - px(bottom) };
}

const canvas = () => document.createElement('canvas');
const sheet = canvas(), page = canvas(), small = canvas();        // the picture alone, the whole meme, and a JPEG in the making

function sized(cv, w, h) {
  if (cv.width !== w || cv.height !== h) Object.assign(cv, { width: w, height: h });
  return cv.getContext('2d');
}

let queue = Promise.resolve();
// One at a time, because every drawing uses the same scratch canvases.
export const draw = (...args) => queue = queue.catch(() => {}).then(() => paint(...args));

async function paint(cv, m, t, { frame = m.base.at(t), max } = {}) {
  const { W, H, x, y, w, h } = layout(m, max), d = duration(m), p = sized(sheet, w, h), c = sized(page, W, H);
  p.fillStyle = c.fillStyle = m.bg;
  p.fillRect(0, 0, w, h);
  p.save();
  place(p, PICTURE_MOVES[m.move](t, d), w / 2, h / 2, w, h);
  p.drawImage(frame, -w / 2, -h / 2, w, h);
  p.restore();
  const picture = m.fx.all ? sheet : await effects(sheet, m.fx, t);
  c.fillRect(0, 0, W, H);
  stamp(c, picture, x, y, w, h);
  if (m.line) {
    const gap = W / 120;
    c.strokeStyle = m.line; c.lineWidth = W / 400;
    c.strokeRect(x - gap, y - gap, w + 2 * gap, h + 2 * gap);
  }
  for (const l of [...m.layers].sort((a, b) => (a.z ?? 0) - (b.z ?? 0))) drawLayer(c, l, t, d, W, H);
  const done = m.fx.all ? await effects(page, m.fx, t) : page;
  stamp(sized(cv, W, H), done, 0, 0, W, H);
}

function stamp(c, picture, x, y, w, h) {
  c.drawImage(picture, x, y, w, h);
  picture.close?.();                                              // frees the memory of a JPEG frame right away
}

function place(c, { x = 0, y = 0, r = 0, s = 1, a = 1 }, cx, cy, W, H, rot = 0) {
  c.translate(cx + x * W, cy + y * H);
  c.rotate((rot + r) * Math.PI / 180);
  c.scale(s, s);
  c.globalAlpha = a;
}

function drawLayer(c, l, t, d, W, H) {
  const since = t - l.from * d;
  if (since < 0 || (l.to < 1 && t >= l.to * d)) return;
  const move = MOVES[l.move](since, (l.to - l.from) * d, l.text?.length), w = l.w * W;
  c.save();
  place(c, move, l.x * W, l.y * H, W, H, l.rot);
  if (l.media) {
    const h = w * l.media.h / l.media.w;
    c.drawImage(l.media.at(since), -w / 2, -h / 2, w, h);
  } else drawText(c, l, w, l.h * H, Math.min(W, H) * l.size / 100, move.chars);
  c.restore();
}

const LINE = 1.15;   // line height in letter heights
const FILL = .95;    // how much of its box a text may fill

function drawText(c, l, w, h, max, chars = Infinity) {
  if (l.bg) { c.fillStyle = l.bg; c.fillRect(-w / 2, -h / 2, w, h); }
  if (!l.text.trim()) return;
  const inner = w * FILL, { size, lines } = fit(c, CASES[l.case][1](l.text), FONTS[l.font][1], inner, h * FILL, max);
  const edge = size * l.outline / 50, top = c.measureText(lines[0]).actualBoundingBoxAscent + edge / 2;
  let middle = c.measureText('H').actualBoundingBoxAscent / 2;
  // Letters like Å are taller. They push the text down before they stick out of the box, where the picture may end.
  middle += Math.max(0, top - middle + (lines.length - 1) / 2 * size * LINE - h / 2);
  Object.assign(c, { fillStyle: l.color, strokeStyle: l.edge, lineWidth: edge, lineJoin: 'round' });
  lines.forEach((line, i) => {
    const wide = c.measureText(line).width, letters = [...line];
    const x = { left: -inner / 2, center: -wide / 2, right: inner / 2 - wide }[l.align];
    const y = (i - (lines.length - 1) / 2) * size * LINE + middle, shown = letters.slice(0, Math.max(0, chars)).join('');
    chars -= letters.length;
    if (l.outline) c.strokeText(shown, x, y);
    c.fillText(shown, x, y);
  });
}

// The largest letters, up to max, at which the wrapped text fits its box. Leaves the font set on c.
export function fit(c, text, font, w, h, max) {
  const at = size => {
    c.font = font.replace('%', size + 'px');
    const lines = wrap(text, s => c.measureText(s).width <= w);
    return { size, lines, ok: lines.length * size * LINE <= h && lines.every(s => c.measureText(s).width <= w) };
  };
  let low = 1, high = max, best = at(max);
  if (best.ok) return best;
  best = at(low);
  for (let i = 0; i < 12; i++) {
    const mid = at((low + high) / 2);
    if (mid.ok) { best = mid; low = mid.size; } else high = mid.size;
  }
  c.font = font.replace('%', best.size + 'px');
  return best;
}

const wrap = (text, fits) => text.split('\n').flatMap(paragraph => {
  const lines = [''];
  for (const word of paragraph.split(' ')) {
    const longer = lines.at(-1) && lines.at(-1) + ' ' + word;
    if (!lines.at(-1)) lines[lines.length - 1] = word;
    else if (fits(longer)) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
});

const ruler = canvas().getContext('2d');

// What the letters of l really look like. size: in percent of the meme's shorter side; a small box makes them smaller than l.size.
// wide: every line, in percent of the box; high: one line, the same way.
export function measure(m, l) {
  const { W, H } = layout(m), unit = Math.min(W, H) / 100, w = l.w * W, h = l.h * H;
  const { size, lines } = fit(ruler, CASES[l.case][1](l.text || l.hint), FONTS[l.font][1], w * FILL, h * FILL, l.size * unit);
  return { size: size / unit, wide: lines.map(s => ruler.measureText(s).width / w * 100), high: size * LINE / h * 100 };
}

// Sets the size of the letters, and makes the box large enough for them.
export function setLetterSize(m, l, size) {
  const { W, H } = layout(m), px = Math.min(W, H) / 100 * size, text = CASES[l.case][1](l.text || l.hint);
  const wide = s => ruler.measureText(s).width / FILL / W, inside = (n, side) => Math.min(1 - side / 2, Math.max(side / 2, n));
  ruler.font = FONTS[l.font][1].replace('%', px + 'px');
  l.size = size;
  const w = Math.min(1, 1.001 * Math.max(...text.split(/\s/).map(wide)));
  if (w > l.w) { l.w = w; l.x = inside(l.x, w); }
  const h = Math.min(1, 1.001 * wrap(text, s => wide(s) <= l.w).length * px * LINE / FILL / H);
  if (h > l.h) { l.h = h; l.y = inside(l.y, h); }
}

// ---------- The sliders. A shader, because Safari has no canvas filters. ----------

const VERTEX = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0, 1); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D img;
uniform vec2 size;
uniform float unit, seed, bright, contrast, sat, hue, blur, sharp, noise, pixel;
in vec2 uv;
out vec4 color;
vec3 soft(vec2 p, float radius, int n) {     // weighted average of the area around p, from 2n + 1 by 2n + 1 samples
  vec3 sum = vec3(0); float total = 0., lod = log2(max(radius / float(n), 1.));
  for (int y = -n; y <= n; y++) for (int x = -n; x <= n; x++) {
    vec2 d = vec2(x, y) / float(n); float weight = exp(-2. * dot(d, d));
    sum += textureLod(img, p + d * radius / size, lod).rgb * weight; total += weight;
  }
  return sum / total;
}
void main() {
  vec2 p = pixel > 1. ? (floor(uv * size / pixel) + .5) * pixel / size : uv;
  vec3 c = blur > 0. ? soft(p, blur, 2) : textureLod(img, p, pixel > 1. ? log2(pixel) : 0.).rgb;
  if (sharp > 0.) c += (c - soft(p, 3. * unit, 1)) * sharp;
  c = (c * bright - .5) * contrast + .5;
  c = mix(vec3(dot(c, vec3(.299, .587, .114))), c, sat);
  vec3 axis = vec3(.57735);
  c = c * cos(hue) + cross(axis, c) * sin(hue) + axis * dot(axis, c) * (1. - cos(hue));
  c += (fract(sin(dot(floor(gl_FragCoord.xy / 2. / unit) + seed, vec2(12.9898, 78.233))) * 43758.5453) - .5) * noise;
  color = vec4(clamp(c, 0., 1.), 1);
}`;

let gl, program;
function startGL() {
  gl = canvas().getContext('webgl2');
  if (!gl) return;
  program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}
startGL();
export const canShade = !!gl;

function shade(src, fx, t) {
  if (gl.isContextLost()) startGL();                     // phones drop it when the page is in the background
  if (!gl) return src;
  const { width: w, height: h } = src, unit = Math.max(w, h) / 1000;   // keeps an effect equally strong at every size
  if (gl.canvas.width !== w || gl.canvas.height !== h) Object.assign(gl.canvas, { width: w, height: h });
  gl.viewport(0, 0, w, h);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.generateMipmap(gl.TEXTURE_2D);
  const values = {
    unit, seed: t % 60, bright: fx.bright / 100, contrast: fx.contrast / 100, sat: fx.sat / 100, hue: fx.hue * Math.PI / 180,
    blur: fx.blur * .3 * unit, sharp: fx.sharp / 25, noise: fx.noise / 100, pixel: fx.pixel * .6 * unit,
  };
  for (const name in values) gl.uniform1f(gl.getUniformLocation(program, name), values[name]);
  gl.uniform2f(gl.getUniformLocation(program, 'size'), w, h);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return gl.canvas;
}

async function effects(src, fx, t) {
  if (Object.keys(FX).every(key => fx[key] === FX[key][3])) return src;
  const out = gl ? shade(src, fx, t) : src;
  if (!fx.jpeg) return out;
  const amount = fx.jpeg / 100, w = Math.ceil(src.width * (1 - amount * .6)), h = Math.ceil(src.height * (1 - amount * .6));
  sized(small, w, h).drawImage(out, 0, 0, w, h);         // a smaller JPEG has bigger blocks once it is stretched again
  return createImageBitmap(await new Promise(done => small.toBlob(done, 'image/jpeg', .03 + .5 * (1 - amount) ** 2)));
}
