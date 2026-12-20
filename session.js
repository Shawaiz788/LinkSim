import { requireOptionalNativeModule } from "expo-modules-core";
import * as Crypto from "expo-crypto";
import nacl from "tweetnacl";
import { startHost, client } from "./transport";

nacl.setPRNG((dest) => Crypto.getRandomValues(dest));
export const bridge = requireOptionalNativeModule("SimBridge");
export const host = (ip, update) => startHost(bridge, ip, update);
export { client };
