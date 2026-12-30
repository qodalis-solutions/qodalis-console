import type { StarterId } from './starters';

const BAR = 'rounded-sm bg-subtle/40';
const ACCENT = 'rounded-sm bg-primary/70';
const BLOCK = 'rounded bg-subtle/25';

/** A schematic picture of what a starter makes (pure CSS wireframes; decorative). */
export default function StarterThumb({ id }: { id: StarterId }) {
  return (
    <div aria-hidden="true" className="flex h-24 w-full flex-col gap-1.5 overflow-hidden rounded-lg border border-border bg-surface-solid p-2">
      {id === 'blank' && (
        <div className="flex flex-1 items-center justify-center rounded border border-dashed border-subtle/60">
          <span className="h-5 w-0.5 rounded bg-subtle/60" /><span className="-ml-0.5 h-0.5 w-5 rounded bg-subtle/60" />
        </div>
      )}
      {id === 'landing' && (
        <>
          <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded bg-primary/15">
            <span className={`h-1.5 w-2/3 ${BAR}`} /><span className={`h-1 w-1/2 ${BAR}`} /><span className={`mt-0.5 h-2 w-10 ${ACCENT}`} />
          </div>
          <div className="grid h-7 grid-cols-3 gap-1.5"><span className={BLOCK} /><span className={BLOCK} /><span className={BLOCK} /></div>
          <span className={`h-2 w-full ${ACCENT} opacity-60`} />
        </>
      )}
      {id === 'business' && (
        <>
          <div className="flex h-2.5 items-center justify-between"><span className={`h-1.5 w-8 ${ACCENT}`} /><span className="flex gap-1"><span className={`h-1 w-4 ${BAR}`} /><span className={`h-1 w-4 ${BAR}`} /><span className={`h-1 w-4 ${BAR}`} /></span></div>
          <div className="flex h-8 flex-col justify-center gap-1 rounded bg-primary/15 px-2"><span className={`h-1.5 w-1/2 ${BAR}`} /><span className={`h-1 w-1/3 ${BAR}`} /></div>
          <div className="grid flex-1 grid-cols-2 gap-1.5"><span className={BLOCK} /><span className={BLOCK} /></div>
          <span className={`h-1.5 w-full ${BAR} opacity-60`} />
        </>
      )}
      {id === 'blog' && (
        <>
          <div className="flex h-2.5 items-center justify-between"><span className={`h-1.5 w-8 ${ACCENT}`} /><span className={`h-1 w-10 ${BAR}`} /></div>
          <div className={`h-8 ${BLOCK}`} />
          {[0, 1, 2].map(i => (
            <div key={i} className="flex flex-1 items-center gap-1.5"><span className={`h-full min-h-2 w-4 ${BLOCK}`} /><span className="flex flex-1 flex-col gap-0.5"><span className={`h-1 w-3/4 ${BAR}`} /><span className={`h-1 w-1/2 ${BAR} opacity-60`} /></span></div>
          ))}
        </>
      )}
    </div>
  );
}
