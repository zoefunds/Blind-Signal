declare module "circomlibjs" {
  export function buildPoseidon(): Promise<{
    (values: bigint[]): Uint8Array;
    F: { toObject: (value: Uint8Array) => bigint };
  }>;
}
declare module "snarkjs" {
  export const groth16: {
    fullProve: (input: unknown, wasm: string | Uint8Array, zkey: string | Uint8Array) => Promise<{proof: {pi_a:string[];pi_b:string[][];pi_c:string[]};publicSignals:string[]}>;
    verify: (vk: unknown, signals: string[], proof: unknown) => Promise<boolean>;
  };
}
