import { canShade, draw, duration, isMoving, layout, measure, MOVES, PICTURE_MOVES, setLetterSize } from './draw.js';
import { emoji, open, toGif, toMp4, toPng } from './media.js';
import { CASES, EMOJI, FONTS, FX, LAYOUTS, LOOKS, STICKER, STICKERS, TEXT } from './presets.js';

const $ = id => document.getElementById(id);
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const limit = (n, low, high) => Math.min(high, Math.max(low, n));

const neutral = { ...Object.fromEntries(Object.entries(FX).map(([key, fx]) => [key, fx[3]])), all: false };
const meme = {
  base: null, pad: [0, 0, 0, 0], bg: '#ffffff', line: '', fx: { ...neutral }, layers: [],
  move: 'None', dur: 3, trim: [0, 0], speed: 1, volume: 1,
};
let t = 0, playing = false, dirty = false, unsaved = false, job = null;

// ---------- The preview ----------

let last = 0;
async function tick(now) {
  if (meme.base && !job) {
    const video = meme.base.video;
    if (playing && !video) t = (t + (now - last) / 1000) % duration(meme);
    if (playing && video) {
      t = Math.max(0, (video.currentTime - meme.trim[0]) / meme.speed);
      if (video.ended || t >= duration(meme)) { seek(0); play(true); }
    }
    if (playing || dirty) {
      dirty = false;
      $('time').value = t;
      $('clock').value = `${t.toFixed(1)} / ${duration(meme).toFixed(1)} s`;
      await draw($('view'), meme, t).catch(e => note(e.message));
    }
  }
  last = now;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

function seek(time) {
  t = time;
  if (meme.base.video) meme.base.video.currentTime = meme.trim[0] + t * meme.speed;
  dirty = true;
}

function play(on) {
  on &&= !document.hidden;                                            // a save that ends behind another tab must not start the sound
  if (on && t >= duration(meme)) seek(0);
  playing = on;
  $('play').ariaLabel = on ? 'Pause' : 'Play';
  const video = meme.base.video;
  if (video) {
    Object.assign(video, { playbackRate: meme.speed, volume: meme.volume, muted: !meme.volume });
    if (!on) video.pause();
    else video.play().catch(e => {
      if (e.name === 'NotAllowedError' && !video.muted) { video.muted = true; video.play().catch(() => {}); }   // no sound without a click
    });
  }
}

// Call after every change to the meme.
function changed() {
  dirty = unsaved = true;
  if (t > duration(meme)) seek(duration(meme));                       // the clip got shorter
  const { W, H } = layout(meme), moving = isMoving(meme);
  $('meme').style.setProperty('--shape', W / H);
  $('time').max = duration(meme);
  for (const l of meme.layers) l.show();
  if (moving === $('bar').hidden) {
    $('bar').hidden = !moving;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    play(moving && !calm);
    seek(moving && calm && !meme.base.dur ? duration(meme) / 2 : 0);  // halfway, because a text that fades in is not there at the start
  }
  document.body.classList.toggle('moving', moving);
}

function note(text, stays) {
  $('note').value = text;
  clearTimeout(note.timer);
  if (!stays) note.timer = setTimeout(() => $('note').value = '', 8000);
}

const tab = name => { document.querySelector(`[name=tab][value=${name}]`).checked = true; };
const tabOpen = name => document.querySelector(`[name=tab][value=${name}]`).checked;

// ---------- Controls tied to a value: obj[key] ----------

function control(input, obj, key, label, show = () => '', after = () => {}) {
  const out = h('span', { ariaHidden: 'true' });                         // not an <output>: that would take the label away from the input
  input.sync = () => { input.value = obj[key]; out.textContent = show(obj[key]); };
  input.oninput = () => { obj[key] = input.type === 'range' ? +input.value : input.value; after(); refresh(); changed(); };
  input.sync();
  return h('label', { className: 'field' }, label, out, input);
}
const slider = (obj, key, label, min, max, step, show = n => n, after) => control(h('input', { type: 'range', min, max, step }), obj, key, label, show, after);
const colour = (obj, key, label) => control(h('input', { type: 'color' }), obj, key, label);
const choose = (obj, key, label, options) => control(h('select', {}, ...options.map(([value, textContent]) => h('option', { value, textContent }))), obj, key, label);
const refresh = () => { for (const input of document.querySelectorAll('.field > :last-child')) input.sync(); };

const names = list => Object.keys(list).map(key => [key, Array.isArray(list[key]) ? list[key][0] : key]);
const seconds = n => n.toFixed(1) + ' s', percent = n => Math.round(n * 100) + ' %';

// ---------- Opening a picture, GIF or video ----------

let latest = 0, saving;                                                // saving: the save that runs now. Nothing new comes into the meme before it ends.
async function use(getBlob, boxes) {
  const mine = ++latest;
  note('Opening…', true);
  try {
    const media = await open(await getBlob());
    await saving;
    if (mine !== latest) return media.close?.();                      // something else was picked in the meantime
    meme.base?.close?.();
    const work = unsaved;
    if (!work) {                                                       // the last meme is saved: start with a clean one
      for (const l of [...meme.layers]) remove(l);
      Object.assign(meme.fx, neutral);
      $('all').checked = false;
    }
    Object.assign(meme, { base: media, dur: media.dur || 3, trim: [0, media.dur], speed: 1, volume: 1, move: 'None' });
    if (media.video) media.video.onseeked = () => { dirty = true; };
    seek(0);
    document.body.classList.remove('empty');
    frame(LAYOUTS.classic);
    arrange(boxes ?? LAYOUTS.classic.text);
    clipControls();
    play(isMoving(meme) && playing);
    refresh();
    thumbnails();
    unsaved = work;                                                    // opening something is no work that could get lost
    note('');
  } catch (e) {
    if (mine === latest) note(e.message);
  }
}

async function download(url) {
  const answer = await fetch(url).catch(() => null);
  if (answer?.status === 429) throw Error('GitHub sends no more template pictures for a while. Try again in a few minutes, or open your own.');
  if (!answer?.ok) throw Error('Could not load that. Check your connection and try again.');
  return answer.blob();
}

// ---------- Text and stickers ----------

function add(props) {
  const l = { ...(props.media ? STICKER : TEXT), ...props };
  l.box = makeBox(l);
  l.card = makeCard(l);
  meme.layers.push(l);
  $('boxes').append(l.box);
  $(l.media ? 'pasted' : 'texts').append(l.card);
  raise(l);
  changed();
  return l;
}

// What was touched last lies on top.
let highest = 0;
function raise(l) {
  l.z = l.box.style.zIndex = ++highest;
  dirty = true;
}

function remove(l) {
  meme.layers.splice(meme.layers.indexOf(l), 1);
  l.box.remove();
  l.card.remove();
  l.media?.close?.();
  changed();
}

// When a person removes one: keeps the keyboard focus among the tools instead of losing it with the box.
function discard(l) {
  remove(l);
  document.querySelector('[name=tab]:checked').focus();
}

function pick(l, reveal = true) {
  for (const other of meme.layers) for (const e of [other.box, other.card]) e.classList.toggle('on', other === l);
  if (!l) return;
  raise(l);
  tab(l.media ? 'stickers' : 'text');
  if (reveal) l.card.scrollIntoView({ block: 'nearest' });
}

function makeBox(l) {
  const letters = h('span'), box = h('div', { className: l.media ? 'box' : 'box text', tabIndex: 0, role: 'group', title: 'Drag to move. Arrow keys move it, Shift and arrow keys resize it, Delete removes it.' },
    ...(l.media ? [] : [letters]), h('i', { className: 'turn' }), h('i', { className: 'size' }));
  let areas;
  l.show = () => {
    Object.assign(box.style, {
      left: l.x * 100 + '%', top: l.y * 100 + '%', width: l.w * 100 + '%', height: l.media ? 'auto' : l.h * 100 + '%',
      aspectRatio: l.media ? l.media.w / l.media.h : 'auto', rotate: l.rot + 'deg',
    });
    if (!l.media) {
      const { wide, high, side = l.align } = l.text.trim() && !l.bg ? measure(meme, l) : { wide: [100], high: 100, side: 'center' };
      const lines = wide.map((w, i) => `width: ${w}%; height: ${high}%; top: ${50 + (i - wide.length / 2) * high}%; left: ${{ left: 2.5, center: 50 - w / 2, right: 97.5 - w }[side]}%`);
      if (lines.join() !== areas) letters.replaceChildren(...lines.filter((_, i) => wide[i]).map(style => h('b', { style })));      // not during a drag: the finger is on one of them
      areas = lines.join();
    }
    box.dataset.hint = l.media || l.text.trim() ? '' : l.hint;
    box.ariaLabel = l.media ? 'Sticker' : 'Text: ' + (l.text.trim() || l.hint);
  };
  // Sets the height of a text box. The letters grow and shrink along, as a sticker does.
  const tall = (h, start) => { l.h = limit(h, .03, 2); l.size = limit(start.size * l.h / start.h, 2, 40); };
  let moved = false;
  box.onfocus = () => pick(l);
  box.onclick = () => { if (!moved && !l.media) l.card.querySelector('textarea').focus(); };     // on pointerup, a phone would move the focus away again
  box.onpointerdown = down => {
    if (down.button || !down.isPrimary) return;                        // only the first finger moves things
    const grip = down.target.className, area = $('meme').getBoundingClientRect(), start = { ...l };
    const middle = { x: area.left + l.x * area.width, y: area.top + l.y * area.height };
    const angle = e => Math.atan2(e.clientY - middle.y, e.clientX - middle.x) * 180 / Math.PI;
    moved = false;
    pick(l);
    box.setPointerCapture(down.pointerId);
    box.onpointermove = e => {
      if (!e.isPrimary) return;
      if (!moved && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < (e.pointerType === 'touch' ? 10 : 4)) return;
      moved = true;
      const dx = e.clientX - down.clientX, dy = e.clientY - down.clientY, a = l.rot * Math.PI / 180;
      if (grip === 'turn') {
        const turn = (start.rot + angle(e) - angle(down) + 540) % 360 - 180;
        l.rot = Math.abs(turn) < 3 ? 0 : Math.round(turn);
      } else if (grip === 'size') {
        l.w = limit(start.w + 2 * (dx * Math.cos(a) + dy * Math.sin(a)) / area.width, .03, 2);
        if (!l.media) tall(start.h + 2 * (dy * Math.cos(a) - dx * Math.sin(a)) / area.height, start);
      } else {
        l.x = limit(start.x + dx / area.width, 0, 1);
        l.y = limit(start.y + dy / area.height, 0, 1);
      }
      refresh();
      changed();
    };
    box.onpointerup = box.onpointercancel = up => { if (up.isPrimary) box.onpointermove = null; };
  };
  box.onkeydown = e => {
    const step = { ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, -.01], ArrowDown: [0, .01] }[e.key];
    if (e.key === 'Delete' || e.key === 'Backspace') discard(l);
    else if (!step) return;
    else if (e.shiftKey) { l.w = limit(l.w + step[0], .03, 2); if (!l.media) tall(l.h + step[1], { ...l }); }
    else { l.x = limit(l.x + step[0], 0, 1); l.y = limit(l.y + step[1], 0, 1); }
    e.preventDefault();
    refresh();
    changed();
  };
  return box;
}

function makeCard(l) {
  const when = n => seconds(n * duration(meme));
  const letters = { get size() { return measure(meme, l).size; }, set size(size) { setLetterSize(meme, l, size); } };
  const card = h('div', { className: 'card' });
  if (!l.media) {
    const text = h('textarea', { rows: 2, value: l.text, placeholder: l.hint, ariaLabel: 'Text' });
    text.oninput = () => { l.text = text.value; refresh(); changed(); };
    card.append(text);
  }
  card.append(h('div', { className: 'more' },
    ...(l.media ? [slider(l, 'w', 'Size', .03, 2, .01, percent)] : [
      choose(l, 'font', 'Font', names(FONTS)), choose(l, 'case', 'Letters', names(CASES)),
      colour(l, 'color', 'Colour'), colour(l, 'edge', 'Outline'),
      slider(letters, 'size', 'Text size', 2, 40, 1, Math.round), slider(l, 'outline', 'Outline width', 0, 20, 1),
      choose(l, 'align', 'Align', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]),
    ]),
    slider(l, 'rot', 'Rotate', -180, 180, 1, n => n + '°'),
    choose(l, 'move', 'Animation', names(MOVES)),
    h('div', { className: 'timing' },
      slider(l, 'from', 'Show from', 0, 1, .01, when, () => { l.from = Math.min(l.from, l.to - .01); }),
      slider(l, 'to', 'Until', 0, 1, .01, when, () => { l.to = Math.max(l.to, l.from + .01); })),
    h('button', { className: 'remove', textContent: 'Remove', onclick: () => discard(l) })));
  card.addEventListener('focusin', () => pick(l, false));                // it is in view already
  return card;
}

const typed = () => meme.layers.filter(l => !l.media && l.text !== l.given).map(l => l.text);

// Fills boxes with what was typed, so that trying another layout loses nothing: spare boxes take lines
// from longer texts, spare texts join the last box. Boxes that come with their own text keep it.
function fill(boxes, texts) {
  const free = boxes.filter(box => !box.text).length;
  let full = texts.filter(text => text.trim());
  if (texts.length < free) texts = full = full.join('\n').split('\n');
  if (texts.length > free) texts = [...full.slice(0, free - 1), full.slice(free - 1).join('\n')];
  return boxes.map(box => ({ ...box, given: box.text, text: box.text ?? texts.shift() ?? '' }));
}

function arrange(boxes) {
  const filled = fill(place(boxes), typed());
  for (const l of meme.layers.filter(l => !l.media)) remove(l);
  filled.forEach(add);
  stickers().sort((a, b) => a.z - b.z).forEach(raise);                                           // or the new boxes would lie over them, out of reach
}

// Boxes that belong in the empty space above or below the picture get their place in the whole meme.
const place = (boxes, m = meme) => boxes.map(box => {
  if (!box.bar) return box;
  const { H, y, h } = layout(m), [top, height] = box.bar === 'top' ? [0, y] : [y + h, H - y - h];
  return { ...box, y: (top + (box.y ?? .5) * height) / H, h: box.h * height / H };
});

const spot = () => { const step = meme.layers.length % 6 * .06; return { x: .35 + step, y: .35 + step }; };   // not all on one pile
async function sticker(getMedia) {
  try {
    const media = await getMedia();
    await saving;
    if (media.dur && !isMoving(meme)) {                                // a still picture becomes a clip that ends when the GIF does
      meme.dur = Math.ceil(3 / media.dur) * media.dur;
      clipControls();
    }
    pick(add({ media, ...spot() }));
  } catch (e) {
    note(e.message);
  }
}

// ---------- Styles ----------

const framed = ({ pad = [0, 0, 0, 0], bg = '#ffffff', line = '' }) => ({ pad, bg, line });
// A sticker keeps its place on the picture when the space around the picture changes from layout a to b.
const follow = (l, a, b) => ({
  x: (b.x + (l.x * a.W - a.x) / a.w * b.w) / b.W, y: (b.y + (l.y * a.H - a.y) / a.h * b.h) / b.H, w: l.w * a.W / a.w * b.w / b.W,
});
const stickers = () => meme.layers.filter(l => l.media);
function frame(style) {
  const before = layout(meme);
  Object.assign(meme, framed(style));
  for (const l of stickers()) Object.assign(l, follow(l, before, layout(meme)));
}
const look = ({ name, ...fx }) => ({ ...neutral, ...fx });

const styleButton = (name, version, apply) => h('button', { className: 'thumb', version, onclick: () => { apply(); refresh(); changed(); thumbnails(); } }, h('canvas'), h('span', { textContent: name }));
$('layouts').append(...Object.values(LAYOUTS).map(style => styleButton(style.name,
  () => {
    const m = { ...meme, ...framed(style) };
    return { ...m, layers: [
      ...stickers().map(l => ({ ...l, ...follow(l, layout(meme), layout(m)) })),
      ...fill(place(style.text, m), typed()).map(box => ({ ...TEXT, ...box, text: box.text || box.hint })),
    ] };
  },
  () => { frame(style); arrange(style.text); })));
$('looks').append(...Object.values(LOOKS).map(style => styleButton(style.name,
  () => ({ ...meme, fx: look(style) }),
  () => { Object.assign(meme.fx, look(style)); $('all').checked = meme.fx.all; })));

// Shows the current picture in every style.
async function thumbnails() {
  if (!meme.base || !tabOpen('styles')) return;
  for (const button of document.querySelectorAll('#styles .thumb')) await draw(button.firstChild, button.version(), t, { max: 360 }).catch(() => {});
}
$('tabs').onchange = thumbnails;

// ---------- Adjust and video ----------

$('fx').append(...Object.entries(FX).map(([key, [label, min, max]]) => slider(meme.fx, key, label, min, max, 1)));
$('all').onchange = () => { meme.fx.all = $('all').checked; changed(); };
$('reset').onclick = () => { Object.assign(meme.fx, neutral); $('all').checked = false; refresh(); changed(); };
for (const hint of document.querySelectorAll('.no-graphics')) hint.hidden = canShade;

function clipControls() {
  const { video, dur } = meme.base, { trim } = meme, short = Math.min(.1, dur);
  const live = () => play(playing);
  $('clip').replaceChildren(choose(meme, 'move', 'Movement', names(PICTURE_MOVES)), ...(video ? [
    slider(trim, 0, 'Start', 0, dur, .05, seconds, () => { trim[0] = Math.min(trim[0], trim[1] - short); seek(0); }),
    slider(trim, 1, 'End', 0, dur, .05, seconds, () => { trim[1] = Math.max(trim[1], trim[0] + short); seek(Math.max(0, duration(meme) - (playing ? .5 : .05))); }),
    slider(meme, 'speed', 'Speed', .25, 4, .05, n => n + '×', () => { t = Math.max(0, (video.currentTime - trim[0]) / meme.speed); live(); }),
    slider(meme, 'volume', 'Sound', 0, 1, .01, percent, live),
  ] : [slider(meme, 'dur', 'Length', .2, Math.max(15, dur), .1, seconds)]));
}

// ---------- Saving ----------

const MAKE = { png: toPng, gif: toGif, mp4: toMp4 };
for (const button of $('save').querySelectorAll('button')) button.onclick = () => { if (!job) saving = save(button.value); };

async function save(kind) {
  if (!meme.base) return note('Pick a picture first.');
  const stop = new AbortController(), was = playing, now = t;
  let warning = '';
  play(false);
  job = { signal: stop.signal, progress: n => { $('progress').value = n; }, warn: text => { warning = text; } };
  $('making').textContent = `Making your ${kind.toUpperCase()}…`;
  $('progress').value = 0;
  $('working').oncancel = $('cancel').onclick = () => stop.abort();
  if (kind === 'png') note('Saving…', true);
  else $('working').showModal();
  try {
    await document.fonts.ready;
    const file = await MAKE[kind]($('view'), meme, job, now);
    const link = h('a', { href: URL.createObjectURL(file), download: 'meme.' + kind });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    unsaved = false;
    const gaps = meme.layers.some(l => !l.media && !l.text.trim()) ? ' The example texts are not in it.' : '';
    note(warning || `Saved meme.${kind} (${(file.size / 1e6).toFixed(1)} MB).${gaps}`);
  } catch (e) {
    if (!stop.signal.aborted) note(e.message);
  }
  $('working').close();
  job = null;
  seek(now);
  play(was);
}

// ---------- Buttons, files, drop and paste ----------

for (const button of document.querySelectorAll('.open')) button.onclick = () => $('file').click();
$('file').onchange = () => { const [file] = $('file').files; $('file').value = ''; if (file) use(() => file); };
$('add-picture').onclick = () => $('sticker-file').click();
$('sticker-file').onchange = () => { const [file] = $('sticker-file').files; $('sticker-file').value = ''; if (file) sticker(() => open(file)); };
$('add-text').onclick = () => { const l = add({ ...spot(), x: .5 }); pick(l); l.card.querySelector('textarea').focus(); };
$('play').onclick = () => play(!playing);
$('time').oninput = () => { play(false); seek(+$('time').value); };
$('stage').onpointerdown = e => { if (!e.target.closest('.box')) pick(null); };
$('stage').onselectstart = e => e.preventDefault();                    // Safari would select the names of the tools while you drag over them

function receive(data) {
  const [file] = data.files;
  if (!file) return;
  if (meme.base && !file.type.startsWith('video/')) sticker(() => open(file));
  else use(() => file);
}
// Text that lands in a text field belongs there, also when a picture comes with it, as from Excel.
const forField = (e, data) => e.target.closest?.('textarea, [type=search]') && data.types.includes('text/plain');
document.ondragover = e => { if (!forField(e, e.dataTransfer)) e.preventDefault(); };
document.ondrop = e => { if (forField(e, e.dataTransfer)) return; e.preventDefault(); receive(e.dataTransfer); };
document.onpaste = e => { if (!forField(e, e.clipboardData)) receive(e.clipboardData); };
window.onbeforeunload = e => { if (meme.base && unsaved) e.preventDefault(); };
document.onvisibilitychange = () => { if (document.hidden && meme.base) play(false); };
document.fonts.onloadingdone = () => { dirty = true; for (const l of meme.layers) l.show(); };

for (const [name, svg] of Object.entries(STICKERS)) {
  $('drawn').append(h('button', { className: 'thumb', onclick: () => sticker(() => open(new Blob([svg], { type: 'image/svg+xml' }))) },
    h('img', { alt: '', src: 'data:image/svg+xml,' + encodeURIComponent(svg) }), h('span', { textContent: name })));
}
$('emoji').append(...EMOJI.map(character => h('button', { textContent: character, onclick: () => sticker(() => emoji(character)) })));

// ---------- The template library ----------

const { source, items } = await fetch('templates.json').then(answer => answer.json()).catch(() => ({ items: [] }));
if (!items.length) note('The meme library did not load. Reload the page to try again, or open your own picture.', true);
const plain = text => text.toLowerCase().replace(/['’]/g, '');
// Fetches a thumbnail when it is nearly in view: loading="lazy" would fetch 20 MB of full-size pictures up front.
const nearby = new IntersectionObserver(seen => {
  for (const { isIntersecting, target } of seen) if (isIntersecting) { target.src = target.thumb; nearby.unobserve(target); }
}, { root: $('templates'), rootMargin: '200px' });
for (const item of items) {
  $('library').append(h('button', {
    className: 'thumb', words: plain(`${item.name} ${item.also}`),
    onclick: () => use(() => download(source + item.img), item.text),
  }, h('img', { alt: '', thumb: source + (item.thumb ?? item.img) }), h('span', { textContent: item.name })));
  nearby.observe($('library').lastChild.firstChild);
}
$('search').oninput = () => {
  const words = plain($('search').value).split(' ');
  for (const button of $('library').children) button.hidden = !words.every(word => button.words.includes(word));
  $('none').hidden = !![...$('library').children].some(button => !button.hidden);
};
