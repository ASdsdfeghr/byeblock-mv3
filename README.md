# byeblock-mv3

Manifest V3 port of [jariz/byeblock](https://github.com/jariz/byeblock) for modern SoundCloud (`api-v2.soundcloud.com`). It detects geoblocked tracks and re-fetches their metadata and HLS/progressive stream URLs through a self-hosted US-region (`iad1`) Vercel proxy while audio still streams directly from SoundCloud's CDN.

Original project by Jari Zwarts, MIT licensed (see [LICENSE.md](LICENSE.md)).

## Setup

1. **Deploy the proxy** (`/proxy` only allows HTTPS requests to `*.soundcloud.com` and `*.sndcdn.com`):

   [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/ASdsdfeghr/byeblock-mv3/tree/main/proxy)

2. **Load the extension**: clone or download this repo, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the repo root.
3. **Set your proxy URL**: click the ByeBlock toolbar icon, paste your deployed Vercel URL, and click **Save**.
