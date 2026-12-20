const nacl = require("tweetnacl");
const {
  encodeBase64: b64,
  decodeBase64: bytes,
  decodeUTF8: utf,
  encodeUTF8: str,
} = require("tweetnacl-util");
function invite(raw) {
  const { ip, key, v } = JSON.parse(raw);
  if (
    v !== 1 ||
    typeof ip !== "string" ||
    !/^((192\.168|172\.(1[6-9]|2\d|3[01]))|10\.\d{1,3})\.\d{1,3}\.\d{1,3}$/.test(
      ip,
    ) ||
    ip.split(".").some((x) => +x > 255 || String(+x) !== x) ||
    bytes(key).length !== 32
  )
    throw Error("Invalid invite");
  return { ip, key };
}
function channel(pair, key) {
  const remote = bytes(key);
  if (!nacl.scalarMult(pair.secretKey, remote).some(Boolean))
    throw Error("Invalid peer");
  const shared = nacl.box.before(remote, pair.secretKey);
  const code = Array.from(nacl.hash(shared).slice(0, 4), (x) =>
    x.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase();
  return {
    code,
    seal(message) {
      const nonce = nacl.randomBytes(24);
      return JSON.stringify({
        key: b64(pair.publicKey),
        nonce: b64(nonce),
        data: b64(nacl.box.after(utf(JSON.stringify(message)), nonce, shared)),
      });
    },
    open(raw) {
      const packet = JSON.parse(raw);
      if (packet.key !== key) throw Error("Unknown device");
      const result = nacl.box.open.after(
        bytes(packet.data),
        bytes(packet.nonce),
        shared,
      );
      if (!result) throw Error("Invalid message");
      return JSON.parse(str(result));
    },
  };
}
function accept(state, m) {
  if (
    m.type !== "request" ||
    !Number.isSafeInteger(m.seq) ||
    m.seq <= state.seq
  )
    throw Error("Stale request");
  state.seq = m.seq;
}
module.exports = { invite, channel, accept, b64 };
