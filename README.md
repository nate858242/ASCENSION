# ASCENSION 3.0

[Launch theyfwnate’s artist workspace](https://nate858242.github.io/ASCENSION/) · [Actions](https://github.com/nate858242/ASCENSION/actions) · [SoundCloud sync](https://github.com/nate858242/ASCENSION/actions/workflows/sync.yml)

ASCENSION is a static, installable app for theyfwnate. It uses no analytics services, third-party JavaScript, subscriptions or browser API keys. Public catalog counts can differ from [private SoundCloud Insights](https://soundcloud.com/you/insights/overview). Removing a track can reduce the public total.

## Using the app

- **Home** shows the last successful catalog snapshot, recent change, popular and recently published tracks, catalog distribution and the next play goal. Select a play bracket to filter Music.
- **Analytics** lets you swipe between metric cards, choose a rolling 24-hour, 7-day, 30-day, 365-day or all-history window, inspect measured points by pointer, touch or keyboard, compare tracks, and download CSV files. Each chart measures from the first to last observation inside the selected window. The dates show actual coverage. Comparison periods use the preceding window. The history CSV includes every saved aggregate measurement.
- **Music** searches, sorts and filters the public catalog. Select a release for its track-level statistics, plays CSV and source link. Upload dates are used when release dates are absent. A vinyl symbol indicates unavailable artwork. Tracks without permalinks link to the artist catalog.
- **Goals** tracks public play milestones and custom play or follower targets. Open a reached goal to celebrate. Estimates use the measured net pace over the last 30 days. They require at least eight measured days spanning a week, no gaps over three days, no decreases, a positive rate, a recent observation and a consistent track count for play goals. Estimates over three years are suppressed.
- **Profile** opens the release planner, private log and settings on mobile. Release reminders appear in the app from the reminder through release day. Export a saved date to a calendar for external reminders. Device support for imported alarms varies.
- On iPhone use Safari’s Share menu and Add to Home Screen. On desktop use Install in Chrome or Edge. Open online once so the shell and public snapshot can be cached. Settings checks for updates. Save any open draft before applying an update.
- Desktop shortcuts include Alt + 1 through 5 for the main tabs, slash for track search, B for the sidebar, R for refresh and Escape to close a dialog.

## Privacy and recovery

GitHub Pages and this repository are public. Only allowlisted public metrics, public media links and sanitized status information belong in the sync output. The app fetches the snapshot and status from GitHub and optionally loads images from SoundCloud. It never uploads planner entries, local thumbnails, custom goals, manual totals or preferences.

Local data belongs to the browser profile and origin. It is unencrypted. Other pages on the same GitHub Pages origin can access that storage. Hiding private screens protects against casual viewing only. A Home Screen app can have different storage from a browser tab. Before clearing storage or moving to another browser or device, use **Settings → Save backup**. Import merges readings and plans and restores preferences. Keep JSON, CSV and calendar exports private. Storage quotas apply.

The previous log key `ascension.artist-tracker.manual.v1` and range setting are preserved. Unknown ranges remain labeled. Only explicit lifetime readings contribute to private lifetime changes and milestones. Past 30 days is a rolling total. Public readings never mix with private entries.

## Interpretation

Engagement is 100 × (likes + comments + reposts) / plays. Missing counts or a zero denominator leave it unavailable. Intelligence compares tracks with at least 100 plays for engagement, highlights above-catalog engagement with below-average plays for promotion, and flags the lowest release below half the median of at least four 7–37-day-old peers. Track growth requires two ID-matched readings. Audience changes use follower counts. The app does not infer private listeners, streams between readings or traffic sources.

## Synchronization

The collector uses the existing official app credentials in Actions secrets `SOUNDCLOUD_CLIENT_ID` and `SOUNDCLOUD_CLIENT_SECRET`. Leave them in GitHub. The workflow targets minutes 17 and 47 UTC of each hour on main. GitHub may delay or skip jobs. The repository variable `SOUNDCLOUD_SCHEDULE_ENABLED` accepts `true` or an unset value to run the schedule after the first verified snapshot. Set it to `false` to pause. Ordinary pushes and pull requests only test. A repository owner push on main explicitly tagged `[sync catalog]` requests a collection after tests. Manual runs use **Actions → SoundCloud sync → Run workflow** on main.

The refresh button and mobile pull gesture reload published files only. While the public workspace is open it checks for published changes every ten minutes and when returning after five minutes away. No browser contacts the SoundCloud API. A missing, stale or malformed source cannot replace a newer validated browser snapshot. The app shows the actual API timestamp, which can predate publication.

The collector writes stats.json atomically. Authentication errors pause automatic requests until a manual run succeeds. Check the registered app and repository secrets privately before running once. A rate-limit response pauses requests for 24 hours. The workflow publishes sanitized state separately in sync-state.json. Aggregate history retains all readings. Track series retain the first and latest public play readings per UTC day by stable ID. Legacy tracks without IDs stay unmatched to avoid mixing duplicate titles.

## Development

Use Python 3.12+, Node 22+ and a local Chrome or Chromium installation. Runtime assets are bundled. Playwright Core and axe-core are development dependencies only.

```sh
npm ci --ignore-scripts
CHROME_BIN=/usr/bin/google-chrome AXE=1 SCREENS=1 npm test
python -m http.server 8000 --bind 127.0.0.1
```

Set CHROME_BIN to your Chrome executable. The browser suite serves the project under /ASCENSION/ in disposable contexts with external artwork disabled. It tests all major screens at six viewport sizes, local recovery, charts, filters, CSV, release management, keyboard navigation and offline reload. AXE enables accessibility checks. SCREENS writes private review screenshots to the ignored screenshots directory. Increment the shell version in sw.js whenever bundled assets change. Keep the snapshot cache independent of shell upgrades.

Manrope, Space Grotesk and selected Lucide icons are distributed with their licenses in assets/.
