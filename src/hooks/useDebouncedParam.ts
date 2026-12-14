import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

/**
 * A search box kept in the URL (`?q=text`) whose text reaches the URL, and so the server, 300 ms after the last
 * keystroke; typing a new text drops the listed paging params (`page`) so the search starts on the first page.
 * A change of the URL from elsewhere (a link, the back button) replaces the text at once.
 */
export function useDebouncedParam(name: string, resetParams: string[] = ['page']) {
  const [params, setParams] = useSearchParams();
  const value = params.get(name) ?? '';
  const [text, setText] = useState(value);
  // The URL changed from elsewhere (a link, the back button): the text follows at once
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  const resetKey = resetParams.join(',');
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => setParams(prev => {
      const next = new URLSearchParams(prev);
      if (text) next.set(name, text);
      else next.delete(name);
      for (const reset of resetKey ? resetKey.split(',') : []) next.delete(reset);
      return next;
    }, { replace: true }), 300);
    return () => clearTimeout(timer);
  }, [text, value, name, resetKey, setParams]);
  return { text, setText, value };
}
