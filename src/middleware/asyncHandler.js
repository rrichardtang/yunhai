// Express 4 ignores a rejected handler promise, and an unhandled rejection exits the process.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { asyncHandler };
