/**
 * Test helper: jsdom has no `PointerEvent`, so `fireEvent.pointerDown({ clientX, pointerId })` would lose its fields.
 * Installs a mouse event that carries a pointer id when the environment lacks one.
 */
export function stubPointerEvents(): void {
  if (typeof PointerEvent !== 'undefined') return;
  class PointerEventStub extends MouseEvent {
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? 'mouse';
    }
  }
  (globalThis as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventStub;
}
