# Tassei

Find the achievements in the games you already own, try ROM hacks, and put them on your handheld. For Windows and Android.

> **In development (0.1).** There is no public download yet, and the app has not been tested with real games, a real account or a real SD card.

![My achievements, with each game's earned achievements and a castle whose windows light up](docs/images/achievements.png)

Unofficial: not affiliated with or endorsed by [RetroAchievements](https://retroachievements.org).

**Use only games you own.** You supply your own ROMs. The app downloads patches, game lists and icons. It never provides games or helps find them.

## How to use it

**1. Set it up.** A short introduction asks for your ROM folder, then your RetroAchievements username and web API key. You can skip any step and do it later in Settings.

<img src="docs/images/setup.png" width="560" alt="The introduction, asking you to choose your ROM folder">

**2. Pick a game and a version.** In **Games**, choose your original file or a patched version, such as a translation or bonus set. The app also suggests an emulator to play it with.

![A selected game with its versions on the right, and the Send to button below them](docs/images/send.png)

**3. Press Send to.** Put the handheld's SD card in your computer's card reader. The first time, choose what the handheld runs, then its card and a name. The app then patches, checks and copies the game.

<img src="docs/images/sending.png" width="480" alt="The four sending steps: download the patch, patch a copy, check the copy, copy to the SD card">

To send several games at once, press **Select** in Games.

**4. Play and earn.** Sign in to RetroAchievements in your emulator. **My achievements** shows your points and progress. Each game has a castle, and what you earn lights its windows.

### Which handhelds work

The app uses the game folders already on the card. For an empty card, it knows the folder names for Android, muOS, Knulli, Batocera, ROCKNIX, ArkOS, Onion, MinUI and NextUI. For anything else, choose **Something else** and name the folders yourself. You can change them later in Settings.

Windows can't read the cards of some Linux handhelds. The app tells you when that happens. Don't let Windows format the card, because that erases it.

### Find ROM hacks

A ROM hack is a fan-made version of an old game. **Discover** lists hacks that have achievements. If the app finds the original game in your ROM folder, it shows it beside the hack. You need that original to make the hack.

![Discover, with hacks on the left and some of the chosen hack's achievements on the right](docs/images/discover.png)

### What the labels mean

| In the list | Meaning |
| --- | --- |
| A score, such as 13/31 | Achievements earned, and how many there are. Large games are matched by name only. |
| other version | The game has achievements, but not for your file. |
| none | The game has no achievements. |
| not recognised | The file is not in any list the app knows. |
| not checked | Connect your account in Settings to check. |

You can send any of them to your handheld.

### On an Android handheld

The app also runs on the handheld itself. It finds the ROM folder there, and **Patch and save** puts the patched copy beside your original. No card reader is needed.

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
3. **Patch:** it downloads the patch and applies it to a copy. On Windows, copies are saved in `Documents\Patched games`.
4. **Check:** it keeps the patched copy only if RetroAchievements accepts that version.
5. **Copy:** on Windows, it copies the game to the right folder on the card, then reads it back to check it. It asks before replacing a different file.

Patching works for NES, SNES, Game Boy, Game Boy Color, Game Boy Advance, Nintendo DS and Nintendo 64.

Your API key is sent only to RetroAchievements. It is kept in Windows' credential storage, or in the app's private folder on Android.

## Planned

- Pictures of your achievements to share
- Using both screens on dual-screen handhelds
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

Screenshots show the app's real screens with made-up games.
