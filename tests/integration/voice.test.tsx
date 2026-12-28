import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { useAccessibility } from '@/lib/device/accessibility';
import { usePreferences } from '@/lib/device/preferences';
import { speech } from '@/lib/speech/tts';
import { resetMockBackend } from '@/mocks/handlers';
import { server } from '@/mocks/server';

const PHONE = '9876543210';
const CODE = '123456';
const PROBLEM_TEXT = 'The water tap in our lane has been dry for three days.';
const TALK_PAGE = '[data-slot="talk-page"]';

type User = ReturnType<typeof userEvent.setup>;

/** Minimal stand-in for the browser SpeechRecognition (Chrome / Android shape). */
class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  onstart: (() => void) | null = null;
  starts = 0;
  stops = 0;
  aborts = 0;

  constructor() {
    FakeRecognition.instances.push(this);
  }

  start(): void {
    this.starts += 1;
  }

  stop(): void {
    this.stops += 1;
  }

  abort(): void {
    this.aborts += 1;
  }

  emitResult(entries: Array<[text: string, isFinal: boolean]>): void {
    const results = entries.map(([text, isFinal]) => ({
      isFinal,
      length: 1,
      0: { transcript: text },
    }));
    this.onresult?.({
      resultIndex: 0,
      results: Object.assign(results, { length: results.length }),
    });
  }

  emitError(error: string): void {
    this.onerror?.({ error });
  }
}

interface FakeUtterance {
  text: string;
  lang: string;
  voice: unknown;
  onend: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
}

interface FakeSynthOptions {
  /** When false, utterances stay "speaking" until something cancels them. */
  autoEnd?: boolean;
  /** Simulates blocked autoplay: every utterance fails until the test flips this to false. */
  failSpeak?: boolean;
  voices?: Array<{ name: string; lang: string; voiceURI: string }>;
}

function installSynth(options: FakeSynthOptions = {}) {
  let cancelled = 0;
  const utterances: FakeUtterance[] = [];
  const voiceList = options.voices ?? [
    { name: 'English India', lang: 'en-IN', voiceURI: 'en-in' },
    { name: 'हिन्दी भारत', lang: 'hi-IN', voiceURI: 'hi-in' },
    { name: 'मराठी भारत', lang: 'mr-IN', voiceURI: 'mr-in' },
  ];
  const synth = {
    getVoices: () => voiceList,
    speak(utterance: FakeUtterance) {
      utterances.push(utterance);
      if (options.failSpeak) {
        queueMicrotask(() => utterance.onerror?.({ error: 'not-allowed' }));
      } else if (options.autoEnd !== false) {
        queueMicrotask(() => utterance.onend?.());
      }
    },
    cancel() {
      cancelled += 1;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    writable: true,
    value: synth,
  });
  class FakeUtteranceClass implements FakeUtterance {
    lang = '';
    voice: unknown = null;
    onend: (() => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    constructor(public text: string) {}
  }
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtteranceClass);
  return { utterances, cancelled: () => cancelled };
}

function installRecognition(): void {
  Object.defineProperty(window, 'SpeechRecognition', {
    configurable: true,
    writable: true,
    value: FakeRecognition,
  });
}

function renderApp(path = '/signin', options: { strict?: boolean } = {}) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  );
  return render(options.strict ? <StrictMode>{tree}</StrictMode> : tree);
}

async function renderSignedIn(options: { strict?: boolean } = {}) {
  const user = userEvent.setup();
  renderApp('/signin', options);
  await user.type(await screen.findByLabelText('Mobile number'), PHONE);
  await user.click(screen.getByRole('button', { name: 'Send code' }));
  await user.type(await screen.findByLabelText('Six-digit code'), CODE);
  await user.click(screen.getByRole('button', { name: 'Verify' }));
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Tell us what happened' }),
  ).toBeInTheDocument();
  return user;
}

function talkState(): string | null {
  return document.querySelector(TALK_PAGE)?.getAttribute('data-voice-state') ?? null;
}

/** The single mic button: under the sphere in voice view, in the composer in chat view. */
function micButton(): HTMLButtonElement {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="mic-button"]')];
  const button = buttons.at(-1);
  if (!button) throw new Error('mic button not rendered');
  return button;
}

/** Waits for the automatic intro to finish, then forgets its utterances for reply counts. */
async function finishIntro(synth: { utterances: FakeUtterance[] }): Promise<void> {
  // Wait for the automatic intro to actually start (it is delayed after first paint) and end.
  await waitFor(() => expect(synth.utterances.length).toBeGreaterThanOrEqual(1), {
    timeout: 4000,
  });
  await waitFor(() => expect(document.querySelector('[data-slot="voice-intro"]')).toBeNull(), {
    timeout: 4000,
  });
  await waitFor(() => expect(talkState()).toBe('idle'));
  synth.utterances.length = 0;
}

async function startListening(user: User): Promise<FakeRecognition> {
  await user.click(micButton());
  const notice = await screen.findByRole('region', { name: 'Before you speak' });
  await user.click(within(notice).getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(talkState()).toBe('listening'));
  const instance = FakeRecognition.instances.at(-1);
  if (!instance) throw new Error('recognition did not start');
  return instance;
}

/** Speaks one final phrase, waits for the silence timer (1.5 s) and the stop fallback. */
async function recordPhrase(instance: FakeRecognition, text: string): Promise<void> {
  act(() => {
    instance.emitResult([[text, true]]);
  });
  expect(await screen.findByText('Is this right?', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(document.querySelector('[data-slot="voice-review-text"]')?.textContent).toBe(text);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() => {
  FakeRecognition.instances = [];
  resetMockBackend();
  usePreferences.setState({ language: 'en', languageChosen: true });
});
afterEach(() => {
  cleanup();
  speech.stop();
  server.resetHandlers();
  Reflect.deleteProperty(window, 'SpeechRecognition');
  Reflect.deleteProperty(window, 'webkitSpeechRecognition');
  Reflect.deleteProperty(window, 'speechSynthesis');
  vi.unstubAllGlobals();
});
afterAll(() => server.close());

describe('voice input: unsupported browsers', () => {
  it('hides the mic, says voice typing is unavailable, and typing still works', async () => {
    const user = await renderSignedIn();

    expect(document.querySelector('[data-slot="mic-button"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Speak your complaint' })).not.toBeInTheDocument();
    expect(document.querySelector('[data-slot="voice-notice"]')?.textContent).toMatch(
      /Voice typing isn’t available in this browser/,
    );
    // The decorative sphere placeholder stays on the home screen.
    expect(document.querySelector('[data-slot="sphere-placeholder"]')).toBeInTheDocument();

    const field = document.querySelector<HTMLTextAreaElement>('[data-slot="composer-input"]')!;
    await user.type(field, PROBLEM_TEXT);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
  });
});

describe('voice input: recording, review and auto-send', () => {
  it('shows the first-use notice, transcribes, reviews, auto-sends after 3 s and files by voice', async () => {
    installRecognition();
    const user = await renderSignedIn();

    const home = document.querySelector<HTMLElement>('[data-slot="talk-home"]')!;
    expect(within(home).getByRole('button', { name: 'Tap to speak' })).toBeInTheDocument();
    expect(within(home).getByText('Tap the mic and speak, or type below.')).toBeInTheDocument();

    // First tap shows the notice; nothing is recorded yet.
    await user.click(within(home).getByRole('button', { name: 'Tap to speak' }));
    expect(await screen.findByRole('region', { name: 'Before you speak' })).toBeInTheDocument();
    expect(FakeRecognition.instances).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(talkState()).toBe('listening'));
    expect(FakeRecognition.instances).toHaveLength(1);
    const instance = FakeRecognition.instances[0]!;
    expect(instance.lang).toBe('en-IN');
    expect(instance.starts).toBe(1);
    expect(window.localStorage.getItem('cc.voice.notice')).toBe('seen');
    expect(within(home).getByRole('status').textContent).toMatch(/Listening/);
    expect(document.querySelector('[data-slot="sphere"]')?.getAttribute('data-state')).toBe(
      'listening',
    );

    // Interim results are shown live while listening.
    act(() => {
      instance.emitResult([['The water tap', false]]);
    });
    expect(document.querySelector('[data-slot="voice-transcript"]')?.textContent).toBe(
      'The water tap',
    );

    // Final text, then 1.5 s of silence moves it to review.
    act(() => {
      instance.emitResult([[PROBLEM_TEXT, true]]);
    });
    expect(await screen.findByText('Is this right?', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(instance.stops).toBeGreaterThanOrEqual(1);
    const review = document.querySelector<HTMLElement>('[data-slot="voice-review"]')!;
    expect(within(review).getByText(PROBLEM_TEXT)).toBeInTheDocument();
    expect(within(review).getByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(within(review).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    const countdown = within(review).getByText(/Sending in \d seconds?\. Tap anywhere to stop\./);
    expect(countdown).toBeInTheDocument();

    // No touch or key: 3 s later the transcript is sent by itself.
    expect(
      await screen.findByText('Which taluka and locality is this?', {}, { timeout: 6000 }),
    ).toBeInTheDocument();
    expect(document.querySelector('[data-slot="user-message"]')?.textContent).toBe(PROBLEM_TEXT);
    expect(document.querySelector('[data-slot="voice-review"]')).toBeNull();

    // Awaiting clarification reopens the mic in the voice loop.
    await waitFor(() => expect(FakeRecognition.instances).toHaveLength(2));
    await waitFor(() => expect(talkState()).toBe('listening'));
  });

  it('cancels auto-send on any key or touch, and Send still works', async () => {
    installRecognition();
    const user = await renderSignedIn();
    const instance = await startListening(user);
    await recordPhrase(instance, PROBLEM_TEXT);

    expect(document.querySelector('[data-slot="voice-autosend"]')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    await waitFor(() => expect(document.querySelector('[data-slot="voice-autosend"]')).toBeNull());

    // The 3 s window passes without sending.
    await sleep(3300);
    expect(document.querySelector('[data-slot="user-message"]')).toBeNull();
    expect(document.querySelector('[data-slot="voice-review"]')).toBeInTheDocument();

    const review = document.querySelector<HTMLElement>('[data-slot="voice-review"]')!;
    await user.click(within(review).getByRole('button', { name: 'Send' }));
    expect(
      await screen.findByText('Which taluka and locality is this?', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(document.querySelector('[data-slot="user-message"]')?.textContent).toBe(PROBLEM_TEXT);
  });

  it('Edit moves the transcript into the composer, focuses it and disarms auto-send', async () => {
    installRecognition();
    const user = await renderSignedIn();
    const instance = await startListening(user);
    await recordPhrase(instance, PROBLEM_TEXT);

    const review = document.querySelector<HTMLElement>('[data-slot="voice-review"]')!;
    await user.click(within(review).getByRole('button', { name: 'Edit' }));

    const composer = document.querySelector<HTMLTextAreaElement>('[data-slot="composer-input"]')!;
    expect(composer.value).toBe(PROBLEM_TEXT);
    expect(document.querySelector('[data-slot="voice-review"]')).toBeNull();
    expect(talkState()).toBe('idle');
    await waitFor(() => expect(document.activeElement).toBe(composer));

    await sleep(3200);
    expect(document.querySelector('[data-slot="user-message"]')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
  });

  it.each([
    ['largerText', 'larger text'],
    ['switchScanning', 'switch scanning'],
  ] as const)('never auto-sends while %s is on (%s)', async (pref, _label) => {
    useAccessibility.setState({ [pref]: true });
    installRecognition();
    const user = await renderSignedIn();
    const instance = await startListening(user);
    await recordPhrase(instance, PROBLEM_TEXT);

    expect(document.querySelector('[data-slot="voice-autosend"]')).toBeNull();
    await sleep(3300);
    expect(document.querySelector('[data-slot="user-message"]')).toBeNull();
    expect(document.querySelector('[data-slot="voice-review"]')).toBeInTheDocument();
  });

  it('shows the notice once: later recordings start without it', async () => {
    installRecognition();
    const user = await renderSignedIn();
    const first = await startListening(user);
    await recordPhrase(first, PROBLEM_TEXT);
    const review = document.querySelector<HTMLElement>('[data-slot="voice-review"]')!;
    await user.click(within(review).getByRole('button', { name: 'Edit' }));

    await user.click(micButton());
    await waitFor(() => expect(talkState()).toBe('listening'));
    expect(screen.queryByRole('region', { name: 'Before you speak' })).not.toBeInTheDocument();
    expect(FakeRecognition.instances).toHaveLength(2);
  });
});

describe('voice input: error handling', () => {
  it('explains a blocked microphone and keeps typing available', async () => {
    installRecognition();
    const user = await renderSignedIn();
    await user.click(micButton());
    const notice = await screen.findByRole('region', { name: 'Before you speak' });
    await user.click(within(notice).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(talkState()).toBe('listening'));

    act(() => {
      FakeRecognition.instances[0]!.emitError('not-allowed');
    });
    await waitFor(() => expect(talkState()).toBe('error'), { timeout: 3000 });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Microphone access is blocked/);
    // No restart after a permission denial.
    expect(FakeRecognition.instances).toHaveLength(1);

    // Typing remains ready.
    const composer = document.querySelector<HTMLTextAreaElement>('[data-slot="composer-input"]')!;
    await user.type(composer, 'Hello');
    expect(composer.value).toBe('Hello');
  });

  it('does not restart on no-speech and tells the citizen nothing was heard', async () => {
    installRecognition();
    const user = await renderSignedIn();
    const instance = await startListening(user);
    act(() => {
      instance.emitError('no-speech');
    });
    await waitFor(() => expect(talkState()).toBe('error'), { timeout: 3000 });
    expect(FakeRecognition.instances).toHaveLength(1);
    expect(document.querySelector('[data-slot="voice-notice"]')?.textContent).toMatch(
      /I didn’t hear anything/,
    );
  });
});

describe('spoken replies', () => {
  it('speaks replies, reopens the mic after a clarification, and waits for a button at confirmation', async () => {
    installRecognition();
    const synth = installSynth();
    const user = await renderSignedIn();
    await finishIntro(synth);

    // Spoken replies are on by default; the navbar speaker control reflects that.
    expect(useAccessibility.getState().spokenReplies).toBe(true);
    expect(screen.getAllByRole('button', { name: 'Spoken replies' })[0]).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const first = await startListening(user);
    await recordPhrase(first, PROBLEM_TEXT);
    const review = document.querySelector<HTMLElement>('[data-slot="voice-review"]')!;
    await user.click(within(review).getByRole('button', { name: 'Send' }));

    // The reply is shown and spoken with the matching voice.
    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
    await waitFor(() => expect(synth.utterances).toHaveLength(1));
    expect(synth.utterances[0]!.text).toBe('Which taluka and locality is this?');
    expect(synth.utterances[0]!.lang).toBe('en-IN');

    // awaiting_clarification: the mic reopens on its own after the reply is spoken.
    await waitFor(() => expect(talkState()).toBe('listening'));
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(FakeRecognition.instances[1]!.starts).toBe(1);

    // Pick the locality suggestion: the assistant moves to awaiting_confirmation.
    await user.click(screen.getByRole('button', { name: 'Haveli, Kondhwa' }));
    expect(
      await screen.findByText('Please check what I have and confirm if it is right.'),
    ).toBeInTheDocument();
    expect(document.querySelector('[data-slot="confirmation-card"]')).toBeInTheDocument();

    // The confirmation prompt is spoken, but the mic stays closed until a button is pressed.
    await waitFor(() => expect(synth.utterances).toHaveLength(2), { timeout: 4000 });
    expect(synth.utterances[1]!.text).toBe('Please check what I have and confirm if it is right.');
    await waitFor(() => expect(talkState()).toBe('idle'), { timeout: 4000 });
    await sleep(300);
    expect(talkState()).toBe('idle');
    expect(FakeRecognition.instances).toHaveLength(2);
  });

  it('Stop pauses speech, Repeat speaks again, and tapping the mic while speaking listens', async () => {
    installRecognition();
    const synth = installSynth({ autoEnd: false });
    const user = await renderSignedIn();

    // The automatic intro is speaking first; Stop pauses it and clears it from the count.
    await waitFor(() => expect(synth.utterances).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(talkState()).toBe('paused'));
    synth.utterances.length = 0;

    // Spoken replies are on by default, so replies are read after sending.
    const first = await startListening(user);
    await recordPhrase(first, PROBLEM_TEXT);
    const review = document.querySelector<HTMLElement>('[data-slot="voice-review"]')!;
    await user.click(within(review).getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(talkState()).toBe('speaking'));
    expect(synth.utterances).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(talkState()).toBe('paused'));
    expect(document.querySelector('[data-slot="sphere"]')?.getAttribute('data-state')).toBe(
      'paused',
    );
    expect(document.querySelector('[data-slot="sphere-stage"]')?.textContent).toMatch(/Paused/);

    await user.click(screen.getByRole('button', { name: 'Repeat' }));
    await waitFor(() => expect(talkState()).toBe('speaking'));
    expect(synth.utterances).toHaveLength(2);
    expect(synth.utterances[1]!.text).toBe('Which taluka and locality is this?');

    const cancelsBefore = synth.cancelled();
    await user.click(micButton());
    await waitFor(() => expect(talkState()).toBe('listening'));
    expect(synth.cancelled()).toBeGreaterThan(cancelsBefore);
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(FakeRecognition.instances[1]!.starts).toBe(1);
  });

  it('never sends the transcript or the reply to the TTS proxy in dev mode', async () => {
    installRecognition();
    const synth = installSynth();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const user = await renderSignedIn();
    await finishIntro(synth);

    const first = await startListening(user);
    await recordPhrase(first, PROBLEM_TEXT);
    const review = document.querySelector<HTMLElement>('[data-slot="voice-review"]')!;
    await user.click(within(review).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(synth.utterances.length).toBeGreaterThanOrEqual(1));

    const ttsCalls = fetchSpy.mock.calls.filter((call) =>
      String((call as unknown[])[0]).includes('/api/tts'),
    );
    expect(ttsCalls).toHaveLength(0);
  });
});

describe('voice input under StrictMode', () => {
  it('records and stops on a second mic tap despite the development double-mount', async () => {
    installRecognition();
    const user = await renderSignedIn({ strict: true });
    const instance = await startListening(user);
    expect(instance.starts).toBe(1);

    act(() => {
      instance.emitResult([['The water tap has been dry for three days', true]]);
    });
    expect(document.querySelector('[data-slot="voice-transcript"]')?.textContent).toBe(
      'The water tap has been dry for three days',
    );

    // The second tap must stop the session and move the text to review.
    await user.click(micButton());
    await waitFor(() => expect(talkState()).toBe('review'), { timeout: 3000 });
    expect(document.querySelector('[data-slot="voice-review-text"]')?.textContent).toBe(
      'The water tap has been dry for three days',
    );
  });
});

describe('sphere view, intro and chat transition', () => {
  it('plays the intro automatically, shows subtitles, and keeps the mic outside the sphere', async () => {
    installRecognition();
    const synth = installSynth({ autoEnd: false });
    const user = await renderSignedIn();

    await waitFor(() => expect(synth.utterances).toHaveLength(1));
    const intro = synth.utterances[0]!;
    expect(intro.text).toMatch(/^I’m here to help you report a problem/);
    expect(intro.lang).toBe('en-IN');
    expect(document.querySelector('[data-slot="voice-intro"]')?.textContent).toBe(intro.text);

    const sphere = document.querySelector<HTMLButtonElement>('[data-slot="sphere"]')!;
    const mic = micButton();
    expect(sphere).toBeInTheDocument();
    expect(sphere.contains(mic)).toBe(false);
    expect(sphere.querySelector('svg')).toBeNull();
    expect(sphere.getAttribute('data-state')).toBe('speaking');
    expect(document.querySelector('[data-slot="talk-home"]')?.getAttribute('data-view')).toBe(
      'voice',
    );

    // Clicking the sphere stops the intro, asks for the first-use confirmation and listens.
    await user.click(sphere);
    const notice = await screen.findByRole('region', { name: 'Before you speak' });
    expect(synth.cancelled()).toBeGreaterThanOrEqual(1);
    await user.click(within(notice).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(talkState()).toBe('listening'));
    expect(document.querySelector('[data-slot="sphere"]')).toBe(sphere);
    expect(sphere.getAttribute('data-state')).toBe('listening');
    expect(document.querySelector('[data-slot="talk-home"]')).toBeInTheDocument();
    expect(document.querySelector('[data-slot="conversation"]')).toBeNull();
    expect(FakeRecognition.instances).toHaveLength(1);
  });

  it('offers Play intro when autoplay is blocked, then speaks on a tap', async () => {
    const options = { failSpeak: true };
    const synth = installSynth(options);
    const user = await renderSignedIn();

    const play = await screen.findByRole('button', { name: 'Play intro' });
    expect(document.querySelector('[data-slot="voice-intro"]')?.textContent).toMatch(
      /^I’m here to help you report a problem/,
    );
    expect(talkState()).toBe('idle');

    options.failSpeak = false;
    synth.utterances.length = 0;
    await user.click(play);
    await waitFor(() => expect(synth.utterances).toHaveLength(1));
    expect(synth.utterances[0]!.text).toMatch(/^I’m here to help you report a problem/);
    await waitFor(() => expect(document.querySelector('[data-slot="voice-intro"]')).toBeNull());
    await waitFor(() => expect(talkState()).toBe('idle'));
  });

  it('plays a blocked intro automatically on the first gesture outside the speaking controls', async () => {
    const options = { failSpeak: true };
    const synth = installSynth(options);
    const user = await renderSignedIn();
    await screen.findByRole('button', { name: 'Play intro' });
    options.failSpeak = false;
    synth.utterances.length = 0;

    await user.click(screen.getByRole('heading', { name: 'Tell us what happened' }));
    await waitFor(() => expect(synth.utterances).toHaveLength(1));
    expect(synth.utterances[0]!.text).toMatch(/^I’m here to help you report a problem/);
  });

  it('never replays the intro when autoplay was blocked and the citizen taps the mic', async () => {
    installRecognition();
    const synth = installSynth({ failSpeak: true });
    const user = await renderSignedIn();
    await screen.findByRole('button', { name: 'Play intro' });
    const attempt = synth.utterances.length;

    await user.click(micButton());
    const notice = await screen.findByRole('region', { name: 'Before you speak' });
    await user.click(within(notice).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(talkState()).toBe('listening'));
    expect(synth.utterances).toHaveLength(attempt);
    expect(document.querySelector('[data-slot="voice-intro-play"]')).toBeNull();
  });

  it('shrinks the sphere when the keyboard opens, keeps it with the conversation after send, and returns it to listening from the mic', async () => {
    installRecognition();
    const user = await renderSignedIn();

    const sphere = () => document.querySelector('[data-slot="sphere-stage"]')!;
    expect(sphere().classList.contains('voice-sphere-stage--compact')).toBe(false);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).toBeInTheDocument();

    const field = document.querySelector<HTMLTextAreaElement>('[data-slot="composer-input"]')!;
    await user.type(field, PROBLEM_TEXT);
    // The keyboard is open: the sphere shrinks to 96 px and the home heading steps aside.
    expect(document.querySelector('[data-slot="talk-home"]')).toBeInTheDocument();
    expect(document.querySelector('[data-slot="sphere"]')).toBeInTheDocument();
    expect(sphere().classList.contains('voice-sphere-stage--compact')).toBe(true);
    expect(
      screen.queryByRole('heading', { level: 1, name: 'Tell us what happened' }),
    ).not.toBeInTheDocument();
    // Nothing has been sent yet, so there is no conversation log.
    expect(document.querySelector('[data-slot="conversation"]')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
    await waitFor(() =>
      expect(document.querySelector('[data-slot="conversation"]')).toBeInTheDocument(),
    );
    // One Talk screen: the compact sphere stays above the conversation.
    expect(document.querySelector('[data-slot="talk-home"]')).toBeInTheDocument();
    expect(document.querySelector('[data-slot="sphere"]')).toBeInTheDocument();
    expect(sphere().classList.contains('voice-sphere-stage--compact')).toBe(true);
    expect(
      document.querySelector('[data-slot="conversation"] [data-slot="user-message"]')?.textContent,
    ).toBe(PROBLEM_TEXT);

    // The composer's mic starts listening; the compact sphere shows it alongside the thread.
    await user.click(micButton());
    const notice = await screen.findByRole('region', { name: 'Before you speak' });
    await user.click(within(notice).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(talkState()).toBe('listening'));
    expect(document.querySelector('[data-slot="conversation"]')).toBeInTheDocument();
    expect(document.querySelector('[data-slot="sphere"]')?.getAttribute('data-state')).toBe(
      'listening',
    );
  });
});

describe('confirmation card: Read it to me', () => {
  it('reads the summary with the browser voice and never calls the proxy', async () => {
    const synth = installSynth();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const user = await renderSignedIn();
    await finishIntro(synth);

    // Silence automatic replies so the only speech comes from the "Read it to me" button.
    await user.click(screen.getAllByRole('button', { name: 'Spoken replies' })[0]!);
    expect(useAccessibility.getState().spokenReplies).toBe(false);
    synth.utterances.length = 0;

    const field = document.querySelector<HTMLTextAreaElement>('[data-slot="composer-input"]')!;
    await user.type(field, PROBLEM_TEXT);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Which taluka and locality is this?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Haveli, Kondhwa' }));
    expect(
      await screen.findByText('Please check what I have and confirm if it is right.'),
    ).toBeInTheDocument();

    const card = document.querySelector<HTMLElement>('[data-slot="confirmation-card"]')!;
    const readButton = within(card).getByRole('button', { name: 'Read it to me' });
    expect(readButton).toBeEnabled();
    await user.click(readButton);

    await waitFor(() =>
      expect(synth.utterances.map((utterance) => utterance.text).join(' ')).toBe(
        `Complaint: ${PROBLEM_TEXT} Taluka: Haveli Locality: Kondhwa`,
      ),
    );
    for (const utterance of synth.utterances) expect(utterance.lang).toBe('en-IN');

    const ttsCalls = fetchSpy.mock.calls.filter((call) =>
      String((call as unknown[])[0]).includes('/api/tts'),
    );
    expect(ttsCalls).toHaveLength(0);
  });
});
