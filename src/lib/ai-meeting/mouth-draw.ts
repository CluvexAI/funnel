// AI Meeting: what is inside an open mouth: the dark inside, the upper teeth, the lower teeth and the tongue, drawn on a canvas. Used by the animated face
// (photo or video). It shows more as the mouth opens (see mouthParts), so a small movement is just a dark gap and a wide one shows teeth and tongue.

import { mouthParts } from "./face-math";

/** A piece of the persona's own open-mouth picture to show inside the opening: the source rectangle on `el`. */
export interface MouthPlate { el: CanvasImageSource; sx: number; sy: number; sw: number; sh: number }

/** Draws the opening centred on (cx, cy) with half-width rx and half-height ry, for an opening of 0 to 1. Draws nothing when the mouth is almost shut. */
export function drawMouthInside(c: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, opening: number, plate?: MouthPlate | null): void {
  if (ry < 1.2 || rx < 2) return;
  const p = mouthParts(opening);
  c.save();
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.clip();

  // The persona's own open mouth (real teeth and tongue, from the avatar postures), squeezed into the opening, when there is one and the mouth is open enough to show it.
  if (plate && opening >= 0.28) {
    c.drawImage(plate.el, plate.sx, plate.sy, plate.sw, plate.sh, cx - rx, cy - ry, rx * 2, ry * 2);
    c.restore();
    c.strokeStyle = "rgba(96,22,34,0.55)"; c.lineWidth = Math.max(1.4, rx * 0.06);
    c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.stroke();
    return;
  }

  // The inside of the mouth: deep red-brown, darker toward the back.
  const cavity = c.createRadialGradient(cx, cy + ry * 0.2, 1, cx, cy, Math.max(rx, ry));
  cavity.addColorStop(0, "rgb(34,6,10)"); cavity.addColorStop(1, "rgb(78,16,24)");
  c.fillStyle = cavity; c.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);

  // The tongue: a pink oval low in the mouth with a faint line down the middle.
  if (p.tongue > 0.02) {
    const tw = rx * 0.64, th = ry * (0.28 + 0.34 * p.tongue), ty = cy + ry * (0.78 - 0.22 * p.tongue);
    const tg = c.createRadialGradient(cx, ty - th * 0.3, 1, cx, ty, Math.max(tw, th));
    tg.addColorStop(0, "rgb(214,104,112)"); tg.addColorStop(1, "rgb(150,52,64)");
    c.fillStyle = tg; c.beginPath(); c.ellipse(cx, ty, tw, th, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "rgba(110,30,42,0.45)"; c.lineWidth = Math.max(1, rx * 0.025);
    c.beginPath(); c.moveTo(cx, ty - th * 0.8); c.lineTo(cx, ty + th * 0.2); c.stroke();
  }

  // Teeth: a pale band along the top (and a shorter one along the bottom when wide open), with faint lines between the teeth and a shadow where they meet the dark.
  const teeth = (top: boolean, share: number, height: number): void => {
    if (share <= 0.02) return;
    const h = height * share, y0 = top ? cy - ry : cy + ry - h;
    const g = c.createLinearGradient(0, y0, 0, y0 + h);
    if (top) { g.addColorStop(0, "rgb(246,241,232)"); g.addColorStop(1, "rgb(214,207,196)"); } else { g.addColorStop(0, "rgb(206,199,188)"); g.addColorStop(1, "rgb(240,235,226)"); }
    c.fillStyle = g;
    c.beginPath();
    const r = Math.min(rx * 0.12, h * 0.6);
    if (top) { c.moveTo(cx - rx, y0); c.lineTo(cx + rx, y0); c.lineTo(cx + rx, y0 + h - r); c.quadraticCurveTo(cx + rx, y0 + h, cx + rx - r, y0 + h); c.lineTo(cx - rx + r, y0 + h); c.quadraticCurveTo(cx - rx, y0 + h, cx - rx, y0 + h - r); }
    else { c.moveTo(cx - rx, y0 + h); c.lineTo(cx + rx, y0 + h); c.lineTo(cx + rx, y0 + r); c.quadraticCurveTo(cx + rx, y0, cx + rx - r, y0); c.lineTo(cx - rx + r, y0); c.quadraticCurveTo(cx - rx, y0, cx - rx, y0 + r); }
    c.closePath(); c.fill();
    c.strokeStyle = "rgba(120,110,98,0.35)"; c.lineWidth = Math.max(0.8, rx * 0.012);
    for (let i = -3; i <= 3; i++) { const x = cx + i * rx * 0.26; c.beginPath(); c.moveTo(x, y0); c.lineTo(x, y0 + h); c.stroke(); }
    c.fillStyle = "rgba(20,4,8,0.25)"; c.fillRect(cx - rx, top ? y0 + h - 1.5 : y0, rx * 2, 1.5);
  };
  teeth(true, p.upperTeeth, ry * 0.62);
  teeth(false, p.lowerTeeth, ry * 0.4);
  c.restore();

  // The lips' edge around the opening, so it sits in the face instead of looking cut out.
  c.strokeStyle = "rgba(96,22,34,0.6)"; c.lineWidth = Math.max(1.4, rx * 0.07);
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.stroke();
}
