const { createSemaphore } = require('./llmSemaphore');
const { getAuthedUserId } = require('./auth');

const MAX_LLM_REQUESTS_PER_USER = 4;
// ponytail: one entry per user seen since startup, never evicted; add eviction if users reach the 100,000s.
const slotsByUser = new Map();

async function withUserSlot(userId, run) {
  if (!slotsByUser.has(userId)) slotsByUser.set(userId, createSemaphore(MAX_LLM_REQUESTS_PER_USER));
  const slots = slotsByUser.get(userId);
  await slots.acquire();
  try {
    return await run();
  } finally {
    slots.release();
  }
}

// For chat, arrange, refine and replace: extra requests wait their turn. Planning has its own global
// cap, so chat never waits behind a long city plan.
const limitLlmPerUser = (handler) => (req, res) => withUserSlot(getAuthedUserId(req), () => {
  const clientLeftWhileWaiting = res.destroyed;
  return clientLeftWhileWaiting ? undefined : handler(req, res);
});

module.exports = { limitLlmPerUser, MAX_LLM_REQUESTS_PER_USER };
