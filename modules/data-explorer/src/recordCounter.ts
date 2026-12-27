export type ExportFormat = 'csv' | 'json' | 'ndjson';

/** Counts the records of an export while its bytes go by (the text is never kept): feed the chunks to `push`, then `end` gives the count. */
export interface RecordCounter {
  push(bytes: Uint8Array): void;
  end(): number;
}

type Scan = { text(chunk: string): void; end(): number };

/** CSV by RFC 4180 (a quoted field may hold line breaks; blank lines and the header row are not records). */
function csvScan(): Scan {
  let records = 0;
  let inQuotes = false;
  /** A `"` was seen inside quotes: the next character tells an escaped quote from the end of the field. */
  let quoteSeen = false;
  let afterCr = false;
  let hasContent = false;
  return {
    text(chunk) {
      for (let i = 0; i < chunk.length; i++) {
        const c = chunk[i];
        if (quoteSeen) {
          quoteSeen = false;
          if (c === '"') continue;
          inQuotes = false;
        }
        if (afterCr) {
          afterCr = false;
          if (c === '\n') continue;
        }
        if (inQuotes) {
          if (c === '"') quoteSeen = true;
        } else if (c === '"') {
          inQuotes = true;
          hasContent = true;
        } else if (c === '\n' || c === '\r') {
          if (hasContent) records++;
          hasContent = false;
          afterCr = c === '\r';
        } else hasContent = true;
      }
    },
    end: () => Math.max(0, records + (hasContent ? 1 : 0) - 1),
  };
}

/** One record per line with something on it. */
function ndjsonScan(): Scan {
  let records = 0;
  let hasContent = false;
  return {
    text(chunk) {
      for (let i = 0; i < chunk.length; i++) {
        const c = chunk[i];
        if (c === '\n') {
          if (hasContent) records++;
          hasContent = false;
        } else if (!hasContent && !/\s/.test(c)) hasContent = true;
      }
    },
    end: () => records + (hasContent ? 1 : 0),
  };
}

/** The elements of the top-level array, by tracking strings, escapes and nesting. Anything that is not an array counts 0. */
function jsonScan(): Scan {
  let records = 0;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let started = false;
  let notArray = false;
  let element = false;
  return {
    text(chunk) {
      for (let i = 0; i < chunk.length && !notArray; i++) {
        const c = chunk[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (c === '\\') escaped = true;
          else if (c === '"') inString = false;
          continue;
        }
        if (/\s/.test(c)) continue;
        if (depth === 0) {
          if (!started) {
            started = true;
            if (c === '[') depth = 1;
            else notArray = true;
          }
          continue;
        }
        if (depth === 1) {
          if (c === ']') {
            depth = 0;
            continue;
          }
          if (c === ',') {
            element = false;
            continue;
          }
          if (!element) {
            element = true;
            records++;
          }
        }
        if (c === '"') inString = true;
        else if (c === '[' || c === '{') depth++;
        else if (c === ']' || c === '}') depth--;
      }
    },
    end: () => (notArray ? 0 : records),
  };
}

/** A counter for the format's records. Chunks may be cut anywhere, inside a multi-byte character too. */
export function recordCounter(format: ExportFormat): RecordCounter {
  const scan = format === 'csv' ? csvScan() : format === 'json' ? jsonScan() : ndjsonScan();
  const decoder = new TextDecoder();
  return {
    push: bytes => scan.text(decoder.decode(bytes, { stream: true })),
    end: () => {
      scan.text(decoder.decode());
      return scan.end();
    },
  };
}

/** The records in a list of chunks. */
export function countRecordsIn(format: ExportFormat, chunks: readonly Uint8Array[]): number {
  const counter = recordCounter(format);
  for (const chunk of chunks) counter.push(chunk);
  return counter.end();
}
