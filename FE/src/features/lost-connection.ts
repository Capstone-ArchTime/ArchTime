/** Asks once more when the connection was lost, which a second request often gets past; a refusal of the server is not asked again. */
export async function onceMoreIfLost<T>(ask: () => Promise<T>, signal: AbortSignal, waitMs = 400): Promise<T> {
  try { return await ask(); } catch (error) {
    if (signal.aborted || !(error instanceof Error && error.cause instanceof TypeError)) throw error;
    await new Promise(resolve => setTimeout(resolve, waitMs));
    signal.throwIfAborted();
    return ask();
  }
}
