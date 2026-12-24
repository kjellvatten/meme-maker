// Drives the real page in Chromium and looks inside the files it saves. Needs no network.
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');

const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json' };
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><path fill="#246" d="M0 0h600v400H0z"/><path fill="#c42" d="M0 0h300v400H0z"/></svg>';
let server, browser, page, saved;                       // `saved` is the last saved file, served as /saved

before(async () => {
  server = http.createServer((request, answer) => {
    const name = request.url === '/' ? '/index.html' : request.url;
    answer.setHeader('content-type', TYPES[name.split('.').pop()] ?? 'application/octet-stream');
    try { answer.end(name === '/saved' ? saved : fs.readFileSync(path.join(__dirname, '..', name))); } catch { answer.writeHead(404).end(); }
  }).listen(0);
  browser = await chromium.launch();
});
after(async () => { await browser.close(); server.close(); });

let problems;
async function visit(options) {
  problems = [];
  page = await browser.newPage(options);
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => problems.push(e.message));
  await page.route('https://raw.githubusercontent.com/**', route => route.fulfill({ contentType: 'image/svg+xml', body: PICTURE }));
  await page.goto(`http://localhost:${server.address().port}/`);
}
beforeEach(() => visit({ viewport: { width: 1200, height: 800 } }));
afterEach(async () => { await page.close(); assert.deepEqual(problems, []); });

const tab = name => page.click(`#tabs label:has([value=${name}])`);
const sticker = () => page.locator('.box[aria-label=Sticker]');
const place = () => sticker().evaluate(e => [e.style.left, e.style.top, e.style.width].map(n => Math.round(parseFloat(n))));     // in percent
async function drag(from, to) {                          // with the mouse; from and to are [x, y]
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 3 });
  await page.mouse.up();
}
const middle = async thing => { const { x, y, width, height } = await thing.boundingBox(); return [x + width / 2, y + height / 2]; };
const typed = () => page.locator('#texts textarea').evaluateAll(all => all.map(e => e.value));
const slide = (name, value) => page.getByRole('slider', { name }).evaluate((e, v) => { e.value = v; e.oninput(); }, value);
async function open(file = { name: 'a.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(PICTURE) }) {
  await page.setInputFiles('#file', file);
  await page.waitForSelector('body:not(.empty)');
}
async function save(kind) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(`#save [value=${kind}]`)]);
  assert.equal(download.suggestedFilename(), 'meme.' + kind);
  saved = fs.readFileSync(await download.path());
}
// Runs `look` in the page on the picture that was saved last. at(x, y) is the colour there, x and y from 0 to 1.
const inspect = look => page.evaluate(`(async () => {
  const picture = await createImageBitmap(await (await fetch('/saved')).blob()), { width, height } = picture, c = new OffscreenCanvas(width, height).getContext('2d');
  c.drawImage(picture, 0, 0);
  const at = (x, y) => [...c.getImageData(x * width, y * height, 1, 1).data].slice(0, 3).join();
  const white = (top, bottom) => { const { data } = c.getImageData(0, top * height, width, (bottom - top) * height); let n = 0; for (let i = 0; i < data.length; i += 4) n += data[i] + data[i + 1] + data[i + 2] > 740; return n; };
  return (${look})({ at, white, width, all: new Uint32Array(c.getImageData(0, 0, width, height).data.buffer) });
})()`);
const RED = '204,68,34', BLUE = '34,68,102';             // the two halves of PICTURE

test('a template gets its text boxes, and the text is in the PNG', async () => {
  await page.fill('#search', 'dont make me');            // the name is "Don't Make Me Tap the Sign"
  assert.equal(await page.locator('#library .thumb:not([hidden])').count(), 1);
  await page.fill('#search', 'two buttons');
  await page.click('#library .thumb:not([hidden])');
  await page.waitForSelector('body:not(.empty)');
  await tab('text');
  assert.equal((await typed()).length, 3);
  await page.locator('#texts textarea').nth(2).fill('hello');
  await save('png');
  const seen = await inspect(({ white, width }) => ({ width, top: white(0, .5), bottom: white(.7, 1) }));
  assert.equal(seen.width, 800);                         // a 600 pixel picture grows to 800
  assert.equal(seen.top, 0);                             // empty boxes leave nothing in the picture
  assert.ok(seen.bottom > 1000);
});

test('stickers can be dragged, and looks change the picture', async () => {
  await open();
  await tab('stickers');
  await page.getByRole('button', { name: 'Censor bar' }).click();
  const view = await page.locator('#view').boundingBox();
  await drag(await middle(sticker()), [view.x + view.width * .75, view.y + view.height * .7]);
  await save('png');
  const seen = await inspect(({ at }) => [at(.75, .7), at(.47, .47), at(.9, .47)]);
  assert.deepEqual(seen, ['0,0,0', RED, BLUE]);
  await tab('styles');
  const look = name => page.getByRole('button', { name }).click();
  await look('Black and white');
  await save('png');
  const [gray, colours] = await inspect(({ at, all }) => [at(.2, .5).split(','), new Set(all).size]);
  assert.ok(gray[0] === gray[1] && gray[1] === gray[2] && gray[0] > 0, `gray ${gray}`);
  await look('Needs more JPEG');
  await save('png');
  assert.ok(await inspect(({ all }) => new Set(all).size) > colours + 50);

  await tab('stickers');
  await page.getByRole('button', { name: 'Red circle' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.box[aria-label=Sticker]').length === 2);
  await sticker().first().click();
  const order = () => sticker().evaluateAll(all => all[0].style.zIndex - all[1].style.zIndex > 0);
  assert.ok(await order());
  await tab('styles');
  await look('Reaction image');
  assert.ok(await order());                              // a new layout does not change which one lies on top
});

test('what was touched last lies on top, and small stickers can be moved', async () => {
  await open();
  await tab('text');
  await page.locator('#texts textarea').first().fill('on top');
  await tab('stickers');
  await page.getByRole('button', { name: 'Censor bar' }).click();
  await slide('Size', 1);
  const white = async () => { await save('png'); return inspect(({ white }) => white(.4, .56)); };
  assert.equal(await white(), 0);
  const text = page.locator('.box[aria-label^=Text]').first(), top = await middle(text);
  await drag(top, await middle(sticker()));
  assert.ok(await white() > 1000);

  await drag(await middle(text), [top[0], top[1] + 300]);
  await drag(await middle(sticker()), top);
  await tab('styles');
  await page.getByRole('button', { name: 'Top and bottom text' }).click();
  await sticker().click();                               // the new text boxes do not lie over it
  const picked = () => page.locator('#pasted .card.on').isVisible(), beside = () => page.locator('#stage').click({ position: { x: 2, y: 2 } });
  assert.ok(await picked());
  await slide('Size', .2);
  await drag(top, [top[0] - 250, top[1]]);
  await text.click();                                    // on its letters
  await beside();
  assert.ok(!await picked());
  await sticker().click();                               // beside the letters, where the text box is see-through
  assert.ok(await picked());
  const empty = page.locator('.box:not([data-hint=""])');
  await drag(await middle(sticker()), await middle(empty));
  await empty.click({ position: { x: 20, y: 40 } });
  await beside();
  await sticker().click();                               // an empty text box lies below the stickers
  assert.ok(await picked());
  for (const [words, aside] of [['a long first line\nb', 100], ['a long first line\n', 0]]) {       // beside a short line, and on an empty one
    await tab('text');
    await page.locator('#texts textarea').first().fill(words);
    await beside();
    const { x, y, width, height } = await text.boundingBox();
    await drag(await middle(sticker()), [x + width / 2 + aside, y + height * .75]);
    await beside();
    await text.click();
    await beside();
    await sticker().click();
    assert.ok(await picked());
  }
  await slide('Size', .05);
  const [x, y] = await middle(sticker()), before = await place();
  await drag([x, y], [x + 60, y]);
  const after = await place();
  assert.ok(after[0] > before[0] + 5 && after[2] === before[2], `${before} -> ${after}`);

  await page.getByRole('button', { name: 'Red arrow' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.box[aria-label=Sticker]').length === 2);
  await tab('text');
  await page.click('#add-text');
  await page.keyboard.type('hello');
  await page.locator('.box.on').dblclick();              // on the new text, which lies over the arrow
  assert.equal(await page.evaluate(() => document.activeElement.value), 'hello');
});

test('the text size slider and the corner make the letters bigger, and an Å stays whole', async () => {
  await open();
  await tab('text');
  await page.locator('#texts textarea').first().fill('År');
  const letters = async () => { await save('png'); return inspect(({ white }) => ({ all: white(0, .6), edge: white(0, .004) })); };
  const small = await letters();
  await slide('Text size', 28);
  const big = await letters();
  assert.ok(big.all > small.all * 3, `${small.all} -> ${big.all}`);
  assert.equal(small.edge + big.edge, 0);
  await slide('Text size', 14);
  const height = () => page.locator('.box.on').evaluate(e => e.offsetHeight), full = await height();
  let [x, y] = await middle(page.locator('.box.on .size'));
  await drag([x + 14, y + 14], [x + 4, y + 14]);         // taken beside the grip, and only moved sideways
  assert.equal(await height(), full);
  [x, y] = await middle(page.locator('.box.on .size'));
  const half = full / 2;
  await drag([x, y], [x, y + half / 2]);
  const dragged = await letters();
  assert.ok(dragged.all > small.all * 1.8, `${small.all} -> ${dragged.all}`);
});

test('on a phone, tapping a text lets you type, and only the first finger moves things', async () => {
  await page.close();
  await visit({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await open();
  await page.tap('.box');
  await page.keyboard.type('hello');
  assert.deepEqual(await typed(), ['hello', '']);
  await tab('stickers');
  await page.getByRole('button', { name: 'Red circle' }).click();
  await slide('Size', .05);
  const start = await middle(sticker());
  await drag(start, [start[0] + 40, start[1]]);
  assert.equal((await place())[2], 5);                   // moved, not resized, although it is only 18 pixels wide
  await slide('Size', .3);
  const [x, y] = await middle(sticker()), before = await place(), devtools = await page.context().newCDPSession(page);
  const touch = (type, ...fingers) => devtools.send('Input.dispatchTouchEvent', { type, touchPoints: fingers.map((x, id) => ({ x, y, id })) });
  await touch('touchStart', x - 30);
  await touch('touchStart', x - 30, x + 30);
  await touch('touchMove', x - 45, x + 45);
  await touch('touchEnd');
  const after = await place();
  assert.ok(Math.abs(after[0] - before[0]) <= 5 && after[1] === before[1], `${before} -> ${after}`);
});

test('changing the layout keeps texts and stickers; after a save, the next picture starts clean', async () => {
  await open();
  await tab('text');
  await page.locator('#texts textarea').nth(0).fill('one');
  await page.locator('#texts textarea').nth(1).fill('two');
  await tab('stickers');
  await page.getByRole('button', { name: 'Red circle' }).click();
  await sticker().waitFor();
  const before = await place();
  await tab('styles');
  const layout = name => page.click(`#layouts .thumb:has-text("${name}")`);
  await layout('Reaction');
  assert.deepEqual(await typed(), ['one\ntwo']);
  assert.deepEqual(before, [47, 47, 30]);
  assert.deepEqual(await place(), [47, 61, 30]);         // still at the same spot of the picture, which moved down
  await layout('Breaking');
  assert.deepEqual(await typed(), ['one', 'two', 'Breaking news', 'Live']);
  await layout('Top and bottom');
  assert.deepEqual(await typed(), ['one', 'two']);
  assert.deepEqual(await place(), before);
  await layout('Reaction');
  await tab('text');
  await page.locator('#texts textarea').fill('one\ntwo\nthree');
  await tab('styles');
  await layout('Top and bottom');
  assert.deepEqual(await typed(), ['one', 'two\nthree']);
  await save('png');
  assert.match(await page.locator('#note').innerText(), /^Saved meme.png \([\d.]+ MB\).$/);
  await open({ name: 'b.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(PICTURE) });
  await page.waitForFunction(() => document.querySelectorAll('.box').length === 2);
  assert.deepEqual(await typed(), ['', '']);             // the last meme was saved, so this one starts clean
  await save('png');
  assert.match(await page.locator('#note').innerText(), /example texts are not in it/);
});

test('text never leaves its box', async () => {
  const bad = await page.evaluate(async () => {
    const { fit } = await import('/draw.js'), c = document.createElement('canvas').getContext('2d'), bad = [];
    for (const text of ['a', 'hello world', 'one\ntwo\nthree', 'Donaudampfschifffahrtsgesellschaft', 'a rather long line that has to be wrapped a few times '.repeat(5)])
      for (const [w, h] of [[500, 100], [100, 500], [60, 20]]) {
        const { size, lines } = fit(c, text, '% sans-serif', w, h, 90);
        if (size > 90 || lines.some(line => c.measureText(line).width > w) || lines.length * size > h) bad.push([text, w, h, size]);
      }
    return bad;
  });
  assert.deepEqual(bad, []);
});

test('a still picture with movement and an animated sticker becomes a GIF', async () => {
  await open();
  await tab('stickers');
  await page.getByRole('button', { name: 'Censor bar' }).click();
  await page.getByRole('combobox', { name: 'Animation' }).locator('visible=true').selectOption('Blink');
  await tab('video');
  await page.getByRole('combobox', { name: 'Movement' }).selectOption('Pan across');
  await slide('Length', 1.4);
  await save('gif');
  const gif = await page.evaluate(async () => {
    const decoder = new ImageDecoder({ data: await (await fetch('/saved')).arrayBuffer(), type: 'image/gif' });
    await decoder.tracks.ready;
    const row = async (frameIndex, y) => {
      const { image } = await decoder.decode({ frameIndex }), c = new OffscreenCanvas(image.displayWidth, 1).getContext('2d');
      c.drawImage(image, 0, -y);
      return c.getImageData(0, 0, image.displayWidth, 1).data;
    };
    const middle = async frame => {                      // where the red half ends
      const data = await row(frame, 10);
      let x = 0; while (data[x * 4] > data[x * 4 + 2]) x++;
      return x / data.length * 4;
    };
    const covered = async frame => { const data = await row(frame, 150); return data[4 * 225] + data[4 * 225 + 1] + data[4 * 225 + 2] < 30; };
    return { frames: decoder.tracks.selectedTrack.frameCount, first: await middle(0), last: await middle(19), blink: [await covered(0), await covered(5), await covered(8)] };
  });
  assert.equal(gif.frames, 20);                          // 1.4 seconds at 70 ms
  assert.ok(gif.first > .6 && gif.last < .4, JSON.stringify(gif));
  assert.deepEqual(gif.blink, [true, false, true]);      // at 0, 0.35 and 0.56 seconds
});

test('a template that arrives during a save waits until the file is done', async () => {
  await open();
  await tab('video');
  await slide('Length', 8);
  await page.route('https://raw.githubusercontent.com/**', async route => {
    await new Promise(done => setTimeout(done, 200));
    await route.fulfill({ contentType: 'image/svg+xml', body: PICTURE.replaceAll(/#246|#c42/g, '#0f0') });
  });
  await tab('templates');
  await page.fill('#search', 'two buttons');
  await page.click('#library .thumb:not([hidden])');
  await save('gif');
  const last = await page.evaluate(async () => {
    const decoder = new ImageDecoder({ data: await (await fetch('/saved')).arrayBuffer(), type: 'image/gif' });
    await decoder.tracks.ready;
    const { image } = await decoder.decode({ frameIndex: decoder.tracks.selectedTrack.frameCount - 1 }), c = new OffscreenCanvas(1, 1).getContext('2d');
    c.drawImage(image, 0, 0);
    return c.getImageData(0, 0, 1, 1).data[0];
  });
  assert.ok(last > 150, 'the file ends with the old, red picture');
  await page.waitForFunction(() => document.querySelectorAll('.box').length === 3);
});

test('Cancel stops a save, and the next one works', async () => {
  await open();
  await tab('video');
  await slide('Length', 15);
  await page.click('#save [value=gif]');
  await page.click('#cancel');
  await page.waitForSelector('#working', { state: 'hidden', timeout: 1000 });
  await slide('Length', .5);
  await save('mp4');
  const [first] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { for (const kind of ['png', 'gif']) document.querySelector(`#save [value=${kind}]`).click(); })]);
  assert.equal(first.suggestedFilename(), 'meme.png');   // one save at a time
  assert.equal(await page.locator('#working').isVisible(), false);
});

test('a long text is typed out before a short clip ends', async () => {
  const same = await page.evaluate(async () => {
    const { draw } = await import('/draw.js'), { FX, TEXT } = await import('/presets.js'), canvas = document.createElement('canvas');
    const fx = Object.fromEntries(Object.entries(FX).map(([key, one]) => [key, one[3]])), text = 'everything is going according to plan, more or less';
    const end = async move => { await draw(canvas, { base: { w: 600, h: 400, dur: 0, at: () => new OffscreenCanvas(1, 1) }, pad: [0, 0, 0, 0], bg: '#246', line: '', fx, move: 'None', dur: 1.2, layers: [{ ...TEXT, text, move }] }, 1.1); return canvas.toDataURL(); };
    return await end('Typewriter') === await end('None');
  });
  assert.ok(same);
});

test('a GIF also moves in a Safari that cannot read its frames', async () => {
  const seen = await page.evaluate(async () => {
    const { open } = await import('/media.js'), { GIFEncoder } = await import('/lib/gifenc.js'), gif = GIFEncoder();
    const RED = 0, BLUE = 1, SAME = 2, palette = [[255, 0, 0], [0, 0, 255], [0, 0, 0]], see = { transparent: true, transparentIndex: SAME };
    gif.writeFrame(new Uint8Array([RED, RED]), 2, 1, { palette, delay: 100, dispose: 1 });
    gif.writeFrame(new Uint8Array([BLUE, SAME]), 2, 1, { palette, delay: 200, dispose: 3, ...see });       // 3: put back what was there before
    gif.writeFrame(new Uint8Array([SAME, BLUE]), 2, 1, { palette, delay: 100, dispose: 2, ...see });       // 2: wipe
    gif.writeFrame(new Uint8Array([SAME, RED]), 2, 1, { palette, delay: 100, ...see });
    gif.finish();
    window.ImageDecoder = undefined;
    const media = await open(new Blob([gif.bytes()], { type: 'image/gif' })), c = new OffscreenCanvas(2, 1).getContext('2d');
    const at = t => { c.clearRect(0, 0, 2, 1); c.drawImage(media.at(t), 0, 0); return [...c.getImageData(0, 0, 2, 1).data].join(); };
    return [media.dur.toFixed(2), at(.05), at(.25), at(.35), at(.45)];
  });
  const red = '255,0,0,255', blue = '0,0,255,255', clear = '0,0,0,0';
  assert.deepEqual(seen, ['0.50', `${red},${red}`, `${blue},${red}`, `${red},${blue}`, `${clear},${red}`]);
});

test('a video is trimmed, sped up and keeps its sound', async () => {
  // Record 2 seconds: red, then blue, with a tone. Recordings like this do not know their own length.
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'), c = canvas.getContext('2d'), sound = new AudioContext(), tone = sound.createOscillator(), out = sound.createMediaStreamDestination();
    tone.connect(out); tone.start();
    const recorder = new MediaRecorder(new MediaStream([...canvas.captureStream(30).getTracks(), ...out.stream.getTracks()]), { mimeType: 'video/webm' }), parts = [];
    recorder.ondataavailable = e => parts.push(e.data);
    recorder.start();
    const start = performance.now();
    await new Promise(done => (function paint() {
      const t = performance.now() - start;
      c.fillStyle = t < 1000 ? '#f00' : '#00f'; c.fillRect(0, 0, 300, 150);
      t < 2000 ? requestAnimationFrame(paint) : done();
    })());
    await new Promise(done => { recorder.onstop = done; recorder.stop(); });
    return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
  });
  await open({ name: 'a.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) });
  await tab('video');
  await slide('Start', 1.2);
  await slide('End', 1.8);
  await slide('Speed', 2);
  await slide('Sound', .5);
  await save('mp4');
  const video = await page.evaluate(async () => {
    const M = await import('/lib/mediabunny.js'), input = new M.Input({ source: new M.BlobSource(await (await fetch('/saved')).blob()), formats: M.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack(), sound = await input.getPrimaryAudioTrack();
    const { canvas } = await new M.CanvasSink(track).getCanvas(0);
    let loudest = 0;
    for await (const { buffer } of new M.AudioBufferSink(sound).buffers()) for (const n of buffer.getChannelData(0)) loudest = Math.max(loudest, n);
    return { length: await track.computeDuration(), first: [...canvas.getContext('2d').getImageData(20, 20, 1, 1).data], loudest };
  });
  assert.ok(Math.abs(video.length - .3) < .04, `length ${video.length}`);     // 0.6 seconds at double speed
  assert.ok(video.first[2] > 200 && video.first[0] < 60, `first frame ${video.first}`);
  assert.ok(video.loudest > .3 && video.loudest < .7, `loudest ${video.loudest}`);

  await page.evaluate(() => { window.VideoDecoder = undefined; });            // a browser that plays videos but cannot read their frames
  await page.setInputFiles('#file', { name: 'b.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) });
  await page.getByText('can play that video but not edit it').waitFor();
});
