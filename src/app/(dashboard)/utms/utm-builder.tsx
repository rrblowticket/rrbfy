"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Link2 } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Dynamic-parameter templates per platform (macros are replaced by the ad network). */
const TEMPLATES: Record<string, { label: string; params: string }> = {
  meta: {
    label: "Meta",
    params:
      "utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}",
  },
  google: {
    label: "Google",
    params:
      "utm_source=google&utm_campaign={campaignid}&utm_medium={adgroupid}&utm_content={creative}&utm_term={keyword}&gclid={gclid}",
  },
  tiktok: {
    label: "TikTok",
    params:
      "utm_source=tiktok&utm_campaign=__CAMPAIGN_NAME__|__CAMPAIGN_ID__&utm_medium=__AID_NAME__|__AID__&utm_content=__CID_NAME__|__CID__",
  },
  kwai: {
    label: "Kwai",
    params: "utm_source=kwai&utm_campaign={{campaign_name}}|{{campaign_id}}&utm_medium={{adset_name}}|{{adset_id}}&utm_content={{creative_name}}|{{creative_id}}",
  },
  taboola: {
    label: "Taboola",
    params: "utm_source=taboola&utm_campaign={campaign_name}|{campaign_id}&utm_medium={site}&utm_content={title}|{campaign_item_id}",
  },
};

function CopyButton({ text, id }: { text: string; id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      id={id}
      variant="secondary"
      size="sm"
      disabled={!text}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="text-positive" /> : <Copy />}
      {copied ? "Copiado" : "Copiar"}
    </Button>
  );
}

const FIELDS = [
  { key: "utm_source", label: "Origem (utm_source)", placeholder: "FB" },
  { key: "utm_medium", label: "Mídia (utm_medium)", placeholder: "cpc" },
  { key: "utm_campaign", label: "Campanha (utm_campaign)", placeholder: "black-friday" },
  { key: "utm_content", label: "Conteúdo (utm_content)", placeholder: "video-01" },
  { key: "utm_term", label: "Termo (utm_term)", placeholder: "opcional" },
] as const;

export function UtmBuilder() {
  const [platform, setPlatform] = useState("meta");
  const [url, setUrl] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});

  const built = useMemo(() => {
    if (!url) return "";
    try {
      const u = new URL(url.startsWith("http") ? url : `https://${url}`);
      Object.entries(values).forEach(([k, v]) => v && u.searchParams.set(k, v));
      return u.toString();
    } catch {
      return "";
    }
  }, [url, values]);

  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <Card className="xl:col-span-3">
        <CardHeader title="Parâmetros dinâmicos por plataforma" description="Cole no campo “Parâmetros de URL” do seu anúncio." />
        <div className="space-y-4 p-5">
          <div role="tablist" aria-label="Plataforma" className="flex flex-wrap gap-1">
            {Object.entries(TEMPLATES).map(([id, t]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={platform === id}
                onClick={() => setPlatform(id)}
                className={cn(
                  "h-8 rounded-lg px-3 text-sm font-medium transition-colors",
                  platform === id ? "bg-primary text-white" : "text-muted hover:bg-elevated hover:text-fg",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <pre className="metric overflow-x-auto rounded-lg border border-line bg-app p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all text-positive-bright">
            {TEMPLATES[platform].params}
          </pre>
          <div className="flex justify-end">
            <CopyButton id="copy-template" text={TEMPLATES[platform].params} />
          </div>
        </div>
      </Card>

      <Card className="xl:col-span-2">
        <CardHeader title="Gerador de link" description="Monte um link com UTMs manualmente." />
        <div className="space-y-3 p-5">
          <div>
            <label htmlFor="utm-url" className="label">URL de destino</label>
            <input id="utm-url" className="input" placeholder="https://seusite.com/oferta" value={url} onChange={(e) => setUrl(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            {FIELDS.map((f) => (
              <div key={f.key}>
                <label htmlFor={f.key} className="label">{f.label}</label>
                <input
                  id={f.key}
                  className="input"
                  placeholder={f.placeholder}
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-line bg-app p-3">
            <p className="mb-1 flex items-center gap-1.5 text-xs text-muted"><Link2 className="size-3.5" /> Link gerado</p>
            <p className="font-mono text-xs break-all text-fg">{built || "Preencha a URL de destino"}</p>
          </div>
          <div className="flex justify-end">
            <CopyButton id="copy-link" text={built} />
          </div>
        </div>
      </Card>
    </div>
  );
}
