"use client";

import { useEffect, useState } from "react";
import { EyeOff, ImageOff, Loader2 } from "lucide-react";
import type { MetaCreativeSummary } from "@/lib/meta/management";

const blockedSimulationRequest: typeof fetch = async () => { throw new Error("Transporte simulado ausente"); };

export function MetaCreativePanel({
  adId,
  accountRecordId,
  externalAccountId,
  dashboardId,
  managementRequest,
  simulated = false,
  onHide,
}: {
  adId: string;
  accountRecordId: string;
  externalAccountId?: string;
  dashboardId: string;
  managementRequest?: typeof fetch;
  simulated?: boolean;
  onHide: () => void;
}) {
  const request = managementRequest ?? (simulated ? blockedSimulationRequest : fetch);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creative, setCreative] = useState<MetaCreativeSummary | null>(null);

  useEffect(() => {
    let cancelled = false;

    const qs = new URLSearchParams({
      action: "creative",
      dashboardId,
      adId,
      accountRecordId,
    });
    if (externalAccountId) {
      qs.set("accountId", externalAccountId);
    }

    request(`/api/meta/manage?${qs.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as
          | { ok?: boolean; creative?: MetaCreativeSummary; error?: string }
          | null;
        if (cancelled) return;
        if (!res.ok || !json?.ok || !json.creative) {
          setError(json?.error || "Criativo indisponível para este anúncio.");
          return;
        }
        setCreative(json.creative);
      })
      .catch(() => {
        if (!cancelled) setError("Falha de conexão ao carregar criativo.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [adId, accountRecordId, externalAccountId, dashboardId, request]);

  return (
    <div className="mt-2.5 space-y-2.5 rounded-xl border border-line bg-app/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">
          {simulated ? "Criativo fictício" : "Criativo do anúncio"}
        </span>
        <button
          type="button"
          onClick={onHide}
          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line bg-surface px-2 text-[11px] font-medium text-muted hover:text-fg"
        >
          <EyeOff className="size-3.5" />
          Ocultar criativo
        </button>
      </div>

      {loading && (
        <div className="flex items-center gap-2 py-4 text-xs text-muted">
          <Loader2 className="size-4 animate-spin text-primary" />
          Carregando criativo sob demanda…
        </div>
      )}

      {!loading && error && (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-surface/60 p-3 text-xs text-muted">
          <ImageOff className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!loading && creative && (
        <div className="space-y-2.5">
          {creative.kind === "carousel" && creative.carouselItems.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {creative.carouselItems.map((item, idx) => (
                <div
                  key={idx}
                  className="w-40 shrink-0 overflow-hidden rounded-lg border border-line bg-surface"
                >
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.imageUrl}
                      alt={item.title || `Card ${idx + 1}`}
                      loading="lazy"
                      className="h-28 w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-28 place-items-center bg-elevated text-muted">
                      <ImageOff className="size-5" />
                    </div>
                  )}
                  {item.title && (
                    <p className="line-clamp-1 px-2 py-1 text-[11px] font-medium text-fg">
                      {item.title}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : creative.videoUrl ? (
            <video
              controls
              preload="none"
              poster={creative.thumbnailUrl || creative.imageUrl || undefined}
              className="max-h-60 w-full rounded-lg border border-line bg-black"
            >
              <source src={creative.videoUrl} />
            </video>
          ) : creative.imageUrl || creative.thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={creative.imageUrl || creative.thumbnailUrl || ""}
              alt={creative.headline || "Prévia do criativo"}
              loading="lazy"
              className="max-h-64 w-full rounded-lg border border-line object-contain bg-black/40"
            />
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface/60 p-3 text-xs text-muted">
              <ImageOff className="size-4 shrink-0" />
              <span>
                {creative.unavailableReason || "Mídia não disponível para pré-visualização."}
              </span>
            </div>
          )}

          {(creative.primaryText || creative.headline || creative.description) && (
            <div className="space-y-1 text-xs">
              {creative.headline && (
                <p className="font-semibold text-fg">{creative.headline}</p>
              )}
              {creative.primaryText && (
                <p className="whitespace-pre-line text-muted">{creative.primaryText}</p>
              )}
              {creative.description && (
                <p className="text-[11px] text-muted/80">{creative.description}</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
