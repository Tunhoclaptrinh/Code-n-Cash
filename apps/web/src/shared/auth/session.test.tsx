import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getUser, signIn } from "../api/auth.api";
import type { User } from "../api/types";
import { SessionProvider, useSession } from "./session";
vi.mock("../api/auth.api", () => ({
  getUser: vi.fn(),
  signIn: vi.fn(),
  signInDemo: vi.fn(),
}));
const user = {
  id: "u-owner",
  email: "owner@example.test",
  role: "CONTRACT_OWNER",
  permissions: [],
} as unknown as User;
function setup() {
  localStorage.setItem("scw.session.userId", user.id);
  localStorage.setItem("codecash.accessToken", "keep-token");
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(() => useSession(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={cache}>
        <SessionProvider>{children}</SessionProvider>
      </QueryClientProvider>
    ),
  });
}
afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});
it("shows a recoverable restore error and retries without losing the session", async () => {
  vi.mocked(getUser).mockRejectedValue(new Error("Gateway down"));
  const { result } = setup();
  await waitFor(() => expect(result.current.restoreError).toBe(true));
  expect(result.current.restoring).toBe(false);
  expect(localStorage.getItem("scw.session.userId")).toBe(user.id);
  expect(localStorage.getItem("codecash.accessToken")).toBe("keep-token");
  vi.mocked(getUser).mockResolvedValue(user);
  act(() => result.current.retryRestore());
  await waitFor(() => expect(result.current.user?.id).toBe(user.id));
  expect(result.current.restoreError).toBe(false);
});
it("clears the saved identity after an authentication rejection", async () => {
  vi.mocked(getUser).mockResolvedValue(null);
  const { result } = setup();
  await waitFor(() => expect(result.current.restoring).toBe(false));
  expect(localStorage.getItem("scw.session.userId")).toBeNull();
  expect(result.current.restoreError).toBe(false);
});
it("a late restoration cannot replace a new sign-in", async () => {
  let finish!: (value: User) => void;
  vi.mocked(getUser).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const next = { ...user, id: "u-new" };
  vi.mocked(signIn).mockResolvedValue(next);
  const { result } = setup();
  await act(() => result.current.signIn(next.email, "test-password"));
  await act(async () => finish(user));
  expect(result.current.user?.id).toBe(next.id);
  expect(localStorage.getItem("scw.session.userId")).toBe(next.id);
});
