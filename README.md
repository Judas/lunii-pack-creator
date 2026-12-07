# Lunii Pack Creator

Turns a podcast RSS feed into a STUdio-format pack (zip) for Lunii devices, using one fixed layout:
cover → season menu → season card → episode card → episode. When an episode ends, the next one's card comes up.

## Development setup (macOS)

```sh
brew install ffmpeg
npm install
node scripts/fetch-resources.mjs   # French voice (Piper "siwis" for sherpa-onnx) into .cache/
```

## Run

```sh
npm run app       # desktop app (Electron downloads its binary on first launch)
npm test          # core tests
npm run cli -- plan  <rss-url|feed.xml> [-o plan.json]
npm run cli -- build <rss-url|feed.xml|plan.json> -o pack.zip [--exclude regex] [--limit n] [--season-image 1=art.png]
```

Install the zip on the device with Lunii.QT (a FLAM needs firmware 2.x), or open it in STUdio.

## Installers

```sh
npm run package:win -w @lpc/desktop        # → apps/desktop/release/win/Lunii-Pack-Creator-Setup-<version>.exe
npm run package:mac-arm64 -w @lpc/desktop  # → apps/desktop/release/mac-arm64/Lunii-Pack-Creator-<version>-mac-arm64.dmg
npm run package:mac-x64 -w @lpc/desktop    # → apps/desktop/release/mac-x64/…-mac-x64.dmg
npm run package:linux -w @lpc/desktop      # → apps/desktop/release/linux/…-linux-x86_64.AppImage
npm run package:mac-dir -w @lpc/desktop    # unpacked macOS app for this Mac, to test packaged mode locally
```

Every target builds from macOS. Each package bundles ffmpeg, the French voice, the font and
`THIRD_PARTY_NOTICES.txt`, so nothing else needs installing. None of them is signed:
- Windows: SmartScreen warns on first launch ("More info" → "Run anyway"). The installer works per user, without admin rights.
- macOS: after copying the app to Applications, run `xattr -cr "/Applications/Lunii Pack Creator.app"` once,
  otherwise macOS says the app is damaged.
- Linux: `chmod +x` the AppImage, then run it.

`.github/workflows/windows.yml` builds the installer on `windows-latest`, then runs `apps/desktop/test/smoke.json`
against the packaged app (load OLMA's feed, edit, build a 3-episode pack) and checks the zip with
`scripts/check-pack.mjs`. The installer and the smoke screenshots are uploaded as artifacts.

## Layout

- `packages/core`: feed parsing, season/episode arrangement, plan edits, audio (ffmpeg), voice (sherpa-onnx), cards (@napi-rs/canvas), story graph and zip. No Electron dependency.
- `packages/cli`: command-line front end.
- `apps/desktop`: Electron app. The main process owns storage and dialogs, and a utility process runs builds and previews.

Notes:
- `sherpa-onnx-node` is pinned to 1.13.8: version 2 removed the built-in French phonemizer.
- In Electron, TTS must call `generate({ enableExternalBuffer: false })`.
- For scripted UI checks, `LPC_SMOKE=steps.json LPC_USER_DATA=/tmp/x npx electron apps/desktop` runs JS steps and saves screenshots (development only).

## License

GPL v3 or later, see [LICENSE](LICENSE). The voice engine links espeak-ng (GPL v3), so the app as a whole
has to be distributed under the GPL. Third-party components and their licenses are listed in
[resources/THIRD_PARTY_NOTICES.txt](resources/THIRD_PARTY_NOTICES.txt).
