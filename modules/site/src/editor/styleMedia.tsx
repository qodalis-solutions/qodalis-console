import MediaPicker from '../pickers/MediaPicker';

export interface StyleMediaProps {
  siteId: string;
  id: string;
  label: string;
  /** The media id of the style, or null. */
  value: string | null;
  /** The new media id, or null when it is removed. */
  onChange: (id: string | null) => void;
  disabled?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

/** The media control of a style key (`kind: 'media'`). The one place the Style tab uses the site's media picker, so it can be swapped. */
export default function StyleMedia(props: StyleMediaProps) {
  return <MediaPicker {...props} />;
}
