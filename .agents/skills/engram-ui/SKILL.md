---
name: engram-ui
description: Use when designing or changing Engram’s brain map, overlays, or note inspection UI.
---

# Engram brain map

Use [knowledge-galaxy.html](../../../docs/knowledge-galaxy.html) for the original interaction and color reference. Use the T20 design-pass screenshots for viewport composition, depth, source satellites, and inspection.

- Fill the viewport with the galaxy. Float navigation, search, breadcrumbs, controls, and List view above the scene. Keep translucent surfaces legible against bright stars. Use a desktop side inspector and a mobile bottom sheet with safe-area spacing.
- Use system-ui with `#030610` for space, `#e4edff` for primary ink, `#9fb4d2` for secondary ink, and `#7ce2cb` for focus rings. Color constellations with `#7baaff`, `#bc83ff`, `#54e3cd`, `#ffb369`, `#ea77c6`, and `#65d7ff`.
- Reserve white sparks and broad halos for brain cores. Use smaller source satellites and note stars. Use soft colored nebulae, restrained bloom and twinkle, and a faint perspective grid. Depth should change apparent size and brightness.
- Navigate from Galaxy to Brain to Source. Use sanitized source labels and show close-up note excerpts within a source. Place labels clear of other labels and panels. Keep the list available for any item hidden by collision. Keep published coordinates fixed and frame them with the camera.
- Play one slow fly-in per page load and cancel it on interaction. Drift gently in overview. Pause motion freezes decorative animation. Reduced motion uses immediate framing, static stars, and a static hover highlight.
- Adapt to measured frame pacing by scaling render density, bloom resolution and samples, and nebula detail together. Every tier keeps the same effects and interaction states. Measure desktop and touch-emulated frame pacing with the 215-note synthetic fixture.
