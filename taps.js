// Taps on buttons that change the screen under the finger.
//
// After a touch, the browser sends a click aimed again at whatever is under
// the finger by then. When the tap itself hid or moved something (the
// welcome closing, the install button disappearing, the iPhone help
// appearing), that click landed on what moved in: it started a session,
// stepped the sound, or closed the help it had just opened. So such a tap
// calls quiet(), and every tap target ignores taps until it is over.
export const QUIET_MS = 500;

let quietUntil = 0;
export function quiet() { quietUntil = performance.now() + QUIET_MS; }
export function isQuiet() { return performance.now() < quietUntil; }

// Acts on a touch pointerup and a mouse pointerdown: on Android only the
// finger lifting counts as a user gesture (prompt(), fullscreen and sound
// need one), and no click comes after a long press. click is only for a
// keyboard or screen reader, which send no press first.
export function onTap(el, fn) {
  let pressed = false;
  const act = () => { if (!isQuiet()) fn(); };
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    pressed = true;
    if (e.pointerType === 'mouse') act();
  });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse' && pressed) act();
  });
  el.addEventListener('click', () => {
    if (!pressed) act();
    pressed = false;
  });
}
