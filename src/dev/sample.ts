import type { Storage } from '../storage/types';

/** Made-up notes for development, tests and screenshots. Never written to anyone's notes folder by the app. With `files` (made by tools/film.ts) there is also a page with a video, pictures and a sound. */
export async function fill(s: Pick<Storage, 'createNotebook' | 'createSection' | 'createPage' | 'setColor' | 'writeFile'>, files?: Record<string, string>) {
  const physics = await s.createNotebook('Physics');
  await s.createSection(physics, 'Mechanics');
  const waves = await s.createSection(physics, 'Waves');
  await s.createSection(physics, 'Optics');
  await s.setColor(waves, 'amber');
  const cs = await s.createNotebook('Computer Science');
  const py = await s.createSection(cs, 'Python');
  await s.setColor(py, 'lime');
  await s.createSection(cs, 'Algorithms');
  const ideas = await s.createNotebook('Ideas');
  await s.createSection(ideas, 'Projects');
  const first = await s.createPage(waves, 'Simple harmonic motion', 'plain',
    '— 08 Dec 2026, 15:40 —\n\nSHM:\n    restoring force is proportional to displacement\n    F = -kx\n    solution:\n        x(t) = A cos(ωt + φ)\n        ω = √(k / m)\n\n• Energy:\n    • swaps between kinetic and potential\n    • total E = ½ k A²\n• Period does not depend on amplitude\n\nExamples:\n    1. mass on a spring\n    2. small-angle pendulum, T = 2π √(L / g)\n');
  await s.createPage(waves, 'Wave equation', 'rich',
    '## What it says\n\nA disturbance keeps its shape and moves at speed **v**. Change in time is tied to change in space.\n\n```python\ndef wave(x, t, v=343):\n    return A * cos(k * (x - v * t))\n```\n\n## From the lecture\n\n1. Start with a string under tension *T*\n2. Look at one short piece\n   - the ends pull at slightly different angles\n   - the difference bends it back\n3. Newton’s second law gives the equation\n\n> Every wave on a string, however odd its shape, is a sum of simple ones.\n\nNext: [Doppler effect](../Doppler%20effect.txt)\n');
  await s.createPage(waves, 'Doppler effect', 'plain', 'Pitch rises as the source comes closer, falls as it leaves.\n');
  await s.createPage(waves, 'What is 5/7 of a wavelength?', 'rich', 'Phase shift for path difference. #exam\n');
  await s.createPage(waves, 'Pendulum lab', 'rich',
    '**Date:** 8 December 2026 #lab #exam\n\n## Readings\n\n| Length | Ten swings | One swing | Notes |\n| -: | -: | -: | :- |\n| 0.25 m | 10.1 s | 1.01 s |  |\n| 0.50 m | 14.2 s | 1.42 s | string slipped, done again |\n| 1.00 m | 20.1 s | 2.01 s |  |\n\n## To do\n\n- [x] Measure three lengths\n- [x] Swing it less than 10°\n- [ ] Plot T² against L\n- [ ] Compare with [Simple harmonic motion](../Simple%20harmonic%20motion.txt)\n\n## Working\n\nThe slope should be 4π² / g, see [[Wave equation]] for the other lab.\n\n```python\nfrom math import pi\n\ndef period(length, g=9.81):\n    # only for small swings\n    return 2 * pi * (length / g) ** 0.5\n\nprint(period(1.0))  # 2.006\n```\n');
  if (files) {
    const lab = await s.createPage(waves, 'Pendulum on film', 'rich',
      '[Pendulum, one metre long](files/pendulum.webm)<!--scifi {"type":"video"}-->\n\n- [0:01](files/pendulum.webm#t=1.5) Let go at about 10°\n- [0:05](files/pendulum.webm#t=5.2) One swing takes as long as the first one\n- [0:11](files/pendulum.webm#t=11) It slows down a little\n\nThe film and the notes are from the same afternoon. #lab\n\n## Set-up\n\n![The string is measured from the clamp to the middle of the weight](files/set-up.png)<!--scifi {"width":75,"align":"center"}-->\n\nThe readings lie on a line:\n\n![](files/graph.png)<!--scifi {"width":50}-->\n\n## Afterwards\n\n[What went wrong](files/After%20the%20lab.weba)\n\nThe string slipped once, so that reading was done again.\n');
    for (const [name, b64] of Object.entries(files)) await s.writeFile(lab.ref, name, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), false);
  }
  await s.createPage(py, 'Decorators', 'plain', '@timer\ndef slow():\n    ...\n\nTODO: write about functools.wraps #python\n');
  return { first: first.ref };
}
