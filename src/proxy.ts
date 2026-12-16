import { NextResponse, type NextRequest } from "next/server";

/**
 * Keeps the demo and the live app apart. With RDH_MODE=live, the demo screens (synthetic
 * clients, nothing saved) can't be reached at all; without it, the live screens can't.
 * Real access checks happen in each page and route, and again in Postgres RLS.
 */

const DEMO = /^\/(client|coach|login|join)(\/|$)/;
const LIVE = /^\/(app|rhys|signin|setup|invite)(\/|$)|^\/api\/(sync|media|session|cron|files|clips|brand|rhys|calendar|stripe)(\/|$)/;

export function proxy(request: NextRequest) {
  const live = process.env.RDH_MODE === "live";
  const { pathname } = request.nextUrl;
  if (live) {
    if (pathname === "/") return NextResponse.redirect(new URL("/app", request.url));
    if (DEMO.test(pathname)) {
      const to = pathname.startsWith("/coach") ? "/rhys" : pathname.startsWith("/client") ? "/app" : "/signin";
      return NextResponse.redirect(new URL(to, request.url));
    }
    return NextResponse.next();
  }
  if (LIVE.test(pathname)) return new NextResponse("Not found", { status: 404 });
  return NextResponse.next();
}

// Uploads skip the proxy: it buffers request bodies and cuts them off at 10MB. Those routes
// check live mode themselves.
export const config = {
  matcher: ["/((?!_next/static|_next/image|fonts/|favicon|icon|apple-icon|manifest|api/rhys/clips|api/rhys/files|api/rhys/photos).*)"],
};
