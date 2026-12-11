import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authLink, isWorkspacePath } from "@/lib/auth-paths";
import { authUnavailable, fetchSupabase, supabaseConfig } from "@/lib/supabase/config";
import type { Database } from "@/lib/database.types";

export async function proxy(request: NextRequest) {
  const config = supabaseConfig();
  let response = NextResponse.next({ request });
  const path = request.nextUrl.pathname;
  const pageRequest = request.method === "GET" || request.method === "HEAD";
  const privatePage = pageRequest && isWorkspacePath(path);
  const signIn = () => NextResponse.redirect(new URL(authLink("/sign-in", path + request.nextUrl.search), request.url));
  if (!config || !request.cookies.getAll().some(({ name }) => /^sb-.*-auth-token(?:\.\d+)?$/.test(name))) {
    if (privatePage) response = signIn();
    else if (path !== "/auth/confirm") return response;
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  // Actions and route handlers can save refreshed cookies themselves.
  if (!pageRequest || path.startsWith("/api/")) {
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  const supabase = createServerClient<Database>(config.url, config.key, {
    global: { fetch: fetchSupabase },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (values, headers) => {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, {
          ...options, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
        }));
      },
    },
  });
  // Load the cookie to refresh it when needed. Session verification happens in the app.
  const { data, error } = await supabase.auth.getSession();
  if (privatePage && !data.session && !authUnavailable(error)) {
    const redirected = signIn();
    for (const cookie of response.cookies.getAll()) redirected.cookies.set(cookie);
    response = redirected;
  }
  if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|api/cron|.*\\.(?:ico|svg|png|jpg|jpeg|webp|woff2|js)$).*)"],
};
