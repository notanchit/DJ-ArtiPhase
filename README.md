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

Open the local URL shown in your terminal. Phase scans the project’s `tracks/` folder (including subfolders) on the host PC and cues the first two songs without playing them. Add or remove files and refresh to rescan. Exact copies count once. The first scan analyzes each song; later loads reuse cached analysis. An empty folder falls back to demos. You can still use **Import tracks** for other files.

Run tests with `node --test`.

## Auto DJ training

Use **+** in the library to queue songs after the current deck, before or during Auto DJ. Tap a queued title to remove it before its transition starts. Requests override language and recent-play filters; automatic selection resumes when the queue empties. The queue lasts until refresh. Requested mixes compare additional exits up to 90 seconds into playback, counting incoming overlap. **Mix now** skips the wait.

Completed requests are saved in the browser's **Ratings** export with the actual cue, technique and tempo/energy context. When enough audio was measured, the level change supplies a small reward (±0.25). A Smooth (+1) or Rough (−1) vote replaces it. Future requests use the average reward by technique in similar contexts, weighting the same ordered track pair more heavily. This is local feedback-based selection, not retraining the continuity network. No audio is uploaded.

Phase measures local chord and tuning at both decoded cues. Beat blends use **Auto lock** to keep tempo changes from transposing the song. Compatible cues can receive fractional pitch corrections up to two semitones (one for detected vocal entries). Enable **Key lock** to opt out of transposition, or click the displayed pitch to restore native pitch. Loading another track clears the correction. Deck pitch processing requires AudioWorklet.

Remix tunes the kick to the active song, restricts overlapping melodies to shared tones and tunes the break to the incoming chord. If no safe melody is found, **Clean fade** replaces the build rather than forcing a drum pattern.

Remix mode can add a synthesized guitar, electric piano, mallet or synth-pluck phrase to an eight-beat transition. Phase estimates a chord at the incoming cue, uses tempo, energy, brightness and vocal activity to select a sound, and shows the choice in the mix plan. It leaves the extra melody out if it cannot find a reliable chord. Smooth mode and isolated vocal mashups stay free of added melodies.

**Mid-song cue** shows the selected starting timestamp in the incoming track. Phase compares alternate phrase starts in the middle 22–73% of the song against the original cue, then varies the choice among close matches. If none pass the entry, timing and compatibility checks, it keeps the original cue. **Preview blend** preserves that choice; **Mix now** replans it.

For a deliberate tempo jump, load two different tempos and select **Remix A → B**. When a usable entry exists and tempos differ by about 6% or more, **Tempo bridge** replaces the overlap with an eight-beat percussion break that changes tempo before the next song lands. Auto DJ still prefers compatible pairs.

On completed beat builds, Phase measures output power before and during the break. It adjusts future percussion levels by at most 1 dB per comparable transition (−5 to +3 dB total). **Smooth** and **Rough** votes also guide the choice of driving or broken rhythms for similar tempo and energy changes across tracks. Both use browser-local storage, not uploaded audio or model retraining.

Open **Languages** before starting Auto DJ. Check one or more tags, or select **Indian mix** and add Spanish or English. **Shuffle languages** favors a different tag when the musical fit is close. **All tracks** clears restrictions. Qawwali is included as a style. Tags are suggestions based on filenames or named folders such as `tracks/Punjabi/`, not speech recognition. Correct them in the library dropdown. Corrections and preferences stay in this browser. Manual decks and battles remain unrestricted.

Auto DJ targets handoffs within 58 seconds of playback, counting incoming overlap. **Remix** can layer an isolated outgoing vocal over the next song's drums, bass and other instruments for a 16-beat transition. It requires compatible timing, usable stems for both songs and local FFmpeg. Otherwise the bot can use an instrumental lift, custom percussion, a blend or a fade. **Smooth** uses classic blends at the same set pace.

To choose the exact pair, load A and B, pause B, and press **Remix A → B**. This performs one handoff and leaves B playing. **Take over** cancels the routine.

**Drum loop** samples only the isolated drum stem, not the full song. Without that stem, the bot uses generated percussion. Auto DJ clears existing deck effects at startup; reverb and echo are still available manually.

Choose **Auto DJ → Preview blend** to jump to five seconds before the planned handoff. **Mix now** instead replans at the current position. The embedded local model ranks tracks and cue points alongside tempo, key, energy and vocal overlap. It runs in the browser without a GPU.

Auto DJ compares available candidates at their proposed mix points using timing, local pitch content, bass, loudness, vocal activity and the continuity model. Poor matches get shorter blends or fades. For large libraries it avoids the last 20 songs rather than forcing every track into a set. The manual **Remix A → B** option overrides automatic selection.

The **Why** line shows the match and a possible follow-up, not a locked queue. Auto DJ considers the recent energy trend and looks one transition ahead for up to four close contenders. Your latest **Smooth** or **Rough** rating nudges that song pair in the same direction on future selections. Ratings stay in this browser and do not retrain the model.

To refit after adding songs, run `node engine/train.mjs` from the project root with FFmpeg on PATH once the files have finished copying. Supported audio includes MP3 and WebM. The trainer caches local analysis under `stems/analysis/`, deduplicates exact copies, compares naturally adjacent four-second windows against shuffled alternatives and holds out whole tracks for evaluation before fitting `src/continuity.json` on all eligible songs. Its reported accuracy measures that ordering task, **not listener preference**. It doesn't train Demucs or consume crowd votes. Rebuild or refresh the console to use the updated weights.

## Local vocal analysis (optional, NVIDIA GPU)

On Windows with `uv`, FFmpeg and a CUDA 12.6-compatible driver, run these PowerShell commands from the project root. This uses a separate environment and downloads PyTorch and the pretrained HTDemucs model. No music is uploaded.

```powershell
uv venv .venv --python 3.13
uv pip install --torch-backend=cu126 -r engine/requirements.txt
$songs = (Get-ChildItem tracks -File -Recurse -Filter '*.mp3').FullName
.\.venv\Scripts\python.exe engine\separate.py --preview $songs[0]
.\.venv\Scripts\python.exe engine\separate.py @songs
```

The preview only renders 12 seconds. The last command processes the full collection one track at a time, skipping already exported files by SHA-256. Each `stems/<hash>/` contains `source.txt`, four stereo FLACs (vocals, drums, bass, other) and, for full tracks, `vocals.json` with half-second vocal activity estimates. Keep the original MP3s: these files are additional outputs.

After processing, reload the local console and import the **originals**. A **VOX** badge means the map matched the file. Auto DJ checks for competing vocals when choosing the outgoing bar and blend length. It still plays the original stereo mix, not the separate stems. Unprocessed tracks use a rough midrange estimate. The map lookup runs on the host via `npm run dev` or the party server, not static hosting.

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
