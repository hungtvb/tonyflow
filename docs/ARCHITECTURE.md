# Architecture

```
studio.html / studio.js      User-facing dashboard + side panel
       │ chrome.runtime messages
       ▼
worker.js                   MV3 coordinator / one serialized mutation loop
       ├── lib/core.js       State, queue admission, DAG validation, interpolation
       ├── lib/assets.js     IndexedDB binary reference vault
       ├── lib/adapter.js    Isolated-world content script, DOM calibration + actions
       ├── downloads API     Requested file delivery and browser-reported completion
       └── alarms            Resume monitoring without open panel
       │
       └── localhost mailbox (optional) ↔ bridge/server.js ↔ MCP stdio client
```

One bound tab per provider; concurrent jobs require distinct tabs. Project scopes filter queue admission while tab occupancy is global. Provider profiles are per kind (text,image,video). The UI stores CSS selector configuration locally. No download of executable JS or remote selectors. No third-party proprietary service API protocol.

## State machine

queued → preparing → awaiting (confirmation if refs/settings/agent job) → submitting → running → done.
Failure or uncertain dispatch → review; retry requires user confirmation, intentionally never automatic when credits may have been charged.

Persist submitting state before pressing Generate. Restart of interrupted preparation/submission pauses the queue and moves the job to review. Running jobs resume monitoring against their saved baseline and bound URL. Foreground UI refreshes every 2.5 seconds; MV3 alarms provide slower background fallback. Pause stops new submissions, not a generation already submitted to the provider.

## Result ownership

Record pre-submit result keys. Identify new media after click and require expected output count and stable identity for 6 seconds (15 seconds text), and absence of configured busy state. More results than anticipated, navigation changes, timeout or provider errors trigger review. This cannot prove ownership when a second person/process generates in the bound tab; keep the project dedicated to TonyFlow.

## Data and security

The queue, presets, workflow definitions, profiles and logs live in chrome.storage.local; binary references in extension IndexedDB. The extension has only provider host permissions (and optional localhost), not a broad all-sites or cookies grant; optional allowlisted media permissions are requested only when enabling Auto Handoff. Provider authentication stays in provider page. The mailbox uses a user-generated bearer token and loopback-only binding. No credential scraping; no external telemetry. Download requests respect browser/provider access rules.

The repo is public. Never commit personal reference media, session values, private URLs, tokens or account data. User projects remain in local extension storage.
