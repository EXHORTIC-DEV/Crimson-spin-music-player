# Local build and packaging record

Crimson Spin was built on the user's Windows PC in this project. The Android SDK, Rust toolchain and Gradle cache are project-local under `.toolchains`; the existing JDK 26 was preserved. The current UI revision includes Instrument Serif/Lora typography, responsive desktop/mobile layouts, light/dark themes, animated textured vinyl, local-song deletion, working playlist controls, a mobile seek slider, liquid-glass pill navigation, and full-screen vinyl mode. Radio and the main-navigation Search item were removed; search is limited to Browse and Playlists.

## Official tool sources

| Component | Source | Verification |
|---|---|---|
| Visual Studio Build Tools | https://aka.ms/vs/17/release/vs_BuildTools.exe | SHA-256 `93badd0a5cd03cf0cd91b881a9c2e1f7513b5e7a8a698a2468bc2fa8b3de4f96`; Microsoft Authenticode signature verified. |
| Android command-line tools | https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip | SHA-256 `4d6931209eebb1bfb7c7e8b240a6a3cb3ab24479ea294f3539429574b1eec862`; ZIP integrity check passed. |
| Gradle wrapper 9.9.2 | https://services.gradle.org/distributions/gradle-9.9.2-bin.zip | Downloaded and launched successfully with Java 26.0.1. |
| Android SDK Manager | https://developer.android.com/tools/sdkmanager | Official package catalog queried with SDK Manager 12.0. |
| NSIS 3.13 bundle | https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip | Tauri downloaded it and validated its hash during the NSIS build. |
| Tauri NSIS utilities 0.6.1 | https://github.com/tauri-apps/nsis-tauri-utils/releases/download/nsis_tauri_utils-v0.6.1/nsis_tauri_utils.zip | Tauri downloaded it and validated its hash during the NSIS build. |

## Current built artifacts

| Artifact | Details | Size | SHA-256 |
|---|---|---:|---|
| `src-tauri\target\release\bundle\nsis\Crimson Spin_0.1.0_x64-setup.exe` | Windows x64 self-installing NSIS bundle; current-user install mode. Not Authenticode-signed. | 2,737,452 bytes | `C41DE3BFAD179E76815A9A6FA9689B7313F5334EEA0E914C9E8AD2CCDC898BE1` |
| `Crimson-Spin.apk` | Universal release APK for `com.exhortic.crimsonspin`; min SDK 24, target SDK 37; ARM64, ARMv7, x86 and x86_64 native libraries. Signed with the retained local development key and 16 KB aligned. | 43,899,519 bytes | `EC543DDFF6A0A08F782903C6BAD278C442D490308CCDCCFDC0C73370F987E568` |

The APK signature verifies using APK Signature Schemes v2 and v3. Its certificate SHA-256 is `3794d04653e4c94a3aa91aaf34ecab1c5cc0c4eeac1acae21c23a87458aaed05`, matching the retained `.toolchains\crimson-spin-debug.keystore` and the previous APK signer. Preserve that keystore for compatible sideload updates. It is a local development key, not a Play Store production key.

The Windows installer has no Authenticode signature, so Windows may display a publisher/SmartScreen warning. The APK is intended for sideloading and should be installed over an earlier build signed by the same key.

## Verification and test status

- `npm run build` passed: TypeScript type-check and production Vite bundle completed. The native Windows and Android build commands also ran the frontend build successfully.
- `npm test` passed: all four Node tests passed for search filtering, playlist additions, track-deletion cleanup, and queue reordering.
- Static UI checks passed for mobile/desktop navigation labels, search placement, full-screen shell state, responsive breakpoints, vinyl grooves/spin, the transparent glass treatment, seek controls, and reduced-motion styles.
- The Windows Tauri release executable and NSIS installer built successfully. The Android universal APK built, was aligned, signed, and verified for signer, manifest metadata, and all four ABIs.
- A headless browser interaction run could not be completed: the first command-shell attempt could not connect to the local Vite server, the same-session Edge/CDP retry timed out on page navigation, and Edge's direct headless DOM dump returned no document. Consequently, import/playback/seek, theme, modal and playlist interactions were not independently exercised in a running UI during this build.
- No physical Android device or emulator was connected, so installation and on-device playback were not tested. The source accepts MP3 and other common local audio formats; an exact 320 kbps audio fixture was not available for playback testing in this run.
- Gradle emitted a deprecation notice for features that will not be supported in Gradle 10; the build completed successfully with Gradle 9.9.2.

## Installed local toolchain

| Component | Version or location |
|---|---|
| Rust/Cargo | 1.100.1 under project-local `.toolchains`. |
| Rust targets | `x86_64-pc-windows-msvc`, `aarch64-linux-android`, `armv7-linux-androideabi`, `i686-linux-android`, and `x86_64-linux-android`. |
| MSVC and Windows SDK | Visual Studio 2022 Build Tools toolset `14.44.35207` (compiler `19.44.35230`); Windows SDK `10.0.26100.0`. |
| Android SDK | `.toolchains\android-sdk`; platform-tools 37.0.3, platforms 35 and 37.0, Build Tools 35.0.0, 36.0.0 and 37.0.0, NDK 27.2.12479018, and CMake 3.22.1. |
| Java | Existing JDK `C:\Program Files\Java\jdk-26.0.1`; Gradle 9.9.2 runs on it. |

The Tauri Android project uses application ID `com.exhortic.crimsonspin` and minimum SDK 24. The Windows bundle category is `Music`. Cargo dependencies were resolved from the project's vendored sources and existing lockfile.
