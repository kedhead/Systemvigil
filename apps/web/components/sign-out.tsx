"use client";
import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { clientAuth } from "@/lib/firebase-client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      className="text-left text-sm text-slate-500 hover:text-slate-900"
      onClick={async () => {
        await fetch("/api/session", { method: "DELETE" });
        await signOut(clientAuth()).catch(() => {});
        router.push("/login");
        router.refresh();
      }}
    >
      Sign out
    </button>
  );
}
