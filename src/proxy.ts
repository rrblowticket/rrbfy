import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  SUPABASE_KEY,
  SUPABASE_URL,
  isSupabaseConfigured,
} from "@/lib/supabase/env";

const PUBLIC_PATHS = ["/login"];
const PUBLIC_API_PREFIXES = [
  "/api/pixel.js",
  "/api/utm-script.js",
  "/api/webhooks/",
  "/api/meta/oauth/callback",
];

/**
 * Refreshes the Supabase session cookie on every request and performs the
 * optimistic auth redirect. The dashboard layout re-verifies the user on the
 * server, so this is not the only line of defense.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Public visitor simulation: only the exact preview host and isolated staging
  // database may serve this test artifact. No dashboard/API auth is bypassed.
  if (pathname === "/homologacao/index.html" || pathname === "/homologacao/") {
    const stagingAllowed =
      process.env.VERCEL_ENV === "preview" &&
      SUPABASE_URL === "https://qtveanrrbjlyvmrpqveu.supabase.co" &&
      request.nextUrl.hostname ===
        "rrbfyutm-git-feat-universal-tracking-engine-rrblowticket.vercel.app" &&
      (request.method === "GET" || request.method === "HEAD");
    if (!stagingAllowed) {
      return new NextResponse("Not found", { status: 404 });
    }
    const testPage = NextResponse.next();
    testPage.headers.set("Cache-Control", "no-store");
    testPage.headers.set("Referrer-Policy", "no-referrer");
    return testPage;
  }

  // External scripts (pixel.js, utm-script.js), webhooks, and OAuth callback
  // must work without a user session cookie.
  if (PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));

  if (!isSupabaseConfigured) {
    if (isPublic) return NextResponse.next();
    return NextResponse.redirect(new URL("/login", request.url));
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // Do not run code between createServerClient and getUser().
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isPublic) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  if (user && isPublic) {
    return NextResponse.redirect(new URL("/resumo", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
