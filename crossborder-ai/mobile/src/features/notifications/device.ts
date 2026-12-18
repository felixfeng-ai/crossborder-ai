import { unregisterDevice } from "@/api/client";
import {
  deleteSecureItem,
  getSecureItem,
  setSecureItem,
} from "@/security/storage";

const DEVICE_ID_KEY = "veyaship.mobile.push_device_id";

export async function rememberPushDevice(deviceId: string) {
  await setSecureItem(DEVICE_ID_KEY, deviceId);
}

export async function getRememberedDeviceId() {
  return getSecureItem(DEVICE_ID_KEY);
}

export async function unregisterRememberedDevice(token: string) {
  const deviceId = await getRememberedDeviceId();
  if (!deviceId) return;
  await unregisterDevice(token, deviceId);
  await deleteSecureItem(DEVICE_ID_KEY);
}

export async function clearRememberedDevice() {
  await deleteSecureItem(DEVICE_ID_KEY);
}
