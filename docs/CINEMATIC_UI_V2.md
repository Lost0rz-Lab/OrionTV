# Cinematic UI V2 — phased delivery

Approved product direction: Jellyfin-like presentation, not a persistent media library.
- Separate movie / TV routes; page until upstream exhaustion, no 64-item catalog cap.
- Home and detail use genuine backdrops and title logos when available; use neutral poster/gradient fallback, never claim an enlarged poster is a backdrop.
- Metadata is independent of playback source; match title, year, media type, and external IDs; ambiguous matches stay unresolved.
- Existing Cloudflare auth, playback, direct device benchmark, history and favorites remain unchanged. No CF relay benchmark.
- TMDB integration is optional through the existing authenticated server boundary. Keep credentials server-side; no D1/R2/NAS metadata storage, no scans, no scheduled jobs, no media downloads.
- Fetch only visible hero/current detail/current season. Memory-only TTL/LRU; server cache maximum 6h for details, 24h for matches, 5min for negative results; expiration must not be extended on access. Images use provider CDN. A native image cache cap/clear requires separate runtime verification; do not claim it is already enforced.
- Cache clearing must not erase account, favorites or playback progress.
- Phase 1: independent catalog routes, paginated grid, home gradient/poster fallback, bounded memory cache. Phase 2: server metadata contract and verified artwork, unified detail, episode/continue-watching cards and source selector. Phase 3: tvOS build, remote focus, screenshot review, source/playback regressions and real HTTPS verification.
- No production deploy or merge until acceptance. Missing upstream metadata must not block playback.

## S2 client contract (server pending)
Optional `Capabilities.mediaArtwork` gates GET `/api/media-artwork?type=movie&title=...&year=2020`. A matched response echoes title, four-digit year and type, with positive integer tmdbId and optional HTTPS TMDB CDN backdrop/poster/logo, synopsis and runtime. Unresolved/disabled responses leave poster fallback intact. Only current visible hero is fetched; cancelled on focus/identity change, memory TTL 6h and negative TTL 5min. Client contains no provider credentials. Server implementation and real integration still pending; no claim of live artwork availability.

## S3 detail composition
TV-only detail component reuses cinematic backdrop, optional TMDB logo, known Douban identity and neutral pill actions. Episodes precede expandable source list. Catalog cards carry type/year/ID into the detail route; LibreTV discovery checks known year and rejects explicitly conflicting category types. Unknown categories remain unknown; no guessed seasons, episode images or runtime. Existing play handler, favorites and manual source selection remain. First playable source is still needed before rendering detail; true metadata-first navigation and resume/episode artwork remain S4. CI and physical/simulator focus/visual validation pending.

## S4 metadata-first and resume
Known catalog identities render independently from source discovery; stale global detail is suppressed by route/controller ownership. No synthetic playable record is written. Valid source-local watch record resumes its exact episode and millisecond position; out-of-range and mismatched records are ignored. Home resume cards are landscape containers with existing poster fallback, not episode screenshots; long-press removal remains. Episode cards use real series backdrop only when available, explicitly labeled as shared series art, otherwise numbered neutral art. No episode stream screenshot or guessed metadata. Genuine per-episode artwork and cast portraits depend on server support; CI and visual/focus acceptance pending.

## S5 direct source policy
Probe eligible HTTPS direct sources for resumed or focused episode (350ms dwell). Two workers, existing native global two-slot limit, 10-minute freshness and 250 memory entries. Remove legacy scoped speed table on benchmark, no new persistent speed data. Only measured fresh throughput is recommended for matching work and equal episode count. Auto-select only at new single-episode movie playback click, never on sample arrival; preserve manual selection and resume. Series recommendation is manual because cross-source episode mapping is unverified. LibreTV playback cache validates title/source/id, and saved time applies only to matching episode. Tests authored, not yet run.

## S6 first audit / fixes
The inherited tvOS workflow is restricted to ci/tvos-feasibility, so the stacked V2 branch has no CI run. Do not relax trusted-runner permissions or merge to trigger an unreviewed build. Existing navigation test entry imports V2 cache/identity/resume/source policy suites. Foreground-only transient metadata helper centralizes TTL, negative cache, request cancellation and scope isolation; expiry triggers refresh only on an active page. Catalog requests cancel on scope/filter exit and reject invalid cursors. Source sorting is snapshot-based so sample arrival cannot reorder focused controls. Movie auto recommendation waits for the resume lookup result (not for benchmark completion). Native image cache and live server artwork remain unverified. No production deployment.
