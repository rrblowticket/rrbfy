import type { PlatformId, PlatformLevel, MetricRow } from "@/lib/types/analytics";
import { PLATFORMS } from "@/lib/platforms";
import { getPlatformRows } from "@/lib/data/dashboard";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/card";
import { PlatformView } from "./platform-view";

/** Server wrapper: loads rows for every level, then hands off to the client view. */
export async function PlatformPage({ platform }: { platform: PlatformId }) {
  const info = PLATFORMS[platform];
  const levels: PlatformLevel[] = ["accounts", "campaigns", "adsets", "ads"];
  const results = await Promise.all(levels.map((l) => getPlatformRows(platform, l, null)));
  const rowsByLevel = Object.fromEntries(levels.map((l, i) => [l, results[i]])) as Record<
    PlatformLevel,
    MetricRow[]
  >;

  return (
    <>
      <PageHeader
        title={info.name}
        description={`Contas, campanhas, ${info.levels.adsets.toLowerCase()} e anúncios do ${info.name} com vendas atribuídas.`}
        actions={
          <Badge tone={info.connectorReady ? "positive" : "neutral"}>
            <span
              className={`size-1.5 rounded-full ${info.connectorReady ? "bg-positive" : "bg-muted"}`}
            />
            {info.connectorReady ? "Conectado" : "Não conectado"}
          </Badge>
        }
      />
      <PlatformView platform={platform} rowsByLevel={rowsByLevel} />
    </>
  );
}
