// Private status pages: the same pages as /s/<slug>, rendered per request
// (never cached) after the proxy checked the viewer. Not reachable directly.
export { default, generateMetadata } from "../../s/[slug]/layout";
export const dynamic = "force-dynamic";
