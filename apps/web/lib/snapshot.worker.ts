/// <reference lib="webworker" />
import { buildPoseidon } from "circomlibjs";
const F =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;
self.onmessage = async (
  event: MessageEvent<{
    values: string[];
    scope: string;
    version: string;
    template: string;
  }>,
) => {
  try {
    const { values, scope, version, template } = event.data;
    if (values.length !== 16) throw new Error("Exactly 16 values required");
    const nums = values.map((s) => {
      if (!/^(0|[1-9][0-9]*)$/.test(s) || BigInt(s) > 4294967295n)
        throw new Error(
          "Each slot must be a canonical unsigned 32-bit integer",
        );
      return BigInt(s);
    });
    let salt = 0n;
    while (salt === 0n || salt >= F) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      salt = BigInt(
        "0x" +
          Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join(""),
      );
    }
    const p = await buildPoseidon();
    const h = (xs: bigint[]) => p.F.toObject(p(xs));
    let root = h([1n, BigInt(scope), BigInt(template), BigInt(version), salt]);
    for (let i = 0; i < 16; i++) root = h([2n, root, BigInt(i), nums[i]]);
    self.postMessage({
      ok: true,
      snapshot: {
        values,
        salt: salt.toString(),
        scope_tag: scope,
        snapshot_version: version,
        template_id: template,
        root: root.toString(),
      },
    });
  } catch {
    self.postMessage({
      ok: false,
      error:
        "Invalid snapshot or local commitment failure. Use exactly 16 unsigned integer strings; no values have been uploaded.",
    });
  }
};
