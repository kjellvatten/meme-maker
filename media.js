// Opens pictures, GIFs and videos, and turns a finished meme into a file. Nothing leaves the browser.
import { draw, duration, layout } from './draw.js';

// ---------- Opening. Each one gives { w, h, dur, at(t) → something drawable }; dur is 0 for a still picture. ----------

export async function open(blob) {
  if (blob.type.startsWith('video/')) return openVideo(blob);
  return await openAnimation(blob) ?? openPicture(blob);
}

async function openPicture(blob) {
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  try {
    await img.decode();
  } catch {
    throw Error('This browser cannot open that file. Try a JPG, PNG, GIF, WebP or MP4.');
  } finally {
    URL.revokeObjectURL(img.src);
  }
  return { w: img.naturalWidth || 512, h: img.naturalHeight || 512, dur: 0, at: () => img };
}

// GIFs, and animated WebP and PNG files.
// shortcut: Safari before 27.3 has no ImageDecoder, so GIFs stand still there; add a GIF reader if that matters.
async function openAnimation(blob) {
  if (!window.ImageDecoder || !blob.type.startsWith('image/') || !await ImageDecoder.isTypeSupported(blob.type)) return null;
  const decoder = new ImageDecoder({ data: await blob.arrayBuffer(), type: blob.type }), frames = [];
  let dur = 0;
  try {
    await decoder.tracks.ready;
    const { animated, frameCount } = decoder.tracks.selectedTrack;
    if (!animated) return null;
    for (let i = 0; i < frameCount; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      // shortcut: every frame stays in memory, about 600 MB at this limit; decode on demand if people need longer GIFs.
      if (image.displayWidth * image.displayHeight * frameCount > 15e7) { image.close(); throw new RangeError('That GIF is too big to edit here. Try a shorter or smaller one.'); }
      dur += image.duration > 10000 ? image.duration / 1e6 : .1;        // browsers play "no delay" as a tenth of a second
      frames.push({ end: dur, picture: await createImageBitmap(image) });
      image.close();
    }
  } catch (e) {
    if (e instanceof RangeError) throw e;
    return null;                                                          // damaged: let openPicture have a go
  } finally {
    decoder.close();
  }
  const { width: w, height: h } = frames[0].picture;
  return {
    w, h, dur, at: t => (frames.find(f => t % dur < f.end) ?? frames.at(-1)).picture,
    close() { for (const f of frames) f.picture.close(); },
  };
}

async function openVideo(file) {
  const video = document.createElement('video'), src = URL.createObjectURL(file);
  Object.assign(video, { playsInline: true, muted: true, autoplay: true, preservesPitch: false, src });
  const close = () => { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(src); };
  const next = event => new Promise((done, fail) => {
    video.addEventListener(event, done, { once: true });
    video.addEventListener('error', () => fail(Error('This browser cannot play that video. An MP4 file usually works.')), { once: true });
  });
  try {
    await next('loadeddata');
    video.autoplay = false;
    video.pause();
    if (!isFinite(video.duration)) {                                      // screen recordings often do not know their length
      const known = next('durationchange');
      video.currentTime = 1e9;
      await known;
    }
    if (!video.videoWidth) throw Error('That file has sound but no picture.');
  } catch (e) {
    close();
    throw e;
  }
  return { w: video.videoWidth, h: video.videoHeight, dur: video.duration, at: () => video, video, file, close };
}

export function emoji(character) {
  const picture = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }), c = picture.getContext('2d');
  Object.assign(c, { font: '400px sans-serif', textAlign: 'center', textBaseline: 'middle' });
  c.fillText(character, 256, 280);
  return { w: 512, h: 512, dur: 0, at: () => picture };
}

// ---------- Saving. cv is the canvas on screen, so you see the frames go by. `job` is { signal, progress(0..1) }. ----------

export async function toPng(cv, m, job, t) {
  await draw(cv, m, t);
  return new Promise(done => cv.toBlob(done));
}

export async function toGif(cv, m, job) {
  const { GIFEncoder, quantize, applyPalette } = await import('./lib/gifenc.js');
  const DELAY = 70, k = Math.min(1, 480 / Math.max(cv.width, cv.height)), w = Math.round(cv.width * k), h = Math.round(cv.height * k);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  c.imageSmoothingQuality = 'high';
  const gif = GIFEncoder();
  let before;
  for await (const _ of frames(cv, m, 1000 / DELAY, job)) {
    c.drawImage(cv, 0, 0, w, h);
    const { data } = c.getImageData(0, 0, w, h), now = new Uint32Array(data.buffer);
    const palette = quantize(data, 255), index = applyPalette(data, palette);
    // One extra colour means "same as the frame before". It makes the file many times smaller.
    const same = palette.push([0, 0, 0]) - 1;
    if (before) for (let i = 0; i < now.length; i++) if (now[i] === before[i]) index[i] = same;
    gif.writeFrame(index, w, h, { palette, delay: DELAY, transparent: !!before, transparentIndex: same, dispose: 1 });
    before = now;
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}

export async function toMp4(cv, m, job) {
  if (!window.VideoEncoder) throw Error('This browser cannot make videos. Save a GIF, or use Chrome, Edge or Safari.');
  const M = await import('./lib/mediabunny.js'), FPS = 30, { W: width, H: height } = layout(m);
  const codec = await M.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height });
  if (!codec) throw Error('This browser cannot make a video of this size. Save a GIF instead.');
  const sound = await soundtrack(M, m);
  const soundCodec = sound && await M.getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: 48000 });
  const out = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
  const pictures = new M.CanvasSource(cv, { codec, quality: new M.Quality('high') });
  out.addVideoTrack(pictures, { frameRate: FPS });
  const track = soundCodec && new M.AudioBufferSource({ codec: soundCodec, quality: new M.Quality('high') });
  if (track) out.addAudioTrack(track);
  try {
    await out.start();
    await track?.add(sound);
    for await (const i of frames(cv, m, FPS, job, M)) await pictures.add(i / FPS, 1 / FPS);
    await out.finalize();
  } catch (e) {
    await out.cancel().catch(() => {});
    throw e;
  }
  if (sound && !soundCodec) job.warn('Saved without sound, because this browser cannot add it.');
  return new Blob([out.target.buffer], { type: 'video/mp4' });
}

// Draws the whole clip on cv, one frame after another.
async function* frames(cv, m, fps, { signal, progress }) {
  const count = Math.max(1, Math.round(duration(m) * fps));
  const shots = m.base.video && videoFrames(m, count, fps);
  let rest = performance.now();
  try {
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      await draw(cv, m, i / fps, shots ? { frame: (await shots.next()).value } : {});
      yield i;
      progress((i + 1) / count);
      if (performance.now() - rest > 50) { await new Promise(done => setTimeout(done)); rest = performance.now(); }   // keeps the page alive
    }
  } finally {
    await shots?.return();
  }
}

// Reads the frames from the file itself: jumping around in a <video> is slow and not exact.
async function* videoFrames(m, count, fps) {
  const M = await import('./lib/mediabunny.js');
  const input = new M.Input({ source: new M.BlobSource(m.base.file), formats: M.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!await track?.canDecode()) throw Error('This browser can play that video but not edit it. An MP4 (H.264) file usually works.');
    const first = await track.getFirstTimestamp();
    const times = Array.from({ length: count }, (_, i) => Math.max(first, m.trim[0] + i / fps * m.speed));
    for await (const shot of new M.CanvasSink(track, { poolSize: 2 }).canvasesAtTimestamps(times)) yield shot?.canvas;
  } finally {
    input.dispose();
  }
}

async function soundtrack(M, m) {
  if (!m.base.video || !m.volume) return null;
  const input = new M.Input({ source: new M.BlobSource(m.base.file), formats: M.ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!await track?.canDecode()) return null;
    const [from, to] = m.trim, sampleRate = await track.getSampleRate(), numberOfChannels = await track.getNumberOfChannels();
    // One long piece, because many small ones played at another speed would click at every join.
    const piece = new AudioBuffer({ length: Math.ceil((to - from) * sampleRate), numberOfChannels, sampleRate });
    for await (const { buffer, timestamp } of new M.AudioBufferSink(track).buffers(from, to)) {
      const offset = Math.round((timestamp - from) * sampleRate);
      for (let ch = 0; ch < numberOfChannels; ch++) piece.copyToChannel(buffer.getChannelData(ch).subarray(Math.max(0, -offset)), ch, Math.max(0, offset));
    }
    const studio = new OfflineAudioContext(2, Math.ceil(duration(m) * 48000), 48000), source = studio.createBufferSource(), volume = studio.createGain();
    source.buffer = piece;
    source.playbackRate.value = m.speed;
    volume.gain.value = m.volume;
    source.connect(volume).connect(studio.destination);
    source.start();
    return await studio.startRendering();
  } finally {
    input.dispose();
  }
}
