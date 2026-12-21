# Release acceptance checklist

## Automated (run in CI)
- [x] JavaScript syntax and manifest resource check
- [x] Parser, DAG cycle/missing dependency validation
- [x] Distinct-tab concurrency and dependency gating
- [x] Mock provider prep / confirmation / submit / stable result
- [x] References and unverifiable settings require human confirmation
- [x] Pause/no new submit, navigation and ambiguous output route to review
- [x] Interrupted submitting state is never silently requeued
- [x] Local bridge schema, HTTP auth and MCP stdio tests
- [x] Project-scope admission, archive reconstruction, graph levels and media-host allowlist

## Chromium smoke test — pending execution
- [ ] Playwright loads actual unpacked extension, calibrates mock Flow page, runs one image job, verifies single DOM click and graph. No live network calls or credits.

## Real Chrome acceptance — pending
- [ ] Load unpacked extension (Chrome 120+) and open side panel/dashboard
- [ ] Verify Google Flow prompt and Generate calibration on actual project
- [ ] Verify image generation: successful output, downloadable original vs thumbnail
- [ ] Verify Omni/Veo video generation, exact model/mode/duration/output count
- [ ] Verify character & set refs, start/end frames, video edit/ingredients mode
- [ ] Validate ChatGPT, Grok, Gemini, Muse separately for supported output kinds
- [ ] Workflow text propagation across two services; optional automatic HTTPS media transfer and manual fallback
- [ ] Verify provider errors, limits, sign-out, navigation, closed tab, restart, and timeout
- [ ] Verify import/export, media vault, decoded last frame and user storage constraints
- [ ] Verify live MCP client connection with local mailbox; duplicate command delivery
- [ ] Confirm actual credits consumed, download content and filename
- [ ] Test small batch, then medium batch; no mixed manual generation in target tab
