import type { LinkValue } from '../api';

/** Picks a link: a page of the site or an address (stub: replaced by its implementation; the props are the contract). */
export interface LinkPickerProps {
  siteId: string;
  /** `{ type: 'page', pageId }`, `{ type: 'url', url }` or null (no link). */
  value: LinkValue | null;
  onChange: (value: LinkValue | null) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}
export default function LinkPicker(props: LinkPickerProps) {
  void props;
  return null;
}
