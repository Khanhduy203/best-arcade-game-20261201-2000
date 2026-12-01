# Starlight Salvage

[![make.fun · best-arcade-game-20261201-2000](https://make.fun/badge/best-arcade-game-20261201-2000.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![rank](https://make.fun/badge/best-arcade-game-20261201-2000/Khanhduy203/best-arcade-game-20261201-2000/rank.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![reward](https://make.fun/badge/best-arcade-game-20261201-2000/Khanhduy203/best-arcade-game-20261201-2000/reward.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)

An original one-screen arcade game for the [best-arcade-game-20261201-2000 bounty](https://make.fun/bounty/best-arcade-game-20261201-2000).

You pilot a salvage drone along the bottom of the screen while a wreck-field
rains star-shards from above. Catch shards to score — chained catches build a
combo multiplier up to x5. Dodge the spiked mines and the fast diagonal
comets: each hit costs one of your three hulls. Golden shards are worth 50,
and a rare shield cell absorbs one hit. Catch the wave's quota of shards to
clear it; every next wave falls faster and denser. Lose all three hulls and
the run ends on a game-over screen with your final score.

## How to run

```sh
cd game
python3 -m http.server 8080
```

Then open `http://localhost:8080` in a desktop browser. No build step, no
network requests, no external libraries — plain canvas 2D and synthesised
WebAudio sounds.

## Controls

- **Arrow keys / A D** — steer the drone
- **Mouse** — move to steer (the drone follows your cursor)
- **Click / Enter / Space** — launch, or fly again after game over
- **P** — pause / resume
- **R** — restart
- **M** — mute

## Screenshots

The `screenshots/` folder holds four real renders of the game running:
gameplay at wave 3, the title screen, a wave-5 storm, and the game-over
screen with its final score. (The `?demo=play|storm|gameover` query
parameters seed those states for screenshots, using the same start and
spawn code paths as normal play.)

## Files

- `game/index.html` — page shell
- `game/style.css` — stage layout
- `game/audio.js` — synthesised WebAudio sounds (catch, hit, wave, game over)
- `game/salvage.js` — the whole game: drone, falling field, waves, HUD
- `main.ts` — hand-in program: copies `game/` + `screenshots/` and writes
  `dossier.json` via `vendor/makefun-game.ts`
