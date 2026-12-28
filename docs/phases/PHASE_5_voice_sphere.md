# Phase 5: Voice sphere, home screen and typography motion

**Backend spec to read:** none.
**Skills:** emil-design-eng while building, design-taste-frontend and impeccable at the end.

Read `progress.md`. The sphere is the signature of this product. Spend the craft here.

## Home screen, what it looks like
From top to bottom, centred on paper:
1. Top bar (already built).
2. A large soft sphere, `clamp(180px, 52vw, 320px)`, iridescent: pale sky blue, coral pink and lilac swirling inside a lilac rim, with a gentle white glow.
3. Three or four very thin concentric rings around it, fading outward.
4. A small white pill overlapping the top of the rings showing the state ("Listening") with a tiny wave icon.
5. Below: the live transcript in italic serif, in quotes, centred, at most 4 lines, then one small muted line of help.
6. Bottom: a floating white rounded pill with the text field and a round mic button.

Before anyone speaks, the line "Tell us what happened" sits above the sphere. Once there are messages or the keyboard is open, the sphere shrinks to 96 px and the conversation takes the screen.

## `<VoiceSphere state level quality />`
| State | Motion | Label |
| --- | --- | --- |
| idle | slow breathing, scale 1 to 1.03 over 4 s | Tap to speak |
| listening | blobs swell and morph, rings ripple outward | Listening |
| thinking | colours turn slowly inward, no ripple | One moment |
| speaking | pulses with the voice, warmer coral | Speaking. Tap to stop |
| paused | still, dimmed | Paused |
| error | still, desaturated | reason and what to do |

- Layered CSS gradients and soft shapes (SVG or divs) animated with transforms. No WebGL, no particle canvas, no live `filter: blur()` or `backdrop-filter`.
- It is a real button with a changing accessible name; state changes go to a polite live region.
- Speaking level: Sarvam audio through a Web Audio `AnalyserNode`; browser speech has no stream, so use `boundary` events with a timed fallback.
- Listening level: pulse on recognition events. Do not open a second mic stream with `getUserMedia`.
- Pause when the tab is hidden or the sphere is off screen.

Quality tiers: `full`; `lite` (two layers, one ring) when `deviceMemory <= 4`, `hardwareConcurrency <= 4`, Save-Data or dropped frames; `still` for reduced motion. "Reduce effects" in Settings forces lite.

## Typography motion
- Home line: words rise and fade in, 40 ms stagger, on first load and language change.
- Transcript: new words fade in; corrected words swap without moving.
- Assistant reply: revealed by phrase, under 1.2 s in total, tap to show all; screen readers get the full text once. Never for crisis replies.
- Confirmation rows: 60 ms stagger. Success: check path draws, then the heading.

## Acceptance
- [ ] All six states can be seen on a dev only preview page
- [ ] Smooth on a 4x CPU throttle (at least 30 fps, no long tasks)
- [ ] Reduced motion and lite tiers verified
- [ ] Animation review done with emil-design-eng and impeccable
