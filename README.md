# Aerly — smog-smart living assistant

A GenAI-style assistant that helps families and communities navigate severe winter smog. It turns live air-quality data into low-emission daily routines, indoor air hacks and sustainable swaps, and explains the direct impact of each choice. Built with **Three.js** and **GSAP**.

## Features
- **Live local air data** (Open-Meteo, no key) with a demo fallback; city search, geolocation and smog-hotspot presets.
- **Household profile** (children, elders, asthma, commute, heating, cooking, purifier) that reshapes the plan live.
- **Daily plan** for morning / midday / evening / night built from the 24-hour PM2.5 forecast.
- **Indoor air hacks** and **sustainable swaps** (with CO₂ estimates), ranked for your setup.
- **Impact simulator**: toggle protections and watch exposure, cigarette-equivalents and a 3D shield change.
- **3D Home Air Lab**: interactive cutaway house showing where smog gets in and what each choice changes.
- **Assistant** with a local reasoning engine, optional Claude (bring your own API key, stored only in your browser), spoken replies and voice input.
- **Narrated tour** that scrolls through the app and reads each section aloud.

## Run
ES modules need a server (open the folder, then):

```bash
python3 -m http.server 8080
```

Open http://localhost:8080. Internet is needed for the CDN libraries (Three.js, GSAP) and live data.

## Structure
- `index.html`, `styles.css` — page and design
- `js/main.js` — UI, GSAP motion, tour, chat, lab wiring
- `js/scene.js` — Three.js smog city scene
- `js/lab.js` — 3D Home Air Lab
- `js/engine.js` — exposure model, plan, hacks, swaps, Q&A, optional Claude call
- `js/data.js` — air-quality and geocoding data
- `js/voice.js` — speech output and input
- `demo/` — script and frames to build a narrated demo video (`build.sh`, needs `ffmpeg`; optional Piper voice)

## Notes
Impact numbers are estimates based on commonly cited filtration, infiltration and source ranges. They are not medical advice.
