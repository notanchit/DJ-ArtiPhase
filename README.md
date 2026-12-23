# 🎛️ DJ-ArtiPhase

**Two decks. One browser. Your next great transition.**

Phase is a browser-based DJ console for mixing your own tracks, practicing beatmatching, and sharing a set with friends.

## ✨ What's on the decks?

- **Mix your way:** dual decks, waveforms, tempo sync, EQ, filters, and a crossfader.
- **Get creative:** hot cues, loops, beat jumps, scratching, effects, and sample pads.
- **Let it ride:** Auto DJ and Auto Blend handle transitions when you want a hand.
- **Play together:** host a listening party, take requests, or battle Auto DJ.
- **Make it yours:** record your mix, cue tracks in headphones, and map a MIDI controller.

## 🚀 Get spinning

Requires **Node.js 22.23.4 or newer** and npm.

```bash
npm ci
npm run dev
```

Open the local URL shown in your terminal, import some audio, and load a track onto each deck. Demo tracks are available too. Hit **Shortcuts** in the console for the full keyboard cheat sheet.

Run tests with `node --test`.

## 🎉 Host a party

On a **trusted private network**, run `npm run party` and open [http://127.0.0.1:4322](http://127.0.0.1:4322) on the host computer. Choose **Party → Start party**, then share the invite for your Wi-Fi address with friends on the same network. Guests can listen, request tracks, and vote in battles.

Keep the host tab open. The room shares the master audio and up to 200 track titles, not the source files or headphone cue. It supports up to 20 guests; audio is unencrypted. **Do not expose the HTTP server to the internet**, and only share music you have permission to stream.

## 🤖 Optional: Discord voice

Create a bot in the [Discord developer portal](https://discord.com/developers/applications), invite it with the `bot` scope, and grant **View Channel**, **Connect**, and **Speak** in a regular voice channel. Copy the channel ID using Discord Developer Mode.

Add these to a local `.env` file (ignored by Git):

```ini
DISCORD_BOT_TOKEN=your_bot_token
DISCORD_VOICE_CHANNEL=your_numeric_channel_id
```

Never share your token or use a `PUBLIC_` prefix. Install optional dependencies with `npm ci --include=optional`, restart `npm run party`, then choose **Party → Start party → Join Discord**. Requests and votes stay in the web room. For Discord without LAN sharing, run `npm run build` followed by `node --env-file=.env server/start.js`.
