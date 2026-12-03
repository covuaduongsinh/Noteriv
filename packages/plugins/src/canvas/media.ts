// Loading files of the vault for cards on the canvas. Ported from upstream desktop's canvas/media.ts (3.0.7); the
// bytes come through `CanvasServices` (the vault API) instead of the desktop bridge.
//
// A canvas can hold many large files and is closed again, so a card makes its own object URL when it needs one and
// releases it when it goes away.

import { useEffect, useState, type RefObject } from "react";
import { mimeFor } from "./card-logic";
import type { CanvasServices } from "./services";

/**
 * True once the element has been on screen. A card far off to the side of a large canvas does not read its file
 * until it is scrolled to.
 */
export function useSeen(ref: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    const element = ref.current;
    if (seen || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      // Start a little before the card comes into view.
      { rootMargin: "200px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, seen]);

  return seen;
}

/**
 * An object URL for a file of the vault, made once `wanted` is true. It is released when the card goes away or
 * turns to another file.
 */
export function useObjectUrl(
  services: CanvasServices,
  file: string | null,
  wanted: boolean
): { url: string | null; failed: boolean } {
  const [loaded, setLoaded] = useState<{ file: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!file || !wanted) return;
    let gone = false;
    let made: string | null = null;
    services
      .fileBytes(file)
      .then((bytes) => (bytes ? URL.createObjectURL(new Blob([bytes], { type: mimeFor(file) })) : null))
      .catch(() => null)
      .then((url) => {
        if (gone) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        made = url;
        setLoaded({ file, url });
      });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [services, file, wanted]);

  // What was loaded for another file is not this card's any more.
  const current = loaded && loaded.file === file ? loaded : null;
  return { url: current?.url ?? null, failed: current !== null && current.url === null };
}

/** A URL an `<img>` can show for a file of the vault (`services.imageUrl`), asked for once `wanted` is true. */
export function useImageUrl(
  services: CanvasServices,
  file: string | null | undefined,
  wanted = true
): { url: string | null; failed: boolean } {
  const [loaded, setLoaded] = useState<{ file: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!file || !wanted) return;
    let gone = false;
    services
      .imageUrl(file)
      .catch(() => null)
      .then((url) => {
        if (!gone) setLoaded({ file, url });
      });
    return () => {
      gone = true;
    };
  }, [services, file, wanted]);

  const current = loaded && loaded.file === file ? loaded : null;
  return { url: current?.url ?? null, failed: current !== null && current.url === null };
}
