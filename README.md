# Tassei

Find the achievements in the games you already own, try ROM hacks, and put them on your handheld. For Windows and Android.

**[Download the latest version](https://github.com/lexpaje/Tassei/releases/latest)**

- **Windows:** `tassei-portable.exe`. It needs no installation. Windows may warn that it doesn't know the app: choose **More info**, then **Run anyway**.
- **Android 9 or newer, 64-bit:** the file ending in `_arm64.apk`. Open it on the handheld and allow the installation when Android asks.

![The Games screen: a list of games with their patches and progress, and the chosen game with its versions beside it](docs/images/games.png)

Use only games you own. Tassei never provides games or helps find them.

Unofficial: not affiliated with or endorsed by [RetroAchievements](https://retroachievements.org), the free website that adds achievements to older games.

## How to use it

1. **Set it up.** A short introduction asks for your ROM folder, then your RetroAchievements username and web API key. You can skip any step and do it later in Settings.
2. **Choose a game and a version.** In **Games**, pick your original file or one of its patches.
3. **Patch a copy.** Tassei downloads the patch and applies it to a new copy, in the same folder as the original. The original file is not changed.
4. **Send it to your handheld.** On Windows, put the handheld's SD card in your card reader, and Tassei copies the game to the right folder. To send several games at once, press **Select**.
5. **Play.** Sign in to RetroAchievements in your emulator. The emulator records your achievements, and Tassei shows them.

## Patches

Patches are made by fans and come from RetroAchievements' collection. Tassei groups them by kind:

| Kind | What it is |
| --- | --- |
| Improvement | Bug fixes and small changes to the original game. Shown as "Recommended". |
| Hack | A new game built on an existing one, with its own levels, story or rules. |
| Translation | The original game in another language. |
| Subset | Extra achievements for the original game. |

Some subsets need no patch: RetroArch 1.22.1 and newer load them with the original game. Tassei leaves those out of Discover and lists them separately on the game's page, for older or other emulators.

**Discover** lists the rest, those for your own games first. You need the original game to use a patch.

![Discover: patches for the games in your folder, with the achievements of the chosen one](docs/images/discover.png)

Patching works for NES, SNES, Game Boy, Game Boy Color, Game Boy Advance, Nintendo DS and Nintendo 64.

## Popular games

**Popular** shows the games with the most RetroAchievements players, by series or by system, and which of them are in your folder.

![Popular: games sorted by number of players](docs/images/popular.png)

## Your achievements

**My achievements** shows your points, the games you finished and what is left in the ones you are playing. A game is mastered when you earn everything in hardcore mode. Mastered games have a gold star.

![My achievements: points, finished games, and badges for each game being played](docs/images/achievements.png)

## Handhelds

**Android handhelds** can run Tassei themselves, with touch or buttons, on Android 9 or newer. It finds the games on the handheld and saves patched copies there, so you need no card reader. Before Android 11, saving to an SD card may not work.

On a handheld with two screens, the list stays on one and the chosen game opens on the other. You can turn this off in Settings.

<img src="docs/images/two-screens.png" width="560" alt="Two screens: the game list on the top one, the chosen game on the bottom one">

**Other handhelds** get their games from the Windows app, on an SD card. Tassei uses the game folders already on the card. For an empty card, it knows the folder names of Android, muOS, Knulli, Batocera, ROCKNIX, ArkOS, Onion, MinUI and NextUI. For anything else, choose **Something else** and name the folders yourself.

Windows can't read the cards of some Linux handhelds. Tassei tells you when that happens. Don't let Windows format the card, because that erases it.

Tassei has been used on a Retroid Pocket Duo. Other handhelds have not been tested yet.

## Emulators

You need an emulator that supports RetroAchievements. **Settings > Emulators** shows which ones you have, whether they are signed in and set up, and what is missing. What Tassei can't see is greyed out, with the reason. It never changes an emulator's settings.

![The RetroArch checklist, with one core missing](docs/images/emulators.png)

RetroArch covers most systems. PS2, GameCube and Wii need their own emulator.

| System | RetroArch core | Others on Windows | Others on Android |
| --- | --- | --- | --- |
| NES | FCEUmm | RANes | |
| SNES | Snes9x | RASnes9x | |
| Game Boy, Game Boy Color | Gambatte | RAVBA, SkyEmu | Linkboy, Pizza Boy C, SkyEmu |
| Game Boy Advance | mGBA | RAVBA, SkyEmu | Linkboy, Pizza Boy A, SkyEmu |
| Nintendo DS | melonDS DS | BizHawk | melonDS Android, WatermelonDS |
| Nintendo 64 | Mupen64Plus-Next | RAProject64, Luna's Project64 | |
| PlayStation | Beetle PSX HW | DuckStation | DuckStation |
| PSP | PPSSPP | PPSSPP | PPSSPP |
| PS2 | | PCSX2 | ARMSX2 |
| GameCube, Wii | | Dolphin | Dolphin |

The app lists the emulators for the other systems. Checked December 31, 2026 against RetroAchievements' [emulator list](https://docs.retroachievements.org/general/emulator-support-and-issues), which may have changed since.

- **Hardcore and casual:** hardcore turns off cheats, rewind and loading save states. Casual allows them and still earns achievements. It used to be called softcore, and some emulators may still use that word.
- **Updates:** keep your emulator up to date. Achievements from an outdated one may count as casual only.
- **Dolphin:** turn off "Enable Dual Core", or achievements won't count.
- **Two screens:** the app links to [PokéDaisy](https://pokedaisy.com/) and [GBA DS](https://github.com/kyannon/gba-ds), which use a handheld's second screen. They are not on RetroAchievements' list.

## How it works

1. **Scan.** Tassei reads the games in your folder, also inside zip and 7z files. It skips Switch, 3DS and PS3 folders.
2. **Match.** It compares each file with the versions RetroAchievements accepts. Disc and arcade games are matched by name only.
3. **Patch.** It applies the patch to a copy and keeps it only if RetroAchievements accepts the result. If the original is in a zip or 7z file, the copy is zipped too.
4. **Send.** It copies the game to the card and checks the copy. It asks before replacing a different file.

Your API key is sent only to RetroAchievements. It is kept in Windows' credential storage, or in the app's private folder on Android.

Tassei looks for new versions of itself on GitHub once a day, and installs one only when you choose to.

## Built with AI

This is a fully AI-guided project: a person directs it, and Claude, an AI assistant, writes the code, design and documentation. The app itself has no AI features.

## Build it yourself

On Windows, with [Node.js 22](https://nodejs.org) and the [Tauri requirements](https://v2.tauri.app/start/prerequisites/):

```
npm ci
npm run tauri build -- --no-bundle
```

The app is then `target/release/tassei.exe`. The steps for Android are in [build.yml](.github/workflows/build.yml).

## Credits

- [RetroAchievements](https://retroachievements.org): achievements, icons and badges
- [RAPatches](https://github.com/RetroAchievements/RAPatches) and the authors of each patch
- [rcheevos](https://github.com/RetroAchievements/rcheevos) (MIT): game identification
- [libretro-database](https://github.com/libretro/libretro-database) (CC BY-SA 4.0): game names

The pictures show the app's real screens with made-up games.
