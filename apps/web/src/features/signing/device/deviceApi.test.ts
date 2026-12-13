import { afterEach, expect, it, vi } from "vitest";
import { platform } from "@/shared/api/platform";
import { getDeviceSession } from "./deviceApi";
vi.mock("@/shared/api/platform", () => ({ platform: { get: vi.fn() } }));
afterEach(() => vi.clearAllMocks());
it("does not request a remote device session when the deployment signs locally", async () => {
  vi.mocked(platform.get).mockResolvedValue({ remote: false });
  expect(await getDeviceSession()).toBeNull();
  expect(platform.get).toHaveBeenCalledExactlyOnceWith("/signing/capabilities");
});
it("enrolls the device when remote signing is enabled", async () => {
  const session = { token: "device-token", expiresAt: "2030-01-01T00:00:00Z" };
  vi.mocked(platform.get)
    .mockResolvedValueOnce({ remote: true })
    .mockResolvedValueOnce(session);
  expect(await getDeviceSession()).toEqual(session);
  expect(platform.get).toHaveBeenNthCalledWith(2, "/signing/device-session");
});
