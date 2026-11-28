# Security policy

Aerly is a static, client-only web app. There is no server, no account system and no analytics.

## Scope

- The app talks to exactly three third parties: Open-Meteo (air quality, weather, geocoding), jsDelivr (Three.js and GSAP, pinned with subresource-integrity hashes) and, only when the user pastes their own key, api.anthropic.com.
- A Content Security Policy in `index.html` restricts scripts, styles, fonts and connections to those origins. Inline scripts are limited to the hashed import map and inline style attributes are disallowed.
- All dynamic markup is built with the escape-by-default `html` tag in `js/utils.js`; model output is sanitised by `mdToHtml` in `js/engine.js`.
- A user-supplied Claude API key is validated for shape, kept in `sessionStorage` (cleared when the tab closes) and sent only to Anthropic over HTTPS. It is never written to `localStorage`, logs or URLs.
- Locations, profiles and stored preferences are sanitised before use; all network calls have timeouts.

## Reporting a vulnerability

Please open a private security advisory on GitHub (Security → Report a vulnerability) or open an issue titled "Security" without exploit details and we will follow up for specifics. You can expect an acknowledgement within a few days.

Please do not test against the live GitHub Pages deployment in ways that would affect other users.

## Supported versions

Only the `main` branch (what GitHub Pages serves) is supported.
