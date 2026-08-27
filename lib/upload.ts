export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export type UploadValidation =
  | { ok: true }
  | { ok: false; code: "missing_file" | "unsupported_type" | "file_too_large" };

export function validateImageUpload(
  file: { type: string; size: number } | null,
): UploadValidation {
  if (!file) return { ok: false, code: "missing_file" };
  if (
    !ACCEPTED_IMAGE_TYPES.includes(
      file.type as (typeof ACCEPTED_IMAGE_TYPES)[number],
    )
  ) {
    return { ok: false, code: "unsupported_type" };
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    return { ok: false, code: "file_too_large" };
  }
  return { ok: true };
}
