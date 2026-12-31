# watchbuff — simple watch page

Static **LiveSports** watch page (branded "LiveSports", dark teal theme), hosted on GitHub Pages at
**https://mylnx12.github.io/watchbuff/**.

It replaces the old external redirect (`raaj648.github.io/streampage2sportsurge` → `isportsurge.shop`):
visitors now land here directly after the `kuki.site` stream gate forwards them with `?id=<match id>`.

## How it works

1. Reads `?id=<match id>` from the URL (the same ReedStreams event id used on the main site, e.g.
   `florida-gators-at-nebraska-cornhuskers`).
2. Looks the match up in the ReedStreams schedule feed: `https://reedstreams.pk/api/matches/all`, fallback
   `https://reedstreams.st/api/matches/all` (both allow cross-origin requests).
3. Shows the match title and status line:
   - upcoming → `Starts in 1h 12m 05s · 2:00 PM ET` (counts down every second),
   - live → `LIVE · 5:12 - 2nd` (playing time from the feed, refreshed every 60 s while the page is visible),
   - finished → `Finished`,
   - missing/invalid id → `Match not found` / `No match ID was provided in the link.`
4. Resolves the match's `sources` through `/api/stream/{source}/{id}` (primary → fallback), collects the
   `mainStreams` + `extraStreams` server list, prefers the `defaultStreamIdentity`, falls back to the
   `embedUrl` already present on each source if resolution returns nothing.
5. The chosen server plays in a 16:9 iframe; the channel buttons switch servers and the status text shows
   `Loaded <server>`.

The only third-party code is the Adcash pop-under ad script at the end of `index.html` (`//acscdn.com/script/aclib.js`,
zone `12576358`). No other ads, no analytics, no redirects. Apart from that the page only talks to
`reedstreams.pk` / `reedstreams.st` (match + stream lookup) and whatever embed host the selected server uses inside
the iframe.

## Files

```text
index.html              page markup (toolbar, title, status, player, channel buttons, footer)
stream.css              dark theme matching the kuki.site gate (same palette / Inter font)
stream.js               match lookup, status countdown, stream resolution, channel switching
assets/img/favicon.svg, apple-touch-icon.png
robots.txt              Disallow: /
404.html                redirects unknown paths back to the watch page
.nojekyll               plain static hosting on GitHub Pages
```

Bump `?v=1` on `stream.css` / `stream.js` in `index.html` after changing those files to bypass browser cache.

## Deploy

- Repository: `mylnx12/watchbuff` (branch `main`, root).
- GitHub Pages: **Settings → Pages → Deploy from a branch → main / (root)**. `CNAME` is not used; the page is
  served from `https://mylnx12.github.io/watchbuff/`.
- The `?id=` parameter is appended by the kuki.site gate (`newgitba/strmpage2meth`, `index.html`):
  `https://mylnx12.github.io/watchbuff/?id=<match id>`.
