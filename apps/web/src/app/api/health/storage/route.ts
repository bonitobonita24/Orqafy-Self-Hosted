// Storage health endpoint (ORQ-70). The Versity gateway's own /health stays 200
// while its NFS backend hangs, so this probes real storage I/O (cached, see
// server/storage-health.ts) and answers 503 when it fails — for load balancers,
// uptime monitors, and the admin health view.
//
// Public at the edge (middleware PUBLIC_PREFIXES) and deliberately minimal: the
// body is only `{status}`. Probe latency/error detail goes to server logs, never
// to unauthenticated callers.
import { getStorageHealth } from '@/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const health = await getStorageHealth();
  if (!health.ok) {
    console.error(`[storage-health] unhealthy (${health.latencyMs}ms): ${health.error ?? 'unknown'}`);
  }
  return Response.json(
    { status: health.ok ? 'ok' : 'unavailable' },
    { status: health.ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
