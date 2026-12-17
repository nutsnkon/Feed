(() => {
  'use strict';
  if(typeof sb==='undefined'||!window.CFG?.url||!window.CFG?.key)return;
  const flag='kf-google-signin-started-v1';
  const endpoint=new URL('/auth/v1/settings',CFG.url);
  const redirectTo=new URL(location.pathname,location.origin).href;
  let settingsPromise, locked=false, googleClient;
  const settings=()=>settingsPromise??=fetch(endpoint,{headers:{apikey:CFG.key},cache:'no-store',signal:AbortSignal.timeout(8000)})
    .then(r=>{if(!r.ok)throw Error('settings');return r.json()}).catch(()=>{settingsPromise=null;return {}});
  const oauth=()=>googleClient??=supabase.createClient(CFG.url,CFG.key,{auth:{
    flowType:'pkce',storageKey:'kf-bookstore-google-pkce-v1',storage:sessionStorage,detectSessionInUrl:false,autoRefreshToken:false
  }});
  const tell=(el,text)=>{if(el.isConnected)el.textContent=text;};
  const googleError='เปิดหน้า Google ไม่สำเร็จ กรุณาลองใหม่หรือใช้อีเมลเข้าสู่ระบบ';
  function button(title,click){
    const b=document.createElement('button');b.type='button';b.className='outline';b.textContent=title;b.onclick=click;return b;
  }
  async function startGoogle(status,b){
    if(locked)return;
    locked=true;b.disabled=true;tell(status,'กำลังเปิดหน้า Google…');
    try{
      // The dedicated client keeps the PKCE verifier separate from existing email sessions.
      sessionStorage.setItem(flag,String(Date.now()));
      const {data,error}=await oauth().auth.signInWithOAuth({provider:'google',options:{redirectTo,skipBrowserRedirect:true}});
      if(error)throw error;
      const next=new URL(data.url);
      const allowed=new URL(CFG.url);
      if(next.origin!==allowed.origin||next.pathname!=='/auth/v1/authorize')throw Error('redirect');
      location.assign(next.href);
    }catch(e){
      try{sessionStorage.removeItem(flag)}catch{}
      tell(status,googleError);b.disabled=false;
    }finally{locked=false;}
  }
  async function completeGoogle(){
    let when=0;try{when=Number(sessionStorage.getItem(flag))}catch{}
    if(when<=0||Date.now()-when>15*60*1000)return;
    const url=new URL(location.href),params=new URLSearchParams(url.hash.slice(1));
    const code=url.searchParams.get('code'),failure=url.searchParams.has('error')||params.has('error');
    if(!code&&!failure)return;
    sessionStorage.removeItem(flag);
    url.searchParams.delete('code');
    for(const k of ['error','error_code','error_description'])url.searchParams.delete(k);
    if(failure)url.hash='';
    history.replaceState(history.state,'',url);
    try{
      if(failure||!code)throw Error('oauth');
      const {data,error}=await oauth().auth.exchangeCodeForSession(code);
      if(error||!data?.session)throw error||Error('session');
      const {data:active,error:sessionError}=await sb.auth.setSession({
        access_token:data.session.access_token,refresh_token:data.session.refresh_token
      });
      if(sessionError||!active?.user)throw sessionError||Error('session');
      applyBookstoreSession(active.user);
    }catch{
      authView(false);
      const info=document.getElementById('authMessage');
      if(info)tell(info,'เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองใหม่หรือใช้อีเมล');
    }finally{
      // Clear only the short-lived copy, not the primary session.
      try{sessionStorage.removeItem('kf-bookstore-google-pkce-v1')}catch{}
    }
  }
  async function showOptions(form){
    const group=document.createElement('div');group.className='row';
    const status=document.createElement('p');status.className='note';status.setAttribute('role','status');
    group.append(status);form.after(group);
    const data=await settings();
    if(!group.isConnected)return;
    if(data.external?.google===true){
      const g=button('เข้าสู่ระบบด้วย Google',()=>startGoogle(status,g));group.insertBefore(g,status);
    }
    if(group.childElementCount===1)group.remove();
  }
  window.KF_LOGIN={showOptions};
  completeGoogle().catch(()=>{});
})();
