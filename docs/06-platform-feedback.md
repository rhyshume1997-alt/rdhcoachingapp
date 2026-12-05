# 06 · Haptics, sound and platform feedback

Researched December 2026. Implementation: `src/lib/feedback/feedback.ts` and `adapters.ts`, and `src/components/feedback/FeedbackProvider.tsx`.

## What each platform can actually do

| Platform | Haptics | How |
|---|---|---|
| **Android Chrome / Samsung Internet** | Yes, coarse buzzes | `navigator.vibrate(pattern)`. Needs sticky user activation, and we check `navigator.userActivation.hasBeenActive`. No intensity control: patterns only. |
| **iOS Safari and installed iPhone PWA** | **No Vibration API.** | WebKit has never shipped it, so `navigator.vibrate` does not exist on iOS. |
| iOS 18+ (Safari and probably the home-screen app) | One light system tick | Toggling a native `<input type="checkbox" switch>` from a real tap plays the switch haptic (Safari 18 release notes). It only works **synchronously inside the gesture**, gives one intensity, and is undocumented as an API. There are unconfirmed reports that it is blocked on iOS 26.5+. Treat it as a bonus that can disappear at any time. |
| iOS 17 and earlier | None | |
| Firefox (all) | None | Vibration was removed in v129 |
| Desktop | None | Visual feedback (and optional sound) only |
| **Capacitor native shell (iOS + Android)** | Full | `@capacitor/haptics`: impact light/medium/heavy, notification success/warning/error, selection. Needs App Store distribution ($99/year). |

**Honest summary for clients on iPhone:** the PWA gives a light tick on iOS 18+ for set completion and taps, and nothing on older iOS. Rich haptics on iPhone need the native shell (open decision D-4). Nothing in the app claims otherwise.

## Design of the service

```
component ──emit("setComplete")──▶ FeedbackService
                                     ├─ visual: always (motion system)
                                     ├─ haptics: highest-priority adapter that supports(kind)
                                     │     native (Capacitor) > vibration (Android) > iOS switch tick > none
                                     └─ sound: WebAudio tones, only if enabled and level ≥ 2
```

- **Kinds:** selection, confirm, warning (level 1); setComplete, habitComplete (2); success (3); achievement (4); major (5).
- **Dedupe:** the same kind fired within 60 ms plays once. This guards against double-binding pointerdown and click.
- **Gesture rule:** emit **synchronously in the event handler, before any `await`**. On iOS, an emit after an await silently does nothing. `Pressable` emits on pointerdown for this reason.
- **Settings:** haptics on, sound off, and reduced motion follows the OS unless the user overrides it. Stored per device.
- **Testing:**
  - The adapters are unit-tested with fakes.
  - E2E runs on Chromium (Pixel 7 emulation).
  - **Real-device checks are required on iPhone (iOS 18 and 26) and a mid-range Android before release.** Emulators do not vibrate.

## Sound
- Off by default.
- Short WebAudio triangle tones, synthesised so there are no audio files.
- Played only for level ≥ 2.
- Silent if the device is muted (iOS respects the ringer switch for WebAudio in most cases; verify on device).
