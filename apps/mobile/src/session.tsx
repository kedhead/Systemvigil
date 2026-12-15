import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { onAuthStateChanged, type User } from "@react-native-firebase/auth";
import { api, ApiError, type Me } from "./api";
import { auth } from "./firebase";

type State =
  | { status: "loading" }
  | { status: "signedOut" }
  /** Signed in, but the web API couldn't give us an org (no org yet, or offline). */
  | { status: "noOrg"; user: User; message: string }
  | { status: "ready"; user: User; me: Me };

const Ctx = createContext<{ state: State; refresh: () => Promise<void> }>({ state: { status: "loading" }, refresh: async () => {} });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: "loading" });

  const load = useCallback(async (user: User | null) => {
    if (!user) return setState({ status: "signedOut" });
    try {
      const me = await api<Me>("/me");
      setState({ status: "ready", user, me });
    } catch (e) {
      const message =
        e instanceof ApiError && e.code === "no_org"
          ? "Your account isn't part of an organization yet. Finish setup on the System Vigil website, then come back."
          : e instanceof Error
            ? e.message
            : "Couldn't load your account.";
      setState({ status: "noOrg", user, message });
    }
  }, []);

  useEffect(() => onAuthStateChanged(auth(), (u) => void load(u)), [load]);

  const refresh = useCallback(() => load(auth().currentUser), [load]);
  return <Ctx.Provider value={{ state, refresh }}>{children}</Ctx.Provider>;
}

export function useSession() {
  return useContext(Ctx);
}

/** For screens inside the signed-in area. */
export function useMe(): Me {
  const { state } = useSession();
  if (state.status !== "ready") throw new Error("useMe outside the signed-in area");
  return state.me;
}
