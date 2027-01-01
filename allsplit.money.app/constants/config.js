import { Platform } from "react-native";
import Constants from "expo-constants";

/** API host or full base URL (no trailing slash). */
const PRODUCTION_API_URL = "https://mobileapi.allsplit.money";
/* To use production in dev, set LOCAL_DEV_IP = PRODUCTION_API_URL. */
const LOCAL_DEV_IP = __DEV__ ? "http://192.168.10.110:8000" : PRODUCTION_API_URL;
const API_PORT = 8000;

function isFullUrl(value) {
  return /^https?:\/\//i.test(value);
}

function resolveDevApiHost() {
  if (Platform.OS === "android") {
    return Constants.isDevice ? LOCAL_DEV_IP : LOCAL_DEV_IP;
  }

  if (Platform.OS === "ios") {
    return Constants.isDevice ? LOCAL_DEV_IP : LOCAL_DEV_IP;
  }

  return LOCAL_DEV_IP;
}

function buildDefaultApiBaseUrl() {
  const host = resolveDevApiHost();

  if (isFullUrl(host)) {
    return host.replace(/\/$/, "");
  }

  return `http://${host}:${API_PORT}`;
}

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") ?? buildDefaultApiBaseUrl();

/** Public link included in invites sent to people who don't use AllSplit yet. */
export const APP_INVITE_URL =
  process.env.EXPO_PUBLIC_INVITE_URL || "https://mobileapi.allsplit.money";

/** Client-side notification flags — mirror API env when providers are wired. */
export const FEATURE_FLAGS = {
  enableSms: process.env.EXPO_PUBLIC_ENABLE_SMS === "true",
  enableWhatsapp: process.env.EXPO_PUBLIC_ENABLE_WHATSAPP === "true",
  enablePush: process.env.EXPO_PUBLIC_ENABLE_PUSH === "true",
  // Opt-in only — release builds stay off unless explicitly enabled.
  otpTestMode: process.env.EXPO_PUBLIC_OTP_TEST_MODE === "true",
};

if (__DEV__) {
  console.log("AllSplit API URL:", API_BASE_URL);
}
