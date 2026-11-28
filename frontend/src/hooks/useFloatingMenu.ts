/**
 * useFloatingMenu — calculates the position for a portal-rendered dropdown.
 * Automatically flips above the trigger when there's not enough space below.
 */
import { RefObject, useCallback, useEffect, useState } from "react";

export interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxH: number;
}

export function useFloatingMenu(triggerRef: RefObject<HTMLElement | null>) {
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [open, setOpen]     = useState(false);

  const calculate = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r  = el.getBoundingClientRect();
    const vh = window.innerHeight;
    const below  = vh - r.bottom - 8;
    const above  = r.top - 8;
    const openUp = below < 180 && above > below;
    setCoords({
      top:    openUp ? undefined : r.bottom + 4,
      bottom: openUp ? vh - r.top + 4 : undefined,
      left:   r.left,
      width:  r.width,
      maxH:   Math.min(openUp ? above : below, 320),
    });
  }, [triggerRef]);

  const show = useCallback(() => {
    calculate();
    setOpen(true);
  }, [calculate]);

  const hide = useCallback(() => setOpen(false), []);

  /* close on scroll / resize while open */
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    // capture:false → only fires for window/page scroll, not internal div scrolls.
    // This means scrolling inside the portal dropdown list won't close the menu.
    window.addEventListener("scroll",  close, { passive: true });
    window.addEventListener("resize",  close, { passive: true });
    return () => {
      window.removeEventListener("scroll",  close);
      window.removeEventListener("resize",  close);
    };
  }, [open]);

  return { open, coords, show, hide };
}
