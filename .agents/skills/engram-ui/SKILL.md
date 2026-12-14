---
name: engram-ui
description: Use when designing or changing Engram’s brain map, overlays, or note inspection UI.
---

# Engram brain map

Use [knowledge-galaxy.html](../../../docs/knowledge-galaxy.html) as the visual and motion reference.

- Use `#030610` for space, `#d9eaff` for primary ink, `#a6c0e0` for secondary ink, and `#243049` for borders. Use `#7ce2cb` for focus rings and active states.
- Use system-ui throughout. Keep brain labels compact, controls legible, and note text at a comfortable reading size.
- Color constellations with `#7baaff`, `#bc83ff`, `#54e3cd`, `#ffb369`, `#ea77c6`, and `#65d7ff`. Reserve a white spark and a broad soft halo for each core. Give notes smaller colored glows. Keep links and the XYZ grid faint. Make search matches brighter and larger.
- Drift slowly in overview. Pause while the user manipulates the scene, focuses a brain, or reads a note. Ease toward the selected brain at roughly 2.8× where its bounds permit. Keep published coordinates fixed and frame them with the camera.
- Keep search, proof and navigation in HTML overlays. Use a desktop side inspector and a mobile bottom inspector. Offer a semantic list and respect reduced motion with immediate focus and no drift.
