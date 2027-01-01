let provided: Promise<void> | undefined;

/**
 * Provides the shared runtime (React and the kit, for the modules built with `@qodalis/console-kit/vite`) once, before
 * the first module's code is imported. It is built on first use, in its own chunk, so the Console's entry does not grow
 * by the kit's unused parts. A failure is not kept: the next module load tries again.
 */
export function ensureRuntime(): Promise<void> {
  provided ??= import('./provide')
    .then(({ provideRuntime }) => provideRuntime())
    .catch((error) => {
      provided = undefined;
      throw error;
    });
  return provided;
}
