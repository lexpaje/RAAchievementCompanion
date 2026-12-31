# RAAchievementCompanion

Find the achievements in the games you already own, try ROM hacks, and put them on your handheld.

> **In development (0.1).** There is no download yet, and the app has not been tested with real games on Windows.

![The Games screen, listing each game with its achievement status](docs/images/games.png)

Unofficial: not affiliated with or endorsed by [RetroAchievements](https://retroachievements.org).

**Use only games you own.** You supply your own ROMs. The app downloads patches, game lists and icons. It never provides games or helps find them.

## How to use it

**1. Choose your ROM folder.** To see achievements and patches, also enter your RetroAchievements username and web API key. The app links to the page that shows the key.

<img src="docs/images/setup.png" width="480" alt="The first screen, with a button to choose a ROM folder and boxes for the RetroAchievements username and web API key">

**2. Pick a game and a version.** Choose your own file, or a patched version such as a translation or bonus set. The app also suggests an emulator to play it with.

![A selected game with its versions on the right, and the Send to handheld button below them](docs/images/send.png)

**3. Press Send to handheld.** Put the handheld's SD card in your computer's card reader. The first time, choose the card and name the handheld. If the card has no game folders yet, also choose what the handheld runs. The app then patches, checks and copies the game.

<img src="docs/images/sent.png" width="420" alt="The message shown when a game has been copied and checked">

To send several games at once, press **Select** on the Games screen.

### Which handhelds work

The app uses the game folders already on the card. For an empty card, it knows the folder names for Android, muOS, Knulli, Batocera, ROCKNIX, ArkOS, Onion, MinUI and NextUI. For anything else, you name the folders yourself. You can change them later in Settings.

Windows can't read the cards of some Linux handhelds. The app tells you when that happens. Don't let Windows format the card, because that erases it.

### Find ROM hacks

A ROM hack is a fan-made game built from an original. Open **Patches**, then **Hacks**, and search by name or system. You need the original game in your ROM folder.

![The Hacks list, with the number of achievements in each hack](docs/images/hacks.png)

### What the labels mean

| Label | Meaning |
| --- | --- |
| Achievements | RetroAchievements accepts your file. |
| Achievements with another version | The game has achievements, but not for your file. |
| Achievements, file not checked | The game was matched by name, because the file is too large to check. |
| No achievements | The game is known, but has no achievements. |
| Not recognised | The file is not in any list the app knows. |
| Not checked yet | Add your key in Settings to check. |

You can send any of them to your handheld.

## Supported emulators

You play the games, and earn their achievements, in an emulator that supports RetroAchievements. RetroArch is the simplest start for most systems. PS2 and GameCube need their own emulator.

| System | RetroArch core | Other choices on Windows | Other choices on Android |
| --- | --- | --- | --- |
| NES | FCEUmm | RANes | None listed |
| SNES | Snes9x | RASnes9x | None listed |
| Game Boy, Game Boy Color | Gambatte | RAVBA, SkyEmu | Linkboy, Pizza Boy C, SkyEmu |
| Game Boy Advance | mGBA | RAVBA, SkyEmu | Linkboy, Pizza Boy A, SkyEmu |
| Nintendo 64 | Mupen64Plus-Next | RAProject64, Luna's Project64 | None listed |
| Nintendo DS | melonDS DS or DeSmuME | BizHawk | melonDS Android, WatermelonDS |
| PlayStation | Beetle PSX HW | DuckStation | DuckStation |
| PS2 | None listed | PCSX2 | ARMSX2 |
| GameCube | None listed | Dolphin | Dolphin |

Checked December 31, 2026 against RetroAchievements' [emulator list](https://docs.retroachievements.org/general/emulator-support-and-issues) and [downloads page](https://retroachievements.org/downloads), which may have changed since. "None listed" means RetroAchievements doesn't list one, not that none exists.

- **Hardcore or casual:** hardcore mode turns off cheats, rewind and loading save states. Casual mode, also called softcore, allows them and still earns achievements.
- **Keep your emulator updated:** unlocks from an outdated or unapproved emulator [count as casual](https://retroachievements.org/forums/topic/29231).
- **Dolphin:** use version 2407-68 or newer, with "Enable Dual Core" off.
- **PS2 on Android:** AetherSX2 is [not supported](https://docs.retroachievements.org/developer-docs/unsupported-emulators-and-cores).
- **Linux handhelds:** most games run in the RetroArch that comes with the system, but we have not tested any.

## How it works

1. **Scan:** the app reads your ROMs, including zip and 7z files, and never changes them. It skips Switch, 3DS and PS3 folders.
2. **Match:** it compares each file's fingerprint with the versions RetroAchievements accepts. Large disc games are matched by name.
3. **Patch:** it downloads the patch and applies it to a copy, saved in `Documents\Patched games`.
4. **Check:** it keeps the patched copy only if RetroAchievements accepts that version.
5. **Copy:** it copies the game to the right folder on the card, then reads it back to check it. It asks before replacing a different file.

Patching works for NES, SNES, Game Boy, Game Boy Color, Game Boy Advance, Nintendo DS and Nintendo 64.

Your API key is kept in Windows' credential storage and sent only to RetroAchievements.

## Planned

- A Discover screen for ROM hacks, replacing Patches
- Your achievement progress, and a short introduction for newcomers
- An Android app for handhelds, with dual-screen support
- Copying over USB, and patching disc games

## Built with AI

This is a fully AI-guided project: a person directs it, and Claude, an AI assistant, writes the code, design and documentation. The app itself has no AI features.

## Build it yourself

On Windows, with [Node.js 22](https://nodejs.org) and the [Tauri requirements](https://v2.tauri.app/start/prerequisites/):

```
npm ci
npm run tauri build
```

The installer appears in `target/release/bundle/nsis`.

## Credits

- [RetroAchievements](https://retroachievements.org): achievement data and icons
- [RAPatches](https://github.com/RetroAchievements/RAPatches) and the authors of each patch
- [rcheevos](https://github.com/RetroAchievements/rcheevos) (MIT): game identification
- [libretro-database](https://github.com/libretro/libretro-database) (CC BY-SA 4.0): game names

---

Screenshots show the app's real screens with made-up games. The look is still changing.
