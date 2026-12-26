import kit, { extensionScope } from '../src/theme/tailwind-preset.ts';

/** The kit's preset (the dashboard's theme tokens as colors); no preflight: the dashboard has its own base styles. */
export default {
  presets: [kit],
  content: ['./src/**/*.{ts,tsx}', '../src/components/**/*.tsx'],
  corePlugins: { preflight: false },
  // Utilities apply only inside the elements the Console mounts this extension into (EXTENSION_SCOPE and the id the
  // server registers it under, `data-qcli-ext`), so they never override the Console's own classes or another extension's.
  // Change 'example' to the id of your extension; a Console older than the attribute sets the class alone and still matches.
  important: extensionScope('example'),
};
