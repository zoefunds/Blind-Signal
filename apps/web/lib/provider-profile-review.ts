export function providerProfileReview(method: string, args: Record<string, unknown>): [string, string][] {
  if (method !== "register_provider" && method !== "update_provider") return [];
  if (typeof args.provider !== "string" || !/^G[A-Z2-7]{55}$/.test(args.provider) ||
      !(args.metadata_hash instanceof Uint8Array) || args.metadata_hash.length !== 32 ||
      (method === "update_provider" && typeof args.active !== "boolean")) {
    throw new Error("PROVIDER_PROFILE_REVIEW_INVALID");
  }
  const rows: [string, string][] = [
    ["Provider", args.provider],
    ["Public profile hash", Array.from(args.metadata_hash, byte => byte.toString(16).padStart(2, "0")).join("")],
  ];
  if (method === "update_provider") rows.push(["Provider availability", args.active ? "Active" : "Inactive"]);
  return rows;
}

export function providerProfileSignedArgs(method: string, values: unknown[]): Record<string, unknown> | null {
  if (method !== "register_provider" && method !== "update_provider") return null;
  if (values.length !== (method === "register_provider" ? 2 : 3)) throw new Error("PROVIDER_PROFILE_REVIEW_INVALID");
  return { provider: values[0], metadata_hash: values[1], ...(method === "update_provider" ? { active: values[2] } : {}) };
}
