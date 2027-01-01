import * as React from 'react';
import * as JsxRuntime from 'react/jsx-runtime';
import * as ReactDom from 'react-dom';
import * as ReactDomClient from 'react-dom/client';
import * as Kit from '@qodalis/console-kit';
import { provideConsoleRuntime } from '@qodalis/console-kit';

/** A module's namespace with a `default`, so `import React from 'react'` works in a module whatever the interop. */
function withDefault(namespace: object): Record<string, unknown> {
  const copy = { ...namespace } as Record<string, unknown>;
  if (copy.default === undefined) copy.default = namespace;
  return copy;
}

/**
 * Gives the modules the Console loads its React and its kit (the registry of `provideConsoleRuntime`). This file is its
 * own chunk (`loadRuntime`): it imports the whole kit, which the entry chunk must not carry whole.
 */
export function provideRuntime(): void {
  provideConsoleRuntime({
    react: withDefault(React),
    'react/jsx-runtime': withDefault(JsxRuntime),
    'react-dom': withDefault(ReactDom),
    'react-dom/client': withDefault(ReactDomClient),
    '@qodalis/console-kit': Kit as unknown as Record<string, unknown>,
  });
}
