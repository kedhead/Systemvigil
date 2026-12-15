import { FieldValue } from "firebase-admin/firestore";
import type { Device, DeviceInput } from "@systemvigil/core";
import { firestore } from "./admin";
import { refs, withId } from "./refs";

/** Save or refresh a phone. One doc per app install; a new token replaces the old one. */
export async function registerDevice(uid: string, input: DeviceInput, now = Date.now()) {
  const ref = refs.devices(uid).doc(input.deviceId);
  // A token belongs to one install. If it moved to another account (sign out, sign in as someone else), drop the old copy.
  const dupes = await firestore().collectionGroup("devices").where("token", "==", input.token).get();
  await Promise.all(dupes.docs.filter((d) => d.ref.path !== ref.path).map((d) => d.ref.delete()));
  const existing = await ref.get();
  await ref.set(
    {
      token: input.token,
      platform: input.platform,
      name: input.name,
      appVersion: input.appVersion,
      enabled: input.enabled,
      lastSeenAt: now,
      ...(existing.exists ? {} : { createdAt: now }),
    },
    { merge: true },
  );
}

export async function setDeviceEnabled(uid: string, deviceId: string, enabled: boolean) {
  const ref = refs.devices(uid).doc(deviceId);
  if (!(await ref.get()).exists) throw new Error("Device not found");
  await ref.update({ enabled });
}

export async function removeDevice(uid: string, deviceId: string) {
  await refs.devices(uid).doc(deviceId).delete();
}

export async function listDevices(uid: string): Promise<Device[]> {
  const snap = await refs.devices(uid).get();
  return snap.docs.map((d) => withId<Device>(d)).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

/** Phones with push on, for each user. */
export async function activeDevicesFor(uids: string[]): Promise<Map<string, Device[]>> {
  const out = new Map<string, Device[]>();
  await Promise.all(
    uids.map(async (uid) => {
      const snap = await refs.devices(uid).where("enabled", "==", true).get();
      if (!snap.empty) out.set(uid, snap.docs.map((d) => withId<Device>(d)));
    }),
  );
  return out;
}

/** Forget tokens FCM says are dead (app uninstalled, token rotated). */
export async function dropStaleDevices(stale: { uid: string; deviceId: string }[]) {
  await Promise.all(stale.map((s) => refs.devices(s.uid).doc(s.deviceId).delete()));
}

/** Member preference: team alerts as push on my phones. */
export async function setTeamPush(orgId: string, uid: string, on: boolean) {
  await refs.members(orgId).doc(uid).update({ teamPush: on ? FieldValue.delete() : false });
}
