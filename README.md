# ByeBlock (Manifest V3)

ByeBlock unblocks geoblocked tracks on SoundCloud by routing geoblocked `api-v2.soundcloud.com` metadata and HLS/progressive stream URL requests through your own self-hosted US-region Vercel proxy (`iad1`). Audio itself still streams directly from SoundCloud's CDN (`sndcdn.com`).

## Attribution

Based on the original [jariz/byeblock](https://github.com/jariz/byeblock) Chrome extension by Jari Zwarts, licensed under the MIT License (see [LICENSE.md](LICENSE.md)).

## Setup

### 1. Deploy the US-Region Proxy

Deploy the `/proxy` serverless function to your own Vercel account with one click:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/ASdsdfeghr/byeblock-mv3/tree/main/proxy)

> The proxy is pinned to US East (`iad1`) via `proxy/vercel.json` and only allows HTTPS requests to `*.soundcloud.com` and `*.sndcdn.com`.

Copy your deployed Vercel URL (for example, `https://your-proxy.vercel.app`).

### 2. Load the Extension in Chrome

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome and enable **Developer mode** (top-right).
3. Click **Load unpacked** and select the repository root folder.

### 3. Configure the Proxy URL

1. Click the **ByeBlock** icon in the Chrome toolbar.
2. Paste your deployed Vercel proxy URL into the input field and click **Save**.
3. Open [SoundCloud](https://soundcloud.com) and play a geoblocked track.
