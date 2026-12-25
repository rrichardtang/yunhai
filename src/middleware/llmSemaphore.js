const MAX_CONCURRENT_LLM_CALLS = 10;

function createSemaphore(max) {
  let active = 0;
  const queue = [];

  const acquire = () => new Promise((resolve) => {
    const tryAcquire = () => {
      if (active < max) {
        active++;
        resolve();
      } else {
        queue.push(tryAcquire);
      }
    };
    tryAcquire();
  });

  const release = () => {
    if (active > 0) active--;
    if (queue.length > 0) queue.shift()();
  };

  return { acquire, release };
}

module.exports = { ...createSemaphore(MAX_CONCURRENT_LLM_CALLS), createSemaphore, MAX_CONCURRENT_LLM_CALLS };
