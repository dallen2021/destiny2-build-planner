// Grows the item page out of the Database stage and lets it settle back. The
// page underneath is ready at once, so neither direction holds up a click.
export type Origin = { stage: DOMRect; art?: DOMRect };
const curve = "cubic-bezier(.2, .75, .2, 1)";
export const still = () =>
  !("animate" in Element.prototype) ||
  matchMedia("(prefers-reduced-motion: reduce)").matches;

function glide(el: Element | null, from: DOMRect | undefined, ms: number) {
  if (!el || !from?.width) return;
  const to = el.getBoundingClientRect();
  if (!to.width) return;
  el.animate(
    [
      {
        transformOrigin: "0 0",
        transform:
          `translate(${from.left - to.left}px, ${from.top - to.top}px) ` +
          `scale(${from.width / to.width})`,
      },
      { transformOrigin: "0 0", transform: "none" },
    ],
    { duration: ms, easing: curve },
  );
}
export function growPage(page: HTMLElement, { stage, art }: Origin) {
  if (still()) return;
  const edges = [
    stage.top,
    innerWidth - stage.right,
    innerHeight - stage.bottom,
    stage.left,
  ];
  page.animate(
    [
      { clipPath: `inset(${edges.map((n) => n + "px").join(" ")})` },
      { clipPath: "inset(0px 0px 0px 0px)" },
    ],
    { duration: 300, easing: curve },
  );
  glide(page.querySelector(".art-frame"), art, 300);
}
export function settleStage(stage: HTMLElement, art?: DOMRect) {
  if (still() || !art?.width) return;
  const box = stage.getBoundingClientRect();
  if (!box.width) return;
  const edges = [
    -box.top,
    box.right - innerWidth,
    box.bottom - innerHeight,
    -box.left,
  ];
  stage.style.pointerEvents = "none";
  stage.animate(
    [
      {
        zIndex: 6,
        clipPath: `inset(${edges.map((n) => n + "px").join(" ")})`,
      },
      { zIndex: 6, clipPath: "inset(0px 0px 0px 0px)" },
    ],
    { duration: 220, easing: curve },
  ).onfinish = () => {
    stage.style.pointerEvents = "";
  };
  glide(stage.querySelector(".show-art"), art, 220);
}
