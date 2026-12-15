import {Job, Vault, Config, Service, VaultParams, Counters, Provider, Snapshot, ServiceParams, Accounting, Quote, SnapshotParams, ContractEvent} from './types.ts';
import {Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address, xdr} from '@stellar/stellar-sdk';

export interface Client {
  get_job(args: { id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Job>>;
  get_vault(args: { id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Vault>>;
  get_config(options?: MethodOptions): Promise<AssembledTransaction<Config>>;
  refund_job(args: { id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  settle_job(args: { id: bigint; proof: Uint8Array; signals: Array<Uint8Array> }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  get_service(args: { id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Service>>;
  create_vault(args: { owner: string | Address; params: VaultParams }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  get_counters(options?: MethodOptions): Promise<AssembledTransaction<Counters>>;
  get_provider(args: { address: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<Provider>>;
  get_snapshot(args: { id: bigint; version: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Snapshot>>;
  revoke_vault(args: { id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  deposit_vault(args: { id: bigint; value: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  create_service(args: { provider: string | Address; params: ServiceParams }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  get_accounting(options?: MethodOptions): Promise<AssembledTransaction<Accounting>>;
  withdraw_vault(args: { id: bigint; value: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  update_provider(args: { provider: string | Address; metadata_hash: Uint8Array; active: boolean }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  create_agent_job(args: { id: bigint; quote: Quote }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  publish_snapshot(args: { id: bigint; params: SnapshotParams }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  create_direct_job(args: { buyer: string | Address; quote: Quote }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  register_provider(args: { provider: string | Address; metadata_hash: Uint8Array }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  set_service_active(args: { id: bigint; active: boolean }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  update_service_price(args: { id: bigint; price: bigint }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAABQAAAAAAAAAAAAAAB0NoYW5nZWQAAAAAAQAAAAdjaGFuZ2VkAAAAAAMAAAAAAAAABGtpbmQAAAARAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAAAAAAAAZzY2hlbWEAAAAAAAQAAAAAAAAAAg==", "AAAAAAAAAAAAAAAHZ2V0X2pvYgAAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAfQAAAAA0pvYgA=", "AAAAAAAAAAAAAAAJZ2V0X3ZhdWx0AAAAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAH0AAAAAVWYXVsdAAAAA==", "AAAAAAAAAAAAAAAKZ2V0X2NvbmZpZwAAAAAAAAAAAAEAAAfQAAAABkNvbmZpZwAA", "AAAAAAAAAAAAAAAKcmVmdW5kX2pvYgAAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAAA", "AAAAAAAAAAAAAAAKc2V0dGxlX2pvYgAAAAAAAwAAAAAAAAACaWQAAAAAAAYAAAAAAAAABXByb29mAAAAAAAD7gAAAQAAAAAAAAAAB3NpZ25hbHMAAAAD6gAAA+4AAAAgAAAAAA==", "AAAAAAAAAAAAAAALZ2V0X3NlcnZpY2UAAAAAAQAAAAAAAAACaWQAAAAAAAYAAAABAAAH0AAAAAdTZXJ2aWNlAA==", "AAAAAAAAAAAAAAAMY3JlYXRlX3ZhdWx0AAAAAgAAAAAAAAAFb3duZXIAAAAAAAATAAAAAAAAAAZwYXJhbXMAAAAAB9AAAAALVmF1bHRQYXJhbXMAAAAAAQAAAAY=", "AAAAAAAAAAAAAAAMZ2V0X2NvdW50ZXJzAAAAAAAAAAEAAAfQAAAACENvdW50ZXJz", "AAAAAAAAAAAAAAAMZ2V0X3Byb3ZpZGVyAAAAAQAAAAAAAAAHYWRkcmVzcwAAAAATAAAAAQAAB9AAAAAIUHJvdmlkZXI=", "AAAAAAAAAAAAAAAMZ2V0X3NuYXBzaG90AAAAAgAAAAAAAAACaWQAAAAAAAYAAAAAAAAAB3ZlcnNpb24AAAAABgAAAAEAAAfQAAAACFNuYXBzaG90", "AAAAAAAAAAAAAAAMcmV2b2tlX3ZhdWx0AAAAAQAAAAAAAAACaWQAAAAAAAYAAAAA", "AAAAAAAAAAAAAAANX19jb25zdHJ1Y3RvcgAAAAAAAAQAAAAAAAAABmRvbWFpbgAAAAAD7gAAACAAAAAAAAAACHZlcmlmaWVyAAAAEwAAAAAAAAAHdmtfaGFzaAAAAAPuAAAAIAAAAAAAAAAIdHJlYXN1cnkAAAATAAAAAA==", "AAAAAAAAAAAAAAANZGVwb3NpdF92YXVsdAAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAV2YWx1ZQAAAAAAAAsAAAAA", "AAAAAAAAAAAAAAAOY3JlYXRlX3NlcnZpY2UAAAAAAAIAAAAAAAAACHByb3ZpZGVyAAAAEwAAAAAAAAAGcGFyYW1zAAAAAAfQAAAADVNlcnZpY2VQYXJhbXMAAAAAAAABAAAABg==", "AAAAAAAAAAAAAAAOZ2V0X2FjY291bnRpbmcAAAAAAAAAAAABAAAH0AAAAApBY2NvdW50aW5nAAA=", "AAAAAAAAAAAAAAAOd2l0aGRyYXdfdmF1bHQAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAV2YWx1ZQAAAAAAAAsAAAAA", "AAAABQAAAAAAAAAAAAAAD1Byb3ZpZGVyQ2hhbmdlZAAAAAABAAAAEHByb3ZpZGVyX2NoYW5nZWQAAAACAAAAAAAAAAdhZGRyZXNzAAAAABMAAAABAAAAAAAAAAZzY2hlbWEAAAAAAAQAAAAAAAAAAg==", "AAAAAAAAAAAAAAAPdXBkYXRlX3Byb3ZpZGVyAAAAAAMAAAAAAAAACHByb3ZpZGVyAAAAEwAAAAAAAAANbWV0YWRhdGFfaGFzaAAAAAAAA+4AAAAgAAAAAAAAAAZhY3RpdmUAAAAAAAEAAAAA", "AAAAAAAAAAAAAAAQY3JlYXRlX2FnZW50X2pvYgAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAVxdW90ZQAAAAAAB9AAAAAFUXVvdGUAAAAAAAABAAAABg==", "AAAAAAAAAAAAAAAQcHVibGlzaF9zbmFwc2hvdAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAZwYXJhbXMAAAAAB9AAAAAOU25hcHNob3RQYXJhbXMAAAAAAAA=", "AAAAAAAAAAAAAAARY3JlYXRlX2RpcmVjdF9qb2IAAAAAAAACAAAAAAAAAAVidXllcgAAAAAAABMAAAAAAAAABXF1b3RlAAAAAAAH0AAAAAVRdW90ZQAAAAAAAAEAAAAG", "AAAAAAAAAAAAAAARcmVnaXN0ZXJfcHJvdmlkZXIAAAAAAAACAAAAAAAAAAhwcm92aWRlcgAAABMAAAAAAAAADW1ldGFkYXRhX2hhc2gAAAAAAAPuAAAAIAAAAAA=", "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", "AAAAAQAAAAAAAAAAAAAACFByb3ZpZGVyAAAABAAAAAAAAAAGYWN0aXZlAAAAAAABAAAAAAAAAAdhZGRyZXNzAAAAABMAAAAAAAAACmNyZWF0ZWRfYXQAAAAAAAYAAAAAAAAADW1ldGFkYXRhX2hhc2gAAAAAAAPuAAAAIA==", "AAAAAQAAAAAAAAAAAAAACFNuYXBzaG90AAAAAwAAAAAAAAAEZGF0YQAAB9AAAAAOU25hcHNob3RQYXJhbXMAAAAAAAAAAAANcmVnaXN0ZXJlZF9hdAAAAAAAAAYAAAAAAAAACnNlcnZpY2VfaWQAAAAAAAY=", "AAAAAQAAAAAAAAAAAAAACkFjY291bnRpbmcAAAAAAAIAAAAAAAAACWF2YWlsYWJsZQAAAAAAAAsAAAAAAAAAB3BlbmRpbmcAAAAACw==", "AAAAAQAAAAAAAAAAAAAAC1ZhdWx0UGFyYW1zAAAAAAYAAAAAAAAABWFnZW50AAAAAAAAEwAAAAAAAAAHYWxsb3dlZAAAAAPqAAAABgAAAAAAAAAHZGVwb3NpdAAAAAALAAAAAAAAAApleHBpcmVzX2F0AAAAAAAGAAAAAAAAAAlncm9zc19jYXAAAAAAAAALAAAAAAAAAAtwZXJfam9iX21heAAAAAAL", "AAAAAQAAAAAAAAAAAAAADVNlcnZpY2VQYXJhbXMAAAAAAAAHAAAAAAAAAAdtYXhfYWdlAAAAAAYAAAAAAAAADW1ldGFkYXRhX2hhc2gAAAAAAAPuAAAAIAAAAAAAAAAFcHJpY2UAAAAAAAALAAAAAAAAAApzY29wZV9oYXNoAAAAAAPuAAAAIAAAAAAAAAALdGVtcGxhdGVfaWQAAAAABAAAAAAAAAAKdGhyZXNob2xkcwAAAAAD6gAAAAYAAAAAAAAAB3RpbWVvdXQAAAAABg==", "AAAAAQAAAAAAAAAAAAAADlNuYXBzaG90UGFyYW1zAAAAAAAEAAAAAAAAAAtvYnNlcnZlZF9hdAAAAAAGAAAAAAAAAA9wcm92ZW5hbmNlX2hhc2gAAAAD7gAAACAAAAAAAAAABHJvb3QAAAPuAAAAIAAAAAAAAAAHdmVyc2lvbgAAAAAG"]),
      options
    );
  }

   static deploy<T = Client>(args: { domain: Uint8Array; verifier: string | Address; vk_hash: Uint8Array; treasury: string | Address }, options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(args, options);
  }
  public readonly fromJson = {
    get_job : this.txFromJson<Job>,  get_vault : this.txFromJson<Vault>,  get_config : this.txFromJson<Config>,  refund_job : this.txFromJson<void>,  settle_job : this.txFromJson<void>,  get_service : this.txFromJson<Service>,  create_vault : this.txFromJson<bigint>,  get_counters : this.txFromJson<Counters>,  get_provider : this.txFromJson<Provider>,  get_snapshot : this.txFromJson<Snapshot>,  revoke_vault : this.txFromJson<void>,  deposit_vault : this.txFromJson<void>,  create_service : this.txFromJson<bigint>,  get_accounting : this.txFromJson<Accounting>,  withdraw_vault : this.txFromJson<void>,  update_provider : this.txFromJson<void>,  create_agent_job : this.txFromJson<bigint>,  publish_snapshot : this.txFromJson<void>,  create_direct_job : this.txFromJson<bigint>,  register_provider : this.txFromJson<void>,  set_service_active : this.txFromJson<void>,  update_service_price : this.txFromJson<void>
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

  /**
   * Parse a raw contract event (topics + data) into a typed {@link ContractEvent}.
   */
  parseEvent(topics: xdr.ScVal[] | string[], data: xdr.ScVal | string): ContractEvent | undefined {
    return this.spec.parseEvent(topics, data) as ContractEvent | undefined;
  }
  /**
   * Build a topics filter row for the "Changed" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  changedEventFilter(topicValues?: { kind?: string; id?: bigint }): string[] {
    return this.spec.eventTopicFilter("Changed", topicValues);
  }
  /**
   * Build a topics filter row for the "ProviderChanged" event, for use in `Api.EventFilter.topics` when calling `server.getEvents`. Omitted fields match any value.
   */
  providerChangedEventFilter(topicValues?: { address?: string | Address }): string[] {
    return this.spec.eventTopicFilter("ProviderChanged", topicValues);
  }
}