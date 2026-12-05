# tvOS V2.6 focus and ten-foot UI acceptance

Baseline: c479bf3201bd7b865dd54525d72c7bef2a9c6833 (V2.5.2 physical device feedback).

Scope: login focus ownership, native player remote action routing, modal isolation and return focus, settings readability and navigation. No provider/API/source identity changes, signing credentials, release, or CI policy changes.

## Manual Siri Remote acceptance (not replaced by simulator smoke)
- Cold unauthenticated launch: login fields own focus; home/nav cannot receive select; keyboard dismiss returns to login; valid password allows navigation; invalid password stays in dialog; Return to settings works.
- Settings: centered safe margins, readable title/labels/URLs; move among remote input toggle, API, M3U and Save; a select toggles only once; long URLs and status text do not clip; offscreen focused controls scroll into view.
- Playing: center reveals controls and toggles once; hidden left/right seek; visible control row left/right moves focus without seeking; up/down enters/exits progress bar; only focused progress left/right seeks.
- Pause/play, intro/outro, next (when available), episodes, speed, source are reachable. Open each panel, verify selection and Back return to opening control. While a panel is open, underlying player cannot respond. Back closes panel, then controls, then playback.
- On tvOS the controls remain visible until Back, so navigation never races a timeout. The dedicated hardware Play/Pause remains supported.
- Recheck home uneven rows, search and detail navigation, source ranking, HLS playback, resume, and non-tvOS baseline behavior.
- Device IPA must build and be installed over existing signed app; do not publish a stable release until physical acceptance.

Automated coverage: tvNavigation.test.ts includes the native remote routing policy. UI focus behavior still requires the above real-device checks.
