import { expect, it, vi } from "vitest";
import { ApiClient } from "@codecash/api-client";
it("an obsolete unauthorized response cannot clear a newer login", async () => {
  let token = "old-login",
    respond!: (value: Response) => void;
  const unauthorized = vi.fn();
  const client = new ApiClient({
    baseUrl: "/api/v1",
    getToken: () => token,
    onUnauthorized: unauthorized,
    fetch: vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    ),
  });
  const result = expect(client.get("/auth/me")).rejects.toMatchObject({
    status: 401,
  });
  token = "new-login";
  respond(
    new Response(JSON.stringify({ code: "EXPIRED" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    }),
  );
  await result;
  expect(unauthorized).not.toHaveBeenCalled();
});
