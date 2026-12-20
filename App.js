import React, { useRef, useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  PermissionsAndroid as P,
  Alert,
  Linking,
  Image,
  useWindowDimensions,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useKeepAwake } from "expo-keep-awake";
import QRCode from "react-native-qrcode-svg";
import { Feather } from "@expo/vector-icons";
import { bridge, host, client } from "./session";
import * as Store from "expo-secure-store";
import { permissions, registerGlobals } from "react-native-webrtc";
import AudioRoute from "react-native-incall-manager";
import { openLine, profile } from "./voice";

const ink = "#102B2A",
  mint = "#BCF978",
  green = "#16674E",
  muted = "#506862";
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#F3F6F2" },
  wrap: {
    width: "100%",
    maxWidth: 780,
    alignSelf: "center",
    padding: 20,
    gap: 18,
    paddingBottom: 42,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  title: { fontSize: 34, fontWeight: "800", color: ink, letterSpacing: -1 },
  h: { fontSize: 20, fontWeight: "700", color: ink },
  p: { fontSize: 16, lineHeight: 24, color: muted },
  tag: { fontSize: 12, fontWeight: "800", letterSpacing: 1.4, color: green },
  card: { backgroundColor: "white", padding: 20, borderRadius: 24, gap: 12 },
  dark: { backgroundColor: ink },
  button: {
    minHeight: 52,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 9,
  },
  input: {
    fontSize: 18,
    color: ink,
    backgroundColor: "#EFF3EF",
    borderRadius: 14,
    minHeight: 54,
    padding: 14,
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: mint,
  },
});
function Button({ label, icon, onPress, disabled, light, danger }) {
  const color = light ? ink : "white";
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        {
          opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
          backgroundColor: danger ? "#A03934" : light ? mint : ink,
        },
      ]}
    >
      {icon && <Feather name={icon} color={color} size={19} />}
      <Text style={{ fontSize: 16, fontWeight: "700", color, flexShrink: 1 }}>
        {label}
      </Text>
    </Pressable>
  );
}
const Copy = ({ children }) => <Text style={s.p}>{children}</Text>;
function Role({ title, icon, copy, onPress, dark }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.card,
        dark && s.dark,
        { flexGrow: 1, flexBasis: 260, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <View style={s.badge}>
          <Feather size={24} name={icon} color={ink} />
        </View>
        <Feather name="arrow-up-right" size={24} color={dark ? mint : ink} />
      </View>
      <Text style={[s.h, dark && { color: "white" }]}>{title}</Text>
      <Text style={[s.p, dark && { color: "#CEE0DB" }]}>{copy}</Text>
    </Pressable>
  );
}
function Awake() {
  useKeepAwake();
  return null;
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Home />
    </SafeAreaProvider>
  );
}
function Home() {
  const { width } = useWindowDimensions();
  const [mode, setMode] = useState(""),
    [state, setState] = useState({}),
    [ips, setIps] = useState([]),
    [camera, ask] = useCameraPermissions();
  const session = useRef(null),
    token = useRef(0),
    lock = useRef(false);
  const update = (patch) => setState((old) => ({ ...old, ...patch }));
  useEffect(
    () => () => {
      token.current++;
      session.current?.stop();
    },
    [],
  );
  function exit() {
    token.current++;
    session.current?.stop();
    session.current = null;
    lock.current = false;
    setState({});
    setMode("");
  }
  async function start(ip) {
    if (lock.current) return;
    lock.current = true;
    const id = ++token.current;
    update({ loading: true });
    try {
      const perms = await P.requestMultiple(
        [
          "READ_PHONE_STATE",
          "CALL_PHONE",
          "ANSWER_PHONE_CALLS",
          "SEND_SMS",
          "RECEIVE_SMS",
        ].map((x) => "android.permission." + x),
      );
      if (id !== token.current) return;
      if (Object.values(perms).some((x) => x !== "granted"))
        Alert.alert(
          "Limited access",
          "Some actions may fail. You can change permissions in Android settings.",
        );
      const next = await host(ip, (p) => {
        if (id === token.current) update(p);
      });
      if (id !== token.current) next.stop();
      else session.current = next;
    } catch {
      lock.current = false;
      update({ loading: false });
      Alert.alert(
        "Could not share",
        "Refresh your network addresses and try again.",
      );
    }
  }
  function scan({ data }) {
    if (lock.current) return;
    lock.current = true;
    const id = ++token.current;
    try {
      session.current = client(data, (p) => {
        if (id === token.current) update(p);
      });
    } catch {
      Alert.alert(
        "Invalid QR",
        "Scan the code on the Android SIM phone.",
        [{ text: "Try again", onPress: () => (lock.current = false) }],
        { cancelable: false },
      );
    }
  }
  const sharing = mode === "host";
  const scroll = useRef(null);
  return (
    <SafeAreaView style={s.page}>
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={s.wrap}
        >
          <View style={s.row}>
            <Image
              source={require("./icon.png")}
              style={{ height: 40, width: 40, borderRadius: 13 }}
            />
            <Text style={[s.h, { flex: 1 }]}>LinkSim</Text>
            {!!mode && (
              <Pressable
                accessibilityRole="button"
                onPress={exit}
                style={{ padding: 13 }}
              >
                <Text style={{ fontWeight: "700", color: green }}>
                  {state.qr
                    ? "Stop sharing"
                    : state.code
                      ? "Disconnect"
                      : "Back"}
                </Text>
              </Pressable>
            )}
          </View>
          {!mode ? (
            <>
              <Text style={[s.tag, { marginTop: 24 }]}>LOCAL CONNECTION</Text>
              <Text style={s.title}>One SIM, two phones.</Text>
              <Copy>
                Join the same Wi-Fi or connect to the SIM phone’s hotspot.
                Choose a role on each device.
              </Copy>
              <View style={[s.row, { alignItems: "stretch" }]}>
                {bridge && (
                  <Role
                    dark
                    title="Share my SIM"
                    icon="radio"
                    copy="Host on this Android phone. Approve one device at a time."
                    onPress={() => {
                      setIps(bridge.addresses());
                      setMode("host");
                    }}
                  />
                )}
                <Role
                  dark={!bridge}
                  title="Connect to a SIM"
                  icon="smartphone"
                  copy="Scan a code to text and control calls from this device."
                  onPress={() => setMode("client")}
                />
              </View>
              <Role
                title="Voice gateway"
                icon="headphones"
                copy="Talk and listen on this phone through a Bluetooth SIM gateway or compatible SIP service."
                onPress={() => setMode("voice")}
              />
              <View style={s.card}>
                <Text style={s.h}>Before you connect</Text>
                <Copy>
                  QR pairing shares SMS and controls the host dialer. For
                  two-way audio here, set up a voice gateway. For internet, join
                  the host hotspot.
                </Copy>
              </View>
            </>
          ) : mode === "voice" ? (
            <VoicePanel scroll={scroll} />
          ) : (
            <>
              {(state.qr || state.code) && <Awake />}
              <Text style={s.tag}>
                {sharing ? "SIM HOST" : "CLIENT"} /{" "}
                {state.offline
                  ? "RECONNECTING"
                  : state.approved
                    ? "PAIRED"
                    : "SETUP"}
              </Text>
              {sharing && !state.qr && (
                <>
                  <Text style={s.title}>Share this phone</Text>
                  <Copy>
                    Use trusted Wi-Fi or turn on your hotspot first. Refresh and
                    choose the address on that network. Turn off VPNs if several
                    addresses appear.
                  </Copy>
                  <Button
                    label="Hotspot settings"
                    icon="wifi"
                    onPress={() => {
                      try {
                        bridge.settings();
                      } catch {
                        Linking.openSettings();
                      }
                    }}
                  />
                  <View style={s.card}>
                    <Text style={s.h}>Network address</Text>
                    <Copy>
                      The approved client can read all new SMS, including
                      verification codes, send texts and control calls on your
                      default SIM. Carrier charges may apply.
                    </Copy>
                    {!ips.length && <Copy>No private IPv4 address found.</Copy>}
                    {ips.map((ip) => (
                      <Button
                        key={ip}
                        disabled={state.loading}
                        light
                        icon="radio"
                        label={"Share on " + ip}
                        onPress={() => start(ip)}
                      />
                    ))}
                    <Button
                      icon="refresh-cw"
                      label="Refresh addresses"
                      onPress={() => setIps(bridge.addresses())}
                    />
                  </View>
                </>
              )}
              {sharing && state.qr && !state.code && (
                <>
                  <Text style={s.title}>Scan to connect</Text>
                  <Copy>
                    On the other phone, tap “Connect to a SIM” and scan this
                    code.
                  </Copy>
                  <View
                    style={[
                      s.card,
                      { alignItems: "center", alignSelf: "center" },
                    ]}
                  >
                    <QRCode
                      value={state.qr}
                      size={Math.min(265, width - 104)}
                      color={ink}
                    />
                  </View>
                </>
              )}
              {!sharing && !state.code && (
                <>
                  <Text style={s.title}>Find your SIM phone</Text>
                  <Copy>
                    Open “Share my SIM” on the Android host. Point your camera
                    at its code.
                  </Copy>
                  {camera?.granted ? (
                    <View
                      style={{
                        width: "100%",
                        maxWidth: 380,
                        aspectRatio: 1,
                        borderRadius: 28,
                        overflow: "hidden",
                        alignSelf: "center",
                      }}
                    >
                      <CameraView
                        style={{ flex: 1 }}
                        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                        onBarcodeScanned={scan}
                      />
                    </View>
                  ) : (
                    <Button
                      icon="camera"
                      label={
                        camera?.canAskAgain === false
                          ? "Open settings"
                          : "Allow camera"
                      }
                      onPress={() =>
                        camera?.canAskAgain === false
                          ? Linking.openSettings()
                          : ask()
                      }
                    />
                  )}
                </>
              )}
              {state.offline && (
                <View style={s.card}>
                  <Text style={s.h}>Host unreachable</Text>
                  <Copy>
                    Check Wi-Fi and reopen LinkSim on the host. If sharing
                    stopped, disconnect and scan again.
                  </Copy>
                </View>
              )}
              {state.code && !state.approved && (
                <View style={s.card}>
                  <Text style={s.h}>Compare codes</Text>
                  <Text selectable style={s.title}>
                    {state.code}
                  </Text>
                  <Copy>
                    {sharing
                      ? "Approve only if this matches your other phone."
                      : "Confirm this code on the SIM phone to continue."}
                  </Copy>
                  {sharing && (
                    <>
                      <Button
                        light
                        label="Codes match · Allow"
                        onPress={() => session.current.approve()}
                      />
                      <Button label="Reject" onPress={exit} />
                    </>
                  )}
                </View>
              )}
              {state.approved &&
                (sharing ? (
                  <View style={[s.card, s.dark]}>
                    <Text style={[s.title, { color: "white" }]}>
                      Sharing is on
                    </Text>
                    <Text style={[s.p, { color: mint }]}>
                      Approved device · {state.code}
                    </Text>
                    <Text style={[s.p, { color: "white" }]}>
                      Keep this screen open. Stop sharing to revoke access and
                      clear this session. A client disconnect alone does not
                      stop the host.
                    </Text>
                    <Button light label="Stop sharing" onPress={exit} />
                  </View>
                ) : (
                  <>
                    <VoicePanel scroll={scroll} optional />
                    <Controls
                      state={state}
                      act={(cmd) => session.current.act(cmd)}
                    />
                  </>
                ))}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const savedLine = "linksim.voice.v1";
const blank = { url: "", domain: "", user: "", password: "" };

function Duration({ start }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  return (
    <Text style={[s.h, { color: mint }]}>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </Text>
  );
}

function VoicePanel({ scroll, optional }) {
  const [expanded, expand] = useState(!optional);
  const [config, configure] = useState(blank);
  const [line, setLine] = useState({});
  const [scanning, scan] = useState(false);
  const [camera, ask] = useCameraPermissions();
  const [number, enter] = useState("");
  const [remember, save] = useState(false);
  const ref = useRef(null),
    version = useRef(0),
    scanningRef = useRef(false);
  const phone = number.replace(/[\s()-]/g, "");
  useEffect(() => {
    const current = version.current;
    Store.getItemAsync(savedLine)
      .then((raw) => {
        if (raw && version.current === current) {
          configure(profile(JSON.parse(raw)));
          save(true);
        }
      })
      .catch(() => {});
    return () => {
      version.current++;
      ref.current?.close();
    };
  }, []);
  function close() {
    version.current++;
    ref.current?.close();
    ref.current = null;
    setLine({});
  }
  async function connect() {
    const current = ++version.current;
    let p;
    try {
      p = profile(config);
    } catch (e) {
      Alert.alert("Voice account", e.message);
      return;
    }
    setLine({ note: "Requesting microphone…" });
    try {
      registerGlobals();
      const granted = await permissions.request({ name: "microphone" });
      if (current !== version.current) return;
      if (!granted) {
        setLine({});
        Alert.alert(
          "Microphone required",
          "Allow microphone access to place or answer voice calls.",
          [
            { text: "Cancel" },
            { text: "Settings", onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }
      ref.current = openLine(p, AudioRoute, (patch) => {
        if (current !== version.current) return;
        if (patch.phase === "Incoming call") scroll.current?.scrollTo({ y: 0 });
        setLine((old) => ({ ...old, ...patch }));
      });
    } catch {
      if (current === version.current) {
        close();
        Alert.alert(
          "Could not start voice",
          "Check the server address and microphone permissions.",
        );
      }
      return;
    }
    try {
      if (remember)
        await Store.setItemAsync(savedLine, JSON.stringify(p), {
          keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
      else await Store.deleteItemAsync(savedLine);
    } catch {
      Alert.alert(
        "Storage unavailable",
        "Could not update the saved account on this phone.",
      );
    }
  }
  if (!expanded)
    return (
      <Button
        label="Set up calls on this phone"
        icon="headphones"
        onPress={() => expand(true)}
      />
    );
  if (scanning)
    return (
      <View style={s.card}>
        <Text style={s.h}>Scan your gateway code</Text>
        {camera?.granted ? (
          <View
            style={{ aspectRatio: 1, overflow: "hidden", borderRadius: 20 }}
          >
            <CameraView
              style={{ flex: 1 }}
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={({ data }) => {
                if (scanningRef.current) return;
                scanningRef.current = true;
                scan(false);
                try {
                  version.current++;
                  const p = profile(JSON.parse(data));
                  configure(p);
                  save(false);
                } catch {
                  Alert.alert(
                    "Invalid gateway code",
                    "Use the private QR from your gateway setup, not the SIM pairing code.",
                  );
                }
              }}
            />
          </View>
        ) : (
          <Button
            label={
              camera?.canAskAgain === false ? "Open settings" : "Allow camera"
            }
            onPress={() =>
              camera?.canAskAgain === false ? Linking.openSettings() : ask()
            }
          />
        )}
        <Button label="Cancel" onPress={() => scan(false)} />
      </View>
    );
  if (!line.note)
    return (
      <View style={s.card}>
        <Text style={s.tag}>VOICE GATEWAY</Text>
        <Text style={s.h}>Talk on this phone</Text>
        <Copy>
          Pair the SIM phone with a Bluetooth Asterisk gateway, or use a WebRTC
          SIP account. The gateway handles your audio. Only connect to a service
          you trust.
        </Copy>
        <Button
          icon="book-open"
          label="Gateway setup guide"
          onPress={() =>
            Linking.openURL(
              "https://github.com/Shawaiz788/LinkSim/blob/main/gateway/README.md",
            )
          }
        />
        <Button
          light
          icon="camera"
          label="Scan gateway QR"
          onPress={() => {
            scanningRef.current = false;
            scan(true);
          }}
        />
        {Object.entries({
          url: "wss://voice.example.com:8089/ws",
          domain: "SIP domain",
          user: "Username",
          password: "Password",
        }).map(([key, label]) => (
          <TextInput
            key={key}
            style={s.input}
            accessibilityLabel={label}
            placeholder={label}
            placeholderTextColor={muted}
            autoCorrect={false}
            autoCapitalize="none"
            secureTextEntry={key === "password"}
            value={config[key]}
            onChangeText={(v) => {
              version.current++;
              configure({ ...config, [key]: v });
            }}
          />
        ))}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: remember }}
          style={[s.row, { paddingVertical: 12 }]}
          onPress={() => save(!remember)}
        >
          <Feather
            name={remember ? "check-square" : "square"}
            size={22}
            color={green}
          />
          <Text style={s.p}>Remember on this device</Text>
        </Pressable>
        <Button label="Connect voice" icon="phone" light onPress={connect} />
        <Button
          label="Forget account"
          onPress={async () => {
            version.current++;
            try {
              await Store.deleteItemAsync(savedLine);
              configure(blank);
              save(false);
            } catch {
              Alert.alert("Could not clear saved account");
            }
          }}
        />
        {optional && (
          <Button label="Hide setup" onPress={() => expand(false)} />
        )}
      </View>
    );
  const incoming = line.phase === "Incoming call";
  return (
    <View style={[s.card, s.dark]}>
      <Awake />
      <Text style={[s.tag, { color: mint }]}>VOICE / {config.domain}</Text>
      <Text accessibilityLiveRegion="polite" style={[s.h, { color: "white" }]}>
        {line.phase || line.note}
      </Text>
      {line.phase ? (
        <>
          <Text selectable style={[s.title, { color: "white" }]}>
            {line.number}
          </Text>
          {!!line.connectedAt && <Duration start={line.connectedAt} />}
          {incoming ? (
            <Button
              label="Answer here"
              light
              icon="phone-incoming"
              onPress={() => ref.current?.answer()}
            />
          ) : (
            <>
              {!!line.connectedAt && (
                <Button
                  label={line.muted ? "Unmute" : "Mute"}
                  icon={line.muted ? "mic" : "mic-off"}
                  light
                  onPress={() => ref.current?.mute(!line.muted)}
                />
              )}
              <Button
                label={line.speaker ? "Use earpiece" : "Use speaker"}
                icon="volume-2"
                light
                onPress={() => ref.current?.speaker(!line.speaker)}
              />
            </>
          )}
          <Button
            danger
            label={incoming ? "Decline" : "Hang up"}
            icon="phone-off"
            onPress={() => ref.current?.hangup()}
          />
        </>
      ) : (
        <>
          <Text style={[s.p, { color: "white" }]}>
            Keep this screen open for incoming calls. Use the system dialer for
            emergencies.
          </Text>
          {line.ready && (
            <>
              <TextInput
                style={s.input}
                keyboardType="phone-pad"
                accessibilityLabel="Voice number"
                placeholder="Phone number"
                placeholderTextColor={muted}
                value={number}
                onChangeText={enter}
                maxLength={24}
              />
              <Button
                light
                label="Call from this phone"
                icon="phone"
                disabled={!/^(?:[+]?\d{7,15}|\*43)$/.test(phone)}
                onPress={() =>
                  Alert.alert(
                    "Call " + phone + "?",
                    "Routes through " +
                      config.domain +
                      ". Call charges may apply.",
                    [
                      { text: "Cancel" },
                      { text: "Call", onPress: () => ref.current?.dial(phone) },
                    ],
                  )
                }
              />
            </>
          )}
          <Button label="Disconnect voice" icon="power" onPress={close} />
        </>
      )}
    </View>
  );
}

function Controls({ state, act }) {
  const [number, setNumber] = useState(""),
    [body, setBody] = useState("");
  const phone = number.replace(/[\s()-]/g, "");
  const disabled = state.offline || state.busy;
  const valid = /^[+]?[0-9]{7,15}$/.test(phone);
  const ring = state.call === 1,
    active = state.call === 2;
  function confirm(action) {
    const verb = action === "send" ? "Text" : "Call";
    Alert.alert(
      verb + " " + phone + "?",
      "Uses the host SIM. Carrier rates may apply.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: verb,
          onPress: () =>
            act({ action, number: phone, body: action === "send" ? body : "" }),
        },
      ],
    );
  }
  return (
    <>
      <View style={[s.card, s.dark]}>
        <Text style={[s.tag, { color: mint }]}>
          {state.carrier || "DEFAULT SIM"}
        </Text>
        <Text style={[s.h, { color: "white" }]}>
          {state.offline
            ? "Connection paused"
            : ring
              ? "Incoming call"
              : active
                ? "Call in progress"
                : state.call === 0
                  ? "Line idle"
                  : "Call state unavailable"}
        </Text>
        <Text style={[s.p, { color: "#CEE0DB" }]}>
          Audio uses the host or its headset. Use the phone app for emergencies.
        </Text>
        {ring && (
          <Button
            light
            label="Answer on host"
            icon="phone-incoming"
            disabled={disabled}
            onPress={() => act({ action: "answer" })}
          />
        )}
        {(ring || active) && (
          <Button
            danger
            label={ring ? "Decline" : "Hang up"}
            icon="phone-off"
            disabled={disabled}
            onPress={() => act({ action: "end" })}
          />
        )}
      </View>
      <View style={s.card}>
        <Text style={s.h}>Call or text</Text>
        <TextInput
          style={s.input}
          accessibilityLabel="Recipient number"
          placeholderTextColor={muted}
          placeholder="Phone number"
          keyboardType="phone-pad"
          value={number}
          onChangeText={setNumber}
          maxLength={24}
        />
        {!!number && !valid && (
          <Copy>Enter 7–15 digits with an optional leading +.</Copy>
        )}
        <Button
          label="Call on host"
          icon="phone"
          disabled={!valid || disabled || active || ring}
          onPress={() => confirm("dial")}
        />
        <TextInput
          style={[s.input, { minHeight: 96, textAlignVertical: "top" }]}
          accessibilityLabel="SMS message"
          multiline
          maxLength={480}
          placeholderTextColor={muted}
          placeholder="Write a text…"
          value={body}
          onChangeText={setBody}
        />
        <Button
          light
          label={"Send SMS · " + body.length + "/480"}
          icon="send"
          disabled={!valid || disabled || !body.trim()}
          onPress={() => confirm("send")}
        />
        {(state.busy || !!state.notice) && (
          <Text accessibilityLiveRegion="polite" style={s.p}>
            {state.busy ? "Waiting for host…" : state.notice}
          </Text>
        )}
      </View>
      <Text style={s.h}>Session messages</Text>
      {!state.messages?.length && (
        <Copy>
          New SMS will appear here while connected. Only the last 30 are kept.
        </Copy>
      )}
      {state.messages?.map((m, i) => (
        <Pressable
          accessibilityRole="button"
          key={m.time + "-" + i}
          style={s.card}
          onPress={() => setNumber(m.number)}
        >
          <Text style={s.tag}>
            {m.out ? "TO" : "FROM"} {m.number} ·{" "}
            {new Date(m.time).toLocaleTimeString()}
          </Text>
          <Text selectable style={s.p}>
            {m.body}
          </Text>
        </Pressable>
      ))}
      <View style={s.card}>
        <Text style={s.h}>Mobile data</Text>
        <Copy>
          Enable mobile data and Wi-Fi hotspot on the SIM phone. Join that
          hotspot in Wi-Fi settings to use its data plan. If you change
          networks, pair again.
        </Copy>
      </View>
    </>
  );
}
