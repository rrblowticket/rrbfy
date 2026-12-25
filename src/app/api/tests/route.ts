import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { extractTestShortId } from "@/lib/tracking/sck";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";

export async function GET(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const url = new URL(request.url);
  const requestedId = url.searchParams.get("dashboardId")?.trim() || null;
  const { activeDashboardId: dashboardId } = await resolveActiveDashboard(supabase, requestedId);
  if (!dashboardId || (requestedId && dashboardId !== requestedId)) return NextResponse.json({ ok: false, error: "Dashboard inválido." }, { status: 404 });

  const { data: tests, error } = await supabase
    .from("tracking_tests")
    .select("id,traffic_source,platform,test_url,status,details,created_at")
    .eq("user_id", user.id)
    .eq("details->>dashboard_id", dashboardId)
    .order("created_at", { ascending: false })
    .limit(40);

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  const list = tests ?? [];
  const pendingIds = list.filter((t) => t.status === "pending").map((t) => t.id);
  if (pendingIds.length > 0) {
    const { data: testOrders } = await supabase
      .from("sales_orders")
      .select("id,external_order_id,utm_term,utm_campaign,sck,xcod,platform,created_at")
      .eq("user_id", user.id)
      .eq("dashboard_id", dashboardId)
      .or(
        "utm_campaign.ilike.CampanhaTesteUtms%,utm_term.ilike.rrbfy_test_%,sck.ilike.%rrbfy_test_%,xcod.ilike.%rrbfy_test_%",
      )
      .order("created_at", { ascending: false })
      .limit(40);

    if (testOrders && testOrders.length > 0) {
      for (const t of list) {
        if (t.status !== "pending") continue;
        const testShortId = t.id.slice(0, 8).toLowerCase();
        // Hotmart only returns sck/xcod, so look for the test id in all fields.
        const match = testOrders.find(
          (o) => extractTestShortId(o.utm_term, o.sck, o.xcod) === testShortId,
        );
        if (match) {
          const prevDetails = (t.details ?? {}) as Record<string, unknown>;
          await supabase
            .from("tracking_tests")
            .update({
              status: "passed",
              details: { ...prevDetails, order_id: match.external_order_id },
            })
            .eq("id", t.id).eq("user_id",user.id).eq("status","pending");
          t.status = "passed";
        }
      }
    }
  }

  return NextResponse.json({ ok: true, tests: list.slice(0,20).map(t=>{const details={...(t.details??{}) as Record<string,unknown>}; if(details.checkout_context) details.checkout_context={captured:true}; return {...t,details};}) });
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const body = (await request.json()) as {
    traffic_source?: string;
    platform?: string;
    link?: string;
    uses_pixel?: boolean;
    dashboard_id?: string | null;
  };

  const requestedId = body.dashboard_id?.trim() || null;
  const { activeDashboardId: dashboardId } = await resolveActiveDashboard(supabase, requestedId);
  if (!dashboardId || (requestedId && dashboardId !== requestedId)) return NextResponse.json({ ok: false, error: "Dashboard inválido." }, { status: 404 });

  const rawLink = (body.link ?? "").trim();
  if (!rawLink) {
    return NextResponse.json({ ok: false, error: "Cole o link da sua página de vendas." }, { status: 400 });
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(rawLink.startsWith("http") ? rawLink : `https://${rawLink}`);
  } catch {
    return NextResponse.json({ ok: false, error: "Link inválido." }, { status: 400 });
  }

  const testId = crypto.randomUUID();
  const source = (body.traffic_source || "meta").toLowerCase();
  const platform = (body.platform || "hotmart").toLowerCase();

  baseUrl.searchParams.set("utm_source", source === "meta" ? "FB" : source);
  baseUrl.searchParams.set("utm_campaign", "CampanhaTesteUtms|0000000000000001");
  baseUrl.searchParams.set("utm_medium", "adsetTesteUtms|0000000000000002");
  baseUrl.searchParams.set("utm_content", "ContentTesteUtms|0000000000000003");
  baseUrl.searchParams.set("utm_term", `rrbfy_test_${testId.slice(0, 8)}`);

  const testUrl = baseUrl.toString();

  const { data: created, error } = await supabase
    .from("tracking_tests")
    .insert({
      id: testId,
      user_id: user.id,
      traffic_source: source,
      platform,
      test_url: testUrl,
      status: "pending",
      details: {
        uses_pixel: Boolean(body.uses_pixel),
        dashboard_id: dashboardId,
      },
    })
    .select("id,traffic_source,platform,test_url,status,details,created_at")
    .single();

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, test: created });
}
