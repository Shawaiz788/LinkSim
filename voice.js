// SIP over TLS WebSocket for signalling. The native WebRTC stack owns media.
const JsSIP = require("jssip");

function profile(input) {
  const { url, domain, user, password } = input;
  if (
    ![url, domain, user, password].every(
      (x) => typeof x === "string" && x.length > 0 && x.length <= 256,
    ) ||
    !/^wss:\/\/[a-z0-9.-]+(:[0-9]{1,5})?(\/[a-z0-9._~/-]*)?$/i.test(url) ||
    !/^[a-z0-9][a-z0-9.-]*$/i.test(domain) ||
    !/^[a-z0-9_.-]+$/i.test(user) ||
    /[\r\n]/.test(password)
  )
    throw Error("Check your secure WebSocket URL, SIP domain and login.");
  return { url, domain, user, password };
}

function openLine(input, audio, update, sip = JsSIP) {
  const p = profile(input);
  const agent = new sip.UA({
    sockets: [new sip.WebSocketInterface(p.url)],
    uri: "sip:" + p.user + "@" + p.domain,
    password: p.password,
    register: true,
    session_timers: false,
    register_expires: 300,
  });
  let current,
    closed = false,
    ready = false;
  const emit = (patch) => {
    if (!closed) update(patch);
  };
  function status(online, note) {
    ready = online;
    emit({ ready, note });
  }
  function clean() {
    current = undefined;
    audio.stopRingtone();
    audio.stop();
    emit({
      phase: "",
      number: "",
      muted: false,
      speaker: false,
      connectedAt: null,
    });
  }
  function hangup() {
    const call = current;
    if (!call) return;
    try {
      call.terminate();
    } finally {
      if (current === call) clean();
    }
  }
  const options = () => ({
    mediaConstraints: { audio: true, video: false },
    pcConfig: { iceServers: [] },
    rtcOfferConstraints: {
      offerToReceiveAudio: true,
      offerToReceiveVideo: false,
    },
  });
  agent.on("registered", () => status(true, "Ready for calls"));
  agent.on("unregistered", () => status(false, "Line unregistered"));
  agent.on("registrationFailed", () =>
    status(false, "Registration failed. Check credentials and gateway."),
  );
  agent.on("disconnected", () => {
    status(false, "Gateway unreachable. Retrying…");
    hangup();
  });
  agent.on("newRTCSession", ({ session: call }) => {
    const incoming = call.direction === "incoming";
    if (closed || current || (incoming && !ready)) {
      call.terminate({ status_code: 486 });
      return;
    }
    current = call;
    const change = (patch) => {
      if (current === call) emit(patch);
    };
    const finish = (note) => {
      if (current !== call) return;
      clean();
      if (ready) emit({ note });
    };
    call.on("failed", ({ cause }) => finish("Call stopped · " + cause));
    call.on("ended", () => finish("Call ended"));
    call.on("confirmed", () =>
      change({ phase: "On call", connectedAt: Date.now() }),
    );
    call.on("progress", () => {
      if (!incoming) change({ phase: "Ringing…" });
    });
    call.on("getusermediafailed", () =>
      change({ note: "Microphone unavailable" }),
    );
    change({
      phase: incoming ? "Incoming call" : "Calling…",
      number: call.remote_identity?.uri?.user || "Unknown caller",
    });
    if (incoming) audio.startRingtone("_DEFAULT_");
    else audio.start({ media: "audio" });
  });
  status(false, "Registering…");
  agent.start();
  return {
    dial(number) {
      if (current || !ready || !/^(?:\+?\d{7,15}|\*43)$/.test(number))
        return false;
      agent.call("sip:" + number + "@" + p.domain, options());
      return true;
    },
    answer() {
      if (current?.direction !== "incoming") return;
      audio.stopRingtone();
      audio.start({ media: "audio" });
      emit({ phase: "Connecting…" });
      try {
        current.answer(options());
      } catch {
        hangup();
      }
    },
    mute(on) {
      if (!current) return;
      if (on) current.mute({ audio: true, video: false });
      else current.unmute({ audio: true, video: false });
      emit({ muted: on });
    },
    speaker(on) {
      if (!current) return;
      audio.setForceSpeakerphoneOn(on ? true : null);
      emit({ speaker: on });
    },
    hangup,
    close() {
      closed = true;
      try {
        hangup();
      } finally {
        agent.stop();
      }
    },
  };
}
module.exports = { openLine, profile };
