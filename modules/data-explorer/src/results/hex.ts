/** Bytes of a base64 text (the preview of a `{ $binary, size }` value); an unreadable text gives no bytes. */
export function decodeBase64(text: string): Uint8Array {
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return new Uint8Array(0);
  }
}

const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');

/**
 * A hex dump, 16 bytes a line: the offset (8 digits), the bytes (an extra space in the middle) and the printable
 * characters between bars, as `hexdump -C` writes them.
 */
export function hexDump(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const chunk = bytes.subarray(offset, offset + 16);
    const cells: string[] = [];
    for (let i = 0; i < 16; i++) {
      cells.push(i < chunk.length ? hex(chunk[i], 2) : '  ');
      if (i === 7) cells.push('');
    }
    const ascii = Array.from(chunk, b => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${hex(offset, 8)}  ${cells.join(' ')}  |${ascii}|`);
  }
  return lines.join('\n');
}
