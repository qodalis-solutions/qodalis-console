import type { Ref } from 'react';

/** Picks one uploaded file of the site (stub: replaced by its implementation; the props are the contract). */
export interface MediaPickerProps {
  siteId: string;
  /** A media id, or null. */
  value: string | null;
  onChange: (id: string | null) => void;
  /** The visible label (also the accessible name of the button that opens the picker). */
  label: string;
  /** DOM id of the control (FormField's `htmlFor`). */
  id?: string;
  disabled?: boolean;
  /** Only image types are offered (the default is true; false also offers PDFs). */
  imagesOnly?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  inputRef?: Ref<HTMLButtonElement>;
}
export default function MediaPicker(props: MediaPickerProps) {
  void props;
  return null;
}
