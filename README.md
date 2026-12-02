# freeTV

A static web app that plays free public TV channels from the
[iptv-org API](https://iptv-org.github.io/api/streams.json). It runs in any modern
browser (desktop, phone, tablet) and on Android TV, and you can use it with a TV
remote's D-pad.

**Live site:** https://askynet.github.io/freetv/

## Deploying

There's no build step. The app is plain HTML, CSS and JavaScript. Every push to `main`
deploys the site to GitHub Pages through
[`.github/workflows/pages.yml`](.github/workflows/pages.yml).

The first time, open the repository's **Settings → Pages** and set **Source** to
**GitHub Actions**, if the workflow hasn't already turned it on.

## Run it locally

It's just static files, so any web server works:

```bash
python3 -m http.server 8080
```

Then open `http://<your-computer-ip>:8080` on any device on your network.

To make it available everywhere, upload the folder to any static host
(GitHub Pages, Netlify, Cloudflare Pages, your own server).

> **http vs https:** about 20% of streams use plain `http://`. Browsers block them
> on an `https://` page. If you serve the app over **http**, they play too. On https
> the app tries those streams last and explains why they fail.

## Android TV

* **Easiest:** open the URL in a TV browser (TV Bro, Puffin TV or Chrome) and
  bookmark it.
* **App-like:** in Chrome, use *Add to Home screen* (it's an installable PWA).
* **Real launcher icon:** wrap the URL in a WebView or TWA app, for example with
  [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) or
  [PWABuilder](https://www.pwabuilder.com/) → Android package. The PWA needs
  https for this.

## Controls

| Key / remote button      | Browsing                      | Watching                      |
|--------------------------|-------------------------------|-------------------------------|
| ◀ ▶ ▲ ▼                  | Move between channels / menus | ▲▼ change channel, ◀▶ buttons |
| OK / Enter               | Play channel                  | Press the focused button      |
| Back / Esc               | Clear filters                 | Close the player              |
| CH+ / CH− (PgUp / PgDn)  | —                             | Change channel                |
| Play/Pause               | —                             | Pause / resume                |

## Features

* About 12,000 channels from 18,800 streams, grouped by channel, with logos, country
  and quality
* Filter by category or country, and search by name
* Favorites and recently watched, saved on the device
* If a stream doesn't play, the app tries the channel's next source automatically
  (and you can press **Source** to switch by hand)
* Adult channels are hidden
* The channel list is cached by a service worker, so it opens instantly the next time

## Limitations

Some streams won't play in a browser because of geo-blocking, missing CORS headers,
or because they need a custom Referer or User-Agent, which browsers can't send. That's
a limit of the streams themselves, not of the app. A native Android app using
ExoPlayer would get around the CORS and header issues.

## Streaming quality (data saver)

By default freeTV streams in **Saver** mode, up to 480p, whatever your connection or data
plan, like the data-saver setting in YouTube and similar apps. The **⚙** button in the
player switches between four modes, and the app remembers your choice:

| Mode     | Max resolution | Good for                      |
|----------|----------------|-------------------------------|
| Low      | 360p           | Very weak or mobile networks  |
| Saver ⭐ | 480p           | Default: smooth on most connections |
| Balanced | 720p           | Good Wi-Fi                    |
| High     | 1080p          | Fast connection, big TV       |

How it works:
* **Picks the right source.** When a channel has several sources, freeTV picks one
  that fits the mode first (for example a 480p source in Saver).
* **Caps adaptive streams.** Many streams carry several qualities (240p–1080p). The
  player is held at or below the mode's limit, and never above what your screen can
  display.
* **Starts low, climbs carefully.** Playback starts at a low quality for a fast start
  and only steps up when the connection keeps up comfortably.
* **Steps down on poor networks.** If the video stalls 3 times within a minute, it
  drops one quality level and tells you.
* **Keeps a bigger cushion.** It keeps more buffered video and stays a few seconds
  behind the live edge, so short network drops don't freeze the picture.

Some sources only offer one fixed quality. For those, the cap can't lower the
resolution. Press **⇄ Source** to try another source for the channel.

## Ads (Google)

After 2–3 minutes of watching, a small banner slides in above the player controls.
It closes itself after 30 seconds, then comes back every 10 minutes of watching. Viewers can
close it with **Back** on the remote or with the ✕ button. You change all of this in
[`ads-config.js`](ads-config.js).

* Banners come from Google through the **IMA SDK** as *non-linear overlay* ads.
  That's Google's approved way to show a banner on top of video. Ordinary AdSense
  display units are not allowed to float over video.
* Out of the box, the app uses Google's public **test** ad. To earn money:
  1. Sign up for [Google Ad Manager](https://admanager.google.com). You can link an
     existing AdSense account to it.
  2. Create a video ad unit and generate a VAST tag for a non-linear size such as
     480×70.
  3. Paste the tag into `google.adTagUrl` in `ads-config.js`.
  4. Put your publisher ID in [`ads.txt`](ads.txt) and serve it from the root of your
     domain.
* If Google has no ad to show, or an ad blocker stops it, one of the `house` ads in
  the config is shown instead. Set `fallbackToHouse: false` to turn this off.
* Open the app with `?adtest` (for example `http://localhost:8080/?adtest`) to see the
  first banner after 5 seconds. In that mode, details are written to the browser console.
* Google will most likely only approve sites that stream content you have the rights to
  show. Check the policies before you apply.
