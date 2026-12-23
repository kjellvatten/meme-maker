# Meme Maker

Make memes from pictures, GIFs and videos: **https://kjellvatten.github.io/meme-maker/**

- **Templates:** 255 known memes with the text boxes already in place, or open, drop or paste your own file.
- **Styles:** deep-fried, reaction image, demotivational poster, breaking news and more.
- **Text and stickers:** move, resize and turn them, animate them, or add your own pictures and GIFs on top.
- **Sliders:** brightness, contrast, colour, blur, noise, pixels and JPEG damage.
- **Video:** trim, speed and sound. A still picture can zoom, pan or shake.
- **Save** as PNG, GIF or MP4.

Everything happens in the browser. Nothing you open or make is uploaded.

## Run it

It is a plain web page without a build step, so any web server will do. With Python installed:

```bash
npm start
```

Then open http://localhost:8000. To run the tests:

```bash
npm install && npx playwright install chromium && npm test
```

## Put it online

In the repository on GitHub: Settings → Pages → Source "Deploy from a branch" → `main` and `/ (root)` → Save.
Every push to `main` then updates the page.

## What is where

| File | What it does |
| --- | --- |
| `presets.js` | The styles, looks, fonts, stickers and sliders. Start here to add your own. |
| `templates.json` | The meme library: name, picture and text boxes of every template |
| `draw.js` | Draws one moment of a meme. The preview and every saved file use it. |
| `media.js` | Opens files and makes the PNG, GIF and MP4 |
| `app.js` | The editor: buttons, dragging, playing |
| `lib/` | Code and a font from others, with their licences in `lib/LICENSES.txt` |

To add AI pictures or videos later, call `use(getBlob)` in `app.js` with a function that returns the new file as a
`Blob`. From there it behaves like any opened file. The AI service needs a small server of its own in between: a key
inside this page would be public.

## Good to know

- The template pictures come from [memegen](https://github.com/jacebrowning/memegen) and are loaded from there, not
  copied into this repository. They belong to their owners.
- MP4 needs Chrome, Edge, Firefox on a computer, or Safari 16.4. Safari before 26 saves it without sound.
- MP4s saved in Firefox have slightly different colours, because of its encoder.
- There is no undo, no saved projects, and one clip at a time.
