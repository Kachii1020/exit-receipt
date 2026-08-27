import { describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, validateImageUpload } from "./upload";

describe("validateImageUpload", () => {
  it("accepts one supported compressed image", () => {
    expect(validateImageUpload({ type: "image/webp", size: 42_000 })).toEqual({
      ok: true,
    });
  });

  it("rejects PDF input", () => {
    expect(
      validateImageUpload({ type: "application/pdf", size: 42_000 }),
    ).toEqual({
      ok: false,
      code: "unsupported_type",
    });
  });

  it("rejects an image above 3 MB", () => {
    expect(
      validateImageUpload({ type: "image/png", size: MAX_IMAGE_BYTES + 1 }),
    ).toEqual({ ok: false, code: "file_too_large" });
  });
});
