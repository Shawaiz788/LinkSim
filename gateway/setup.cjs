// Run locally on a trusted workstation. Never upload the generated directory.
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const terminal = require("qrcode-terminal");
const output = path.resolve("gateway-private");

function generate(domain, adapter, phone, port) {
  const mac = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i;
  if (
    !/^[a-z0-9][a-z0-9.-]{1,126}$/i.test(domain || "") ||
    !mac.test(adapter) ||
    !mac.test(phone) ||
    !/^([1-9]|[12][0-9]|30)$/.test(port)
  )
    throw Error(
      "Expected DNS name, Bluetooth adapter MAC, phone MAC and RFCOMM port 1–30.",
    );
  const password = randomBytes(24).toString("hex");
  const account = {
    url: "wss://" + domain + ":8089/ws",
    domain,
    user: "linksim",
    password,
  };
  const patterns = [];
  for (let i = 7; i <= 15; i++) {
    for (const prefix of ["", "+"]) {
      patterns.push(
        "exten => _" +
          prefix +
          "X".repeat(i) +
          ",1,Dial(Mobile/sim/${EXTEN},60)",
      );
      patterns.push(" same => n,Hangup()");
    }
  }
  return {
    "account.json": JSON.stringify(account),
    "chan_mobile.conf": `[general]
interval=15

[adapter]
id=usb
address=${adapter}

[sim]
address=${phone}
port=${port}
context=linksim-in
adapter=usb
sms=no
`,
    "http.conf": `[general]
enabled=yes
bindaddr=127.0.0.1
bindport=8088
tlsenable=yes
tlsbindaddr=0.0.0.0:8089
tlscertfile=/etc/asterisk/keys/fullchain.pem
tlsprivatekey=/etc/asterisk/keys/privkey.pem
`,
    "pjsip.conf": `[linksim-wss]
type=transport
protocol=wss
bind=0.0.0.0

[linksim]
type=aor
max_contacts=1
remove_existing=yes

[linksim-login]
type=auth
auth_type=userpass
username=linksim
password=${password}

[linksim]
type=endpoint
context=linksim-out
aors=linksim
auth=linksim-login
webrtc=yes
dtls_auto_generate_cert=yes
direct_media=no
rewrite_contact=yes
rtp_symmetric=yes
disallow=all
allow=ulaw,alaw
`,
    "extensions.conf": `[linksim-in]
exten => s,1,Dial(PJSIP/linksim,40)
 same => n,Hangup()

[linksim-out]
exten => *43,1,Answer()
 same => n,Echo()
 same => n,Hangup()
${patterns.join("\n")}
`,
  };
}
if (require.main === module) {
  if (process.argv[2] !== "--show") {
    const files = generate(...process.argv.slice(2));
    fs.mkdirSync(output, { mode: 0o700 });
    for (const [name, body] of Object.entries(files))
      fs.writeFileSync(path.join(output, name), body, {
        mode: 0o600,
        flag: "wx",
      });
  }
  console.log(
    "Private voice login. Scan in LinkSim and keep this code secret.",
  );
  terminal.generate(
    fs.readFileSync(path.join(output, "account.json"), "utf8"),
    { small: true },
  );
}
module.exports = generate;
