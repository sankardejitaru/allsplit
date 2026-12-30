import * as ImageManipulator from "expo-image-manipulator";
import { Platform } from "react-native";

// Android streams FormData files from disk and can't resend that stream when it
// retries on a connection the server already closed ("Stream Closed").
// An in-memory body can be resent safely.
const USE_BUFFERED_UPLOAD = Platform.OS === "android";

const BASE64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function getImageUploadMeta(imageUri) {
  const lower = String(imageUri || "").toLowerCase();
  const isJpeg = lower.includes(".jpg") || lower.includes(".jpeg");

  return {
    name: isJpeg ? "bill.jpg" : "bill.png",
    type: isJpeg ? "image/jpeg" : "image/png",
  };
}

export function buildScanFormData(imageUri) {
  const { name, type } = getImageUploadMeta(imageUri);
  const formData = new FormData();

  formData.append("file", {
    uri: imageUri,
    name,
    type,
  });

  return formData;
}

function writeAscii(target, offset, text) {
  for (let i = 0; i < text.length; i += 1) {
    target[offset + i] = text.charCodeAt(i);
  }
}

function buildBufferedUpload(base64, { name, type }) {
  const boundary = `----AllSplit${Date.now().toString(16)}${Math.random()
    .toString(16)
    .slice(2)}`;
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${name}"\r\n` +
    `Content-Type: ${type}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;

  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const size = Math.floor((base64.length * 3) / 4) - padding;
  const body = new Uint8Array(head.length + size + tail.length);

  const lookup = new Uint8Array(128);
  for (let i = 0; i < BASE64_CHARS.length; i += 1) {
    lookup[BASE64_CHARS.charCodeAt(i)] = i;
  }

  writeAscii(body, 0, head);
  let offset = head.length;
  const end = head.length + size;
  for (let i = 0; i < base64.length; i += 4) {
    const chunk =
      (lookup[base64.charCodeAt(i)] << 18) |
      (lookup[base64.charCodeAt(i + 1)] << 12) |
      (lookup[base64.charCodeAt(i + 2)] << 6) |
      lookup[base64.charCodeAt(i + 3)];
    body[offset++] = (chunk >> 16) & 255;
    if (offset < end) body[offset++] = (chunk >> 8) & 255;
    if (offset < end) body[offset++] = chunk & 255;
  }
  writeAscii(body, end, tail);

  return {
    body,
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
  };
}

/** Returns the request body and headers for uploading a prepared bill image. */
export function buildScanUpload({ uri, base64 }) {
  if (USE_BUFFERED_UPLOAD && base64) {
    return buildBufferedUpload(base64, getImageUploadMeta(uri));
  }
  return { body: buildScanFormData(uri), headers: {} };
}

export async function prepareBillImage(imageUri) {
  if (!imageUri || imageUri === "NA") {
    return { uri: imageUri };
  }

  try {
    const result = await ImageManipulator.manipulateAsync(
      imageUri,
      [{ resize: { width: 1600 } }],
      {
        compress: 0.72,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: USE_BUFFERED_UPLOAD,
      }
    );

    return { uri: result.uri, base64: result.base64 };
  } catch (error) {
    console.log("AllSplit image prep warning:", error?.message ?? error);
    return { uri: imageUri };
  }
}
