const API_BASE = "https://gis-curtain-api.giscurtains.workers.dev/api";
const COOKIE_NAME = "gis_admin_token";

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return "";
}

function clearAuthCookie(response) {
  const headers = new Headers(response.headers);
  headers.append("Set-Cookie", `${COOKIE_NAME}=; Path=/; Max-Age=0; Secure; SameSite=Lax`);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const isDashboard = path === "/dashboard.html" || path === "/dashboard";

  if (!isDashboard) return context.next();

  const token = readCookie(context.request, COOKIE_NAME);
  if (!token) {
    return clearAuthCookie(Response.redirect(new URL("/index.html", url), 302));
  }

  try {
    const check = await fetch(`${API_BASE}/auth/me`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      redirect: "manual",
      cf: { cacheTtl: 0, cacheEverything: false }
    });

    if (!check.ok) {
      return clearAuthCookie(Response.redirect(new URL("/index.html", url), 302));
    }
  } catch (_) {
    // Fail closed: if the authentication service cannot be reached, do not expose the dashboard.
    return clearAuthCookie(Response.redirect(new URL("/index.html?auth_check=unavailable", url), 302));
  }

  return context.next();
}
