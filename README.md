# Memphis-lofi

Backup of the live Cloudflare Worker `lofi-dewey-radio`, which serves [deweyphillipsradio.com](https://deweyphillipsradio.com): the web player for the Dewey Phillips "Red, Hot & Blue" Memphis lo-fi stream.

This snapshot was pulled directly from the live Worker on December 25, 2026 (live version 16, deployed December 25, 2026 at 10:19 PM ET). `src/worker.js` is the exact live script, byte for byte.

## Layout

| File | Purpose |
| --- | --- |
| `src/worker.js` | The Worker script (service-worker syntax, `addEventListener("fetch")`) |
| `wrangler.toml` | Wrangler config: name, entry point, compatibility date, domains, and route |

## Domains and routes

| Hostname | How it is attached |
| --- | --- |
| `deweyphillipsradio.com` | Custom domain |
| `www.deweyphillipsradio.com` | Custom domain |
| `lofi.deweyphillipsradio.com/*` | Worker route (stopgap, see below) |

Routing is by path only, so every hostname above serves the same paths.

## Paths

| Path | Method | Response |
| --- | --- | --- |
| `/`, `/index.html` | GET | The HTML player page (cached for 60 seconds) |
| `/stream` | GET | HTTP 302 redirect to the GCS file of the track that is current in the synced clock |
| `/live` | GET | Same as `/stream` |
| `/api/now-playing` | GET | JSON: status, station label, now playing (title, artist, elapsed seconds, duration, stream URL), next up, and the request-line number. CORS open, no cache |
| `/twiml/bmode` | GET, POST | TwiML for the voicemail path: plays `/audio/bm-greeting.mp3`, records up to 120 seconds, and sends the recording status to `/twiml/recording-notification` |
| `/twiml/recording-notification` | POST | Returns `OK`. If the recording status is `completed` and the optional `TG_BOT_TOKEN` and `TG_CHAT_ID` secrets are set, it posts a Telegram alert. Those secrets are not set on the live Worker, so no alert is sent |
| anything else | any | HTTP 404 `Not Found` |

Known issue: `/audio/bm-greeting.mp3` is not served by this Worker, so the greeting referenced by `/twiml/bmode` returns 404.

## Playlist

The Worker holds an 18-track playlist of files in the public Google Cloud Storage bucket path `memphis-media-hub-assets/lofi-radio`. Playback is clock-synced: the current track and seek position come from the Unix time modulo the total length of one full cycle, so every listener hears the same point in the rotation. When a track ends, the player moves to the next one in the list.

## lofi.deweyphillipsradio.com stopgap

`lofi.deweyphillipsradio.com` used to point at a Cloudflare Tunnel that returned HTTP 530. As a stopgap, the Worker route `lofi.deweyphillipsradio.com/*` sends that hostname to this Worker, so `/stream` and `/live` redirect to the current track and `/` serves the player. The old tunnel DNS record was left in place. When Route A (AzuraCast on a VPS, then YouTube Live) launches, remove this route and repoint the DNS record.

## Deploy

Deploying changes the live site. Get Mark's approval before running it.

```bash
npm install -g wrangler   # or use: npx wrangler
npx wrangler login
npx wrangler deploy
```

Optional Telegram secrets, only if `/twiml/recording-notification` alerts are wanted:

```bash
npx wrangler secret put TG_BOT_TOKEN
npx wrangler secret put TG_CHAT_ID
```

No secrets, tokens, or account IDs are stored in this repository.
