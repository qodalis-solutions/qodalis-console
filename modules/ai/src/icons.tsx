import type { ReactNode, SVGProps } from 'react';

/** The module's icons: 16 px, drawn with the text colour, hidden from screen readers (the button around them has the name). */
function Icon({ children, ...rest }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...rest}>
      {children}
    </svg>
  );
}
type Props = SVGProps<SVGSVGElement>;

export const HistoryIcon = (p: Props) => <Icon {...p}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 7v5l3 2" /></Icon>;
export const PlusIcon = (p: Props) => <Icon {...p}><path d="M12 5v14" /><path d="M5 12h14" /></Icon>;
export const PaperclipIcon = (p: Props) => <Icon {...p}><path d="m21 12-8.6 8.6a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8.3-8.3" /></Icon>;
export const StopIcon = (p: Props) => <Icon {...p}><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" /></Icon>;
export const SendIcon = (p: Props) => <Icon {...p}><path d="M22 2 11 13" /><path d="m22 2-7 20-4-9-9-4z" /></Icon>;
export const CopyIcon = (p: Props) => <Icon {...p}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></Icon>;
export const CheckIcon = (p: Props) => <Icon {...p}><path d="m5 12 5 5 9-10" /></Icon>;
export const CrossIcon = (p: Props) => <Icon {...p}><path d="M6 6l12 12" /><path d="M18 6 6 18" /></Icon>;
export const PauseIcon = (p: Props) => <Icon {...p}><path d="M9 6v12" /><path d="M15 6v12" /></Icon>;
export const SpinnerIcon = (p: Props) => <Icon {...p} className={`animate-spin motion-reduce:animate-none ${p.className ?? ''}`}><path d="M21 12a9 9 0 1 1-6.2-8.55" /></Icon>;
export const ArrowDownIcon = (p: Props) => <Icon {...p}><path d="M12 5v14" /><path d="m6 13 6 6 6-6" /></Icon>;
export const ChevronIcon = ({ open, ...p }: Props & { open: boolean }) => <Icon {...p}>{open ? <path d="m6 9 6 6 6-6" /> : <path d="m9 6 6 6-6 6" />}</Icon>;
export const SparkleIcon = (p: Props) => <Icon {...p}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15l.7 1.8L21.5 17.5l-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z" /></Icon>;
