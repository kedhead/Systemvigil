import Link from "next/link";

/** Small "you've hit a plan limit" box with a link to the Plan page. */
export function PlanNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      {children} <Link href="/dashboard/plan" className="font-medium underline">See plans</Link>
    </div>
  );
}
