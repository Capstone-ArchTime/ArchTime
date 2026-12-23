/**
 * Keeps answers in step with questions. Moving along the timeline asks for one pair of commits after another, and the
 * answers come back in any order: only the answer to the last question is let through, an earlier one that arrives late
 * is dropped.
 */
export function lastAsked<T>(put: (value: T) => void) {
  let turn = 0;
  return {
    ask(read: () => Promise<T>) { const mine = ++turn; void read().then(value => { if (mine === turn) put(value); }); },
    stop() { turn++; },
  };
}
