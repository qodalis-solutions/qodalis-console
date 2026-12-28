import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { generateSecret, type GenerateOptions } from '@qodalis/console-kit';
import { consoleKitApi } from '../../../api/kitApi';
import { useI18n } from '../../../i18n';
import { vaultError } from './vaultError';
import { useVaultErrorText } from './useVaultErrorText';

const BUTTON = 'px-3 py-1.5 text-xs rounded-lg bg-control hover:bg-control-hover text-text transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const PRIMARY = 'px-3 py-1.5 text-xs font-medium rounded-lg bg-primary text-on-primary hover:bg-primary-hover transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const FIELD = 'px-2 py-1 text-sm bg-field border border-field-border rounded-lg text-text focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary';

export const GENERATE_KINDS = ['password', 'token', 'hex', 'base64', 'uuid', 'passphrase'] as const;
export type GenerateKind = (typeof GENERATE_KINDS)[number];

/** The options the generator starts with: 24 characters of all four classes. */
export const DEFAULT_GENERATE: GenerateOptions = { kind: 'password', length: 24, upper: true, lower: true, digits: true, symbols: true, excludeAmbiguous: false };

/** The options of a kind: only what the kind uses is sent. */
export function optionsFor(kind: GenerateKind, previous: GenerateOptions): GenerateOptions {
  switch (kind) {
    case 'password': return { kind, length: previous.kind === 'password' ? previous.length : 24, upper: previous.upper ?? true, lower: previous.lower ?? true, digits: previous.digits ?? true, symbols: previous.symbols ?? true, excludeAmbiguous: previous.excludeAmbiguous ?? false };
    case 'token': case 'hex': case 'base64': return { kind, length: previous.kind === kind ? previous.length : 32 };
    case 'passphrase': return { kind, words: previous.words ?? 5 };
    default: return { kind };
  }
}

/** How strong a value is, in words, by its entropy in bits. */
export function strengthOf(bits: number): 'weak' | 'fair' | 'good' | 'strong' | 'veryStrong' {
  return bits < 40 ? 'weak' : bits < 60 ? 'fair' : bits < 80 ? 'good' : bits < 128 ? 'strong' : 'veryStrong';
}

const CLASSES = ['upper', 'lower', 'digits', 'symbols'] as const;
const CLASS_LABEL = { upper: 'vault.genUpper', lower: 'vault.genLower', digits: 'vault.genDigits', symbols: 'vault.genSymbols' } as const;

/** The controls of the generator: kind, length or words, the four classes and "exclude look-alike characters". */
export function GeneratorOptions({ value, onChange }: { value: GenerateOptions; onChange: (next: GenerateOptions) => void }) {
  const { t } = useI18n();
  const id = useId();
  const on = CLASSES.filter(c => value[c] !== false);
  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-end gap-4">
        <label className="space-y-1">
          <span className="block text-muted">{t('vault.genKind')}</span>
          <select className={FIELD} value={value.kind} onChange={e => onChange(optionsFor(e.target.value as GenerateKind, value))}>
            {GENERATE_KINDS.map(kind => <option key={kind} value={kind}>{t(`vault.genKind_${kind}`)}</option>)}
          </select>
        </label>
        {value.length !== undefined && (
          <label htmlFor={`${id}-len`} className="space-y-1 min-w-[10rem]">
            <span className="block text-muted">{value.kind === 'password' ? t('vault.genLength') : t('vault.genBytes')}</span>
            <span className="flex items-center gap-2">
              <input id={`${id}-len`} type="range" min={value.kind === 'password' ? 8 : 16} max={128} value={value.length} onChange={e => onChange({ ...value, length: Number(e.target.value) })} className="flex-1 accent-primary" />
              <output htmlFor={`${id}-len`} className="w-8 text-right tabular-nums text-text">{value.length}</output>
            </span>
          </label>
        )}
        {value.words !== undefined && (
          <label htmlFor={`${id}-words`} className="space-y-1 min-w-[10rem]">
            <span className="block text-muted">{t('vault.genWords')}</span>
            <span className="flex items-center gap-2">
              <input id={`${id}-words`} type="range" min={3} max={12} value={value.words} onChange={e => onChange({ ...value, words: Number(e.target.value) })} className="flex-1 accent-primary" />
              <output htmlFor={`${id}-words`} className="w-6 text-right tabular-nums text-text">{value.words}</output>
            </span>
          </label>
        )}
      </div>
      {value.kind === 'password' && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {CLASSES.map(name => (
            <label key={name} className="inline-flex items-center gap-1.5 text-text">
              <input type="checkbox" className="accent-primary" checked={value[name] !== false} disabled={value[name] !== false && on.length === 1} onChange={e => onChange({ ...value, [name]: e.target.checked })} />
              {t(CLASS_LABEL[name])}
            </label>
          ))}
          <label className="inline-flex items-center gap-1.5 text-text">
            <input type="checkbox" className="accent-primary" checked={value.excludeAmbiguous === true} onChange={e => onChange({ ...value, excludeAmbiguous: e.target.checked })} />
            {t('vault.genAmbiguous')}
          </label>
        </div>
      )}
    </div>
  );
}

/**
 * A generator for a value: the options, the value the server made (masked, with show and hide), its strength in words and
 * bits, Regenerate and Use. A first value is asked for when it opens. The value is made on the server; it lives only in this
 * component until it is used.
 */
export function Generator({ initial, onUse, onClose }: { initial?: Partial<GenerateOptions>; onUse: (value: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const errorText = useVaultErrorText();
  const [options, setOptions] = useState<GenerateOptions>({ ...DEFAULT_GENERATE, ...initial });
  const [made, setMade] = useState<{ value: string; bits: number } | null>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const optionsRef = useRef(options);
  useEffect(() => { optionsRef.current = options; });
  const ticket = useRef(0);

  const run = useCallback(async () => {
    const mine = ++ticket.current;
    await Promise.resolve();
    if (mine !== ticket.current) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await generateSecret(consoleKitApi, optionsRef.current);
      if (mine === ticket.current) { setMade({ value: answer.value, bits: answer.entropyBits }); setVisible(false); }
    } catch (e) {
      if (mine === ticket.current) setError(errorText(vaultError(e)));
    } finally {
      if (mine === ticket.current) setBusy(false);
    }
    // `errorText` follows the language only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void run(); }, [run]);
  useEffect(() => () => { ticket.current++; }, []);

  const strength = made ? strengthOf(made.bits) : null;
  return (
    <div role="group" aria-label={t('vault.generator')} className="space-y-3 rounded-lg border border-border bg-surface p-3">
      <GeneratorOptions value={options} onChange={setOptions} />
      <div className="flex flex-wrap items-center gap-2">
        <code aria-label={t('vault.generatedValue')} className="flex-1 min-w-0 break-all font-mono text-xs text-heading bg-control border border-border rounded px-2 py-1.5 select-all">
          {made ? (visible ? made.value : '••••••••••••••••') : '…'}
        </code>
        <button type="button" className={BUTTON} disabled={!made} onClick={() => setVisible(v => !v)}>{visible ? t('vault.hideGenerated') : t('vault.showGenerated')}</button>
      </div>
      <p role="status" className="text-xs text-muted">{made && strength ? `${t(`vault.strength_${strength}`)} (${t('vault.bits', { count: Math.round(made.bits) })})` : ''}</p>
      {error && <p role="alert" className="text-xs text-error break-words">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BUTTON} onClick={onClose}>{t('secrets.cancel')}</button>
        <button type="button" className={BUTTON} disabled={busy} onClick={() => void run()}>{t('vault.regenerate')}</button>
        <button type="button" className={PRIMARY} disabled={!made} onClick={() => made && onUse(made.value)}>{t('vault.use')}</button>
      </div>
    </div>
  );
}
