# goldenbrick.racing

The site https://goldenbrick.racing runs LEGO Racers 2 (Attention To Detail, 2001) in a browser: **Classic**
([racers2-portable](https://github.com/racersdecomp/racers2-portable)) and **Plus**
([racers2-plus](https://github.com/racersdecomp/racers2-plus)), with one download of the game's files between them. This repository has the
pages, the Cloudflare Worker that serves them and the tools to build, test and deploy it. The game's source is in those two, and the room service for online races in
racers2-plus's `rooms/`. An unofficial fan project. No game files are in here: you need your own copy of the game.

After
[warp.parts](https://github.com/isledecomp/warp.parts) by isledecomp (MIT, commit `6994d32b7f8b`): its page structure, bricks and
styles were the start of this one. The site's own code is MIT as well ([LICENSE](LICENSE)); the game's program is LGPL.

**On Cloudflare since 2026-12-23.** Until that day this was `site/` in racers2-plus; its history came along, and commit numbers of racers2-plus in old messages are that repository's,
from before `site/` was taken out of its history: they are not found there any more.

## From a fresh clone

On Linux, with git, Python 3, CMake and Ninja. The three checkouts belong beside each other:

```
git clone https://github.com/racersdecomp/racers2-portable.git
git clone https://github.com/racersdecomp/racers2-plus.git
git clone https://github.com/racersdecomp/goldenbrick.racing.git
(cd racers2-portable && python3 -I tools/fetch_portable_toolchain.py --web)     # Emscripten, SDL, Node.js, Chrome for the tests
(cd racers2-plus && python3 -I tools/fetch_portable_toolchain.py --web --linux --online)     # and what the packages need
export PATH=$PWD/racers2-plus/toolchain/node/bin:$PATH                         # or a Node.js of your own, 22.12 or newer
cd goldenbrick.racing
npm ci
node site.mjs pack --game "/path/of/the/installed/game"
node site.mjs build
node site.mjs local                                                            # http://127.0.0.1:8788/
```

Not on Linux: `build --no-packages`, for everything but a deploy. Checkouts elsewhere: `build --classic DIR --plus DIR`, and `--plus DIR` for `local`, `test` and `deploy` too (the room service and the test's Chrome are there). `LR2_BROWSER`: another Chrome.

## Putting it on Cloudflare

Needed: the Cloudflare account that has the domain `goldenbrick.racing`, and the three checkouts and Node.js as above.

**1. In the dashboard** (dash.cloudflare.com), by hand:

- **Storage & databases > R2**: switch it on. It asks for a payment card, also for the free allowance (10 GB; this needs 0.35).
- **goldenbrick.racing > DNS > Records**: delete any record for `goldenbrick.racing` itself and for `rooms`. The deployment makes its own and
  stops if a CNAME is in the way. Leave mail records (MX, TXT) alone.

**2. Once on this computer**, in this checkout:

```
npm ci
npx wrangler login --device          # shows an address and a code: open it in any browser, allow it
```

**3. The files and the programs**:

```
node site.mjs pack --game "/path/of/the/installed/game"      # 2 to 3 minutes
node site.mjs build                                          # both web builds and the packages for Linux and Windows, then dist/
node site.mjs test                                           # optional: a minute and a half, headless Chrome
```

`pack` takes only the files the game reads (no saves, no programs) and writes `game/`, which git ignores: 8 parts for the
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

racers2-portable and racers2-plus must be public as long as the site is. The LGPL asks for the source of what is given out, and the site's
"Licences and source" page links to both and to this repository.

Desktop games use the same rooms: `wss://rooms.goldenbrick.racing` is built in ([rooms/README.md](https://github.com/racersdecomp/racers2-plus/blob/main/rooms/README.md)).

## Later

| What | How |
| --- | --- |
| A new version of the game or the site | `git pull` in all three checkouts, `node site.mjs build`, `node site.mjs deploy --only site`. Players are asked to load it. |
| The room service at another address | `ROOMS` in `wrangler.toml` and `deploy --only site`, or the variable in the dashboard (the next deploy puts the file's value back). The game is not built again. |
| The room service off | `ROOMS = ""`: ONLINE says it is not set up |
| Other game files | `pack`, `deploy --only game`. The bucket keeps them and the ones before; older ones are deleted ("Going back"). |
| Linux, the Steam Deck, Windows | Nothing: the packages go up with the site, and installed copies fetch them at their next start ("The packages"). |
| Down | `npx wrangler delete`, `npx wrangler delete --config ../racers2-plus/rooms/wrangler.toml`, the bucket in the dashboard |
| Cost | Files of `dist/` are free, the packages among them (4.2 and 4.3 MB, of 25 MiB allowed for a file; some 30 files of 20,000; no Worker request, no R2). The Worker answers `/config.json` and `/data/`: some 10 requests for a first visit, 2 for later ones, of 100,000 a day in the free plan (from Cloudflare's documentation). R2 does not charge for traffic. |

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

**The packages** go back with the site: they are part of `dist/`, so `wrangler rollback` brings back the pages, web programs, packages and lists of one
deploy, and installed copies follow at their next start. `game-back` has nothing to do with it. Only a rollback to a deploy from before a package was there leaves its copies
where they are (there is no list then), with a netplay version that the site may not have.

**The site and the room service** (not yet tried: it needs the account). Cloudflare keeps earlier versions of a Worker:

```
npx wrangler deployments list               # the version IDs
npx wrangler rollback [version-id]          # without one: the version before
npx wrangler rollback --config ../racers2-plus/rooms/wrangler.toml [version-id]
```

A rollback brings back that version's code, pages and programs, and its settings (`ROOMS`). It does **not** bring back what is in R2 (the game files: see above)
or in Durable Objects (the rooms), and it changes nothing in git or `dist/`: the next `deploy` puts up what is on this computer again. Players who have the newer
site are offered the other one as an update.

## On this computer

`node site.mjs local` runs all of it at http://127.0.0.1:8788/, without an account and without leaving the machine. There, and only there, the page takes
`?args=/a,b` and `?env=NAME=value` for the game, and `stay` to keep the page when the game ends. `?asyncify` and `?perf` work everywhere.

**It stutters or the sound is bad on somebody's computer**: they open https://goldenbrick.racing/?perf, play for a minute, press F12 > Console and type
`copy(lr2Perf.report())`: the numbers are then on their clipboard ([WEB.md](https://github.com/racersdecomp/racers2-plus/blob/main/WEB.md) "Measuring").

- `node site.mjs test bucket`: what the bucket keeps and deletes, with made-up game files, broken off at every step; a minute, no `dist/` or `game/` needed.
- `node site.mjs test packages`: what `deploy` refuses of the packages; seconds, needs `dist/`. The updating itself: `tools/update_test.py` and `tools/update_windows_test.py` in
  racers2-plus (`--site http://127.0.0.1:8788` with `local` running: the very files that the site gives out).
- `node site.mjs test saves`: the save format, the move out of the old databases and the backups; a few seconds, nothing else needed.
  `LR2_SAVES=FOLDER` adds saves that the game made.
- `node site.mjs test [download|classic|plus|fullscreen|asyncify|online|touchclassic|touchplus|touchflight|touchonline|hidden|nearby|nearbyblocked|nearbynot|invite|share|migrate|backup|move|moved|profile|shared|stale|offline]` (several with commas; without a name: the above and all of these): first and second visit, saves, movies on demand, picture sizes, the crash page, a race through a
  room, a phone's controls (real touches: into a race and out, a room's code and a name, a flight in Plus's hidden plane, two phones in a race), an invite link and the phone's share sheet (`LR2_PICTURES=FOLDER` keeps pictures of these), offline with the servers gone, an update, and of the saves: the old databases, the Saves page, copy and move there and in Plus, Plus's profile for online play beside them, and an adventure begun in Plus, edited, and continued in Classic.
- In racers2-plus, with `local` running: `python3 tools/web_replay.py race --plus --site plus --port 8788` (and `--site classic --native-of ../racers2-portable`): the site's game against the
  native Linux build, every frame.

## How it works

- **`worker/index.js`** gives out the game files from R2 (`/data/`) and the settings that may change (`/config.json`). Everything else is static.
- **Game files** (`tools/pack.mjs`, `src/core/files.js`): one stream of all files but the movies, cut into parts of 32 MB, so that a broken download goes on
  where it was. Parts are named after the SHA-256 of their contents, which the page checks, and kept in the browser's cache storage.
- **Movies** come when the game opens them (`Module.bringMovie`, [WEB.md](https://github.com/racersdecomp/racers2-plus/blob/main/WEB.md)); while one of the three at the start plays, the next is fetched.
- **Saves**: [below](#saves). They belong to the address, so the site has only one (no `www`).
- **Invite links** (`src/core/invite.js`): `/?room=CODE` shows the room and a button that starts Plus in it. Only exactly one code of the room service's letters and length
  counts; anything else is ignored. The code stays in the address, also when the page is loaded again or updated, until the game has it. It goes to the room service alone: the
  Worker does not run for pages and logs nothing, the browser sends no referrer. **An analytics script would see it in the address: leave out the query.** When the
  room has another build (`otherBuild` in `launch.js`), the page looks for a newer version of itself and offers it (`src/lib/UpdateWindow.svelte`).
- **Two players on one network** (`src/core/nearby.js`, `src/lib/NearbyWindow.svelte`): browsers hide the local address from a page that may not use the microphone. When that keeps two
  from connecting, the game says so and the page offers the permission; the stream ends at once. Tried in Chrome and Firefox 162; Safari not.
  ([NETWORKING.md](https://github.com/racersdecomp/racers2-plus/blob/main/NETWORKING.md) "Two players on one network")
- **Picture**: Plus follows the window. Otherwise the picture's size is fixed at the start and the page scales it (`plan` in `src/core/config.js`).
- **Touch** (`src/core/touch.js`, `src/lib/TouchControls.svelte`; what the game asks and gets: [WEB.md](https://github.com/racersdecomp/racers2-plus/blob/main/WEB.md) "Touch"): the page draws the controls
  over the canvas. They show on a device without a mouse or once the screen is touched, and go when a key, a mouse or a gamepad is used. There the game starts in full screen and, where the
  browser can, sideways. The front page says what the first start downloads.
- **Offline** (`src-sw/sw.js`, `src/core/offline.js`): the service worker keeps the pages; programs are kept once used, all with "Download everything".
- **The packages** (`tools/packages.mjs`, `src/lib/DownloadPage.svelte`): `build` makes them from the same racers2-plus as the web programs and puts each into `dist/linux/` or
  `dist/windows/` with `latest.txt` (version, commit, netplay version, size, SHA-256); beside the Linux one lie `install.sh` and `install.desktop`. `build` and `deploy` stop when the
  netplay version or commit of one is another, or when it holds anything but the program. Installed copies follow the lists by themselves
  ([LINUX.md](https://github.com/racersdecomp/racers2-plus/blob/main/LINUX.md) "Updates", [WINDOWS.md](https://github.com/racersdecomp/racers2-plus/blob/main/WINDOWS.md)). **So a deploy
  runs a program on players' computers**: whoever can deploy here can do that, and the SHA-256 is no protection against them. Keep the Cloudflare account safe (two-factor sign-in).
- **Isolation headers** are in `public/_headers` and the Worker. The game has no threads and does not need them yet.

## Saves

Both versions play the same saves (`src/saves/`; database `goldenbrick-saves`, whose layout is at the head of `store.js`). Nothing leaves the browser.

- Plus has all eight slots. **Classic knows one save**: the slot marked "Classic" on the Saves page, the first unless something else is chosen. The game gets it as
  `GameSave` and it is written back to that slot.
- Settings stay with their version: `settings.txt`, `plus.cfg`, `Controls.txt`, `LR2.cfg`, screenshots.
- **One writer at a time** (Web Locks): a game holds `saves` while it runs, the pages take it for each change. Another tab can look and download meanwhile, but not
  start either version or change a save. The editor also checks that the save is still the one it opened.
- **Copy and Move** to a slot (the rules: racers2-plus, PLUS.md "Copy and move"): one transaction, all of it or nothing, with Undo. A move takes the backups along, and what
  says "this slot" goes with the save: the mark "Classic", `slot` in Plus's `plus.cfg` (`follow` in `store.js`) and the open editor. In a running Plus, `keeper.js` sees the
  renaming and moves the mark.
- **Copies** are made before a game starts, and before a save is edited, deleted, copied, moved or replaced ("Earlier copies"; the last 60).
- **The old databases** (`/saves-classic`, `/saves-plus`) are read at each visit and never written. Plus's slots come first; a Classic save that is different goes
  into a free slot and Classic goes on with that one; with all eight full it is among the copies. It is one transaction, so it can be broken off or repeated. What
  changes there later, after a rollback, comes in the same way. **A rolled back site shows the saves as they were before the move**; what was played since is in the
  new database and is there again with the next update.

**Between web, Linux, Deck, Windows, Classic and Plus** a save is the same file, all 40432 bytes, and either version keeps everything the other wrote. What to know:

- Classic has no autosave and no slots: a new adventure saved there replaces the one in its slot (the page's copy from before the start remains).
- The buttons are in the save for Classic; Plus has its own in `Controls.txt`. After a save from Plus a gamepad may have to be chosen again in Classic.
- Volumes, detail, image quality and compression set in Plus come from `plus.cfg` and are written into the save, so Classic then has them too. The editor's
  "Classic" settings do not change them in Plus.
- Plus's profile for online play (name, driver, car) is a file of its own, `profile.cfg`: "Download everything" and Upload have it, Classic never gets it.
- Plus's cheats, alien and tour are in `plus.cfg`, not in the save. The language is in `settings.txt`, and wins over the save's.

"Download everything" is a zip laid out as the desktop game's folder (`~/.local/share/LEGO Media/LEGO Racers 2/`, on Windows `Documents`), with Classic's settings in
`Classic/` and the page's in `site.json`. It has no screenshots, no "Earlier copies" and no `LR2.cfg`. A single download is always called `GameSave`: the first slot's name.

**The editor** changes only the bits it shows and the two checksums (`format.js`); an unchanged save stays the same byte for byte. Names come from the game files in the
browser's cache, else plain ones are shown. Winning bricks opens what the game would open. An adventure can only go on in a world that has a car. Not in it: the
bricks of cars (they can only be removed) and the controls.

## Not done or not known

- Cloudflare itself, a real graphics card, a visible window, sound by ear, real gamepads, Firefox, Safari.
- Real phones and tablets: tried only with Chrome's touch emulation (sizes 844x390, 667x375 and 390x844). Speed and memory there are not known.
  **iPhone and iPad**, by what is known of Safari: WebGPU from iOS 26 on (without it the page says so and starts nothing); no JSPI, so the slower Asyncify program runs; an iPhone gives a page no
  full screen, but "Add to Home Screen" opens the site without the browser's bars; a tab that takes too much memory is reloaded without a word.
- The Saves page and the editor: Chrome only.
- warp.parts' menu music, logo and manual are LEGO Racers 1's and are not used; the brick is our own drawing.
