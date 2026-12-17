import { componentToApi, type Component, type ComponentGroup } from "@systemvigil/core";
import { refs, withId } from "@systemvigil/db";
import { handleApi } from "@/lib/api";

/** GET /api/v1/components */
export function GET(req: Request) {
  return handleApi(req, "read", async ({ orgId, pageId }) => {
    const [groups, comps] = await Promise.all([refs.groups(orgId, pageId).get(), refs.components(orgId, pageId).orderBy("order").get()]);
    const g = groups.docs.map((d) => withId<ComponentGroup>(d));
    return comps.docs.map((d) => componentToApi(withId<Component>(d), g));
  });
}
