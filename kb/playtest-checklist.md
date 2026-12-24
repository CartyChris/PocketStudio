---
id: playtest-checklist
title: Playtest checklist
kind: playbook
when: a build works and you must prove it is good, or a player says "it feels wrong"
tags: test, qa, playtest, screenshot, bugs, verify, balance
systems: all
---
Test with button input and screenshots, not by reading code. Write down frame numbers so a problem can be replayed.

## 1 Smoke test (one minute)
| Step | Expect |
|---|---|
| Run 5 frames, screenshot | title is visible, no garbage |
| Run 300 frames, no input | nothing moves that should not, no crash |
| Press START, 30 frames | game screen, player visible, score 0 |
| Hold RIGHT 120 frames, then LEFT 240 | player stops at both edges |
| Press A 10 times, 7 frames apart | one action per press, none lost |
| Hold every button at once for 60 frames | no crash; LEFT+RIGHT does not break movement |
| Do nothing until you lose | game over appears and can be restarted |
| Restart 3 times | score, lives and speed all reset |

## 2 Read the screenshot properly
Describe first: background colour, where the player is, what text says, what is cut off. Then compare with the plan. Typical signs:
- All one colour: display off, wrong palette, or a crash before drawing.
- Flicker of a horizontal band: drawing after the screen refresh began.
- Some sprites vanish when many are side by side: per-line sprite limit.
- Text is right but shapes are garbage: wrong tile number or bit depth.
- The picture shifts after a score change (NES): scroll not reset after writing to video memory.

## 3 Feel test
- Input to picture: 1 to 3 frames. More: input is read after the update, or twice buffered.
- Jump: 30 to 45 frames in total for a snappy platformer; a short press must give a clearly lower jump.
- Player crosses the screen in 1.5 to 3 seconds.
- Every hit, pick-up and death has a sound and a visible change on the same frame.
- After dying the player is in control again within 2 seconds.

## 4 Fairness test
- Play three rounds with a simple bot: move toward the target, avoid the nearest threat. It should survive 15 to 60 seconds at the start.
- Never spawn a threat within 40 pixels of the player or in a place with no way out.
- Each death must have a visible cause. If a screenshot 20 frames before the death does not show the threat, warn earlier.
- The first 10 seconds teach: one threat at a time.

## 5 Numbers to watch in RAM
- Score digits roll over 9 to 10, 99 to 100, and stop or wrap on purpose at the maximum.
- Lives never go below 0 (an unsigned byte turns into 255).
- Object count returns to its start value: no leaking objects after 60 seconds.
- Frame counter goes up by exactly 1 per screen refresh in the busiest scene. If it goes up every second refresh, the game runs at half speed.

## 6 Phone test (html)
- 360x640 portrait and 640x360 landscape: nothing cut off, controls do not hide the action.
- Two thumbs at once: move and jump together. Slide the thumb off a button: it must release.
- Leave the tab and return: the game paused, no burst of catch-up speed, sound resumes.
- No page zoom or scroll on double tap.

## 7 Report format
Say what was tested and how, for example: "Played 3 rounds of 60 seconds with scripted input on gba; title, play, lose and restart confirmed by screenshot; frame counter held 60; not tested: save RAM on real hardware." Unverified things are listed as unverified.
