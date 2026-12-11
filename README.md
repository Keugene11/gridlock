# Gridlock

An open-world driving game set in a 1:1 Manhattan (Battery Park to ~66th St), built in the browser with three.js from NYC open data.

**Play:** https://gridlock-nyc.vercel.app

- **25,597 real buildings** (DoITT building footprints + roof heights), with procedural facades by era: glass curtain walls, postwar office, prewar limestone, brick walk-ups. Lit windows and storefronts at night, rooftop water towers.
- **The real street grid** (DOT CSCL centerline): 4,789 segments with real widths, lane counts and **one-way directions**. Traffic obeys them and stops at signals.
- **47,365 street trees** from the 2015 Street Tree Census (in their November colours), plus parks, shoreline and seawalls.
- Day/night cycle with the real late-November sun path over NYC, PBR materials, shadows, SSAO, bloom.
- Steal any car, take taxi fares to real landmarks, get chased by police (pathfinding over the street graph), lose your wanted level.
- **Guns:** pistol, SMG, shotgun and rifle with an over-the-shoulder aim camera, recoil, reloads, tracers, blood and drive-bys. Pickups (guns, health, armor) lie around the city. At two stars the police get out of their cars and shoot back; at three they fire from moving cars. Cars catch fire and explode.
- **Real people:** skinned, animated humans near the camera (Mixamo idle/walk/run, retargeted in world space onto a Ready Player Me man and a Mixamo woman), with two-bone arm IK so they aim where they shoot.
- **Weather:** rain with wet, reflective streets and puddles, overcast skies and street-lamp lighting at night. PBR asphalt, concrete and brick from Poly Haven (CC0).
- **Settings:** per-category volume (engine, guns, sirens, effects, city), mute, mouse sensitivity and weather in the pause menu (Esc). In game: N mutes, - and = change the volume.

## Controls
WASD drive/walk · mouse look · F steal/exit · left click shoot/punch · right click aim · 1-5 or wheel weapons · R reload/reset car · Space handbrake/jump · Shift sprint · H horn · M map · T skip an hour · V camera · N mute · -/= volume · Esc settings

## Build
```
python pipeline/fetch.py      # downloads footprints + centerline into raw/
python pipeline/build.py      # bakes web/public/world/*
cd web && pnpm i && pnpm dev
```
Character models: Mixamo (Adobe) and Ready Player Me sample avatars as distributed with three.js examples. Textures: Poly Haven (CC0).
Not affiliated with any game studio or the City of New York.
