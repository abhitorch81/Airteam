# Aerly — smog-smart living assistant

[![CI](https://github.com/abhitorch81/Airteam/actions/workflows/ci.yml/badge.svg)](https://github.com/abhitorch81/Airteam/actions/workflows/ci.yml)

A GenAI-powered assistant that helps families and communities navigate severe winter smog. It turns live air-quality data into low-emission daily routines, indoor air hacks and sustainable swaps, and explains the direct impact of each choice. Built with **Three.js** and **GSAP**, no build step.

**Live:** https://abhitorch81.github.io/Airteam/

## Features

- **Live local air data** (Open-Meteo, no key) with a deterministic demo fallback; city search, geolocation and smog-hotspot presets.
- **Household profile** (children, elders, asthma, commute, heating, cooking, purifier) that reshapes the plan live.
- **Daily plan** for morning / midday / evening / night built from the 24-hour PM2.5 forecast.
- **Indoor air hacks** and **sustainable swaps** (with CO₂ estimates), ranked for your setup.
- **Impact simulator**: toggle protections and watch exposure, cigarette-equivalents and a 3D shield change.
- **3D Home Air Lab**: interactive cutaway house showing where smog gets in and what each choice changes.
- **Assistant** with a local reasoning engine, optional Claude (bring your own API key), spoken replies and voice input.
- **Narrated tour** that scrolls through the app and reads each section aloud.

## Run

ES modules need a server. From the project folder:

```bash
npm start
```

Then open http://localhost:8080. Internet is needed for the CDN libraries (Three.js, GSAP) and live data; without it the app runs on demo data.

## Develop

```bash
npm install
npm test            # unit + DOM tests (node:test, jsdom)
npm run typecheck   # TypeScript checks the JSDoc-typed JavaScript
npm run lint        # eslint
npm run format      # prettier
npm run check       # lint + format + typecheck + tests (what CI runs)
```

Tests cover the pure modules (`engine`, `data`, `utils`, `claude`, `state`, `voice`) with injected `fetch` stubs so nothing touches the network, plus DOM tests that boot the real `index.html` in jsdom and drive every UI module (profile form, impact switches, combobox search, assistant drawer, dialogs, status). A rule-based accessibility and security audit (`tests/a11y-rules.js`) runs against the shipped HTML and again against the rendered page. CI also re-verifies the subresource-integrity hashes of the CDN scripts against the published files and reports coverage.

## Structure

```
index.html / styles.css   page, design, CSP + SRI
js/main.js                boot: wires the UI modules and loads the first location
js/state.js               single app state + tiny event bus
js/actions.js             state changes (load location, update profile, set choices)
js/engine.js              pure model: AQI scale, exposure simulation, plan, hacks, swaps, local Q&A
js/data.js                Open-Meteo fetch/parsing, geocoding, demo data
js/claude.js              optional Claude call (user-supplied key)
js/utils.js               escape-by-default `html` template tag, storage, fetch with timeout
js/voice.js               speech output / input
js/scene.js               Three.js smog-city background
js/lab.js                 Three.js 3D Home Air Lab
js/gfx/particles.js       shared GPU particle shaders and geometry helpers
types/                    ambient types for the CDN globals (type-checked with `jsconfig.json`)
js/ui/*.js                one module per screen area (overview, profile, impact, chat, lab panel, tour, location, motion, dialog, status, brief)
tests/                    node:test suites (unit, DOM, accessibility/security rules)
demo/                     script and frames to build the narrated demo video (`build.sh`, needs ffmpeg; optional Piper voice)
```

## Security and privacy

- **No backend, no tracking.** The only requests are to Open-Meteo (air quality, weather, geocoding) and, if you opt in, api.anthropic.com.
- **Content Security Policy** pins scripts to the page and jsDelivr, styles to the page and Google Fonts, and connections to the APIs above. The CDN scripts carry **subresource-integrity** hashes (including the import map).
- **Escape by default.** All dynamic markup goes through the `html` tagged template, which escapes interpolated values; model output is run through a sanitising markdown converter before display.
- **API key handling.** A Claude key is optional, validated for shape, kept in `sessionStorage` (cleared when the tab closes) and sent only to Anthropic over HTTPS.
- **Hardened inputs.** Locations, profiles and stored preferences are sanitised before use; network calls time out.

## Accessibility

Skip link, landmark regions, labelled controls, `role="switch"` toggles, keyboard-navigable city search (combobox/listbox), dialog semantics with focus management and `inert` for the chat drawer and 3D Lab, live regions for status and results, descriptive labels on the chart and metrics, visible focus rings and full `prefers-reduced-motion` support.

## Reporting a vulnerability

See [SECURITY.md](SECURITY.md).

## Notes

Impact numbers are estimates based on commonly cited filtration, infiltration and source ranges. They are not medical advice.
