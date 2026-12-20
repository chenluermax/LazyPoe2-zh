/** Owns the loading/error lifecycle; late replies cannot overwrite a newer item. */
export function latestSearch() {
  let generation = 0;
  async function run<T>(request: () => Promise<T>, accept: (value: T) => Promise<void>, state: { loading: (value: boolean) => void; error: (error: unknown) => void }) {
    const mine = ++generation;
    state.loading(true);
    state.error("");
    try {
      const value = await request();
      if (mine === generation) await accept(value);
    } catch (error) {
      if (mine === generation) state.error(error);
    } finally {
      if (mine === generation) state.loading(false);
    }
  }
  /** Makes any pending reply stale, e.g. when another item replaces the current one. */
  function invalidate() {
    generation += 1;
  }
  const cancel = invalidate;
  return Object.assign(run, { invalidate, cancel });
}
