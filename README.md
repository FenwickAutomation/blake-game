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

## What is in the game so far (Stage 1 of 8)

- Title screen, loading screen, settings, credits and pause menu.
- One map: the **Training Compound** (firing range, killhouse, catwalk).
- Movement, leaning, crouching, sprinting, jumping, stairs.
- One rifle with recoil, aiming, reloading, shell casings, bullet holes and sound.
- Steel targets and a timed killhouse course that remembers your best time.
- A live connection to the game server (shown bottom-left of the menu), ready for multiplayer later.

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
