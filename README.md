# DJ-ArtiPhase

Phase is a browser-based DJ console. You can mix on two decks yourself, or pick the songs and let Auto DJ figure out where to bring each one in.

## Running it locally

You'll need Node.js 22.23.4 or later and npm.

```sh
npm ci
npm run dev
```

Open [localhost:4321](http://localhost:4321) or the address printed in the terminal. Phase starts with demo tracks if you haven't added any music yet.

Put your music in `tracks/` and refresh. Subfolders are fine. The first scan takes a while, but Phase caches the analysis and skips duplicate files. You can also use **Import tracks** to load files from elsewhere.

## Trying a mix

Load a song on deck A and another on B. Leave B paused and click **Remix A → B**. Phase makes one transition and leaves B playing.

For a longer set, start **Auto DJ**. Click **+** next to songs in the library to queue them in order. When the queue runs out, Phase picks the next track using your language preferences and recent play history. Refreshing clears the queue.

**Preview blend** jumps to five seconds before the planned switch. **Mix now** picks a new transition from wherever you are in the song. That's worth knowing if you're trying to hear a particular cue again.

### How Auto DJ picks a transition

Phase compares the sections it plans to play, so it might skip a quiet intro and come in on a phrase halfway through the next song. It usually aims to switch within a minute. For a song you queued, it can take up to 90 seconds to find a better spot.

**Smooth** sticks to blends and fades. **Remix** can change tempo through a short instrumental break or put one song's vocal over another's backing. If the notes don't fit, it can skip the extra instruments and fade instead.

Pitch corrections are limited to two semitones, or one when vocals are detected at the entry. Turn on **Key lock** if you want the incoming song left at its original pitch.

After a transition, **Smooth** and **Rough** ratings influence which techniques Phase tries next time. Ratings and completed requests stay in your browser. You can download them as JSON from **Ratings**.

## Optional extras

<details>
<summary>Separate vocals and instruments</summary>

You only need this for isolated vocals, backing tracks and drum loops. The rest of the console runs without a GPU.

On Windows with an NVIDIA GPU, install [uv](https://docs.astral.sh/uv/), FFmpeg and a CUDA 12.6-compatible driver. With at least one MP3 in `tracks/`, run this in PowerShell:

```powershell
uv venv .venv --python 3.13
uv pip install --torch-backend=cu126 -r engine/requirements.txt
$songs = (Get-ChildItem tracks -File -Recurse -Filter '*.mp3').FullName
.\.venv\Scripts\python.exe engine\separate.py --preview $songs[0]
```

That renders a 12-second preview. To process the whole folder:

```powershell
.\.venv\Scripts\python.exe engine\separate.py @songs
```

The first run downloads HTDemucs. It processes one song at a time locally and skips completed exports. Keep your originals in `tracks/`. The separate parts and vocal maps go in `stems/`.

Refresh the console. A **VOX** badge means Phase found the vocal map for that recording.

</details>

<details>
<summary>Host a listening party</summary>

Run `npm run party` and open [127.0.0.1:4322](http://127.0.0.1:4322) on the host computer. Choose **Party → Start party**, share the Wi-Fi invite and keep the tab open.

Up to 20 guests can listen, request tracks and vote in battles. Guests get the master audio and up to 200 track titles, not your source files or headphone cue.

The stream is unencrypted. Keep it on a trusted private network and only share music you have permission to stream.

</details>

<details>
<summary>Connect a Discord voice channel</summary>

Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications). Invite it with the `bot` scope and grant **View Channel**, **Connect** and **Speak**. Copy the channel ID using Discord Developer Mode.

Create a local `.env` file:

```ini
DISCORD_BOT_TOKEN=your_bot_token
DISCORD_VOICE_CHANNEL=your_numeric_channel_id
```

Keep the token private. Never prefix it with `PUBLIC_`.

Run `npm ci --include=optional`, restart `npm run party` and choose **Party → Start party → Join Discord**. For Discord without LAN sharing, run `npm run build` followed by `node --env-file=.env server/start.js`.

</details>

<details>
<summary>Train the continuity model on your library</summary>

Phase ships with a trained model. Adding new songs doesn't require retraining.

To fit the model to your own collection, install FFmpeg, make sure it's on `PATH` and run `node engine/train.mjs`. This caches analysis in `stems/analysis/` and replaces `src/continuity.json`. Refresh or rebuild to use the new weights.

The trainer checks whether the model can tell adjacent four-second sections from shuffled ones on songs it hasn't seen. The accuracy it prints isn't a score for how good a mix sounds. Your browser ratings are separate from this training step.

</details>

## Development

Run `node --test` for the tests. Use `npm run build` and `npm run preview` to check the static build. Folder scanning and stem access need the dev or party server.
