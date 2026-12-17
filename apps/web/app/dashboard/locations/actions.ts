"use server";
import { revalidatePath } from "next/cache";
import { assertFeature, locationInputSchema } from "@systemvigil/core";
import { createLocation, deleteLocation, getEntitlements, moveLocation, updateLocation } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

const coord = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v === "" ? null : Number(v);
};

function parse(fd: FormData) {
  return locationInputSchema.parse({ name: str(fd, "name"), detail: str(fd, "detail"), lat: coord(fd, "lat"), lng: coord(fd, "lng") });
}

function done() {
  revalidatePath("/dashboard", "layout");
  revalidatePath("/s/[slug]", "page");
}

export async function saveLocation(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    assertFeature(await getEntitlements(s.orgId), "containers", "Locations");
    const input = parse(fd);
    const id = str(fd, "id");
    if (id) {
      await updateLocation(s.orgId, s.pageId, id, input);
      await audit(s, "location.edited", { type: "location", id, name: input.name });
      done();
      return "Saved";
    }
    const newId = await createLocation(s.orgId, s.pageId, input);
    await audit(s, "location.created", { type: "location", id: newId, name: input.name }, { onMap: input.lat !== null });
    done();
    return `Added ${input.name}. Pick which components run there on the Components page.`;
  });
}

export async function reorderLocation(fd: FormData) {
  const s = await requireEditor();
  await moveLocation(s.orgId, s.pageId, str(fd, "id"), str(fd, "dir") === "up" ? "up" : "down");
  done();
}

export async function removeLocation(fd: FormData) {
  const s = await requireEditor();
  const l = await deleteLocation(s.orgId, s.pageId, str(fd, "id"));
  if (l) await audit(s, "location.deleted", { type: "location", id: l.id, name: l.name });
  done();
}
