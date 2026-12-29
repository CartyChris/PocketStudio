/* Where browsers differ and the studio has to know. Nothing here touches the page: callers pass in what they see. */

/** What the on-screen keyboard leaves. `pin`: keep the studio to this part of the window. */
export interface Room { up: boolean; pin: { top: number; height: number } | null }
/** iPhone and iPad lay the keyboard over the page and move the page up under it, so the message box or the line being typed
    ends up out of sight; only visualViewport knows (Android makes the window smaller: see interactiveWidget in app/layout.tsx).
    `tall` is the most height seen at this width. Pinching in makes the visible part smaller too, and that is not a keyboard. */
export function keyboardRoom(v: { height: number; offsetTop: number; scale: number }, tall: number, touch: boolean): Room {
  const up = touch && tall - v.height * v.scale > 140;
  return { up, pin: up && v.scale < 1.02 ? { top: Math.round(v.offsetTop), height: Math.floor(v.height) } : null };
}
