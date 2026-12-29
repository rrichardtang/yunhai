const { clerkMiddleware } = require('@clerk/express');
const { resolveUserId } = require('../preferences');
const { isEntitled } = require('../entitlements');
const { debugLog } = require('../services/debugLog');

function requireConfiguredAuth(req, res, next) {
  if (!process.env.CLERK_SECRET_KEY || !process.env.CLERK_PUBLISHABLE_KEY) {
    return res.status(503).json({ error: 'Clerk is not configured' });
  }
  // Clerk's own requireAuth() always redirects, and a redirected PUT ends in a 404 that reads as "no such trip".
  return clerkMiddleware()(req, res, (err) => {
    if (err) return next(err);
    if (getAuthedUserId(req)) return next();
    const openedAsPage = req.method === 'GET' && req.accepts(['json', 'html']) === 'html';
    return openedAsPage ? res.redirect(process.env.CLERK_SIGN_IN_URL || '/') : res.status(401).json({ error: 'You are signed out. Reload the page to sign in again.' });
  });
}

function getAuthedUserId(req) {
  const auth = typeof req?.auth === 'function' ? req.auth() : null;
  return String(auth?.userId || '').trim() || null;
}

function parseUserId(rawUserId) {
  return resolveUserId(rawUserId);
}

function requireOwner(req, res, next) {
  const ownerId = String(process.env.OWNER_USER_ID || '').trim();
  if (!ownerId) return res.status(503).json({ error: 'OWNER_USER_ID not configured' });
  if (getAuthedUserId(req) !== ownerId) return res.status(403).json({ error: 'not_owner' });
  return next();
}

const ENTITLEMENT_BYPASS_PATHS = new Set([
  '/auth/session',
  '/auth/entitlement',
  '/auth/redeem-code'
]);

function requireEntitlement(req, res, next) {
  if (ENTITLEMENT_BYPASS_PATHS.has(req.path)) return next();
  const userId = parseUserId(getAuthedUserId(req));
  if (!isEntitled(userId)) {
    debugLog('entitlement-gate', `denied path=${req.path} userId=${userId}`);
    return res.status(403).json({ error: 'not_entitled' });
  }
  return next();
}

module.exports = { requireConfiguredAuth, requireEntitlement, requireOwner, getAuthedUserId, parseUserId };
