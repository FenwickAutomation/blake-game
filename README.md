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

## What is in the game so far (Stage 2 of 8)

- Title screen, loading screen, credits and pause menu.
- **Nine weapons**: assault rifle, SMG, pump shotgun, marksman rifle, LMG, bolt-action sniper, pistol, revolver and machine pistol - each with its own recoil, sound, handling and reload.
- **Attachments**: iron sights, red dot, holographic, 2.5x and 4x scopes, suppressor, vertical grip and a laser sight (red, green or purple).
- **Loadout screen** with a 3D weapon preview you can rotate.
- **Full settings**: mouse, every key rebindable, field of view, crosshair style and colour, colourblind modes, graphics presets plus individual options, and separate volume sliders.
- **Full HUD**: health and armour, ammo, weapon icons, compass, timer, kill feed, hit markers, damage indicator and objective marker.
- One map: the **Training Compound** (firing range, killhouse, catwalk) with a timed course.
- Movement: lean, crouch, sprint, jump, stairs and **vaulting** over cover and through windows.

Extra keys: `1` / `2` or mouse wheel swap weapons, `V` melee, `T` inspect, `L` laser, `Tab` session stats.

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
