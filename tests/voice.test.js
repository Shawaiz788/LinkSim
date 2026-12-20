const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { openLine, profile } = require("../voice");
const generate = require("../gateway/setup.cjs");
const files = generate(
  "voice.example.org",
  "AA:BB:CC:DD:EE:01",
  "AA:BB:CC:DD:EE:02",
  "4",
);
const login = JSON.parse(files["account.json"]);

test("gateway QR matches its SIP account and both SIM dialplan directions", () => {
  const p = profile(login);
  assert.ok(files["pjsip.conf"].includes("password=" + p.password));
  assert.ok(files["extensions.conf"].includes("Dial(PJSIP/linksim,40)"));
  assert.ok(
    files["extensions.conf"].includes("_+XXXXXXXXXX,1,Dial(Mobile/sim/"),
  );
  assert.ok(files["extensions.conf"].includes("Echo()"));
  assert.throws(() => profile({ ...p, url: "ws://voice.example.org/ws" }));
  assert.throws(() => generate("bad\nconfig", "a", "b", "0"));
});

test("incoming, busy, answer, mute, speaker, outbound and disconnect", () => {
  const state = {},
    events = [];
  let ua;
  class UA extends EventEmitter {
    constructor() {
      super();
      ua = this;
    }
    start() {}
    stop() {
      events.push("stopped");
    }
    call(uri, opts) {
      assert.equal(opts.mediaConstraints.video, false);
      assert.equal(opts.mediaConstraints.audio, true);
      events.push(uri);
      session("outgoing");
    }
  }
  function session(direction) {
    const s = Object.assign(new EventEmitter(), {
      direction,
      answer(opts) {
        assert.ok(opts.mediaConstraints.audio);
        s.emit("confirmed");
      },
      terminate(opts) {
        events.push(opts?.status_code || "end");
        s.emit("ended");
      },
      mute() {
        events.push("mute");
      },
    });
    ua.emit("newRTCSession", { session: s });
    return s;
  }
  const line = openLine(
    login,
    {
      startRingtone() {
        events.push("ring");
      },
      stopRingtone() {},
      start() {
        events.push("audio");
      },
      stop() {},
      setForceSpeakerphoneOn(on) {
        events.push(on);
      },
    },
    (patch) => Object.assign(state, patch),
    { UA, WebSocketInterface: class {} },
  );
  assert.equal(line.dial("1234567"), false);
  ua.emit("registered");
  session("incoming");
  assert.equal(state.phase, "Incoming call");
  session("incoming");
  line.answer();
  assert.equal(state.phase, "On call");
  line.mute(true);
  line.speaker(true);
  line.hangup();
  assert.equal(state.phase, "");
  assert.equal(line.dial("*123#"), false);
  assert.equal(line.dial("+15551234567"), true);
  ua.emit("disconnected");
  assert.equal(state.ready, false);
  line.close();
  assert.deepEqual(events, [
    "ring",
    486,
    "audio",
    "mute",
    true,
    "end",
    "sip:+15551234567@voice.example.org",
    "audio",
    "end",
    "stopped",
  ]);
});

test("real JsSIP UA sends REGISTER on the secure SIP socket", async () => {
  const JsSIP = require("jssip");
  const sent = [];
  class Socket {
    url = login.url;
    via_transport = "WSS";
    sip_uri = "sip:voice.example.org;transport=ws";
    connect() {
      setImmediate(() => this.onconnect());
    }
    disconnect() {}
    send(raw) {
      sent.push(raw);
      return true;
    }
  }
  const line = openLine(login, {}, () => {}, {
    UA: JsSIP.UA,
    WebSocketInterface: Socket,
  });
  try {
    await new Promise(setImmediate);
    assert.match(sent[0], /^REGISTER sip:voice\.example\.org SIP\/2\.0/);
    assert.match(sent[0], /sip:linksim@voice\.example\.org/);
    assert.ok(!sent[0].includes(login.password));
  } finally {
    line.close();
  }
});
