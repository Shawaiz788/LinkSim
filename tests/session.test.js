const { test } = require("node:test");
const assert = require("node:assert/strict");
const { startHost, client } = require("../transport");

test("session requires approval, relays a text once and clears listeners", async (t) => {
  const events = {}, hostState = {}, remote = {}, commands = [];
  let reply;
  const bridge = {
    addListener(name, listener) {
      events[name] = listener;
      return { remove: () => delete events[name] };
    },
    start() {},
    stop() {},
    act(...args) { commands.push(args); },
    status() { return { carrier: "Test", call: 1 }; },
    respond(id, data) { reply = data; },
  };
  const host = await startHost(bridge, "192.168.1.1", (p) => Object.assign(hostState, p));
  t.after(() => host.stop());
  const request = async (url, { body }) => {
    events.request({ id: "test", body });
    const raw = reply;
    return { text: async () => raw };
  };
  const phone = client(hostState.qr, (p) => Object.assign(remote, p), request);
  t.after(() => phone.stop());
  await new Promise(setImmediate);
  assert.equal(remote.code, hostState.code);
  assert.equal(remote.approved, false);
  assert.equal(remote.carrier, undefined);
  events.sms({ number: "1234567", body: "private" });
  assert.equal(hostState.messages, undefined);
  host.approve();
  events.sms({ number: "1234567", body: "incoming" });
  phone.act({ action: "send", number: "1234567", body: "outgoing" });
  for (let i = 0; remote.busy && i < 50; i++)
    await new Promise((done) => setTimeout(done, 100));
  assert.deepEqual(commands, [["send", "1234567", "outgoing", "test"]]);
  assert.equal(remote.call, 1);
  assert.deepEqual(remote.messages.map((m) => m.body), ["outgoing", "incoming"]);
  phone.stop();
  await host.stop();
  assert.deepEqual(events, {});
});
