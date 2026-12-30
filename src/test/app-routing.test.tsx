import { describe, expect, it } from "vitest";

import { GET } from "@/app/api/public/[...path]/route";

describe("Next.js public API route", () => {
  it("forwards the public path and query to the existing API handler", async () => {
    const request = new Request(
      "http://localhost/api/public/market/candles?symbol=INVALID&interval=1m",
    );

    const response = await GET(request);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      ok: false,
      error: "Unsupported forex pair or chart interval.",
    });
  });
});
