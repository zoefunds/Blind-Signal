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
    const rows =
      await sql`SELECT e.id,e.tx_hash,e.ledger,e.data FROM chain_events e JOIN chain_objects j ON j.deployment_id=e.deployment_id AND j.kind='job' AND j.id=e.data->'data'->>'id' WHERE e.deployment_id=${deployment.deploymentId} AND (j.data->'terms'->>'buyer'=${address} OR j.data->'terms'->>'provider'=${address}) AND e.data->'data'->>'kind' IN ('job_funded','settled','refunded') ORDER BY e.ledger DESC LIMIT 100`;
    return { data: rows, source: "INDEXED_CHAIN" };
  });
  app.post("/v1/me/notifications/read", async (req) => {
    const { address } = await session(sql, req, true);
    await sql`INSERT INTO user_preferences(deployment_id,address,notifications_seen_at) VALUES(${deployment.deploymentId},${address},now()) ON CONFLICT(deployment_id,address) DO UPDATE SET notifications_seen_at=now()`;
    return { read: true };
  });
}
