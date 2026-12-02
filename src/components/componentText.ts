// Moved to @qodalis/console-kit (kit/); kept so the dashboard's imports stay short.
import { useKitText } from '@qodalis/console-kit';

/** Built-in texts of the shared components (the kit's). */
export function useComponentText() {
  return useKitText().t;
}
