/** Picks one form of the site (stub: replaced by its implementation; the props are the contract). */
export interface FormPickerProps {
  siteId: string;
  /** A form id, or null. */
  value: string | null;
  onChange: (id: string | null) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}
export default function FormPicker(props: FormPickerProps) {
  void props;
  return null;
}
