import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { session } from "./auth.js";
import { deployment, type Database } from "./runtime.js";
export function preferenceRoutes(app: FastifyInstance, sql: Database) {
  const defaults = {
    display_name: "",
    bio: "",
    reduced_motion: false,
    compact_tables: false,
    notifications_seen_at: "1970-01-01T00:00:00Z",
    notifications_seen_ledger: 0,
    notifications_seen_event_id: null,
  };
  app.get("/v1/me", async (req) => {
    const { address } = await session(sql, req);
    const [p] =
      await sql`SELECT * FROM user_preferences WHERE deployment_id=${deployment.deploymentId} AND address=${address}`;
    return { address, ...defaults, ...p };
  });
  app.patch("/v1/me", async (req) => {
    const { address } = await session(sql, req, true);
    const p = z
      .object({
        display_name: z.string().trim().max(64),
        bio: z.string().trim().max(280),
        reduced_motion: z.boolean(),
        compact_tables: z.boolean(),
      })
      .strict()
      .parse(req.body);
    await sql`INSERT INTO user_preferences(deployment_id,address,display_name,bio,reduced_motion,compact_tables) VALUES(${deployment.deploymentId},${address},${p.display_name},${p.bio},${p.reduced_motion},${p.compact_tables}) ON CONFLICT(deployment_id,address) DO UPDATE SET display_name=EXCLUDED.display_name,bio=EXCLUDED.bio,reduced_motion=EXCLUDED.reduced_motion,compact_tables=EXCLUDED.compact_tables,updated_at=now()`;
    return { saved: true };
  });
  app.get("/v1/me/notifications", async (req) => {
    const { address } = await session(sql, req);
    const query = z.object({
      cursor: z.string().max(512).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }).strict().parse(req.query);
    let beforeLedger: number | null = null;
    let beforeId: string | null = null;
    if (query.cursor) {
      try {
        const decoded = z.tuple([
          z.number().int().nonnegative().safe(),
          z.string().min(1).max(200),
        ]).parse(JSON.parse(Buffer.from(query.cursor, "base64url").toString("utf8")));
        [beforeLedger, beforeId] = decoded;
      } catch {
        throw Object.assign(new Error("INVALID_NOTIFICATION_CURSOR"), { statusCode: 400 });
      }
    }
    const [preference] = await sql`SELECT notifications_seen_ledger,notifications_seen_event_id FROM user_preferences WHERE deployment_id=${deployment.deploymentId} AND address=${address}`;
    const readThroughLedger = Number(preference?.notifications_seen_ledger ?? 0);
    const readThroughEventId: string | null = preference?.notifications_seen_event_id ?? null;
    const rows = await sql`SELECT e.id,e.tx_hash,e.ledger,e.data FROM chain_events e JOIN chain_objects j ON j.deployment_id=e.deployment_id AND j.kind='job' AND j.id=e.data->'data'->>'id' WHERE e.deployment_id=${deployment.deploymentId} AND (j.data->'terms'->>'buyer'=${address} OR j.data->'terms'->>'provider'=${address}) AND e.data->'data'->>'kind' IN ('job_funded','settled','refunded') AND (${beforeLedger}::bigint IS NULL OR (e.ledger,e.id) < (${beforeLedger}::bigint,${beforeId}::text)) ORDER BY e.ledger DESC,e.id DESC LIMIT ${query.limit+1}`;
    const [unread] = await sql`SELECT EXISTS(SELECT 1 FROM chain_events e JOIN chain_objects j ON j.deployment_id=e.deployment_id AND j.kind='job' AND j.id=e.data->'data'->>'id' WHERE e.deployment_id=${deployment.deploymentId} AND (j.data->'terms'->>'buyer'=${address} OR j.data->'terms'->>'provider'=${address}) AND e.data->'data'->>'kind' IN ('job_funded','settled','refunded') AND (e.ledger>${readThroughLedger} OR (${readThroughEventId}::text IS NOT NULL AND e.ledger=${readThroughLedger} AND e.id>${readThroughEventId}::text))) AS has_unread`;
    const hasMore = rows.length > query.limit;
    const visible = rows.slice(0, query.limit);
    const last = visible.at(-1);
    const data = visible.map(row => ({...row,unread: Number(row.ledger)>readThroughLedger || (readThroughEventId!==null && Number(row.ledger)===readThroughLedger && row.id>readThroughEventId)}));
    const nextCursor = hasMore && last ? Buffer.from(JSON.stringify([Number(last.ledger), last.id])).toString("base64url") : null;
    return { data, readThroughLedger, readThroughEventId, hasUnread: unread.has_unread === true, hasMore, nextCursor, source: "INDEXED_CHAIN" };
  });
  app.post("/v1/me/notifications/read", async (req) => {
    const { address } = await session(sql, req, true);
    const [latest]=await sql`SELECT e.ledger,e.id FROM chain_events e JOIN chain_objects j ON j.deployment_id=e.deployment_id AND j.kind='job' AND j.id=e.data->'data'->>'id' WHERE e.deployment_id=${deployment.deploymentId} AND (j.data->'terms'->>'buyer'=${address} OR j.data->'terms'->>'provider'=${address}) AND e.data->'data'->>'kind' IN ('job_funded','settled','refunded') ORDER BY e.ledger DESC,e.id DESC LIMIT 1`;
    const latestLedger = Number(latest?.ledger ?? 0), latestId = latest?.id ?? "";
    await sql`INSERT INTO user_preferences(deployment_id,address,notifications_seen_at,notifications_seen_ledger,notifications_seen_event_id) VALUES(${deployment.deploymentId},${address},now(),${latestLedger},${latestId}) ON CONFLICT(deployment_id,address) DO UPDATE SET notifications_seen_at=now(),notifications_seen_ledger=CASE WHEN (EXCLUDED.notifications_seen_ledger,EXCLUDED.notifications_seen_event_id)>(user_preferences.notifications_seen_ledger,COALESCE(user_preferences.notifications_seen_event_id,'')) THEN EXCLUDED.notifications_seen_ledger ELSE user_preferences.notifications_seen_ledger END,notifications_seen_event_id=CASE WHEN (EXCLUDED.notifications_seen_ledger,EXCLUDED.notifications_seen_event_id)>(user_preferences.notifications_seen_ledger,COALESCE(user_preferences.notifications_seen_event_id,'')) THEN EXCLUDED.notifications_seen_event_id ELSE user_preferences.notifications_seen_event_id END`;
    const [saved]=await sql`SELECT notifications_seen_ledger,notifications_seen_event_id FROM user_preferences WHERE deployment_id=${deployment.deploymentId} AND address=${address}`;
    return { read: true,readThroughLedger:Number(saved.notifications_seen_ledger),readThroughEventId:saved.notifications_seen_event_id };
  });
}
