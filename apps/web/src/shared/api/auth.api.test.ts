import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@codecash/api-client";
import { getUser } from "./auth.api";
import { platform } from "./platform";
vi.mock("./platform", () => ({ platform: { get: vi.fn() } }));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  localStorage.clear();
});
describe("session restoration transport", () => {
  it("only an authentication rejection ends the stored session", async () => {
    vi.mocked(platform.get).mockRejectedValue(
      new ApiError(401, "UNAUTHORIZED", "Expired"),
    );
    expect(await getUser("u-owner")).toBeNull();
    expect(platform.get).toHaveBeenCalledTimes(1);
  });
  it("bounds gateway retries and leaves credentials available for an explicit retry", async () => {
    vi.useFakeTimers();
    localStorage.setItem("codecash.accessToken", "keep-session");
    vi.mocked(platform.get).mockRejectedValue(
      new ApiError(503, "UNAVAILABLE", "Unavailable"),
    );
    const result = expect(getUser("u-owner")).rejects.toMatchObject({
      status: 503,
    });
    await vi.advanceTimersByTimeAsync(250);
    await result;
    expect(platform.get).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem("codecash.accessToken")).toBe("keep-session");
  });
  it("does not replay a restoration after its owner cancels it", async () => {
    vi.useFakeTimers();
    vi.mocked(platform.get).mockRejectedValue(new TypeError("Network down"));
    const controller = new AbortController();
    const result = expect(
      getUser("u-owner", controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await vi.advanceTimersByTimeAsync(250);
    await result;
    expect(platform.get).toHaveBeenCalledTimes(1);
  });
});
