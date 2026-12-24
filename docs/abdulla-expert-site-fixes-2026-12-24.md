# abdulla.expert: speed and AI-readiness fixes (24 Dec 2026)

These edits were made **directly on the Hostinger server**, in both
`hbuilds/current/nodejs/` (the running app) and `hbuilds/last-source/` (the copy a
"redeploy previous source" build restores). They are **not** in any Git repository.

**Before the next archive upload, port these changes into the source you deploy
from**, or that deploy will remove them. (A "cvai v2" archive deploy at 06:41 UTC
already wiped the first round once.)

## Results

| Check | Before | After |
|---|---|---|
| Hostinger AI readiness scan | 69 / C | 91 / A |
| Lighthouse desktop performance | 93 | 94–97 |
| Lighthouse mobile performance | 89 (1 run) | 83–90 (4 runs, noisy) |
| Lighthouse accessibility | 89 | 92 |
| Lighthouse hreflang audit | fail | pass |

Lighthouse ran locally with throttled mobile/desktop presets. Google's PageSpeed
API quota for anonymous calls was exhausted that day.

## Changes by file

### server.js
- `linkFor(type)` helper; `send()` adds `Link: </llms.txt>; rel="describedby"; type="text/plain"` to HTML responses.
- `/assets/*` with `?v=<hash>` → `Cache-Control: public, max-age=31536000, immutable`; without `?v` → 7 days (was 1 day for everything).
- robots.txt: `Content-Signal: search=yes, ai-input=yes, ai-train=no` under `User-agent: *`.
- sitemap.xml: `<lastmod>` on every URL (news posts use their own date; other pages use `STARTED_AT`, the process start time).
- `const STARTED_AT = Date.now();` next to `LANGS`.
- `/:lang/contact` → 302 to `/:lang#order`. Footer, `emptystate.js` and `security.txt` already linked here, and it used to return 404.
- `/:lang` with `Accept: text/markdown` → serves `llms(true)` as `text/markdown` (no-store).

### tools4.js
- `handle()` serves `/llms.md` internally (Markdown version of llms-full) for the negotiation above.

### views.js
- `orgLd(ctx, s)`: Organization JSON-LD node (name, url, logo, founder, phones, email, address, contactPoint, sameAs).
- The home page JSON-LD is now an `@graph` of Organization + ProfessionalService + WebSite (with SearchAction to `/:lang/search?q=`).
- hreflang links use absolute URLs, plus `hreflang="x-default"` pointing to `/ku`.
- Language switcher `lang="bd"` (invalid) → `lang="kmr-Arab"` (both switchers).
- Header brand link has `aria-label`; a custom logo `<img>` gets `width/height=44` and `decoding="async"`.
- Footer contact column starts with a `/:lang/contact` link (`rel="contact"`).

### public/app.js
- WebMCP tools registered when `navigator.modelContext` exists: `search_site` (fetches `/:lang/search?q=` and returns titles + links) and `get_contact_info`.

### public/style.css
- `@keyframes pageIn` no longer fades from `opacity:0`, which held back the first visible paint. The 8 px slide is kept.

### test/badini.test.js
- hreflang assertion accepts an absolute URL: `/hreflang="kmr-Arab" href="[^"]*\/bd"/`.

## Tried and reverted
- Loading Google Fonts as a non-blocking stylesheet (`media="print"` and switching it on in app.js). Mobile LCP got worse, because the headline repainted when the font arrived, so the change was reverted.

## Not done (needs the owner)
- **Terms page:** the scan wants a terms link on the home page. There is no terms or privacy page, and legal text should come from the owner.
- **Pricing:** the scan wants prices or Offer schema. The site deliberately gives no prices (llms.txt says "contact WhatsApp").
- **MCP server card:** `/.well-known/mcp/server-card.json` only makes sense if the site runs a real MCP server.
- **Mobile render delay:** about 2.8–3.4 s of LCP is CPU time styling and laying out the page (56 KB CSS, about 46 KB unused on the home page, about 1,240 DOM nodes). Splitting page-specific CSS out of style.css is the next real win.
- **Lighthouse robots.txt lint:** Lighthouse reports `Content-Signal` as an "unknown directive". Search engines ignore unknown lines. Remove the line if the Lighthouse SEO lint matters more than the AI signal.
- **Images:** the header logo (uploaded in admin) and the about photo are much larger than displayed (about 105 KB extra on mobile). Upload a 128×128 logo and a smaller photo.
