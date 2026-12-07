# Volt Striker: Midnight Cup

[![make.fun](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/aldi235/best-soccer-game-20261207-1600/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/aldi235/best-soccer-game-20261207-1600/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

A floodlit 6-a-side arcade soccer game in the browser: Azure Volts vs Crimson Comets
under the lights of a packed night stadium. Dribble, pass, charge your shot and beat
the keeper before the clock runs out.

![Volt Striker title screen](screenshots/1-title.jpg)

## Play

Serve the folder and open the game:

```sh
node serve.ts        # then open http://localhost:8080
```

No build step, no network requests: plain HTML, CSS and JavaScript under `game/`.
Every pixel — the packed stands, floodlights, striped pitch, players and confetti —
is drawn in code on one canvas, and every sound is synthesized with WebAudio.

![Mid-match: Kairo drives into the box](screenshots/2-play.jpg)

## How to play

You are the Azure Volts, attacking right. A match lasts two real minutes on a
90-minute clock. Rebound boards keep the ball live, so the only way out is into
the net — or off a post.

| Action | Keys |
| --- | --- |
| Move | WASD / arrow keys, or drag on touch |
| Pass (you take over the receiver) | X |
| Shoot | hold and release SPACE — longer hold, harder shot |
| Tackle when defending | SPACE |
| Sprint | SHIFT (watch the stamina bar) |
| Switch player | Q |
| Pause / restart / sound | P / R / M |

The Crimson Comets press in pairs, poke the ball loose, dribble at your goal and
shoot on sight; both keepers track the ball, rush loose balls, parry hard shots
and gather soft ones. Score and you get the full treatment: confetti, the
scorer's name and a kickoff reset. At full time the Midnight Cup trophy, final
score and match stats (shots, passes, possession) close the night.

![Goal celebration](screenshots/3-goal.jpg)

## Layout

- `game/` — the static game (`index.html` + `src/main.js`), playable offline
- `screenshots/` — title, mid-match, goal and full-time renders of the game
- `main.ts` — hands the entry in: copies `game/` and `screenshots/` to the
  output folder and writes `dossier.json` with `vendor/makefun-game.ts`
- `serve.ts` — tiny local static server for `game/`
- `shots.json` — the staged screenshot states (`?shot=title|play|goal|end`)

Entered in the make.fun bounty
[best-soccer-game-20261207-1600](https://make.fun/bounty/best-soccer-game-20261207-1600).
