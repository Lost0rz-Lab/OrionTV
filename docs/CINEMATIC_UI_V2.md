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
