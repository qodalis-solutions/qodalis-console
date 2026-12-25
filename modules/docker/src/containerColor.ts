import { tagStyle } from '@qodalis/console-kit';

/** A stable text color per container name: its hue of the kit's tag palette (readable on both schemes). */
export function containerColor(name: string): string {
  return tagStyle(name).color as string;
}
