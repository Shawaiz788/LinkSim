# Voice gateway setup

LinkSim has two separate connections. The original SIM QR controls the Android dialer and relays SMS. The voice QR registers the client directly with a SIP server. For voice alone the host app can be closed. Keep the client voice screen open for ringing.

## Use an existing account

If you already have SIP over **secure WebSocket** with WebRTC audio, enter its WSS URL, SIP domain, username and password under **Voice gateway**. The server must support ICE, DTLS-SRTP and an audio codec shared with WebRTC. The account's routes determine the number used and the charges. A generic SIP account does not automatically use your SIM. Plain SIP over UDP or TCP is insufficient.

## Keep the real SIM number

The supplied configuration uses this audio path in both directions.

    Caller ↔ mobile network ↔ SIM phone ↔ Bluetooth hands-free ↔ Linux/Asterisk ↔ WebRTC ↔ LinkSim

You need a dedicated Linux machine or spare single-board computer within Bluetooth range of the SIM phone, a Bluetooth adapter supporting SCO audio, BlueZ, and Asterisk with chan_mobile. This is a reference deployment for a trusted LAN. No cloud account is needed. Support depends on the phone and Bluetooth adapter. Test with a spare line before relying on it. The gateway handles unencrypted call audio internally.

### 1. Prepare the gateway

- Install Asterisk 22 with chan_mobile, chan_pjsip, res_pjsip, res_pjsip_transport_websocket, res_http_websocket, res_crypto, res_rtp_asterisk, res_srtp, app_echo, app_dial, codec_ulaw and codec_alaw. Some packages omit chan_mobile. When building from source, install the BlueZ and SRTP development headers before configuring, then enable chan_mobile under Add-ons in menuselect. Check with `asterisk -rx 'module show like mobile'`.
- Point a DNS name you control at the gateway's private address for devices on your Wi-Fi. Provide a certificate trusted by both phones for that name. Place its full chain and private key at /etc/asterisk/keys/fullchain.pem and /etc/asterisk/keys/privkey.pem, readable by the Asterisk service. Restrict access to the key. Do not disable certificate validation.
- Restrict TCP 8089 and the UDP RTP range configured in rtp.conf (often 10000–20000) to trusted client addresses. Keep the PBX off the public internet. The reference client has no external STUN or TURN service. Use the same LAN.

### 2. Pair the phone with Linux

In bluetoothctl, use `power on`, `agent on`, `default-agent`, `show` and `scan on`. Open Bluetooth settings on the SIM phone and pair using `pair PHONE_MAC`. Confirm on both devices, then `trust PHONE_MAC`. Note the controller and phone addresses. Allow phone calls in the Android Bluetooth device settings. Set a default SIM for calling.

Start with an adapter-only /etc/asterisk/chan_mobile.conf using the controller address.

```ini
[general]
interval=15
[adapter]
id=usb
address=AA:BB:CC:DD:EE:01
```

Restart the dedicated Asterisk instance, make the phone discoverable and run `asterisk -rx 'mobile search'`. Record the phone's RFCOMM port. If another headset service has claimed the hands-free connection, release that connection before retrying. See the [Asterisk mobile channel sample](https://github.com/asterisk/asterisk/blob/22/configs/samples/chan_mobile.conf.sample).

### 3. Generate the configuration and QR

Use a private terminal in this repository with Node 22 and npm ci installed. Replace all four arguments below with your DNS name, adapter address, phone address and RFCOMM port.

```sh
node gateway/setup.cjs voice.example.org AA:BB:CC:DD:EE:01 AA:BB:CC:DD:EE:02 4
```

The generator creates gateway-private once. It will not overwrite an existing directory. The QR and account.json contain the **actual SIP password**. Keep them private. To redisplay the QR locally run `node gateway/setup.cjs --show`.

Review and install the four generated .conf files on a dedicated PBX under /etc/asterisk with owner and permissions appropriate to the service. Back up existing configuration first. Do not replace production PBX files. The example accepts 7–15 digit numbers with an optional leading +. Restrict paid or international destinations in extensions.conf before giving anyone access. Stop sharing by revoking the SIP credential on the gateway. Forgetting the account in LinkSim only clears local storage.

Restart Asterisk and check `mobile show devices`, `http show status` and `pjsip show endpoint linksim` in its console. Expect a connected phone and a /ws endpoint. See [Asterisk's WebRTC guide](https://docs.asterisk.org/Configuration/WebRTC/Configuring-Asterisk-for-WebRTC-Clients/).

### 4. Test in order

1. On the client, open **Voice gateway** or **Set up calls on this phone** in an existing SIM session. Scan the gateway QR, check the server and connect. Grant microphone and local network access. Verify `pjsip show contacts` lists linksim.
2. Dial **\*43** on this reference gateway. It echoes your own voice through Asterisk without dialing the SIM. Check mute, earpiece and speaker. On another provider this code may have a different meaning.
3. Dial a consenting contact. Verify two-way speech and the displayed number. End the call, then have them call your SIM. Answer **here** on the voice panel. Avoid also answering in the local host controls.
4. If echo works but cellular audio fails, check Bluetooth SCO routing, hands-free pairing and chan_mobile compatibility. If echo fails, check microphone permission, the TLS hostname, RTP firewall and ICE network reachability.

There is no background push ringing or emergency service. Use the phone's native dialer for emergencies. Bluetooth carries voice only. SMS still requires the local host app and internet sharing uses tethering.
