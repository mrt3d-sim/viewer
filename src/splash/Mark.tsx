import { useLayoutEffect, useRef, useState } from 'react';

const drawing = (): Element | null => document.querySelector('.splash-mark');
/** The drawing stands in index.html, so that it shows with the first paint. Taken before React clears the page. */
const MARK = drawing()?.innerHTML ?? '';

/** When the drawing of index.html began to move; null once it is gone. */
const begun = (): CSSNumberish | null => drawing()?.getAnimations?.({ subtree: true })[0]?.startTime ?? null;

/** The same drawing in the loading screen of the app: it goes on where that of index.html stands, and starts anew after a failure. */
export function Mark() {
  const box = useRef<HTMLDivElement>(null);
  const [since] = useState(begun);
  useLayoutEffect(() => {
    if (since !== null) for (const animation of box.current!.getAnimations({ subtree: true })) animation.startTime = since;
  }, [since]);
  return <div className="splash-mark" ref={box} aria-hidden="true" dangerouslySetInnerHTML={{ __html: MARK }} />;
}
