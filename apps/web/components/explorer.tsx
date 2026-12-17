"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import { useApi, type Envelope, money, short, explorer } from "@/lib/api";
import {
  Button,
  CopyButton,
  Details,
  Empty,
  ErrorBox,
  IndexStatus,
  PageTitle,
  Panel,
  Pill,
  Skeleton,
  Stat,
} from "./ui";
import manifest from "../../../deployments/testnet.json";
type Event = {
  id: string;
  tx_hash: string;
  ledger: number;
  data: {
    name: string;
    data: { kind?: string; id?: string; address?: string };
  };
};
export function Explorer() {
  const [kind, setKind] = useState(""),
    [search, setSearch] = useState(""),
    [querySearch, setQuerySearch] = useState(""),
    [offset, setOffset] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => {setQuerySearch(search.trim());setOffset(0);}, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const stats = useApi<
      Envelope<{
        services: string;
        settled: string;
        refunded: string;
        volume_atomic: string;
        accounting: { available: string; pending: string };
      }>
    >("/v1/explorer/stats", 20000),
    events = useApi<Envelope<Event[]>>(
      `/v1/explorer/events?${new URLSearchParams({limit:"50",cursor:String(offset),...(kind?{kind}:{}),...(querySearch?{search:querySearch}:{})})}`,
      15000,
    );
  const filtered = events.data?.data ?? [];
  return (
    <>
      <PageTitle
        eyebrow="Stellar Testnet · public ledger"
        title="Network explorer"
        description="Inspect real proof-conditioned settlements, escrow, and refunds. Every figure comes from confirmed chain state."
        action={
          <a
            href={explorer(manifest.protocolId, "contract")}
            target="_blank"
            rel="noreferrer"
            className="button secondary"
          >
            Protocol contract <ArrowUpRight size={16} />
          </a>
        }
      />
      {stats.data ? (
        <div className="stats">
          <Stat
            label="Active services"
            value={stats.data.data.services}
            detail="Registered and available"
          />
          <Stat
            label="Verified settlements"
            value={stats.data.data.settled}
            detail="One accepted proof per settled job"
          />
          <Stat
            label="Settled volume"
            value={money(stats.data.data.volume_atomic)}
            detail="Test USDC · no monetary value"
          />
          <Stat
            label="Pending escrow"
            value={money(stats.data.data.accounting.pending)}
            detail="Authoritative contract accounting"
          />
        </div>
      ) : stats.error ? (
        <ErrorBox error={stats.error} retry={() => void stats.refetch()} />
      ) : (
        <Skeleton rows={4} />
      )}
      <Panel title="Deployment identity">
        <Details
          rows={[
            [
              "Network",
              "Stellar Testnet · protocol " + manifest.protocolVersion,
            ],
            [
              "Protocol",
              <span>
                {short(manifest.protocolId)}
                <CopyButton value={manifest.protocolId} />
              </span>,
            ],
            [
              "Verifier",
              <a
                className="text-link"
                href={explorer(manifest.verifierId, "contract")}
                target="_blank"
                rel="noreferrer"
              >
                {short(manifest.verifierId)} ↗
              </a>,
            ],
            [
              "Deployment ID",
              <span className="mono">
                {short(manifest.deploymentId)}
                <CopyButton value={manifest.deploymentId} />
              </span>,
            ],
            ["Official asset", "USDC · Circle Testnet issuer · 7 decimals"],
          ]}
        />
      </Panel>
      <div className="toolbar">
        <div className="search">
          <Search size={17} />
          <input
            placeholder="Search indexed events by hash, job ID, or address…"
            aria-label="Filter events"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Event type"
          value={kind}
          onChange={(e) => {setKind(e.target.value);setOffset(0);}}
        >
          <option value="">All event types</option>
          <option value="job_funded">Query funded</option>
          <option value="settled">Settled</option>
          <option value="refunded">Refunded</option>
          <option value="vault">Vault created</option>
          <option value="snapshot">Snapshot published</option>
        </select>
      </div>
      {events.isPending ? (
        <Skeleton />
      ) : events.error ? (
        <ErrorBox error={events.error} retry={() => void events.refetch()} />
      ) : filtered.length ? (
        <div className="table-wrap" role="region" aria-label="Network events table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Object</th>
                <th>Ledger</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((e) => (
                <tr key={e.id}>
                  <td>
                    <Pill
                      tone={
                        e.data.data.kind === "settled" ? "success" : "neutral"
                      }
                    >
                      {(e.data.data.kind ?? e.data.name).replaceAll("_", " ")}
                    </Pill>
                  </td>
                  <td>{e.data.data.id ?? short(e.data.data.address ?? "—")}</td>
                  <td>{Number(e.ledger).toLocaleString()}</td>
                  <td>
                    <a
                      href={explorer(e.tx_hash)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {short(e.tx_hash)} ↗
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No events match this view">
          Change the filters. Index coverage is shown
          below.
        </Empty>
      )}
      <IndexStatus data={events.data} />
      <div className="form-actions">
        {offset > 0 && (
          <Button
            className="secondary"
            onClick={() => setOffset(Math.max(0, offset - 50))}
          >
            Newer events
          </Button>
        )}
        {events.data?.nextCursor != null && (
          <Button className="secondary" onClick={() => setOffset(events.data!.nextCursor!)}>
            Older events
          </Button>
        )}
      </div>
    </>
  );
}
