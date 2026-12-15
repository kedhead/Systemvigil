import { getStorage } from "firebase-admin/storage";
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  ATTACHMENTS_PER_UPDATE,
  type Attachment,
  type AttachmentDoc,
} from "@systemvigil/core";
import { adminApp, firestore } from "./admin";
import { withId } from "./refs";

/** Cloud Storage bucket for attachments. Defaults to the project's Firebase bucket. */
export function bucket() {
  const app = adminApp();
  const name = process.env.FIREBASE_STORAGE_BUCKET || `${app.options.projectId ?? process.env.GOOGLE_CLOUD_PROJECT}.firebasestorage.app`;
  return getStorage(app).bucket(name);
}

const attachmentsCol = (orgId: string) => firestore().collection(`orgs/${orgId}/attachments`);

function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() || "file";
  return base.replace(/[^\w.\- ()]+/g, "_").slice(-120) || "file";
}

/** Store an uploaded file. It stays private until it's posted with an update. */
export async function saveAttachment(orgId: string, uid: string, file: { name: string; contentType: string; bytes: Buffer }, now = Date.now()): Promise<Attachment> {
  if (!(ATTACHMENT_TYPES as readonly string[]).includes(file.contentType)) {
    throw new Error("That file type isn't supported. Use an image, PDF, text, CSV or Office file.");
  }
  if (file.bytes.length === 0) throw new Error("That file is empty");
  if (file.bytes.length > ATTACHMENT_MAX_BYTES) throw new Error("Files can be up to 10 MB");
  const ref = attachmentsCol(orgId).doc();
  const name = cleanName(file.name);
  const path = `orgs/${orgId}/attachments/${ref.id}/${name}`;
  await bucket().file(path).save(file.bytes, { contentType: file.contentType, resumable: false, metadata: { cacheControl: "private, max-age=0" } });
  const doc: Omit<AttachmentDoc, "id"> = { name, size: file.bytes.length, contentType: file.contentType, path, createdBy: uid, createdAt: now, ref: null };
  await ref.set(doc);
  return { id: ref.id, name, size: doc.size, contentType: doc.contentType };
}

/**
 * Attach uploaded files to an incident or maintenance. Files must belong to
 * this org and not already be posted elsewhere. Returns their metadata in the
 * order given.
 */
export async function claimAttachments(
  orgId: string,
  ids: string[],
  ref: { kind: "incident" | "maintenance"; id: string; internal: boolean },
): Promise<Attachment[]> {
  const unique = [...new Set(ids)].filter((id) => /^[\w-]{1,64}$/.test(id));
  if (unique.length === 0) return [];
  if (unique.length > ATTACHMENTS_PER_UPDATE) throw new Error(`Attach up to ${ATTACHMENTS_PER_UPDATE} files per update`);
  const snaps = await Promise.all(unique.map((id) => attachmentsCol(orgId).doc(id).get()));
  const out: Attachment[] = [];
  const batch = firestore().batch();
  for (const snap of snaps) {
    if (!snap.exists) continue; // removed or never uploaded: skip quietly
    const a = withId<AttachmentDoc>(snap);
    if (a.ref && (a.ref.kind !== ref.kind || a.ref.id !== ref.id)) continue;
    batch.update(snap.ref, { ref });
    out.push({ id: a.id, name: a.name, size: a.size, contentType: a.contentType });
  }
  await batch.commit();
  return out;
}

/** Look up an attachment for serving. */
export async function getAttachment(orgId: string, id: string): Promise<AttachmentDoc | null> {
  if (!/^[\w-]{1,64}$/.test(id)) return null;
  const snap = await attachmentsCol(orgId).doc(id).get();
  return snap.exists ? withId<AttachmentDoc>(snap) : null;
}

export async function readAttachment(a: AttachmentDoc): Promise<Buffer> {
  const [buf] = await bucket().file(a.path).download();
  return buf;
}
