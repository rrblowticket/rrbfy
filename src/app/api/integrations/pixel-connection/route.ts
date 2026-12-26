import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { checkPixelConnection } from "@/lib/meta/pixel-connection";
import { loadPixelSecrets } from "@/lib/tracking/pixel-secrets";
import { resolvePixelDestinations } from "@/lib/tracking/universal-pixel";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured) return reply({ ok: false, error: "Supabase não configurado." }, 503);

  // Browser clients must originate from the RRBFY app, not a cross-site form.
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reply({ ok: false, error: "Origem da solicitação inválida." }, 403);
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return reply({ ok: false, error: "Envie JSON." }, 415);
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return reply({ ok: false, error: "Não autenticado." }, 401);

  const raw: unknown = await request.json().catch(() => null);
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return reply({ ok: false, error: "ID de configuração inválido." }, 400);
  }

  // RLS and explicit ownership filter. Never accept a token or Meta ID from the client.
  const { data: pixel, error } = await supabase
    .from("pixels_config")
    .select("id,pixel_id,status")
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("platform", "meta")
    .maybeSingle();

  if (error) return reply({ ok: false, error: "Não foi possível consultar a configuração." }, 500);
  if (!pixel) return reply({ ok: false, error: "Pixel não encontrado." }, 404);
  if (pixel.status !== "active") return reply({ ok: false, error: "Pixel inativo." }, 409);

  const ids = Array.from(new Set(String(pixel.pixel_id ?? "").split(",").map((v) => v.trim()).filter(Boolean)));
  if (!ids.length || ids.length > 10) {
    return reply({ ok: false, error: "Configure de 1 a 10 IDs para executar o diagnóstico." }, 400);
  }

  const secret = await loadPixelSecrets(id, user.id);
  const destinations = resolvePixelDestinations({
    pixel_id: ids.join(","),
    access_token: secret.sharedAccessToken,
    pixel_credentials: secret.pixelCredentials,
    validated_pixel_ids: ids,
  });

  const results = await Promise.all(
    destinations.map((d) => checkPixelConnection(d.pixelId, d.accessToken)),
  );
  return reply({ ok: true, results, checkedAt: new Date().toISOString(), eventsSent: false });
}
