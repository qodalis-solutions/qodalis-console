import { useEffect, useState } from 'react';
import { INPUT } from './ui';

/** A search box that applies its text to the page's query 300 ms after typing stops. */
export default function SearchBox({ value, onApply, label }: { value: string; onApply: (value: string) => void; label: string }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => onApply(text), 300);
    return () => clearTimeout(timer);
  }, [text, value, onApply]);
  return (
    <input type="search" value={text} onChange={e => setText(e.target.value)} placeholder={label} aria-label={label} className={`${INPUT} max-w-xs`} autoComplete="off" />
  );
}
