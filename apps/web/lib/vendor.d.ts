declare module "circomlibjs" {
  export function buildPoseidon(): Promise<{
    (values: bigint[]): Uint8Array;
    F: { toObject: (value: Uint8Array) => bigint };
  }>;
}
