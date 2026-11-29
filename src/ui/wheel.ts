/**
 * Make a <select> respond to mouse-wheel: scrolling down advances to the next
 * option, scrolling up to the previous one (disabled options are skipped). Page scroll is suppressed when the
 * pointer is over the element so the gesture is contained.
 */
export function attachWheelStep(sel: HTMLSelectElement): void {
  sel.addEventListener('wheel', (e: WheelEvent) => {
    if (sel.disabled || sel.options.length === 0) return;
    e.preventDefault();
    const dir = e.deltaY > 0 ? 1 : -1;
    // The next enabled option in that direction (disabled ones are skipped).
    let next = sel.selectedIndex;
    for (let i = sel.selectedIndex + dir; i >= 0 && i < sel.options.length; i += dir) {
      if (!sel.options[i]!.disabled) { next = i; break; }
    }
    if (next === sel.selectedIndex) return;
    sel.selectedIndex = next;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }, { passive: false });
}
