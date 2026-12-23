# goldenbrick.racing

The site that runs the game in a browser: **Classic** ([racers2-portable](https://github.com/racersdecomp/racers2-portable)) and
**Plus** (this repository), with one download of the game's files between them. After
[warp.parts](https://github.com/isledecomp/warp.parts) by isledecomp (MIT, commit `6994d32b7f8b`): its page structure, bricks and
styles were the start of this one. The site's own code is MIT as well ([LICENSE](LICENSE)); the game's program is LGPL.

**On Cloudflare since 2026-12-23.**

## Putting it on Cloudflare

Needed: the Cloudflare account that has the domain `goldenbrick.racing`, this checkout and racers2-portable's beside it, and Node.js 22.12 or newer.

**1. In the dashboard** (dash.cloudflare.com), by hand:

- **Storage & databases > R2**: switch it on. It asks for a payment card, also for the free allowance (10 GB; this needs 0.35).
- **goldenbrick.racing > DNS > Records**: delete any record for `goldenbrick.racing` itself and for `rooms`. The deployment makes its own and
  stops if a CNAME is in the way. Leave mail records (MX, TXT) alone.

**2. Once on this computer**, in `site/`:

```
npm ci
npx wrangler login --device          # shows an address and a code: open it in any browser, allow it
```

**3. The files and the programs**:

```
node site.mjs pack --game "/path/of/the/installed/game"      # 2 to 3 minutes
node site.mjs build                                          # both web builds, then dist/
node site.mjs test                                           # optional: a minute and a half, headless Chrome
```

`pack` takes only the files the game reads (no saves, no programs) and writes `site/game/`, which git ignores: 8 parts for the
start (187 MB) and 7 movies (155 MB), compressed with brotli. **It must never be committed.**

**4. Up**:

```
node site.mjs deploy
```

It makes the R2 bucket `goldenbrick-game`, uploads the game files it does not have yet (342 MB the first time), and deploys the room service (`rooms.goldenbrick.racing`)
and the site (`goldenbrick.racing`) with their DNS records and certificates. If something fails, put it right and run it again.
`--only game`, `--only rooms`, `--only site` do one part.

**5. Look** (a new domain may take some minutes):

```
node site.mjs check
```

Then play: both versions in Chrome, and a room between two computers on different internet connections.

**6. In the dashboard, afterwards**:

- **goldenbrick.racing > SSL/TLS > Edge Certificates**: *Always Use HTTPS* on. Without https a browser gives no WebGPU and no offline play.
- Nothing that rewrites pages may be on for the domain: *Rocket Loader*, *Email Address Obfuscation*, *Web Analytics*' automatic script. The site's
  security policy blocks them, and they would show as errors.
- Under **R2 > goldenbrick-game > Settings**, leave *Public access* off: the files are given out by the site alone.

**Before telling people**: racers2-portable and racers2-plus must be public by then. The LGPL asks for the source of what is given out, and the site's
"Licences and source" page links to both.

Desktop games use the same rooms: `wss://rooms.goldenbrick.racing` is built in ([rooms/README.md](../rooms/README.md)).

## Later

| What | How |
| --- | --- |
| A new version of the game or the site | `node site.mjs build`, `node site.mjs deploy --only site`. Players are asked to load it. |
| The room service at another address | `ROOMS` in `wrangler.toml` and `deploy --only site`, or the variable in the dashboard (the next deploy puts the file's value back). The game is not built again. |
| The room service off | `ROOMS = ""`: ONLINE says it is not set up |
| Other game files | `pack`, `deploy --only game`. The bucket keeps them and the ones before; older ones are deleted ("Going back"). |
| Down | `npx wrangler delete`, `npx wrangler delete --config ../rooms/wrangler.toml`, the bucket in the dashboard |
| Cost | Files of `dist/` are free. The Worker answers `/config.json` and `/data/`: some 10 requests for a first visit, 2 for later ones, of 100,000 a day in the free plan (from Cloudflare's documentation). R2 does not charge for traffic. |

## Going back

**Game files.** After a deploy that brought new ones, the bucket holds two sets: the live one and the one before. Older parts are deleted by the deploy itself,
except those that one of the two sets still uses. Up to a third set is there while an upload runs.

```
node site.mjs game-back          # the previous game files are live
node site.mjs game-forward       # the newest ones again
node site.mjs check
```

- Nothing is uploaded or lost by either; running one a second time changes nothing.
- After `game-back`, `deploy` with the same `game/` leaves the previous files live (it says so), so deploying the site does not undo the step back. Deploying
  *other* files replaces the bad set: the one that was live stays as the previous one.
- Deploying the files that are live already changes nothing, and the previous set stays.
- A deploy, `game-back` or `game-forward` that fails or is broken off can be run again. The live list never names a part that is not there.
- Run one at a time: nothing guards against two at once.
- A page that was opened two deploys ago may miss a movie; loading it again helps.
- The bucket records what it holds in `game.kept.json`, which the site does not give out (`tools/bucket.mjs`). wrangler cannot list a bucket, so leave that
  object, and do not upload parts by hand: the deploy would not know of them.

`--local` does the same to the bucket of `node site.mjs local`.

**The site and the room service** (not yet tried: it needs the account). Cloudflare keeps earlier versions of a Worker:

```
npx wrangler deployments list               # the version IDs
npx wrangler rollback [version-id]          # without one: the version before
npx wrangler rollback --config ../rooms/wrangler.toml [version-id]
```

A rollback brings back that version's code, pages and programs, and its settings (`ROOMS`). It does **not** bring back what is in R2 (the game files: see above)
or in Durable Objects (the rooms), and it changes nothing in git or `dist/`: the next `deploy` puts up what is on this computer again. Players who have the newer
site are offered the other one as an update.

## On this computer

`node site.mjs local` runs all of it at http://127.0.0.1:8788/, without an account and without leaving the machine. There, and only there, the page takes
`?args=/a,b` and `?env=NAME=value` for the game, and `stay` to keep the page when the game ends. `?asyncify` and `?perf` work everywhere.

**It stutters or the sound is bad on somebody's computer**: they open https://goldenbrick.racing/?perf, play for a minute, press F12 > Console and type
`copy(lr2Perf.report())`: the numbers are then on their clipboard ([WEB.md](../WEB.md) "Measuring").

- `node site.mjs test bucket`: what the bucket keeps and deletes, with made-up game files, broken off at every step; a minute, no `dist/` or `game/` needed.
- `node site.mjs test [classic|plus|fullscreen|asyncify|online|offline]` (without a name: the above and all of these): first and second visit, saves, movies on demand, picture sizes, the crash page, a race through a
  room, offline with the servers gone, an update.
- `python3 tools/web_replay.py race --plus --site plus --port 8788` (and `--site classic --native-of ../racers2-portable`): the site's game against the
  native Linux build, every frame.

## How it works

- **`worker/index.js`** gives out the game files from R2 (`/data/`) and the settings that may change (`/config.json`). Everything else is static.
- **Game files** (`tools/pack.mjs`, `src/core/files.js`): one stream of all files but the movies, cut into parts of 32 MB, so that a broken download goes on
  where it was. Parts are named after the SHA-256 of their contents, which the page checks, and kept in the browser's cache storage.
- **Movies** come when the game opens them (`Module.bringMovie`, [WEB.md](../WEB.md)); while one of the three at the start plays, the next is fetched.
- **Saves**: a database in the browser for each version (`/saves-classic`, `/saves-plus`), written every five seconds and when the page is left. They belong to the
  address, so the site has only one (no `www`).
- **Picture**: Plus follows the window. Otherwise the picture's size is fixed at the start and the page scales it (`plan` in `src/core/config.js`).
- **Offline** (`src-sw/sw.js`, `src/core/offline.js`): the service worker keeps the pages; programs are kept once used, all with "Download everything".
- **Isolation headers** are in `public/_headers` and the Worker. The game has no threads and does not need them yet.

## Not done or not known

- Cloudflare itself, a real graphics card, a visible window, sound by ear, gamepads, Firefox, Safari, phones. No touch controls.
- Browser saves cannot be copied to another computer yet.
- warp.parts' menu music, logo and manual are LEGO Racers 1's and are not used; the brick is our own drawing.
