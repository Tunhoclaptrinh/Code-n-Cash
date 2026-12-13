import { platform } from "../api/platform";
import { WORKFLOW_KEYS } from "../api/domain";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getUser,
  signIn as signInRequest,
  signInDemo as signInDemoRequest,
} from "../api/auth.api";
import type { User } from "../api/types";

const STORAGE_KEY = "scw.session.userId";

interface SessionValue {
  user: User | null;
  /** True while a stored session is being restored on first load. */
  restoring: boolean;
  restoreError: boolean;
  retryRestore: () => void;
  signIn: (email: string, password: string) => Promise<User>;
  /** One-click sign-in with a sample account (only when the API allows demo sign-in). */
  signInDemo: (email: string) => Promise<User>;
  signOut: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

function readStoredUserId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredUserId(userId: string | null): void {
  try {
    if (userId) localStorage.setItem(STORAGE_KEY, userId);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage can be unavailable (private mode); the session then lasts for the page lifetime */
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [restoring, setRestoring] = useState(() => readStoredUserId() !== null);

  const restoreRequest = useRef<AbortController | null>(null);
  const [restoreError, setRestoreError] = useState(false),
    [restoreAttempt, setRestoreAttempt] = useState(0);
  const retryRestore = useCallback(() => {
    setRestoreError(false);
    setRestoring(true);
    setRestoreAttempt((value) => value + 1);
  }, []);
  useEffect(() => {
    const storedUserId = readStoredUserId();
    if (!storedUserId) {
      setRestoring(false);
      return;
    }
    const controller = new AbortController();
    restoreRequest.current = controller;
    void getUser(storedUserId, controller.signal)
      .then((restored) => {
        if (controller.signal.aborted) return;
        setUser(restored);
        if (!restored) writeStoredUserId(null);
        setRestoreError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRestoreError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRestoring(false);
      });
    return () => controller.abort();
  }, [restoreAttempt]);

  useEffect(() => {
    const clear = () => {
      restoreRequest.current?.abort();
      writeStoredUserId(null);
      queryClient.clear();
      setUser(null);
      setRestoreError(false);
      setRestoring(false);
    };
    window.addEventListener("codecash:unauthorized", clear);
    const refresh = () =>
      void queryClient.invalidateQueries({
        predicate: (query) =>
          WORKFLOW_KEYS.includes(String(query.queryKey[0])) ||
          (query.queryKey[0] === "resource" &&
            [
              "audit",
              "documents",
              "contract-drafts",
              "milestone-templates",
            ].includes(String(query.queryKey[1]))),
      });
    window.addEventListener("codecash:workflow-changed", refresh);
    return () => {
      window.removeEventListener("codecash:unauthorized", clear);
      window.removeEventListener("codecash:workflow-changed", refresh);
    };
  }, [queryClient]);
  const start = useCallback(
    (signedIn: User) => {
      restoreRequest.current?.abort();
      writeStoredUserId(signedIn.id);
      queryClient.clear();
      setUser(signedIn);
      setRestoreError(false);
      setRestoring(false);
      return signedIn;
    },
    [queryClient],
  );
  const signIn = useCallback(
    async (email: string, password: string) =>
      start(await signInRequest(email, password)),
    [start],
  );
  const signInDemo = useCallback(
    async (email: string) => start(await signInDemoRequest(email)),
    [start],
  );

  const signOut = useCallback(() => {
    void platform.post("/auth/logout", {}).catch(() => {});
    localStorage.removeItem("codecash.accessToken");
    writeStoredUserId(null);
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  const value = useMemo(
    () => ({
      user,
      restoring,
      restoreError,
      retryRestore,
      signIn,
      signInDemo,
      signOut,
    }),
    [user, restoring, restoreError, retryRestore, signIn, signInDemo, signOut],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const context = useContext(SessionContext);
  if (!context)
    throw new Error("useSession must be used inside <SessionProvider>");
  return context;
}

/** For screens that only render for a signed-in user. */
export function useCurrentUser(): User {
  const { user } = useSession();
  if (!user) throw new Error("useCurrentUser called without a signed-in user");
  return user;
}
