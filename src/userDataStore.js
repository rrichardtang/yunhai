const path = require('path');
const { readJson, writeJson } = require('./services/jsonStore');

const STORE_PATH = path.join(__dirname, '..', 'data', 'userdata.json');

const readStore = () => readJson(STORE_PATH, {});
const writeStore = (store) => writeJson(STORE_PATH, store);

function getUserData(userId) {
  if (!userId) return null;
  const store = readStore();
  return store[userId] || null;
}

function setUserData(userId, data) {
  if (!userId) return null;
  const store = readStore();
  store[userId] = { ...(store[userId] || {}), ...data, updatedAt: new Date().toISOString() };
  writeStore(store);
  return store[userId];
}

function getUserField(userId, field) {
  const data = getUserData(userId);
  return data?.[field] ?? null;
}

function setUserField(userId, field, value) {
  if (!userId || !field) return null;
  const store = readStore();
  if (!store[userId]) store[userId] = {};
  store[userId][field] = value;
  store[userId].updatedAt = new Date().toISOString();
  writeStore(store);
  return value;
}

module.exports = { getUserData, setUserData, getUserField, setUserField };
