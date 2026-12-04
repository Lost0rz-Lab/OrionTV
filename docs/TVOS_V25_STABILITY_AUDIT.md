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
