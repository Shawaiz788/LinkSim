const { test } = require("node:test");
const assert = require("node:assert/strict");
const { invite, channel, accept, b64 } = require("../protocol");
const pair = require("tweetnacl").box.keyPair;
test("two phones agree and a third cannot decrypt", () => {
  const a = pair(),
    b = pair(),
    x = channel(a, b64(b.publicKey)),
    y = channel(b, b64(a.publicKey));
  assert.equal(x.code, y.code);
  const msg = { type: "request", seq: 1, body: "hello 🌎" };
  const raw = x.seal(msg);
  assert.deepEqual(y.open(raw), msg);
  assert.throws(() => channel(pair(), b64(a.publicKey)).open(raw));
  const state = { seq: 0 };
  accept(state, msg);
  assert.throws(() => accept(state, msg));
  assert.throws(() => accept(state, { ...msg, type: "response", seq: 2 }));
});
test("QR only accepts private IPv4", () => {
  const qr = (ip) =>
    invite(JSON.stringify({ v: 1, ip, key: b64(pair().publicKey) }));
  assert.equal(qr("192.168.1.12").ip, "192.168.1.12");
  for (const ip of ["8.8.8.8", "10.0.0.1@evil", "127.0.0.1", "172.32.0.1"])
    assert.throws(() => qr(ip));
});
