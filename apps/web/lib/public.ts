import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getSummaryBySlug } from "@systemvigil/db";

export const loadPublic = cache(async (slug: string) => {
  const res = await getSummaryBySlug(slug.toLowerCase());
  if (!res) notFound();
  return res;
});
