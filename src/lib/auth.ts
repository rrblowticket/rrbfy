import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/** Narrow user shape sent to the client — never expose the raw session. */
export type AppUser = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
};

/**
 * Data Access Layer: verifies the Supabase session on the server.
 * Redirects to /login when there is no authenticated user.
 * Reads cookies, so it must be called behind a <Suspense> boundary.
 */
export const getCurrentUser = cache(async (): Promise<AppUser> => {
  if (!isSupabaseConfigured) redirect("/login");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const email = user.email ?? "";
  const name =
    (typeof meta.full_name === "string" && meta.full_name) ||
    (typeof meta.name === "string" && meta.name) ||
    email.split("@")[0] ||
    "Usuário";

  return {
    id: user.id,
    email,
    name,
    avatarUrl: typeof meta.avatar_url === "string" ? meta.avatar_url : null,
  };
});
