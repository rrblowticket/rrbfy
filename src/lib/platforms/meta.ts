import type { PlatformConnector } from "@/lib/platforms";

/**
 * Meta Marketing API connector — placeholder for Etapa 2.
 *
 * Planned implementation:
 *  - OAuth via Facebook Login (scopes: ads_read, ads_management, business_management)
 *  - listAdAccounts → GET /me/adaccounts?fields=id,name,currency,timezone_name,account_status
 *  - getRows        → GET /act_{id}/insights?level={campaign|adset|ad}&time_range=...
 *  - setStatus      → POST /{campaign|adset|ad id} { status: ACTIVE | PAUSED }
 *
 * Tokens must be stored server-side only (Supabase table `platform_connections`).
 */
export const META_GRAPH_VERSION = "v21.0";

export const metaConnector: PlatformConnector | null = null;
