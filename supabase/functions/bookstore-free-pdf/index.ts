const origin = "https://nutsnkon.github.io";
const bucket = "kf-bookstore-private-pdfs";
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const idPattern = new RegExp("^" + uuid + "$");
const pathPattern = new RegExp("^(" + uuid + ")/" + uuid + "\\.pdf$");
const expiresIn = 60;

function keyMap(name) {
  try { return JSON.parse(Deno.env.get(name) || "{}"); } catch { return {}; }
}
function reply(status, payload) {
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "apikey",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Type": "application/json; charset=utf-8",
  };
  return new Response(payload === null ? null : JSON.stringify(payload), {status, headers});
}
const unavailable = () => reply(404, {error:"not_available"});
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return reply(204, null);
  if (req.method !== "GET") return reply(405,{error:"method_not_allowed"});
  const supplied = req.headers.get("apikey");
  const publicKeys = [Deno.env.get("SUPABASE_ANON_KEY"), ...Object.values(keyMap("SUPABASE_PUBLISHABLE_KEYS"))].filter(Boolean);
  if (!supplied || !publicKeys.includes(supplied)) return reply(401,{error:"invalid_api_key"});
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!idPattern.test(id)) return reply(400,{error:"invalid_book"});
  try {
    const base = Deno.env.get("SUPABASE_URL");
    const modernSecret = keyMap("SUPABASE_SECRET_KEYS").default;
    const legacySecret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secret = modernSecret || legacySecret;
    if (!base || !secret) return reply(503,{error:"unavailable"});
    const headers = modernSecret ? {apikey:modernSecret} : {apikey:legacySecret,Authorization:"Bearer "+legacySecret};
    const query = new URL("/rest/v1/kf_bookstore_books",base);
    query.search = new URLSearchParams({select:"title,pdf_path",id:"eq."+id,is_published:"eq.true",price_satang:"eq.0",limit:"1"}).toString();
    const db = await fetch(query,{headers,signal:AbortSignal.timeout(5000)});
    if (!db.ok) return reply(503,{error:"unavailable"});
    const rows = await db.json();
    const row = Array.isArray(rows) && rows[0];
    if (!row || typeof row.pdf_path !== "string" || pathPattern.exec(row.pdf_path)?.[1] !== id) return unavailable();
    const path = "/object/sign/"+bucket+"/"+row.pdf_path;
    const sign = await fetch(new URL("/storage/v1"+path,base),{
      method:"POST",headers:{...headers,"Content-Type":"application/json"},
      body:JSON.stringify({expiresIn}),signal:AbortSignal.timeout(5000)
    });
    if (!sign.ok) return [400,404].includes(sign.status) ? unavailable() : reply(503,{error:"unavailable"});
    const raw = (await sign.json()).signedURL;
    if (typeof raw !== "string" || !(raw.startsWith(path+"?") || raw.startsWith("/storage/v1"+path+"?"))) return reply(503,{error:"unavailable"});
    const signed = new URL(raw.startsWith("/storage/v1") ? raw : "/storage/v1"+raw,base);
    if (signed.pathname !== "/storage/v1"+path || !signed.searchParams.get("token")) return reply(503,{error:"unavailable"});
    const filename = typeof row.title==="string" ? row.title.replace(/[^\p{L}\p{M}\p{N} _.-]/gu,"").trim().slice(0,80) : "";
    signed.searchParams.set("download",(filename || "KhaoFeed")+".pdf");
    return reply(200,{url:signed.href});
  } catch {
    return reply(503,{error:"unavailable"});
  }
});