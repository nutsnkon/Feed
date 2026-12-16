// Supabase Edge Function. Deploy only after setting GOOGLE_CLIENT_ID,
// GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN and GMAIL_SENDER as secrets.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': 'https://nutsnkon.github.io', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const encode = (value: string) => btoa(Array.from(new TextEncoder().encode(value), b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('', { headers: cors });
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors });
  try {
    const jwt = request.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!jwt) return Response.json({ error: 'Sign in first' }, { status: 401, headers: cors });
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
    const { data: { user }, error } = await supabase.auth.getUser(jwt);
    if (error || !user) return Response.json({ error: 'Invalid session' }, { status: 401, headers: cors });
    const adminId = Deno.env.get('BOOKSTORE_TEST_ADMIN_USER_ID');
    if (!adminId || user.id !== adminId) return Response.json({ error: 'Test access only' }, { status: 403, headers: cors });
    const { email } = await request.json();
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return Response.json({ error: 'Invalid email' }, { status: 400, headers: cors });
    const clientId = Deno.env.get('GOOGLE_CLIENT_ID'), clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET'), refreshToken = Deno.env.get('GOOGLE_REFRESH_TOKEN'), sender = Deno.env.get('GMAIL_SENDER');
    if (!clientId || !clientSecret || !refreshToken || !sender) return Response.json({ error: 'Mail service is not configured' }, { status: 503, headers: cors });
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }) });
    if (!tokenResponse.ok) throw new Error('Google authorization failed');
    const { access_token } = await tokenResponse.json();
    const boundary = 'khaofeed-test-file';
    const message = ['From: ' + sender, 'To: ' + email, 'Subject: KhaoFeed Books test attachment', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="' + boundary + '"', '', '--' + boundary, 'Content-Type: text/plain; charset=UTF-8', '', 'This is a test delivery from KhaoFeed Books. No purchase was made.', '--' + boundary, 'Content-Type: text/plain; name="khaofeed-test.txt"', 'Content-Disposition: attachment; filename="khaofeed-test.txt"', '', 'KhaoFeed Books test file. No purchase was made.', '--' + boundary + '--'].join('\r\n');
    const result = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { authorization: 'Bearer ' + access_token, 'content-type': 'application/json' }, body: JSON.stringify({ raw: encode(message) }) });
    if (!result.ok) throw new Error('Gmail rejected the test message');
    return Response.json({ sent: true }, { headers: cors });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Send failed' }, { status: 500, headers: cors });
  }
});
