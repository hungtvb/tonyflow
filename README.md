# TonyFlow Studio

**Independent, local-first AI production Chrome extension** — built for storyboard/shot-based film production with Google Flow, and configurable adapters for ChatGPT, Grok, Gemini and Muse.

TonyFlow is an original implementation inspired by general architecture patterns observed in a publicly distributed automation tool. No proprietary TobyFlow source, artwork, server configuration, or private API protocol is copied. Not affiliated with the named services.

## Status — v0.2.0 development build

Core implementation and automated mock tests are included. Real signed-in provider UI validation is **not completed**. Provider pages change; configure and test each profile before enabling unattended generation. This is not feature parity with every TobyFlow product feature.

## Install in Chrome

1. Clone/download this repo (Code → Download ZIP), extract it.
2. Chrome desktop → `chrome://extensions` → Developer mode → Load unpacked.
3. Select the **extension/** directory containing `manifest.json`.
4. Pin TonyFlow and click its icon to open the side panel. Use ↗ for a full dashboard.
5. Open a signed-in Google Flow project in a separate tab. Use Kết nối AI to bind it.

No build step, dependencies, vendor account or external backend required for the extension. Chrome 120+ recommended for 30-second background alarms. Google/AI provider subscriptions and credit limits still apply.

## First-run calibration (Google Flow example)

- Open a clean Flow project and generate one result manually. Use separate profiles for video/image/text.
- Select the active provider and kind, scan tabs and bind the correct tab.
- **Pick** prompt field, Generate button and result selector. The picker highlights the clicked element and uses a stable attribute where possible. You can inspect/edit CSS selectors. A generated result selector must select *all and only intended result nodes*, not uploaded refs, posters or random thumbnails.
- Pick busy/error signals if available. For file upload, specify a unique input[type=file] that belongs to the composer; when not available, attach files manually.
- **Check** verifies prompt/button uniqueness, result selector syntax, visible output count and current readiness. This is a structural check, not live generation verification.
- For native selection controls, optionally define settings rules such as `{"ratio":{"selector":"select#ratio"}}`. These are examples, **not verified current Flow selectors**. For custom menus specify control selector and optionSelector. Only exact labels/values are selected, and the final control value must verify; otherwise the shot waits for manual confirmation.
- In Tạo shot, create a test prompt, choose expected result kind and count, select actual model/mode/ratio/length on provider if not verified by rules. Attach reference media, confirm and Generate. Verify actual provider output and saved file before larger batches.
- Keep the same tab/project open. Do not generate unrelated work in the bound tab during automated production: result ownership is inferred from before/after snapshots, not a provider-issued job ID.

## Implemented modules

| Module | Included |
| --- | --- |
| Production queue | Add/edit/reorder, JSON/TXT batch import, start/pause, explicit retry/skip/review, per-tab lock, concurrency 1–3 separate provider tabs, durable state |
| Provider adapters | Configurable DOM profile for Flow, ChatGPT, Grok, Gemini, Muse; element picker, discovery hints, pre-submit validation, setting selection, polling |
| Shot metadata | Model, mode, ratio, duration, expected output count, character/set/media refs |
| References | IndexedDB local media, albums, file input attach (up to 12 MB per automatic request where supported), always confirms ref previews |
| Workflows | Visual DAG graph with clickable linking, dependency validation, text output interpolation, optional approved HTTPS media handoff, manual fallback, save/import/export JSON |
| Downloads | Direct HTTPS media URL requests with organized project/shot filenames, browser download status, manual provider fallback |
| Prompt presets | Save/use/edit/delete prompts |
| Media utilities | Local image/video import, thumbnail view, last-frame extraction, download to device |
| MCP | Local token-authenticated bridge, five tools for queueing/inspecting jobs/workflows/assets; agent cannot trigger generation directly |
| Logs | Local execution timeline and JSON export |
| Safety | Provider allowlist, no cookie permission, no all-sites host permission, no external server, no silent re-dispatch after uncertain submit |

## Workflow JSON example

```json
{
  "name": "Linh & Quân date",
  "nodes": [
    {"key":"script","title":"Write cinematic prompt","provider":"chatgpt","kind":"text","prompt":"Write a cinematic shot prompt.","depends":[]},
    {"key":"bg","title":"Generate reference image","provider":"flow","kind":"image","prompt":"Create a reference from: {{script.text}}","depends":["script"]},
    {"key":"shot","title":"Generate video","provider":"flow","kind":"video","prompt":"Animate this scene: {{script.text}}","depends":["script","bg"],"inputFrom":["bg"]}
  ]
}
```

The scheduler resolves the DAG and runs independent nodes when distinct bound tabs are available. Text dependencies interpolate into prompts. Media inputs show upstream output links; enable Auto Handoff and configure the file input for accessible media, otherwise manually import/attach to the downstream composer. The default confirmation step lets the filmmaker confirm character/bgs and credits before submission.

## MCP bridge

Node.js 20+ on the same computer. The bridge uses newline-delimited JSON-RPC over stdio with legacy MCP initialize negotiation (2025-11-25 and compatible earlier versions), and a localhost HTTP mailbox. Newer clients using only post-handshake 2026 protocol may need a compatible client/adapter.

Generate your own high-entropy token (never commit it):

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Configure a stdio MCP client with:

```json
{
  "mcpServers": {
    "tonyflow": {
      "command": "node",
      "args": ["/absolute/path/to/tonyflow/bridge/server.js"],
      "env": {
        "TONYFLOW_PORT": "8765",
        "TONYFLOW_TOKEN": "YOUR_OWN_RANDOM_TOKEN"
      }
    }
  }
}
```

Enable MCP local bridge under Cài đặt with the same port/token and grant localhost permission. Keep the extension open for responsive polling. Server binds 127.0.0.1 only. The server is intended for one local client/profile per port. Commands:

- `tonyflow_enqueue`: create queued shot
- `tonyflow_status`: read job summaries
- `tonyflow_list_workflows`: list saved workflows
- `tonyflow_queue_workflow`: instantiate saved workflow
- `tonyflow_assets`: list reference metadata

AI agents enqueue tasks only; a human starts/confirms real provider generation.

In v0.2, use the project input/datalist to switch projects. Queue defaults to the selected project; enable All Projects to run across projects. Project backup exports job definitions, workflows and presets (no local media bytes, credentials or runtime state); import creates fresh queued shots. The visual DAG shows dependency stages and allows linking nodes directly. Optional Auto Handoff requests narrowly scoped media host permissions, transfers accessible HTTPS image/video results (up to 12 MB), and still requires reference preview confirmation.

## Run tests

```sh
npm run check
npm test
```

Node built-in test runner; no dependencies. Tests cover parsing, DAG/cycle handling, scheduler/tab admission, mock worker recovery, reference confirmation, duplicate prevention, output correlation, authenticated MCP mailbox, protocol and resource validation.

GitHub Actions is configured to install Playwright/Chromium, run an extension UI/DOM smoke test against an intercepted synthetic provider page (no credits), then build the unpacked extension ZIP artifact. Run it locally with `npm install && npx playwright install chromium && npm run test:browser`. The current development environment had Playwright but no browser binary, so the new Chromium smoke test is not yet verified here.

## Limitations / next delivery

- Production browser integration tests are required for all current provider UIs, including Flow Slate or rich editor behavior and native upload dialogs. Selector profiles are not bundled as verified live configs.
- No private Flow API/auth token interception, special quota bypass, watermark removal, or claimed "2x" generation speed. Where an official API is available, a future adapter can be added.
- Web media URLs can be thumbnails, protected/expired URLs or blob streams. Direct downloads may require provider's own Download menu. Save-to-library URL fetch works only for media accessible under browser CORS; otherwise download and manually import.
- The current result association is observational: a stable new result URL/text in the target selector. It is not provider-side request correlation; do not run other jobs manually in same tab. Ambiguity or timeout pauses for review. Text stability is heuristic; configure busy selector for long streams.
- Workflow graph has stage layout and clickable links (not freeform positioning). Media handoffs, start/end frame placement and video-edit mode need explicit confirmation.
- First release does not implement remote proprietary APIs, cloud template marketplace, account/billing system, Telegram remote control, full motion replacement workstation, multi-user sync, 4K provider upscaler or advanced video compositing.
- Not a published Chrome Web Store product. Review permissions and test with one inexpensive generation before larger batches.

See [architecture](docs/ARCHITECTURE.md) and [manual acceptance checklist](docs/ACCEPTANCE.md).
