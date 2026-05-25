# HueForge Preprocessor

A browser-based tool for cleaning up images before running them through HueForge. Upscales, smooths edges, and reduces tone variation to cut down on layer islands in your filament painting prints.

All processing is local — nothing is uploaded anywhere.

## Usage

1. Drop or click to load an image (PNG, JPG, WEBP)
2. Pick a preset or dial in the settings manually
3. Hit **Download PNG** and feed the result into HueForge

## Presets

| Preset | Best for |
|---|---|
| Low Res Rescue | Small or compressed images with heavy artifacting |
| Balanced | Good general starting point |
| Reduce Islands | Too many layer islands in HueForge output |
| Sharp Lines | Logos, flat graphics, hard edges |
| Max Detail | Just upscale, no other processing |

## Settings

- **Upscale** — Enlarges the image (3x recommended for smooth mesh)
- **Edge Blur** — Softens aliased color edges
- **Quantize** — Snaps similar light tones together to reduce islands
- **Threshold** — Only quantize pixels brighter than this value

## Run locally

```bash
npm install
npm run dev
```
