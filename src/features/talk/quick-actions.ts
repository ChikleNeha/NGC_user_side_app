import { create } from 'zustand';

interface TalkQuickActionsState {
  /** Set by the navbar "Talk to a person" button; the Talk screen sends it and clears it. */
  pendingHuman: boolean;
  /** True while the Talk screen cannot send a hand-off (busy, offline or rate limited). */
  humanDisabled: boolean;
  requestHuman: () => void;
  consumeHuman: () => void;
  setHumanDisabled: (value: boolean) => void;
}

/** Bridges the shared navbar action to the Talk screen, which owns the conversation. */
export const useTalkQuickActions = create<TalkQuickActionsState>((set) => ({
  pendingHuman: false,
  humanDisabled: false,
  requestHuman: () => set({ pendingHuman: true }),
  consumeHuman: () => set({ pendingHuman: false }),
  setHumanDisabled: (humanDisabled) => set({ humanDisabled }),
}));

/** Resets the bridge between tests. */
export function resetTalkQuickActions(): void {
  useTalkQuickActions.setState({ pendingHuman: false, humanDisabled: false });
}
