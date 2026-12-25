const crypto = require('crypto');
const path = require('path');
const { readJson, writeJson } = require('./services/jsonStore');

const STORE_PATH = path.join(__dirname, '..', 'data', 'invite-codes.json');

function readStore() {
  const { codes } = readJson(STORE_PATH, {});
  return { codes: Array.isArray(codes) ? codes : [] };
}

const writeStore = (store) => writeJson(STORE_PATH, store);

function normalizeCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

function generateCodes(count) {
  const n = Math.max(1, Math.min(1000, parseInt(count, 10) || 1));
  const store = readStore();
  const now = new Date().toISOString();
  const fresh = [];
  for (let i = 0; i < n; i++) {
    const code = crypto.randomBytes(6).toString('base64url').toUpperCase().slice(0, 8);
    fresh.push({ code, createdAt: now, redeemedBy: null, redeemedAt: null });
  }
  store.codes.push(...fresh);
  writeStore(store);
  return fresh.map((c) => c.code);
}

function listCodes() {
  return readStore().codes;
}

function isEntitled(userId) {
  if (!userId) return false;
  return readStore().codes.some((c) => c.redeemedBy === userId);
}

function redeemCode(rawCode, userId) {
  if (!userId) return { ok: false, reason: 'invalid' };
  const code = normalizeCode(rawCode);
  if (!code) return { ok: false, reason: 'invalid' };

  const store = readStore();
  if (store.codes.some((c) => c.redeemedBy === userId)) {
    return { ok: false, reason: 'already_entitled' };
  }
  const target = store.codes.find((c) => c.code === code);
  if (!target) return { ok: false, reason: 'invalid' };
  if (target.redeemedBy) return { ok: false, reason: 'already_used' };

  target.redeemedBy = userId;
  target.redeemedAt = new Date().toISOString();
  writeStore(store);
  return { ok: true };
}

function revokeCode(rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return { ok: false, reason: 'invalid' };
  const store = readStore();
  const before = store.codes.length;
  store.codes = store.codes.filter((c) => c.code !== code);
  if (store.codes.length === before) return { ok: false, reason: 'not_found' };
  writeStore(store);
  return { ok: true };
}

function seedOwnerEntitlement(userId, codeLabel = 'OWNER') {
  if (!userId) return false;
  const store = readStore();
  if (store.codes.some((c) => c.redeemedBy === userId)) return false;
  const now = new Date().toISOString();
  store.codes.push({ code: codeLabel, createdAt: now, redeemedBy: userId, redeemedAt: now });
  writeStore(store);
  return true;
}

module.exports = { generateCodes, listCodes, isEntitled, redeemCode, revokeCode, seedOwnerEntitlement };
