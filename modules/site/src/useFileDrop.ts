import { useRef, useState, type DragEvent } from 'react';

/** Drag and drop of files onto a zone: spread `zone` on the element; `over` is true while files are dragged over it. `onFiles` gets the dropped files. */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const zone = {
    onDragEnter: (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      depth.current++;
      setOver(true);
    },
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const dropped = Array.from(e.dataTransfer?.files ?? []);
      if (dropped.length > 0) onFiles(dropped);
    },
  };
  return { over, zone };
}
