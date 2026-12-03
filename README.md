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

## What is in the game

- **Three maps**: Suburban House (day), Office (night, in the rain) and Warehouse, plus a Training Compound.
- **Modes**: Bomb (attack / defend, plant and defuse, side swap), Team Deathmatch, Free For All and Training.
- **Multiplayer**: create a lobby and share its 4-digit code, or use Quick Play. Pick teams, ready up, and the host chooses the map, mode, rounds and whether bots fill empty slots. Up to 5 v 5. The server decides every hit, so it stays fair.
- **Smart AI bots** that take cover, peek and lean, listen for footsteps and gunfire, throw grenades, open doors, smash barricades and call things out. Four skill levels.
- **Eight operators** (four attackers, four defenders), each with their own armour, speed, gadgets and perk.
- **Nine weapons** with sights, scopes, suppressors, grips and lasers. Grenades, flashbangs, smoke and breach charges.
- **Doors, barricades and windows** that open, break and shatter.
- **Progression**: earn XP, level up, and unlock weapon finishes, laser colours and uniforms. A stats screen tracks kills, K/D, accuracy, headshots, wins and your favourite weapon.
- Full settings (graphics, sound, rebindable keys, crosshair, colour-blind options).

Extra keys: `1` / `2` or mouse wheel swap weapons, `G` throw gadget, `3` next gadget, `F` doors / plant / defuse (hold `F` at a smashed barricade to rebuild it), `V` melee (kicks doors), middle mouse to ping, `Enter` to chat online, `T` inspect, `L` laser, `Tab` scoreboard.

### Testing multiplayer on your own

Open the game in two browser tabs. In the first, choose MULTIPLAYER → CREATE LOBBY. In the second, choose MULTIPLAYER, type the 4-digit code and press JOIN. Ready up in the second tab, then press START MATCH in the first.

## How it is put together

| Folder | What it holds |
| --- | --- |
| `client/` | The game itself (graphics, controls, menus, sound) |
| `server/` | The small program that serves the game and runs multiplayer matches |
| `shared/` | Everything both sides share: weapons, maps, bots and the match rules |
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
