import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** The element's width, clamped, so SVG text stays the same size on phones. */
export function useWidth(
  max: number,
): [RefObject<HTMLDivElement | null>, number] {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(max);
  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const update = () =>
      setWidth(Math.round(Math.min(max, Math.max(280, node.clientWidth))));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [max]);
  return [host, width];
}

/** Round tick values covering [low, high]. */
export function niceTicks(low: number, high: number, count = 5) {
  if (!(high > low)) return [low];
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ??
    10 * power;
  const ticks: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high + step * 1e-9; v += step)
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return ticks;
}

/** A date as "3 Mar 2026", or "Mar 2026" without the day. */
export const shortDate = (date: string, withDay = true) =>
  new Intl.DateTimeFormat('en-GB', {
    ...(withDay ? { day: 'numeric' } : {}),
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
