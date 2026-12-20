const nacl = require("tweetnacl");
const { channel, accept, b64, invite } = require("./protocol");

async function startHost(bridge, ip, update) {
  const pair = nacl.box.keyPair();
  const state = { seq: 0, approved: false, messages: [], revision: 0 };
  const log = (m) => {
    state.revision++;
    state.messages = [{ ...m, time: Date.now() }, ...state.messages].slice(
      0,
      30,
    );
    update({ messages: state.messages });
  };
  const sms = bridge.addListener("sms", (m) => {
    if (state.approved) log(m);
  });
  const req = bridge.addListener("request", ({ id, body }) => {
    let result = "";
    try {
      const { key } = JSON.parse(body);
      const link = state.link || channel(pair, key);
      const m = link.open(body);
      accept(state, m);
      if (!state.link) {
        state.link = link;
        update({ code: link.code });
      }
      const response = {
        seq: m.seq,
        type: "response",
        approved: state.approved,
      };
      if (state.approved) {
        if (m.action) {
          try {
            bridge.act(m.action, m.number || "", m.body || "", id);
            if (m.action === "send")
              log({ number: m.number, body: m.body, out: true });
            response.ok = true;
          } catch {
            response.ok = false;
          }
        }
        Object.assign(response, bridge.status(), { revision: state.revision });
        if (m.revision !== state.revision) response.messages = state.messages;
      }
      result = link.seal(response);
    } catch {}
    bridge.respond(id, result);
  });
  const stop = () => {
    req.remove();
    sms.remove();
    return bridge.stop();
  };
  try {
    await bridge.start(ip);
  } catch (e) {
    await stop();
    throw e;
  }
  update({ qr: JSON.stringify({ ip, key: b64(pair.publicKey), v: 1 }) });
  return {
    stop,
    approve() {
      state.approved = true;
      update({ approved: true });
    },
  };
}

function client(raw, update, request = fetch) {
  const { ip, key } = invite(raw);
  const link = channel(nacl.box.keyPair(), key);
  let revision = -1;
  let seq = 0,
    stopped = false,
    timer,
    controller,
    queued;
  update({ code: link.code, offline: false });
  async function poll() {
    if (stopped) return;
    const command = queued;
    queued = null;
    controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await request("http://" + ip + ":18741/v1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: link.seal({ type: "request", seq: ++seq, revision, ...command }),
      });
      const response = link.open(await res.text());
      if (response.seq !== seq || response.type !== "response") throw Error();
      if (response.messages) revision = response.revision;
      if (!stopped)
        update({
          ...response,
          offline: false,
          ...(command
            ? {
                busy: false,
                notice: response.ok
                  ? command.action === "send"
                    ? "Submitted to SIM. Delivery unconfirmed."
                    : "Call control requested."
                  : "Host declined the action. Check permissions and SIM.",
              }
            : {}),
        });
    } catch {
      queued = null;
      if (!stopped)
        update({
          offline: true,
          busy: false,
          notice: command
            ? "Connection lost. Check the host before retrying."
            : "",
        });
    } finally {
      clearTimeout(timeout);
      if (!stopped) timer = setTimeout(poll, queued ? 10 : 1350);
    }
  }
  poll();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
    },
    act(command) {
      queued = command;
      update({ busy: true, notice: "" });
    },
  };
}

module.exports = { startHost, client };
