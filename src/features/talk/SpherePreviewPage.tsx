import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { VoiceSphere } from './VoiceSphere';
import type { SphereQuality, SphereState } from './voice-sphere-quality';

const STATES: SphereState[] = ['idle', 'listening', 'thinking', 'speaking', 'paused', 'error'];
const QUALITIES: SphereQuality[] = ['full', 'lite', 'still'];

/**
 * Development-only review page for the voice sphere. It shows one large interactive sphere
 * and a gallery of all six states at the chosen quality tier. It is never part of the
 * production bundle: the route only exists under `import.meta.env.DEV`.
 */
export default function SpherePreviewPage() {
  const { t } = useTranslation();
  const [state, setState] = useState<SphereState>('idle');
  const [quality, setQuality] = useState<SphereQuality>('full');

  const labelFor = (value: SphereState) => t(`talk.voice.sphereState.${value}`);
  const nextState = () => {
    const index = STATES.indexOf(state);
    setState(STATES[(index + 1) % STATES.length]!);
  };

  return (
    <div data-slot="sphere-preview" className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <h1 className="text-h1 text-ink">{t('talk.voice.preview.title')}</h1>
      <p className="mt-2 text-body text-muted">{t('talk.voice.preview.hint')}</p>

      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <fieldset>
          <legend className="text-small font-semibold text-ink">
            {t('talk.voice.preview.statesLabel')}
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {STATES.map((value) => (
              <button
                key={value}
                type="button"
                data-slot="preview-state"
                data-value={value}
                aria-pressed={state === value}
                onClick={() => setState(value)}
                className={`min-h-12 rounded-chip border px-4 text-body transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link ${
                  state === value
                    ? 'border-ink bg-ink text-white'
                    : 'border-line bg-surface text-ink hover:border-ink/35'
                }`}
              >
                {labelFor(value)}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-small font-semibold text-ink">
            {t('talk.voice.preview.qualityLabel')}
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {QUALITIES.map((value) => (
              <button
                key={value}
                type="button"
                data-slot="preview-quality"
                data-value={value}
                aria-pressed={quality === value}
                onClick={() => setQuality(value)}
                className={`min-h-12 rounded-chip border px-4 text-body transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link ${
                  quality === value
                    ? 'border-ink bg-ink text-white'
                    : 'border-line bg-surface text-ink hover:border-ink/35'
                }`}
              >
                {t(`talk.voice.preview.${value}`)}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="mt-8 flex flex-col items-center rounded-card border border-line bg-paper px-4 py-6">
        <VoiceSphere
          state={state}
          level={state === 'speaking' ? 0.72 : undefined}
          quality={quality}
          label={labelFor(state)}
          onPress={nextState}
        />
        <p className="mt-2 text-small text-muted">
          {t('talk.voice.preview.statesLabel')}: {labelFor(state)} ·{' '}
          {t('talk.voice.preview.qualityLabel')}: {t(`talk.voice.preview.${quality}`)}
        </p>
      </div>

      <h2 className="mt-10 text-h2 text-ink">{t('talk.voice.preview.statesLabel')}</h2>
      <div className="sphere-preview-grid mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {STATES.map((value) => (
          <div
            key={value}
            data-slot="preview-card"
            data-state={value}
            className="flex flex-col items-center rounded-card border border-line bg-surface px-2 pt-3 pb-4"
          >
            <VoiceSphere
              state={value}
              level={value === 'speaking' ? 0.72 : undefined}
              quality={quality}
              label={labelFor(value)}
              interactive={false}
            />
            <p className="mt-1 text-center text-small text-muted">{labelFor(value)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
