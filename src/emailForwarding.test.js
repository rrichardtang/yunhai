const test = require('node:test');
const assert = require('node:assert/strict');
const { parseBookingEmail } = require('./emailForwarding');

const codeOf = (text) => parseBookingEmail({ subject: 'Your booking', text })[0].confirmationCode;

test('the confirmation code is the code, not the next word of prose', () => {
  assert.equal(codeOf('Confirmation number: ABC123'), 'ABC123');
  assert.equal(codeOf('Your reservation confirmed. Booking reference: XK9QWE'), 'XK9QWE');
  assert.equal(codeOf('booking confirmation 8841223'), '8841223');
  assert.equal(codeOf('PNR: QWERTY'), 'QWERTY');
  assert.equal(codeOf('Confirmation: hx7k2p'), 'hx7k2p');
  assert.equal(codeOf('BOOKING CONFIRMATION Confirmation code: XKCDQZ'), 'XKCDQZ');
  assert.equal(codeOf('FLIGHT RESERVATION DETAILS PNR QWERTY'), 'QWERTY');
  assert.equal(codeOf('PNR: XKCDQZ. Manage your BOOKING ONLINE'), 'XKCDQZ');
  assert.equal(codeOf('Confirmation: XKCDQZ. See RESERVATION POLICY'), 'XKCDQZ');
});

test('dates and plain prose yield no code', () => {
  assert.equal(codeOf('Reservation 2026-05-01 at the hotel'), '');
  assert.equal(codeOf('Thanks for your reservation request'), '');
});
