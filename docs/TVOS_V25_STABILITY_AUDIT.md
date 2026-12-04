# tvOS V2.5 stability and performance

Base: 4a8790c7663252cbf2f195ea4088b242107f7681. Feature freeze; changes are isolated to the V2.5 draft until the code gate and acceptance. This document is a static review, not a benchmark or native execution receipt.

## Repair scope
- Playback: session generation, abortable exact-source fetch, immutable episode/source snapshots, scoped callbacks, final record writes, per-episode keyed native video. LibreTV proxy fallback stays within the selected episode. Cross-source failure requires manual selection; series alignment is not proven by array index.
- Identity: strict title/year/type and late same-source collision protection. Catalog automatic playback waits for discovery settlement, explicit candidate selection can be used earlier. No authoritative cross-provider ID exists; metadata equality is not proof.
- Native API: shared ephemeral NSURLSession, cookie handling disabled, explicit per-request cookies, redirects denied, tokenized cancellation; task registry removal on completion. Probe cancellation includes queued work and per-task native requests; global concurrency remains two.
- Search: progressive UI was already present in the base; completed exact-query snapshots only, 45s, six entries, <=1000 records each, auth epoch isolation, explicit retry bypass, invalidation on new searches. Partial/broader query discovery still needs further search.
- History: captured local storage keys, per-key serialized map updates, session-scoped remote writes; no new schema or persistent cache.
- Home: prioritize hot movie/TV, two initial workers, cancel on blur, retain loaded shelves on return, horizontal and search grid virtualization, no random card entrance delay, session-scoped bounded metadata cache.
- Startup: optional font no longer blocks tvOS layout, Android update initialization skipped on tvOS. Auth/config verification ordering remains unchanged pending real latency measurements.

## Static re-review and residual boundaries
No production service or credentials modified. Native code has not been compiled on this draft; simulator focus, network cancellation and actual AVPlayer behavior require final acceptance. Native URL hostname filtering is not proof of DNS resolution to a public IP; do not claim DNS-rebinding protection. Source catalogs without authoritative work/episode IDs retain ambiguity; partial source discovery cannot certify absence of conflicts. Search cache reduces duplicate complete exact-query work, not all search workloads. Shared metadata cache is bounded, memory-only, scoped by authorization; simultaneous consumers may still issue independent loads. The native workflow continues to require the exact trusted integration ref. Draft static gate is GitHub-hosted and read-only.

## Final acceptance
Record exact SHA, full TypeScript and Jest, native compile and fixture receipts; compare cold start to actionable home, first search result, detail entry, selected source to first frame, memory and outstanding request counts against V2.4.1 on the same device/network. Verify rapid navigation, late collision, missing years, login/logout, history final position, explicit source switching, long-list focus and per-visit direct speed. No measured improvement or production release may be claimed before evidence.

## Follow-up WP06–WP09 (second audit)
- WP06: playback generations advance on episode and direct/proxy transitions, timeout invalidates pending preparation, explicit zero position is honored, last loaded status retained for final writes. Scoped serialized favorites/search history and queued-read barriers; consolidated playback record/settings lookup. Manual cross-source switch starts at zero rather than the other source's stale resume.
- WP07: memory-only short-lived scoped exact candidate/playback handoffs; early catalog play requires explicit source selection when discovery is pending or partial, full completion permits normal default selection. Early playback receives only the explicit source. Missing/expired playback token fails closed. No authoritative cross-source work/episode IDs added.
- WP08: ref-counted metadata request deduplication with bounded in-flight work, shared raw Douban subject recovery, normalized artwork year, focused-only requests, virtual focus mounted-row fallback, reduced store subscriptions, short initial probe scheduling deferral. Native focus traversal remains responsible for fully unmounted rows.
- WP09: additional tests for A-B-A generation, timeout, final progress, storage races, candidate isolation, metadata coalescing/abort and virtual focus. Hosted full regression is required before integration. No real playback, memory or first-frame benchmark has yet been performed; use same-device A/B measurements against V2.4.1 at final validation.

## Final focused closure F01–F06
- F01: validated target retained independently of the 45-second handoff. Retry refreshes the exact source/id/title in the original scope; invalid tokens fail closed.
- F02: native load and resume seek finish before playback; initialization status is not recorded prematurely, and background during setup does not start unintended playback.
- F03: scope invalidation exits playback even during preparation, independently of whether detail has loaded.
- F04: consolidated progress updates and narrowed modal/control/seek subscriptions; hidden modals do not render lists.
- F05: three independent continuation workers publish as each completes and cancel sibling work on fatal failure. Cursor phase and total pagination limits are unchanged.
- F06: guard stale favorite reads and stabilize sample-map references. Native focus, native AVPlayer, request cancellation, memory, cold start and first-frame measurements remain final acceptance requirements. No measured speedup claimed.
