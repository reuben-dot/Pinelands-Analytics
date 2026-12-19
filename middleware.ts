import { NextResponse, type NextRequest } from "next/server";

// Simple site-wide password: every page and /api route asks for a username and
// password (browser's built-in prompt). Set SITE_USERNAME and SITE_PASSWORD in
// Vercel. If either is missing, everyone is refused rather than let in.

const REALM = 'Basic realm="Pinelands Analytics", charset="UTF-8"';

function safeEqual(a: string, b: string): boolean {
  // Constant-time comparison so response timing doesn't leak the password.
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function middleware(req: NextRequest) {
  const user = process.env.SITE_USERNAME;
  const pass = process.env.SITE_PASSWORD;
  if (!user || !pass) {
    return new NextResponse("Site access isn't configured yet.", { status: 503 });
  }

  const header = req.headers.get("authorization") || "";
  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const i = decoded.indexOf(":");
      if (i >= 0 && safeEqual(decoded.slice(0, i), user) && safeEqual(decoded.slice(i + 1), pass)) {
        return NextResponse.next();
      }
    } catch {
      // fall through to the challenge
    }
  }

  return new NextResponse("Sign-in required.", {
    status: 401,
    headers: { "WWW-Authenticate": REALM, "Cache-Control": "no-store" },
  });
}

export const config = {
  // Everything except Next.js build assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
