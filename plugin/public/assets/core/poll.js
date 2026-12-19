/* TC.poll — single 250ms tick; document.hidden pauses; re-entrancy skips. */
(function () {
  'use strict';
  const TC = (window.TC = window.TC || {});
  const jobs = new Map();
  let timer = null;

  function ensure() {
    if (timer) return;
    timer = setInterval(tick, 250);
  }
  function stopIfEmpty() {
    if (!jobs.size && timer) { clearInterval(timer); timer = null; }
  }
  function tick() {
    if (document.hidden) return;
    const now = Date.now();
    jobs.forEach(job => {
      if (job.busy || now - job.last < job.ms) return;
      job.last = now;
      job.busy = true;
      Promise.resolve()
        .then(() => job.fn())
        .catch(err => { if (window.console && console.warn) console.warn('[TC.poll]', job.name, err); })
        .finally(() => { job.busy = false; });
    });
  }

  TC.poll = {
    set(name, fn, ms) {
      if (!name || typeof fn !== 'function') return;
      jobs.set(name, { name, fn, ms: Math.max(50, Number(ms) || 1000), last: 0, busy: false });
      ensure();
    },
    clear(name) { jobs.delete(name); stopIfEmpty(); },
    clearPrefix(prefix) {
      for (const name of Array.from(jobs.keys())) if (name.startsWith(prefix)) jobs.delete(name);
      stopIfEmpty();
    },
    stopAll() { jobs.clear(); if (timer) { clearInterval(timer); timer = null; } },
    debug() { return Array.from(jobs.keys()).map(name => ({ name, ...jobs.get(name), fn: undefined })); }
  };
})();
