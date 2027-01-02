# Codebase Overview: Practice Recorder

## Purpose

A browser-based practice recorder for musicians. Core workflow: record yourself playing with a programmable metronome, then replay the recording at any speed (e.g. 1/2, 1/4) to analyze detail, check intonation, or practice difficult passages. A second mode, Basic, is a plain metronome and live tuner.

Deployed at: `purple4reina.github.io/practice` (GitHub Pages, static). The same code is packaged as an iOS app, "Practice to Perfection", with Capacitor.

`FEATURES.md` describes the features from the user's side. `CLAUDE.md` has the rules for screen width, touch input and build flags.

---

## Tech Stack

`package.json` has the exact versions.

| Layer | Tool |
|---|---|
| Build | Vite 7 |
| Language | TypeScript 5.8 (strict mode, `noUnusedLocals`) |
| Testing | Vitest 4 with jsdom |
| UI framework | Bootstrap 5.3.7 + Bootstrap Icons 1.11.0 (CDN on the web, npm packages in the iOS build) |
| iOS packaging | Capacitor 8 (Swift Package Manager, no CocoaPods) |
| Analytics | Datadog Browser RUM 6 |
| Auth | Google Sign-In (CDN, web builds only) |
| Cloud saves | Firebase Auth + Firestore 13 (web builds only) |
| Core audio | Web Audio API (native browser) |

**Other npm dependencies:**
- `audiobuffer-to-wav` — export recordings as WAV
- `pitchfinder` — YIN pitch detection for the tuners
- `lz-string` — compress long session URLs

**Commands:**
```
npm run dev        # vite dev server
npm test           # vitest
npm run build      # type-check, then the web build into docs/
npm run build:ios  # type-check, then the iOS build into dist/ (--mode ios)
```

**The two builds** (`vite.config.js`):

| | Web | iOS (`--mode ios`) |
|---|---|---|
| Output | `docs/`, committed and served by GitHub Pages | `dist/`, ignored by git, packaged by Capacitor |
| `base` | `/practice/` | `/` |
| Bootstrap | CDN | Bundled, so the app starts offline |
| Google Sign-In, cloud sync, YouTube capture | Yes | No |
| Title | Practice Recorder | Practice to Perfection |

The `ios-app` plugin makes the iOS changes by finding the CDN URLs by pattern, and fails the build if one is missing. The `dev-only` plugin strips `<!-- dev-only -->` blocks from built pages.

**Git hooks:** `scripts/pre-commit-hook` rebuilds `docs/` and adds it to the commit. `scripts/post-commit-hook` tags the new version and pushes the tag when on `main`.

---

## Project Structure

```
src/
├── main.ts                  # App entry point and top-level controller
├── mode.ts                  # Basic / Scientific mode switch and page title
├── recorder.ts              # Audio capture (AudioWorklet + ScriptProcessorNode fallback)
├── recording-pads.ts        # Recording prelay / postlay settings
├── player.ts                # Audio playback with variable speed
├── cuts.ts                  # Cuts the gaps between recorded parts out of a take
├── part-pauses.ts           # The pause between recorded parts on playback
├── clips.ts                 # ClipSettings (timing of a take) and Clip (a take + download)
├── metronome.ts             # Click scheduling: recording, playback and endless metronomes
├── pitch.ts                 # Shared pitch and level maths (MIDI <-> Hz, note names, RMS)
├── pitch-track.ts           # Shared pitch detection (YIN), for the visualizer, live tuner and intonation page
├── synth.ts                 # Audio synthesis (clicks, drones, MIDI notes)
├── midi.ts                  # LilyPond-style note parser and MIDI sequencer
├── drone.ts                 # Drone tone feature
├── tapper.ts                # Tap tempo detection
├── video-recorder.ts        # Video capture via MediaRecorder
├── video-player.ts          # Video playback synchronized with audio
├── latency.ts               # Latency compensator (audio + video)
├── query-params.ts          # Reads and writes the session in the URL
├── bootstrap.ts             # The only user of Bootstrap's JavaScript: tooltips, modal, side menu
├── cookies.ts               # Cookie storage, for per-machine settings such as latency
├── login.ts                 # Google Sign-In integration
├── monitoring.ts            # Datadog RUM initialization
├── state.ts                 # State enum: UNKNOWN | RECORDING | STOPPED | PLAYING
├── utils.ts                 # sleep() and other small utilities
├── basic/                   # Basic mode: metronome and live tuner
│   ├── basic-metronome.ts   # Basic mode's metronome
│   ├── basic-tuner.ts       # Basic mode's live tuner: microphone, view choice, tint
│   ├── live-pitch.ts        # Pitch tracking for live audio
│   ├── tuner-dial.ts        # Live tuner view: dial
│   ├── tuner-strobe.ts      # Live tuner view: strobe
│   └── octaves.ts           # Cents and level of each octave, for the strobe
├── saves/                   # Saves and cloud sync
│   ├── saves.ts             # Saves UI (list / new / delete) + cloud-sync status
│   ├── saves-merge.ts       # SaveRecord type, pure mergeSaves() union + tombstones, syncSaves()
│   ├── saves-store.ts       # LocalStorageSavesStore (+ legacy name,url / cookie upgrade)
│   ├── cloud.ts             # Firebase Auth + Firestore (lazy-loaded; web builds only)
│   └── firebase-config.ts   # Public Firebase web config + syncEnabled flag
├── blocks/                  # Practice blocks, and BlockManager in index.ts
├── controls/                # Reusable UI control components
├── visualizer/              # Waveform, spectrogram, pitch and loudness display (Canvas)
├── youtube-capture/         # Capture from YouTube tool (lazy-loaded; web builds only)
├── intonation/              # Intonation training page (dev server only)
├── regression/              # Specs for past bugs that span several modules
└── test-support/            # Fakes and scenario builders for the specs

assets/style.css             # All styles; imports Bootstrap's CSS
index.html                   # The app's page
intonation.html              # The intonation training page
public/                      # Privacy and support pages, copied as they are into each build
ios/                         # Xcode project
capacitor.config.ts          # Capacitor settings (webDir: dist)
tsconfig.json                # Type-checks the app code
tsconfig.spec.json           # Type-checks the specs, with Node types
```

Specs sit next to the code they test, as `*.spec.ts`.

---

## Architecture

### Controller Pattern

`WebAudioRecorderController` in `main.ts` is the central orchestrator. It holds and coordinates all subsystems:

```
WebAudioRecorderController
├── AudioContext               (shared across all audio nodes)
├── RecorderDevice             (captures mic input)
├── PlayerDevice               (plays back recordings)
├── RecordingMetronome         (click during recording)
├── PlaybackMetronome          (click during playback)
├── BlockManager               (manages practice block sequence)
├── BasicMetronome             (Basic mode; runs an EndlessMetronome)
├── BasicTuner                 (Basic mode; live tuner)
├── Visualizer                 (waveform/spectrogram/pitch canvas)
├── LatencyCompensator x2      (audio + video offset)
├── recordingPadControls       (recording prelay and postlay)
├── VideoRecorderDevice        (optional video capture)
├── VideoPlayerDevice          (optional video playback)
├── YouTubeCapture             (web only, where the browser can share a tab)
├── Tapper                     (tap tempo)
└── Drone                      (sustained reference pitch)
```

There is no central state store. The recorder, video recorder and play/record controls each hold a `State` enum value.

### Basic and Scientific Modes

`mode.ts` keeps the mode in the `mode` query parameter and sets `body.basic-mode`. CSS then hides `.scientific-only` or `.basic-only` elements. Scientific is the default, and is everything described below except this section.

- **Basic metronome:** `BasicMetronome` builds its own Metronome, Pattern and Subdivision blocks, outside `BlockManager`. They are saved under `basic-` query parameters, so the two modes keep separate settings. `basicClicks()` reads the blocks again at every beat, so edits are heard while it runs.
- **Basic tuner:** `BasicTuner` reads the microphone through an `AnalyserNode` and passes the samples to `livePitchTracker()`. The result goes to `TunerDial` or `TunerStrobe`. It reuses the recorder's microphone stream if there is one, because opening a second stream can mute the first on iOS.
- `keepOneOn()` keeps at least one of the two on.
- Basic mode does not record, so the recorder's microphone setup waits until Scientific mode is first shown. If the microphone can't be opened, pressing record tries again, and shows a message instead of recording if that fails too. The same happens if the microphone is lost later (unplugged or blocked). Losing it during a take ends the take with a message and keeps what was recorded.

### Block System (Composite Pattern)

`BlockManager` (`src/blocks/index.ts`) lets musicians compose reusable practice sequences. Each block implements `IBlock`. Its `clickIntervalGen()` yields the clicks for recording or playback, and passes settings such as tempo to later blocks through a shared `ClickState`.

| Block | URL type | Purpose |
|---|---|---|
| `StartBlock` | `start` | Session start marker |
| `StartRecordingBlock` | `record` | Begin recording at a specific point |
| `StopRecordingBlock` | `stop` | End recording at a specific point |
| `StopBlock` | `done` | Session end marker |
| `MetronomeBlock` | `metronome` | Set the tempo (BPM) |
| `PatternBlock` | `pattern` | Set the beats per measure and each beat's click |
| `SubdivisionBlock` | `subdivision` | Set rhythmic subdivisions |
| `SectionBlock` | `section` | Name a part of the sequence; no clicks |
| `BeatsBlock` | `beats` | Count a specific number of beats |
| `MeasuresBlock` | `measures` | Count specific measures |
| `DurationBlock` | `duration` | Play for a set duration |
| `PauseBlock` | `pause` | Insert silence |
| `CustomClicksBlock` | `clicks` | Click at written times, or at points clicked on a captured waveform |
| `AccelerandoBlock` | `accelerando` | Gradually change tempo |
| `MidiBlock` | `midi` | Play written notes alongside the clicks |

`StartBlock` and `StopBlock` appear exactly once. Start Recording and Stop Recording come in one or more pairs between them, which can be added and deleted but not moved. `recording-pairs.ts` has the rules, and `normalizeConfigs()` repairs a URL that breaks them. Their base class is `RecordingBlock`. The URL types are in saved URLs, so do not change them: old saves would lose those blocks.

To add a block type, add its class to `BLOCK_CLASSES` in `src/blocks/index.ts` and an item to the Add Block menu in `index.html`. List its settings in `settings()`; `Block` uses them for the URL and for a new block that copies them, so the constructor always gets the URL's strings. `clicks.ts` has the shared click generators, `accel-clicks.ts` the timing of an accelerando's clicks, and `html.ts` the shared markup.

### Audio Recording

`RecorderDevice` in `recorder.ts` uses `AudioWorklet` for off-main-thread recording:
- The processor code is the string `RECORDER_WORKLET_SOURCE`, which `getRecorderWorkletCode()` turns into a blob URL
- `initialize()` falls back to `ScriptProcessorNode` if the worklet fails to load
- `stop()` is asynchronous: it waits for audio that is captured but not yet delivered, so the end of the take is not lost
- Recordings are stereo, up to 20 minutes long. At the limit, `onMaxLength` ends the take and the page says why
- With several Start / Stop Recording pairs the recorder still runs once, from the first Start Recording to the last Stop Recording. `ClipSettings` works out one list of cuts, which `cuts.ts` takes out of both the audio and the playback clicks, so that they stay aligned. Each part keeps its prelay and postlay. Captured YouTube clips aren't cut
- Playback pauses for `PART_PAUSE_MS` (200 ms of real time at any speed) at each of `clip.joinsMs`, where two parts meet. The pause isn't in the clip or its download: clip times run on, and `part-pauses.ts` turns them into playback times for the audio (one source per part), the clicks, the video and the playback marker

### Video Recording

`video-recorder.ts` uses `MediaRecorder`. `getSupportedVideoFormat()` picks the first format the browser supports: MP4, then WebM with VP9, then plain WebM. The download gets the matching file extension. Recording is synchronized with audio via `requestVideoFrameCallback` (with `performance.now()` fallback). Turning Video off stops the camera, or if a take is using it, when that take ends. In the gaps between recorded parts it is paused, so the file skips them too.

### Visualizer

`Visualizer` (`src/visualizer/index.ts`) draws the finished take, its clicks and the playback marker, and handles dragging, zooming and the time bar. The Type setting chooses a waveform, a spectrogram or nothing. A take in several parts shows a box for each: it is still one canvas with one time scale. That scale is the timeline, which has the pauses in it (`toTimeline()` and `toClip()` convert), so the gaps are as wide as the pauses are long, and the red line and the dot move at one speed throughout. The pauses last as long at any playback speed, so the gaps change with it. The `.part-gap` elements lie over the gaps, and `#gap-line` shows the red line over them.

- **Pitch:** `tuner.ts` runs `pitch.worker.ts`, which sends results in batches, so the overlay fills in as they arrive. The Tuner setting draws the intonation line. The Pitch Detection setting colors the notes. The detection itself is in `src/pitch-track.ts`.
- **Spectrogram:** `spectrogram.worker.ts` computes a constant-Q transform (`spectrogram.ts`), and `spectrogram-view.ts` draws it.
- Auto-play waits for the analysis that is turned on to finish.

The live tuner is separate. It is in Basic mode only, described above.

### YouTube Capture

`src/youtube-capture/` is the Capture from YouTube tool. It plays a video in a modal, records the tab's audio with `getDisplayMedia()` from Start to Stop, and trims it to those times (`capture-math.ts`). Captures can be up to 20 minutes long. `Clip.fromCapture()` makes the result the current clip. Its clicks follow the blocks as they are edited, unlike those of a recording. The button appears only where the browser supports `getDisplayMedia()`, and never in the iOS build.

### Intonation Training

`intonation.html` and `src/intonation/` are a separate page that plays a reference tone, listens to the player and scores the interval in cents. It is not in the Vite build inputs, and its link is in a `dev-only` block, so only the dev server has it.

### Session Persistence

`src/saves/saves.ts` stores saves through `LocalStorageSavesStore` (`saves-store.ts`). Each save is a `SaveRecord` `{id, name, query, createdAt, deleted?, deletedAt?}` holding only the query string, not the full URL, so it works from any origin. Deleting writes a tombstone (`deleted: true`) rather than removing the record.

The page URL always holds the current session, so it can also be shared. `QueryParams` writes it: each block is one parameter, named by its URL type and in block order, and most settings have their own. If the URL is longer than 2000 characters, all of the parameters are compressed with `lz-string` into a single `c` parameter. Settings tied to the machine, such as latency and the recording prelay and postlay, are in cookies instead.

### Cross-device Sync

When `syncEnabled` (`firebase-config.ts`: web build and a Firebase `apiKey` set), signing in with Google also signs in to Firebase (`cloud.ts`, lazy-loaded). On sign-in and on every session start with a restored session, `syncSaves()` reads local and remote records, `mergeSaves()` computes the union (a tombstone on either side wins over a live copy), and each side is sent whatever it was missing. Saves are immutable, so there are no field-level conflicts. Mid-session adds/deletes write to localStorage immediately and to Firestore best-effort; a failed remote write is reconciled by the next session's merge. Remote data lives at `users/{uid}/saves/{saveId}` on the production site (`purple4reina.github.io`) and at `users/{uid}/saves-dev/{saveId}` on every other host (localhost, previews, LAN addresses), via `savesCollectionFor()` in `firebase-config.ts`. Production is opt-in by exact hostname, so testing can never touch real saves; the iOS app will need to opt in explicitly when it gets sync. Latency offsets are deliberately not synced (they are per-machine hardware).

### Monitoring Gate

`monitoringEnabled` in `main.ts`: Datadog RUM (and the user reporting to it) only activates when `window.location.hostname === "purple4reina.github.io"` or `VITE_ENABLE_MONITORING === 'true'`. This is intentional — it is disabled in local development. Google Sign-In runs when monitoring is on *or* cloud sync is enabled (`syncEnabled`), so it also runs in local development. The iOS build has neither.

---

## Key Places for iOS Work

| Where | Why it matters for iOS |
|---|---|
| `vite.config.js`, `iosApp` plugin | Bundles Bootstrap, removes Google Sign-In and renames the app |
| `capacitor.config.ts` | App ID, `webDir`, and the inset that clears the status bar |
| `src/main.ts`, `unlockAudio()` in the `WebAudioRecorderController` constructor | iOS suspends the `AudioContext` until a user gesture, so the first tap resumes it |
| `src/main.ts`, `monitoringEnabled` | The hostname never matches in the app, so monitoring is off |
| `src/recorder.ts`, `initialize()` | WKWebView may block the worklet's blob URL; the `ScriptProcessorNode` fallback covers that |
| `src/video-recorder.ts`, `getSupportedVideoFormat()` | iOS records MP4 |
| `src/clips.ts`, `triggerDownload()` | Downloads open the share sheet in the iOS build |
| `src/saves/firebase-config.ts`, `syncEnabled` | Cloud sync is off in the iOS build |

---

## Feature Summary

| Feature | Status | Notes |
|---|---|---|
| Audio recording | Complete | Web Audio API + fallback |
| Variable-speed playback | Complete | Fractional speed (e.g. 1/2, 3/4) |
| Dual metronome (record + playback) | Complete | Configurable clicks, patterns, subdivisions |
| Basic mode | Complete | Endless metronome and live tuner (dial or strobe) |
| Waveform visualization | Complete | Canvas, scrollable, zoomable |
| Spectrogram | Complete | Constant-Q transform, computed in a worker |
| Pitch detection / Tuner overlay | Complete | Pitchfinder library, run in a worker |
| Loudness analyzer | Complete | Canvas-based |
| Video recording + sync | Complete | MP4 where supported, otherwise WebM |
| Practice blocks | Complete | Composable sequences |
| Capture from YouTube | Conditional | Web builds, in browsers that can share tab audio |
| Intonation training | Dev server only | Separate page, not in any build |
| Session save/load | Complete | localStorage + URL sharing |
| Cross-device saves sync | Conditional | Firebase Auth + Firestore; web builds only |
| WAV download | Complete | audiobuffer-to-wav, 32-bit float |
| MIDI playback | Complete | Software synthesis, not Web MIDI API |
| Drone tone | Complete | Sustained oscillator |
| Tap tempo | Complete | |
| Latency compensation | Complete | Configurable audio + video offsets |
| Analytics | Conditional | Datadog RUM, GitHub Pages only |
| Google Sign-In | Conditional | Web builds only |
