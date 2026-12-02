# LEWIS SIEGE

A tactical first-person shooter that runs in your web browser.
Made by **Blake Fenwick**.

## Playing

Open the live Railway link in Chrome or Edge on a computer with a mouse and keyboard.

| Action | Key |
| --- | --- |
| Move | W A S D |
| Aim down sights | Hold right mouse button |
| Fire | Left mouse button |
| Lean left / right | Q / E |
| Reload | R |
| Crouch | C |
| Sprint | Ctrl |
| Walk quietly | Shift |
| Jump | Space |
| Flashlight | F |
| Pause / free the mouse | Esc |

## What is in the game so far (Stage 4 of 8)

- **AI bots** that find their own way around the map (including stairs and the catwalk), take cover, peek and lean out to shoot, listen for footsteps and gunfire, call out enemies to the team, retreat when hurt and reload behind cover.
- Bots have personalities (rushers, anchors, marksmen) and four skill levels: Recruit, Regular, Veteran, Elite.
- **Offline modes**: Team Deathmatch, Free For All, Bomb (attack / defend, plant and defuse, best of 7 with a side swap) and Training.
- AI teammates fight alongside you, with radio call-outs on screen.
- Full damage model: headshots, body, limbs, armour, damage drop-off over distance, and bullets that pass through thin walls.
- **Nine weapons** with attachments (sights and scopes, suppressor, grip, laser), a loadout screen with 3D preview, full settings with rebindable keys, and a full HUD with scoreboard and end-of-match screen.
- **Suburban House**: the first full map - a furnished two-storey home with a garage, gardens, breakable windows and two bomb sites - with baked lighting, sun shafts, drifting dust, eyes that adjust between indoors and outdoors, and sound that changes when you step inside.
- The **Training Compound** is still there for practice. Movement includes lean, crouch, sprint, stairs and vaulting.

Extra keys: `1` / `2` or mouse wheel swap weapons, `V` melee, `T` inspect, `L` laser, hold `F` to plant or defuse, `Tab` scoreboard.

## How it is put together

| Folder | What it holds |
| --- | --- |
| `client/` | The game itself (graphics, controls, menus, sound) |
| `server/` | The small program that serves the game and will run multiplayer |
| `shared/` | Rules both sides must agree on (weapon numbers, network messages) |
| `assets/` | Textures, sky and 3D models. See `assets/CREDITS.md` |
| `tools/` | Scripts that download and shrink the art assets |

## Deploying (Railway)

Railway does everything automatically each time new code reaches the `main` branch:

1. `npm install`
2. `npm run build` – builds the game
3. `npm start` – starts the server (it uses the `PORT` Railway gives it)

Health check address: `/health`

## For developers

```bash
npm install
npm run dev      # game on http://localhost:5173, server on :3000
npm run build && npm start
```
