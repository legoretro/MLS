import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const bucket = "mls-study-review-private";
const expectedHash = "d936608baaacc6b762c14b0c356026fba3b84e77d5b22e86f2fc29d3da09c675";
const allowedOrigins = new Set(["https://legoretro.github.io", "http://127.0.0.1:8777"]);

function cardName(index) {
  if (!Number.isInteger(index) || index < 0 || index > 73) return null;
  if (index === 0) return "000-cover.jpg";
  return `${String(index).padStart(3, "0")}-card-${463 + index}.jpg`;
}

function response(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...(allowedOrigins.has(origin) ? { "access-control-allow-origin": origin, "vary": "Origin" } : {}),
    },
  });
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sameHash(a, b) {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") || "";
  if (origin && !allowedOrigins.has(origin)) return response({ error: "Origin denied." }, 403, origin);
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type, apikey",
        "access-control-max-age": "600",
      },
    });
  }
  if (request.method !== "POST") return response({ error: "Method denied." }, 405, origin);

  let input;
  try { input = await request.json(); }
  catch { return response({ error: "Invalid request." }, 400, origin); }
  const name = cardName(input?.index);
  if (!name || typeof input?.password !== "string" || input.password.length > 256) {
    return response({ error: "Invalid request." }, 400, origin);
  }
  if (!sameHash(await sha256(input.password), expectedHash)) {
    return response({ error: "Incorrect admin password." }, 401, origin);
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
    JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
  if (!serviceKey) return response({ error: "Reader is unavailable." }, 503, origin);
  const admin = createClient(Deno.env.get("SUPABASE_URL"), serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await admin.storage.from(bucket).createSignedUrl(`blood-bank/${name}`, 120);
  if (error || !data?.signedUrl) return response({ error: "Card is unavailable." }, 404, origin);
  return response({ url: data.signedUrl }, 200, origin);
});
