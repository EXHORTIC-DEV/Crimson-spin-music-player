# Crimson Spin

Crimson Spin is a local-first music player with a Rust/Tauri native shell and a responsive TypeScript interface. It follows the Crimson Spin design system: flat white, black and crimson surfaces; a rotating vinyl deck; a desktop queue and equalizer; and mobile navigation and player controls.

## Music stays local

Import audio files from this device. Supported formats depend on the operating-system WebView audio decoder; MP3, M4A/AAC, WAV, FLAC, OGG and Opus extensions can be selected. The original file is stored on-device in IndexedDB, not uploaded to a music service or server. Track names are inferred from filenames (`artist - title.mp3` is recognized); imported embedded metadata and album art are not parsed yet.

The player supports play/pause, seeking, previous/next, an editable Up Next list, shuffle, repeat off/all/one, search, playlists and a three-band Web Audio equalizer. Lyrics are a placeholder: a synced `.lrc` importer has not been implemented. The Like control is also a placeholder. “Radio” explains the app is offline; it is not an internet-radio tuner. AirPlay/casting is not implemented.

## 320 kbps

Local 320 kbps MP3 playback is supported **when the host WebView/OS supports MP3 decoding**. No re-encoding or artificial upscaling occurs; the source file's encoded quality is unchanged. Playback on an actual target device was not tested in this Linux environment.

## Development

Install Rust, Node.js, pnpm and the native Tauri build dependencies for your host. Then run:

```sh
pnpm install
pnpm build
pnpm tauri:dev
```

### Windows self-installing `.exe`

Build on Windows with the Tauri Windows prerequisites (including Microsoft C++ Build Tools and WebView2):

```powershell
pnpm install
pnpm tauri build --bundles nsis
```

The generated NSIS `.exe` is the self-installing installer. Build an MSI instead with `pnpm tauri build --bundles msi`. No Windows `.exe` is generated inside this Linux sandbox.

### Android APK

Install Android Studio command-line tools and SDK/NDK; install Java and Rust Android targets; then:

```sh
pnpm install
pnpm tauri android init
pnpm android:apk
```

Release distribution requires configuring an Android signing keystore. The build workflow is at `.github/workflows/build.yml`; it can build the Windows NSIS installer on a Windows runner and an Android APK on a Linux runner. This environment has no configured Android SDK, so no APK was generated here.

## Known limitations

Desktop 320 kbps decoding depends on the OS WebView decoder. Mobile local-file picking has not been verified on an Android device. Album art and embedded tags are not extracted. Lyrics sync/import, audio AirPlay, playlists containing preselected tracks, explicit deletion from the library, and artwork/likes are not implemented in this first build.
