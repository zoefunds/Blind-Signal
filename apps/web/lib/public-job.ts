import "server-only";
import type { Envelope, Job } from "@/lib/api";

export async function publicJob(id: string): Promise<Envelope<Job> | null> {
  const origin = (process.env.API_ORIGIN ?? "http://127.0.0.1:3001").replace(/\/$/, "");
  try {
    const response = await fetch(`${origin}/v1/jobs/${id}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as Envelope<Job>;
    return body?.data?.terms?.id === id ? body : null;
  } catch {
    return null;
  }
}
