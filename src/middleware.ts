import { NextResponse, type NextRequest } from "next/server";
import { isAdminAuthorized } from "@/lib/admin-auth";

export const runtime = "nodejs";

function isTrainingPath(pathname: string) {
  if (pathname === "/training" || pathname.startsWith("/training/")) return true;
  if (pathname === "/api/training" || pathname.startsWith("/api/training/")) return true;
  if (pathname === "/login" || pathname === "/onboarding") return true;
  if (pathname === "/api/auth/login" || pathname === "/api/auth/logout" || pathname === "/api/auth/me") return true;
  if (pathname === "/api/onboarding") return true;
  if (pathname === "/api/health") return true;
  if (/^\/api\/attempts\/[^/]+\/messages$/.test(pathname)) return true;
  return false;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (process.env.TRAINING_MODE === "1") {
    if (
      pathname.startsWith("/_next/")
      || pathname.startsWith("/brand/")
      || pathname === "/favicon.ico"
      || pathname === "/robots.txt"
      || isTrainingPath(pathname)
    ) {
      return NextResponse.next();
    }
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "В тренировочном режиме этот маршрут отключён." }, { status: 404 });
    }
    // Render the training home at "/" instead of redirecting through an
    // absolute URL. This keeps the origin (127.0.0.1 vs localhost) unchanged
    // so the host-only training session cookie survives post-login routing.
    if (pathname === "/") {
      return NextResponse.rewrite(new URL("/training", request.url));
    }
    return NextResponse.redirect(new URL("/training", request.url));
  }

  if (pathname.startsWith("/admin") || pathname.startsWith("/api/admin")) {
    const password = process.env.ADMIN_PASSWORD;
    if (!password) {
      return new NextResponse(null, { status: 404 });
    }
    if (!isAdminAuthorized(request.headers.get("authorization"), password)) {
      return new NextResponse("Authentication required", {
        status: 401,
        headers: { "WWW-Authenticate": 'Basic realm="admin"' }
      });
    }
    const response = NextResponse.next();
    response.headers.set("cache-control", "no-store");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"]
};
