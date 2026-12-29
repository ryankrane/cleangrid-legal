// Runs next to the page, so that a long file never freezes it. Also works without a worker, as a plain script.
(() => {
  const jobs = {
    read: ({ files, want, lists }) => UncReader.read(files, { want, lists }),
    // Every topic at once: the page shows and hides topics without asking again.
    check({ texts }) {
      jobs.checker ??= UncCheck.create(UncWords);
      const all = UncCheck.TOPICS.map(topic => topic.id);
      return texts.map(text => jobs.checker.check(text, all));
    },
  };
  globalThis.UncWork = async ({ job, ...rest }) => {
    try { return { value: await jobs[job](rest) }; }
    catch (error) { return { code: error.code ?? 'damaged', list: error.list ?? null }; }
  };
  if (typeof importScripts === 'function') {
    onmessage = async ({ data }) => postMessage({ id: data.id, ...await UncWork(data) });
    postMessage({ ready: true });
  }
})();
