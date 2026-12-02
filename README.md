# Roamly | AI Travel Planner

![Roamly project banner](public/images/social.png)

![Node.js 22](https://img.shields.io/badge/Node.js-22_LTS-18513e)
![License MIT](https://img.shields.io/badge/License-MIT-dcfa80)

Roamly builds a budget-aware itinerary with local suggestions, an editable timeline, an interactive map, and a shareable saved trip. It runs locally without API keys and can deploy as a single Node.js service.

## Features

- INR cost breakdown, with spending caps for budgets below typical costs.
- Eight built-in offline guides and optional Gemini generation.
- OpenStreetMap and Leaflet maps with numbered itinerary markers.
- Reorder activities, regenerate a day, favourite venues, and save or share a trip.
- Print to PDF, switch between light and dark themes, and browse credited venue photography.

## Screenshots

Capture these on localhost and save them under `docs/screenshots/`. These paths are reserved for your own screenshots.

| Path | What to capture |
| --- | --- |
| `docs/screenshots/home.png` | Desktop landing page including the planner form and destination photos |
| `docs/screenshots/itinerary.png` | Results page with desktop split view, a day timeline, and a selected map pin |
| `docs/screenshots/my-trips.png` | My Trips with two or more saved cards |
| `docs/screenshots/mobile-dark.png` | Dark-mode landing page at 375px width showing the form |

After adding the PNGs, you can embed them with Markdown image links. Keep private trip information out of the screenshots.

## Tech stack

Node.js 22, Express, better-sqlite3, plain HTML/CSS/JavaScript, Leaflet, OpenStreetMap, Nominatim, Chart.js, Lucide, Wikipedia/Wikimedia Commons, and optional Gemini and Pexels APIs. Helmet, CORS, compression, and request throttling are handled by Express middleware.

## Project structure

```text
.github/         CI workflow and issue template
data/            Offline destination catalog
db/              SQLite initialization
public/          HTML, CSS, JS, favicon and social card
routes/          Photo lookup API
scripts/         Syntax, startup and HTTP smoke checks
services/        Gemini, geocoding, images and input validation
planner.js       Itinerary and budget logic
server.js        Application, trip routes and health check
render.yaml      Free-tier Render Blueprint
```

## Prerequisites and installation

Install [Node.js 22 LTS](https://nodejs.org/en/download) and [Git](https://git-scm.com/downloads). In Windows Command Prompt, open the project folder and run:

```bat
npm ci
copy .env.example .env
npm start
```

On macOS or Linux, use `cp -n .env.example .env` for the copy step. Skip the copy step if you already have a private `.env`. Open [http://localhost:3000](http://localhost:3000). Use `npm run dev` for automatic backend restarts and `npm test` for the local smoke test.

## API keys and environment

The offline planner and Wikimedia photo lookup work without keys. For eligible developers aged 18 or over and eligible deployments, open [Google AI Studio’s API key page](https://aistudio.google.com/app/apikey), create a key in a free-tier project with billing disabled, and enter it as `GEMINI_API_KEY`. Google restricts Gemini API use by age and restricts deployments directed to or likely to be used by minors. For school or youth-facing use, keep Gemini disabled. See the [Gemini API terms](https://ai.google.dev/gemini-api/terms).

To optionally enable Pexels, use [Pexels API](https://www.pexels.com/api/) to request a free key if eligible, and set `PEXELS_API_KEY`. The app silently skips Pexels when the key is empty.

| Variable | What to set |
| --- | --- |
| `GEMINI_API_KEY` | Empty for offline guides. A private key for eligible Gemini deployments. |
| `GEMINI_MODEL` | Defaults to `gemini-3.1-flash-lite`. |
| `PEXELS_API_KEY` | Optional private photo-search key. |
| `PORT` | Local default `3000`. Render provides its own port. |
| `NODE_VERSION` | Use a Node.js 22 version on Render, such as `22.23.5`. |
| `NOMINATIM_USER_AGENT` | App name and a public project contact URL in shared deployments. |
| `NOMINATIM_SEARCH_URL` | Optional alternative Nominatim search endpoint. Defaults to the public OpenStreetMap instance. |
| `WIKIMEDIA_USER_AGENT` | App name and a public project contact URL in shared deployments. |
| `PUBLIC_ORIGIN` | Optional absolute public origin for social previews. Render provides `RENDER_EXTERNAL_URL` by default. |
| `CORS_ORIGIN` | Leave empty for the built-in frontend. Set one exact approved origin for a separate frontend. |
| `TRUST_PROXY` | Defaults to off locally and is enabled automatically on Render. Set `1` behind one trusted proxy. |
| `TRAVEL_STORAGE` | Optional SQLite directory. Defaults to `storage/`. |

Only the backend reads provider keys. Keep `.env` private. Search autocomplete uses the built-in catalog. Pressing **Search** makes an explicit Nominatim request under the public usage limits.

## Deploy to Render

1. Push this repository to GitHub. Commit `.env.example` and `package-lock.json`.
2. Open the [Render dashboard](https://dashboard.render.com/), choose **New → Blueprint**, and connect your GitHub repository. The Blueprint selects the Free Node service, `npm ci --omit=dev`, `npm start`, and `/health`.
3. Set `NODE_VERSION=22.23.5` and `GEMINI_MODEL=gemini-3.1-flash-lite`. Leave optional keys unset for an offline-first deployment. If an optional Blueprint field requires a value, use the dummy value `disabled`. Set both provider User-Agents to `RoamlyTravelPlanner/2.1 (https://github.com/YOUR_USERNAME/roamly-ai-travel-planner)` with your real public project URL.
4. Open `https://YOUR-SERVICE.onrender.com/health` and expect `{"status":"ok"}`. Generate an offline trip, save and reopen it, and test its share link from another tab.
5. Monitor Render’s logs for startup errors and avoid including private keys when reporting issues.

[Render Blueprint reference](https://render.com/docs/blueprint-spec) · [Free service limitations](https://render.com/docs/free)

## Deploy to Vercel

Import the repository as an Express project on Node.js 22. Leave `TRAVEL_STORAGE` unset so SQLite uses the writable temporary directory. Vercel instances do not share that directory, and it can be cleared on cold starts. Saved trips, share links, and draft signatures are therefore best-effort on Vercel. Prefer the Render setup above when you need a single running instance.

## Known limitations

- Free API quotas and internet availability affect live search, map tiles, photos, and Gemini. Built-in itineraries remain available without provider keys. When photos fail, the UI shows a category fallback.
- Render Free has ephemeral storage. Saved trips, feedback, share links, and provider caches can disappear after a restart, redeploy or spin-down.
- This is a shared-instance demo. Anyone who can access the service can list and manage its saved trips. Use only demo data on a public deployment.
- Budgets are estimates. Confirm actual prices and availability before booking.

## Future improvements

Private trip collections, durable hosted storage, an accessibility audit across browsers, and richer offline destination coverage.

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution steps and the [MIT License](LICENSE) for the source code. Third-party libraries and credited photos retain their own licences.
