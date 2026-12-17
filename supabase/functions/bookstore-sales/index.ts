const front = 'https://nutsnkon.github.io';
const owner = 'https://khaofeed-books-admin.archedcreek128.chatgpt.site';
const root = () => Deno.env.get('SUPABASE_URL')!.replace(/\/$/,'');
const secret = () => Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const slips = 'kf-bookstore-private-slips';
const pdfs = 'kf-bookstore-private-pdfs';
const orders = 'kf_book_sales_orders';
const config = 'kf_book_sales_settings';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const proof = /^[a-f0-9]{64}$/;
const email = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:[.][A-Za-z0-9-]+)+$/;
const bytes = new TextEncoder();
type OBJ = Record<string,any>;
class Fault extends Error {
  constructor(readonly status:number, readonly code:string) { super(code); }
}
const fail = (status:number, code:string='unavailable'):never => { throw new Fault(status,code); };
const sleep = (ms:number) => new Promise(r=>setTimeout(r,ms));
const auth = () => ({apikey:secret(), Authorization:'Bearer '+secret()});
const timed = (url:string, init:RequestInit={}, timeout=10000) =>
  fetch(url,{...init,signal:AbortSignal.timeout(timeout)});
const json = (value:unknown) => JSON.stringify(value);
const hash = async (v:BufferSource) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)),b=>b.toString(16).padStart(2,'0')).join('');
async function mac(value:string) {
  const key=await crypto.subtle.importKey('raw',bytes.encode(secret()),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes.encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
}
async function read(req:Request, max:number) {
  if(Number(req.headers.get('content-length'))>max)fail(413,'too_large');
  const stream=req.body?.getReader();
  if(!stream)fail(400,'invalid');
  const out=new Uint8Array(max);
  let n=0;
  try {
    for (;;) {
      const {value,done}=await stream.read();
      if(done)break;
      if(n+value.length>max){await stream.cancel();fail(413,'too_large');}
      out.set(value,n);n+=value.length;
    }
  } finally {stream.releaseLock();}
  return out.subarray(0,n);
}
async function payload(req:Request):Promise<OBJ> {
  let v;
  try { v=JSON.parse(new TextDecoder().decode(await read(req,4096))); }
  catch(e) { if(e instanceof Fault)throw e;fail(400,'invalid'); }
  if(v===null||Array.isArray(v)||typeof v!=='object')fail(400,'invalid');
  return v;
}
function getId(value:unknown) { return typeof value==='string' && uuid.test(value) ? value : fail(400,'invalid'); }
function getProof(value:unknown) { return typeof value==='string' && proof.test(value) ? value : fail(400,'invalid'); }
const route = (table:string, query:Record<string,string>={}) => '/rest/v1/'+table+'?'+new URLSearchParams(query);
async function sql(path:string,method='GET',data?:object) {
  const r=await timed(root()+path,{method,headers:{...auth(),'Content-Type':'application/json',Prefer:'return=representation'},body:data===undefined?undefined:json(data)});
  if(!r.ok){
    const e=await r.json().catch(()=>({}));
    if(e.code==='23505')fail(409,'duplicate');
    fail(503,'database');
  }
  return r.json();
}
async function one(id:string,columns:string,extra:Record<string,string>={}) {
  const [obj] = await sql(route(orders,{id:'eq.'+id,select:columns,...extra}));
  return obj;
}
async function patch(id:string,expected:string,update:object) {
  const [r]=await sql(route(orders,{id:'eq.'+id,state:'eq.'+expected,select:'id'}),'PATCH',update);
  return Boolean(r);
}
async function admin(req:Request) {
  const header=req.headers.get('Authorization')||'';
  if(!/^Bearer [A-Za-z0-9._-]{30,4096}$/.test(header))fail(401,'login');
  const response=await timed(root()+'/auth/v1/user',{headers:{...auth(),Authorization:header}});
  if(!response.ok)fail(401,'login');
  const user=await response.json();
  if(!uuid.test(user.id))fail(401,'login');
  const found=await sql(route('kf_bookstore_admins',{select:'user_id',limit:'1',user_id:'eq.'+user.id}));
  if(!found.length)fail(403,'forbidden');
  return user;
}
const storagePath = (bucket:string,path:string) => bucket+'/'+path.split('/').map(encodeURIComponent).join('/');
async function sign(bucket:string,path:string,attachment?:string) {
  const p=storagePath(bucket,path);
  const res=await timed(root()+'/storage/v1/object/sign/'+p,{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:json({expiresIn:60})});
  if(!res.ok)fail(404,'file_missing');
  const raw=(await res.json()).signedURL;
  if(typeof raw!=='string'||!raw.startsWith('/object/sign/'+p+'?'))fail(503,'storage');
  const url=new URL('/storage/v1'+raw,root());
  if(attachment)url.searchParams.set('download',attachment);
  return url.href;
}
const googleScope='https://www.googleapis.com/auth/gmail.send';
const googleToken='https://oauth2.googleapis.com/token';
const callbackURI=()=>root()+'/functions/v1/bookstore-sales/oauth-callback';
const b64url=(a:Uint8Array)=>b64(a).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const from64=(v:string)=>Uint8Array.from(atob(v.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const rand=(size:number)=>b64url(crypto.getRandomValues(new Uint8Array(size)));
async function gmailKey(){
  const encoded=await mac('kf-bookstore-gmail:encryption-key:v1');
  const key=Uint8Array.from(encoded.match(/../g)!, n=>parseInt(n,16));
  return await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt','decrypt']);
}
async function sealGmail(value:string){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes.encode('kf-bookstore-gmail-v1')},await gmailKey(),bytes.encode(value));
  return 'v1.'+b64url(iv)+'.'+b64url(new Uint8Array(ciphertext));
}
async function unsealGmail(stored:string) {
  const [v,iv,encrypted]=stored.split('.');
  if(v!=='v1'||!iv||!encrypted)fail(503,'mail_config');
  try{
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(iv),additionalData:bytes.encode('kf-bookstore-gmail-v1')},await gmailKey(),from64(encrypted));
    return new TextDecoder().decode(plain);
  }catch{fail(503,'mail_config');}
}
function gmailClient() {
  const get=(k:string)=>Deno.env.get(k)?.trim()||'';
  const sender=get('GMAIL_SENDER'), client_id=get('GOOGLE_CLIENT_ID'), client_secret=get('GOOGLE_CLIENT_SECRET');
  if(!client_id||!client_secret||!email.test(sender)||sender.length>254)fail(503,'mail_config');
  return {sender,client_id,client_secret};
}
const mailboxRoute=(select:string,add:Record<string,string>={})=>route(config,{singleton:'eq.true',select,...add});
const hasSendScope=(scope:unknown)=>typeof scope==='string'&&scope.split(/\s+/).some(s=>[googleScope,'https://mail.google.com/','https://www.googleapis.com/auth/gmail.modify','https://www.googleapis.com/auth/gmail.compose'].includes(s));
async function mailboxStart() {
  const {client_id,sender}=gmailClient();
  const verifier=rand(48),state=rand(32);
  const challenge=b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes.encode(verifier))));
  await sql(mailboxRoute('singleton'),'PATCH',{
    gmail_oauth_state_hash:await hash(bytes.encode(state)),gmail_oauth_verifier:verifier,gmail_oauth_until:new Date(Date.now()+600000).toISOString()
  });
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search=new URLSearchParams({client_id,redirect_uri:callbackURI(),response_type:'code',
    scope:'openid email '+googleScope,state,code_challenge:challenge,code_challenge_method:'S256',access_type:'offline',
    prompt:'consent',login_hint:sender}).toString();
  return url.href;
}
async function mailboxFinish(params:URLSearchParams) {
  const redirect=(status:string)=>{
    const url=new URL('/',owner);url.searchParams.set('gmail',status);
    return new Response(null,{status:303,headers:{Location:url.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  };
  const code=params.get('code'),state=params.get('state');
  if(!state||!/^[A-Za-z0-9_-]{43}$/.test(state))return redirect('invalid');
  try{
    const where={gmail_oauth_state_hash:'eq.'+await hash(bytes.encode(state)),gmail_oauth_until:'gt.'+new Date().toISOString()};
    const [pending]=await sql(mailboxRoute('gmail_oauth_verifier',where));
    if(!pending?.gmail_oauth_verifier)return redirect('expired');
    const [claimed]=await sql(mailboxRoute('singleton',where),'PATCH',{gmail_oauth_state_hash:null,gmail_oauth_verifier:null,gmail_oauth_until:null});
    if(!claimed)return redirect('expired');
    if(params.has('error')||!code||code.length>4096)return redirect('declined');
    const {sender,client_id,client_secret}=gmailClient();
    const r=await timed(googleToken,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({client_id,client_secret,code,code_verifier:pending.gmail_oauth_verifier,grant_type:'authorization_code',redirect_uri:callbackURI()})});
    if(!r.ok)return redirect('exchange');
    const data=await r.json();
    if(typeof data.access_token!=='string'||typeof data.refresh_token!=='string'||data.refresh_token.length>4096||!hasSendScope(data.scope))return redirect('permission');
    const me=await timed('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+data.access_token}});
    if(!me.ok)return redirect('account');
    const profile=await me.json();
    if(profile.email_verified!==true||typeof profile.email!=='string'||profile.email.toLowerCase()!==sender.toLowerCase())return redirect('account');
    await sql(mailboxRoute('singleton'),'PATCH',{
      gmail_ciphertext:await sealGmail(data.refresh_token),gmail_connected_at:new Date().toISOString(),test_accepted_at:null,test_requested_at:null,enabled:false
    });
    return redirect('connected');
  } catch {return redirect('error');}
}
async function gmailToken() {
  const {sender,client_id,client_secret}=gmailClient();
  let refresh_token=Deno.env.get('GOOGLE_REFRESH_TOKEN')?.trim()||'';
  const [stored]=await sql(mailboxRoute('gmail_ciphertext'));
  if(typeof stored?.gmail_ciphertext==='string')refresh_token=await unsealGmail(stored.gmail_ciphertext)||'';
  if(!refresh_token)fail(503,'mail_config');
  const result=await timed(googleToken,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'})});
  if(!result.ok)fail(503,'mail_config');
  const {access_token,scope}=await result.json();
  if(typeof access_token!=='string'||!hasSendScope(scope))fail(503,'mail_config');
  return {sender,access_token};
}
function b64(arr:Uint8Array) {
  let binary='';
  for(let i=0;i<arr.length;i+=8192)binary+=String.fromCharCode(...arr.subarray(i,i+8192));
  return btoa(binary);
}
const lines=(encoded:string)=>encoded.match(/.{1,76}/g)?.join('\r\n')||'';
async function gmailSend(creds:{sender:string;access_token:string},to:string,subject:string,content:string,key:string,pdf?:Uint8Array) {
  const boundary='kf-'+crypto.randomUUID();
  const headers=['From: '+creds.sender,'To: '+to,'Subject: =?UTF-8?B?'+b64(bytes.encode(subject))+'?=','Message-ID: <kf-'+key+'@'+creds.sender.split('@')[1]+'>','MIME-Version: 1.0'];
  const encodedText=lines(b64(bytes.encode(content)));
  const body=pdf
    ? [...headers,'Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encodedText,'--'+boundary,'Content-Type: application/pdf; name="KhaoFeed-Book.pdf"','Content-Disposition: attachment; filename="KhaoFeed-Book.pdf"','Content-Transfer-Encoding: base64','',lines(b64(pdf)),'--'+boundary+'--','']
    : [...headers,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encodedText,''];
  const raw=b64(bytes.encode(body.join('\r\n'))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const r=await timed('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+creds.access_token,'Content-Type':'application/json'},body:json({raw})},25000);
  if([400,401,403,404,413,429].includes(r.status))fail(503,'mail_rejected');
  if(!r.ok)fail(503,'mail_uncertain');
  const data=await r.json();
  if(typeof data.id!=='string')fail(503,'mail_uncertain');
  return data.id;
}
async function deliverSale(id:string,creds:Awaited<ReturnType<typeof gmailToken>>) {
      const order=await one(id,'state,email,title,pdf_path,pdf_size,approved_at');
      if(!order||order.state!=='approved')fail(409,'stale');
      const signed=await sign(pdfs,order.pdf_path);
      let pdf:Uint8Array|undefined;
      // Small books are attached. Large books use the same private download link.
      if(order.pdf_size<=8*1024*1024){
        const res=await timed(signed,{},15000);
        if(!res.ok)fail(503,'file_missing');
        const buffer=await res.arrayBuffer();
        if(buffer.byteLength!==Number(order.pdf_size))fail(503,'file_missing');
        pdf=new Uint8Array(buffer);
      }
      if(!await patch(id,'approved',{state:'sending'}))fail(409,'stale');
      const link=front+'/Feed/book-download.html#'+id+'.'+await mac('download:'+id);
      const content='ขอบคุณที่อุดหนุน KhaoFeed Books\r\n\r\nหนังสือ: '+order.title+'\r\nเลขคำสั่งซื้อ: '+id+'\r\n\r\n'+(pdf?'แนบไฟล์ PDF มาในอีเมลนี้แล้ว หรือใช้ลิงก์ด้านล่างได้':'ดาวน์โหลดไฟล์ PDF แบบส่วนตัวจากลิงก์ด้านล่าง')+' (14 วันหลังยืนยันยอด)\r\n'+link+'\r\n\r\nKhaoFeed Books';
      try {
        const messageId=await gmailSend(creds,order.email,'KhaoFeed Books: หนังสือ PDF ของคุณ',content,id,pdf);
        let saved=false;
        for(let attempt=0;attempt<3&&!saved;attempt++){
          try{saved=await patch(id,'sending',{state:'sent',sent_at:new Date().toISOString(),gmail_message_id:messageId});}catch{}
          if(!saved)await sleep(300);
        }
        if(!saved)fail(503,'mail_uncertain');
        return {sent:true};
      } catch(e) {
        if(e instanceof Fault&&e.code==='mail_rejected'){
          await patch(id,'sending',{state:'approved'});
          throw e;
        }
        // Never auto-resend an ambiguous Gmail submission.
        fail(503,'mail_uncertain');
      }
}
const titleFile=(t:string)=>t.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100)+'.pdf';
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get('origin');
  const cors={'Vary':'Origin','Access-Control-Allow-Origin':origin===owner?owner:front,'Access-Control-Allow-Headers':'apikey, authorization, content-type, x-order-id, x-order-proof','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
  const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:cors});
  try {
    if(origin && origin!==front && origin!==owner)fail(403,'forbidden');
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
    const requestUrl=new URL(req.url);
    if(req.method==='GET'&&requestUrl.pathname.endsWith('/bookstore-sales/oauth-callback'))return await mailboxFinish(requestUrl.searchParams);
    const apiKey=req.headers.get('apikey');
    let known:unknown[]=[];
    try{known=Object.values(JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')||'{}'));}catch{}
    known.push(Deno.env.get('SUPABASE_ANON_KEY'));
    if(!apiKey||!known.some(k=>typeof k==='string'&&k===apiKey))fail(401,'forbidden');
    const action=requestUrl.searchParams.get('action')||'';
    const settingsPath=route(config,{singleton:'eq.true',select:'enabled,test_accepted_at,test_requested_at'});
    if(action==='status'&&req.method==='GET'){
      const [settings]=await sql(settingsPath);
      return reply({enabled:settings.enabled});
    }
    if(req.method!=='POST')fail(405,'invalid');
    if(action==='submit'){
      const id=getId(req.headers.get('x-order-id'));
      const tokenHash=await hash(bytes.encode(getProof(req.headers.get('x-order-proof'))));
      const order=await one(id,'state,created_at',{customer_token_hash:'eq.'+tokenHash});
      if(!order)fail(404,'unavailable');
      if(order.state!=='awaiting_slip')return reply({id,received:true});
      if(Date.now()-Date.parse(order.created_at)>48*60*60*1000)fail(410,'expired');
      const data=await read(req,3*1024*1024);
      const jpeg=data.length>12 && data[0]===255 && data[1]===216 && data[2]===255;
      const png=data.length>24 && [137,80,78,71,13,10,26,10].every((b,i)=>data[i]===b);
      if(!jpeg&&!png)fail(400,'image');
      const digest=await hash(data);
      const name=id+'/'+crypto.randomUUID()+(jpeg?'.jpg':'.png');
      const objectURL=root()+'/storage/v1/object/'+storagePath(slips,name);
      const cleanup=()=>timed(root()+'/storage/v1/object/'+slips,{method:'DELETE',headers:{...auth(),'Content-Type':'application/json'},body:json({prefixes:[name]})}).catch(()=>null);
      if((await sql(route(orders,{slip_hash:'eq.'+digest,select:'id',limit:'1'}))).length)fail(409,'duplicate');
      const uploaded=await timed(objectURL,{method:'POST',headers:{...auth(),'Content-Type':jpeg?'image/jpeg':'image/png','x-upsert':'false'},body:data},18000);
      if(!uploaded.ok)fail(503,'storage');
      try {
        if(!await patch(id,'awaiting_slip',{state:'pending',slip_path:name,slip_hash:digest,submitted_at:new Date().toISOString()})){
          await cleanup(); return reply({id,received:true});
        }
      } catch(e) {
        // A lost database response may still have committed. Never delete recorded evidence.
        try {const saved=await one(id,'slip_path');if(saved?.slip_path===name)return reply({id,received:true});await cleanup();}catch{}
        throw e;
      }
      return reply({id,received:true});
    }
    const data=await payload(req);
    if(action==='quote'){
      const id=getId(data.id),book=getId(data.book);
      const mail=typeof data.email==='string'?data.email.trim().toLowerCase():'';
      if(mail.length>254||!email.test(mail)||mail.startsWith('.')||mail.includes('..'))fail(400,'email');
      // Network identifier is pseudonymized and never sent to the browser.
      const ip=(req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')||'unknown').split(',').at(-1)?.trim()||'unknown';
      const q=await sql(route('rpc/kf_book_sale_checkout'),'POST',{p_id:id,p_book:book,p_email:mail,p_token_hash:await hash(bytes.encode(getProof(data.proof))),p_ip_hash:await mac('rate:'+ip)});
      if(q.error)fail(({rate:429,closed:503,conflict:409,already_submitted:409,expired:410,unavailable:404} as OBJ)[q.error]||400,q.error);
      return reply(q);
    }
    if(action==='track'){
      const id=getId(data.id);
      const match=await one(id,'state',{customer_token_hash:'eq.'+await hash(bytes.encode(getProof(data.proof)))});
      if(!match)fail(404,'unavailable');
      return reply({state:match.state});
    }
    if(action==='download'){
      const id=getId(data.id),token=getProof(data.proof);
      if(token!==await mac('download:'+id))fail(404,'unavailable');
      const order=await one(id,'state,pdf_path,title,approved_at',{state:'in.(sending,sent,approved)'});
      if(!order?.approved_at||Date.now()-Date.parse(order.approved_at)>14*86400000)fail(404,'expired');
      return reply({url:await sign(pdfs,order.pdf_path,titleFile(order.title))});
    }
    if(action==='auto-slip'||action==='auto-hold'||action==='auto-send'){
      if(origin!==null)fail(403,'forbidden');
      const autoId=getId(data.id);
      const tokenHash=await hash(bytes.encode(getProof(data.proof)));
      const [settings]=await sql(route(config,{singleton:'eq.true',select:'enabled,auto_slip_enabled,test_accepted_at'}));
      if(!settings?.enabled||!settings?.auto_slip_enabled||!settings?.test_accepted_at)fail(409,'paused');
      const match=await one(autoId,'slip_path,price_satang',{
        state:'eq.pending',auto_slip_result:'is.null',auto_slip_claim_hash:'eq.'+tokenHash,
        auto_slip_claim_until:'gte.'+new Date().toISOString()
      });
      if(!match?.slip_path)fail(404,'stale');
      if(action==='auto-slip')return reply({url:await sign(slips,match.slip_path),price:match.price_satang});
      let reason=action==='auto-hold'&&typeof data.reason==='string'?data.reason:null;
      if(action==='auto-hold'&&!reason)fail(400,'invalid');
      const amount=Number.isInteger(data.amount)&&data.amount>0&&data.amount<=99999999?data.amount:null;
      const recipient=typeof data.recipient==='string'&&data.recipient.length<=120?data.recipient.normalize('NFC').trim().replace(/\s+/g,' '):null;
      const ref=typeof data.ref==='string'&&data.ref.length<=80?data.ref.normalize('NFKC').toUpperCase().replace(/[\s-]/g,''):null;
      let creds:Awaited<ReturnType<typeof gmailToken>>|undefined;
      if(action==='auto-send'&&amount===match.price_satang&&recipient==='ชัชวาล มังคละ'&&ref&&/^[A-Z0-9]{5,64}$/.test(ref)){
        try{creds=await gmailToken();}catch{reason='mail';}
      }
      const outcome=await sql(route('rpc/kf_book_auto_resolve'),'POST',{
        p_id:autoId,p_hash:tokenHash,p_amount:amount,p_recipient:recipient,p_ref:ref,p_hold:reason
      });
      if(typeof outcome==='string'&&outcome.startsWith('hold:'))return reply({held:outcome.slice(5)});
      if(outcome!=='approved'||!creds)fail(409,'stale');
      return reply(await deliverSale(autoId,creds));
    }
    if(origin!==owner && origin!==null)fail(403,'forbidden');
    const user=await admin(req);
    if(action==='mail_connect'){
      if(origin!==owner)fail(403,'forbidden');
      return reply({url:await mailboxStart()});
    }
    if(action==='list'){
      const [settings]=await sql(mailboxRoute('enabled,test_accepted_at,gmail_connected_at,auto_slip_enabled'));
      const items=await sql(route(orders,{select:'id,title,price_satang,email,state,submitted_at,approved_at,sent_at,bank_reference,approval_basis,auto_slip_result',state:'neq.awaiting_slip',order:'submitted_at.desc',limit:'100'}));
      return reply({enabled:settings.enabled,testAcceptedAt:settings.test_accepted_at,gmailConnectedAt:settings.gmail_connected_at,autoSlipEnabled:settings.auto_slip_enabled,items});
    }
    if(action==='auto_toggle'){
      if(typeof data.enabled!=='boolean')fail(400,'invalid');
      if(data.enabled){
        const [settings]=await sql(settingsPath);
        if(!settings?.test_accepted_at)fail(409,'test_required');
        await gmailToken();
      }
      await sql(mailboxRoute('singleton'),'PATCH',{auto_slip_enabled:data.enabled});
      return reply({enabled:data.enabled});
    }
    if(action==='test'){
      if(typeof user.email!=='string'||user.email.length>254||!email.test(user.email))fail(400,'email');
      const after=new Date(Date.now()-120000).toISOString();
      const [attempt]=await sql(route(config,{singleton:'eq.true',or:'(test_requested_at.is.null,test_requested_at.lt.'+after+')',select:'singleton'}),'PATCH',{test_requested_at:new Date().toISOString()});
      if(!attempt)fail(429,'rate');
      const creds=await gmailToken();
      await gmailSend(creds,user.email,'KhaoFeed Books: ทดสอบระบบส่งหนังสือ','นี่คืออีเมลทดสอบจาก KhaoFeed Books ไม่มีการสั่งซื้อหรือชำระเงินจริง',crypto.randomUUID());
      await sql(settingsPath,'PATCH',{test_accepted_at:new Date().toISOString()});
      return reply({sent:true});
    }
    if(action==='toggle'){
      if(typeof data.enabled!=='boolean')fail(400,'invalid');
      if(data.enabled){
        const [settings]=await sql(settingsPath);
        if(!settings.test_accepted_at)fail(409,'test_required');
        await gmailToken();
      }
      await sql(settingsPath,'PATCH',{enabled:data.enabled});
      return reply({enabled:data.enabled});
    }
    const id=getId(data.id);
    if(action==='slip'){
      const order=await one(id,'slip_path');
      if(!order?.slip_path)fail(404,'unavailable');
      return reply({url:await sign(slips,order.slip_path)});
    }
    if(action==='reject'){
      if(!await patch(id,'pending',{state:'rejected',reviewer:user.id}))fail(409,'stale');
      return reply({ok:true});
    }
    if(action==='approve'||action==='retry'){
      const creds=await gmailToken();
      if(action==='approve'){
        const ref=typeof data.ref==='string'?data.ref.normalize('NFKC').toUpperCase().replace(/[\s-]/g,''):'';
        if(!/^[A-Z0-9]{5,64}$/.test(ref))fail(400,'reference');
        if(!await patch(id,'pending',{state:'approved',bank_reference:ref,reviewer:user.id,approval_basis:'bank_verified',approved_at:new Date().toISOString()}))fail(409,'stale');
      }
      return reply(await deliverSale(id,creds));
    }
    fail(404,'invalid');
  }catch(e){
    if(e instanceof Fault)return reply({error:e.code},e.status);
    return reply({error:'unavailable'},503);
  }
});
