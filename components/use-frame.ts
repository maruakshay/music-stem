import { useEffect, useEffectEvent } from "react";

/** Calls `fn` on every animation frame while mounted. */
export function useFrame(fn: () => void) {
  const run = useEffectEvent(fn);
  useEffect(() => {
    let id = requestAnimationFrame(function tick() {
      run();
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, []);
}
