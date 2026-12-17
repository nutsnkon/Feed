(() => {
  'use strict';
  const statusText={
    closed:'ร้านยังไม่เปิดรับชำระเงิน',rate:'ทำรายการหลายครั้งเกินไป กรุณารอสักครู่',
    expired:'หมดเวลาของรายการนี้แล้ว',unavailable:'หนังสือเล่มนี้ยังไม่พร้อมขาย',
    duplicate:'สลิปนี้เคยใช้แล้ว กรุณาอย่าโอนซ้ำ',email:'กรุณาตรวจอีเมลรับหนังสืออีกครั้ง',
    too_large:'รูปสลิปต้องไม่เกิน 3 MB',image:'ใช้รูปสลิป JPG หรือ PNG เท่านั้น',
    already_submitted:'ส่งสลิปของรายการนี้แล้ว',login:'กรุณาเข้าสู่ระบบอีกครั้ง',verify_email:'กรุณายืนยันอีเมลบัญชี KhaoFeed ก่อน'
  };
  const id=v=>document.getElementById(v);
  const host=window.CFG?.url;
  const key=window.CFG?.key;
  if(!host||!key)return;
  let enabled=false, ready=false, busy=false, current=null, timer=null;
  const price=n=>new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'}).format(n/100);
  const hex=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const message=(el,msg)=>{el.textContent=msg;};
  const states={awaiting_slip:'รอแนบสลิป',pending:'แนบสลิปแล้ว รอตรวจ',approved:'อนุมัติแล้ว รอส่งหนังสือ',sending:'กำลังส่งอีเมล',sent:'ส่งอีเมลแล้ว',rejected:'ไม่อนุมัติสลิป'};
  const orderId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const proofPattern=/^[a-f0-9]{64}$/;
  const isRecent=o=>Date.now()-Date.parse(o.created)<48*3600000;
  const needsSlip=o=>o.state==='awaiting_slip'&&isRecent(o);
  const compare=(a,b)=>Date.parse(b.created)-Date.parse(a.created);
  const stores=()=>['localStorage','sessionStorage'].flatMap(k=>{try{return [window[k]]}catch{return []}});
  let viewer=null, historyGen=0;
  const scope=()=>viewer?.id||'guest';
  const prefix=()=>'kf-pdf-order-v2:'+scope()+':';
  const activeKey=()=> 'kf-pdf-active-v2:'+scope();
  const rowOf=o=>({id:o.book,title:o.title,price_satang:o.price});
  function save(order){
    let durable=false;
    for(const storage of stores()){
      try{storage.setItem(prefix()+order.id,JSON.stringify(order));if(storage===window.localStorage)durable=true}catch{}
    }
    return durable;
  }
  function valid(o){return o&&orderId.test(o.id)&&orderId.test(o.book)&&proofPattern.test(o.proof)&&
    typeof o.title==='string'&&Number.isSafeInteger(o.price)&&o.price>0&&Number.isFinite(Date.parse(o.created))&&Object.hasOwn(states,o.state);}
  function migrate(){
    try{
      const st=window.sessionStorage;
      for(const k of Array.from({length:st.length},(_,i)=>st.key(i))){
        if(!k?.startsWith('kf-order-'))continue;
        try{
          const o=JSON.parse(st.getItem(k));
          const v={...o,book:k.slice(9),state:o?.received?'pending':'awaiting_slip'};
          if(valid(v)&&save(v))st.removeItem(k);
        }catch{}
      }
    }catch{}
  }
  function orders(){
    const map=new Map();
    for(const storage of stores().reverse()){
      try{
        for(const k of Array.from({length:storage.length},(_,i)=>storage.key(i))){
          if(!k?.startsWith(prefix()))continue;
          try{
            const o=JSON.parse(storage.getItem(k));
            if(!valid(o))continue;
            if(Date.now()-Date.parse(o.created)>90*86400000){storage.removeItem(k);continue;}
            map.set(o.id,o);
          }catch{}
        }
      }catch{}
    }
    return [...map.values()].sort(compare);
  }
  const cached=book=>orders().find(o=>o.book===book&&needsSlip(o)&&!o.replaced);
  function markActive(order){
    for(const storage of stores()){
      try{if(order)storage.setItem(activeKey(),order.id);else storage.removeItem(activeKey());}catch{}
    }
  }
  function restore(){
    if(document.hidden||modal.open||id('modal').open)return;
    for(const storage of stores()){
      let k;try{k=storage.getItem(activeKey())}catch{continue;}
      const o=orders().find(o=>o.id===k);
      if(o&&needsSlip(o)&&!o.replaced){open(rowOf(o),o);return;}
    }
  }
  function button(label,handler){
    const b=document.createElement('button');b.type='button';b.className='outline';b.textContent=label;b.onclick=handler;return b;
  }
  function resumer(){
    const group=id('sale-resume');group.replaceChildren();
    for(const o of orders().filter(o=>needsSlip(o)&&!o.replaced).slice(0,3))
      group.append(button('แนบสลิป: '+o.title,()=>open(rowOf(o),o)));
  }
  function label(o){return o.state==='awaiting_slip'&&!isRecent(o)?'หมดเวลาแนบสลิป':states[o.state]||'กำลังตรวจสถานะ';}
  async function token(){
    const {data}=await sb.auth.getSession();
    if(!data.session?.access_token||data.session.user.id!==viewer?.id)throw Error('login');
    return {Authorization:'Bearer '+data.session.access_token};
  }
  async function syncLocal(o,boundScope){
    const {state}=await api('track',{body:{id:o.id,proof:o.proof}});
    if(scope()!==boundScope||!Object.hasOwn(states,state))return;
    if(state!==o.state){o.state=state;save(o);}
  }
  function track(order){
    const boundScope=scope();
    if(!order.proof)return;
    syncLocal(order,boundScope).then(()=>{
      if(current?.order!==order||current.scope!==boundScope)return;
      if(!needsSlip(order))markActive(null);
      if(order.state!=='awaiting_slip')showSlip(order);
      resumer();
    }).catch(()=>{});
  }
  async function history(){
    const version=++historyGen,boundScope=scope();
    show('<h2>คำสั่งซื้อของฉัน</h2><p class="note" id="sale-history-info" role="status"></p><div id="sale-history-items"></div>');
    const group=id('sale-history-items'),info=id('sale-history-info'),results=new Map();
    let offset=0,more=false;
    const validView=()=>version===historyGen&&scope()===boundScope&&group.isConnected;
    function paint(){
      if(!validView())return;
      const items=[...results.values()].sort(compare);
      group.replaceChildren();
      if(!items.length){const p=document.createElement('p');p.textContent='ยังไม่พบคำสั่งซื้อ';group.append(p);}
      for(const o of items){
        const card=document.createElement('article');card.className='sale-history-card';
        const name=document.createElement('strong'),meta=document.createElement('p'),stat=document.createElement('p'),ref=document.createElement('p');
        name.textContent=o.title;
        meta.textContent=price(o.price)+' · '+new Date(o.created).toLocaleString('th-TH',{dateStyle:'medium',timeStyle:'short'});
        stat.textContent=label(o);ref.className='note sale-reference';ref.textContent='เลขคำสั่งซื้อ '+o.id;
        card.append(name,meta,stat,ref);
        if(needsSlip(o))card.append(button('แนบสลิปคำสั่งซื้อเดิม',()=>open(rowOf(o),o)));
        group.append(card);
      }
      if(more)group.append(button('โหลดรายการก่อนหน้า',()=>{more=false;paint();loadAccount();}));
    }
    async function loadAccount(){
      message(info,'กำลังโหลดประวัติจากบัญชี…');
      try{
        const data=await api('my-orders',{body:{offset},headers:await token()});
        if(!validView())return;
        for(const record of data.items){
          const o={id:record.id,book:record.book_id,title:record.title,price:record.price_satang,created:record.created_at,state:record.state};
          if(orderId.test(o.id)&&orderId.test(o.book)&&Object.hasOwn(states,o.state))
            results.set(o.id,{...results.get(o.id),...o});
        }
        offset+=40;more=data.more===true;
        message(info,'แสดงรายการที่ใช้อีเมลเดียวกับบัญชี และรายการที่บันทึกไว้ในเบราว์เซอร์นี้');
      }catch(e){
        if(!validView())return;
        message(info,e.message==='verify_email'?statusText.verify_email:'โหลดประวัติจากบัญชีไม่ได้ แสดงรายการในเครื่องเท่านั้น');
        group.before(button('ลองโหลดประวัติอีกครั้ง',e=>{e.currentTarget.remove();loadAccount();}));
      }
      paint();
    }
    const local=orders();
    for(const o of local)results.set(o.id,o);
    message(info,viewer?'กำลังโหลดประวัติจากบัญชี…':'แสดงรายการในเบราว์เซอร์นี้ หากไม่พบ ให้เข้าสู่ระบบด้วยอีเมลเดียวกับที่สั่งซื้อ');
    paint();
    if(!viewer){const sign=button('เข้าสู่ระบบ',()=>accountView());info.after(sign);}
    if(viewer)await loadAccount();
    await Promise.all(local.slice(0,12).filter(o=>!['sent','rejected'].includes(o.state)).map(async o=>{
      try{await syncLocal(o,boundScope);if(validView())results.set(o.id,o);}catch{}
    }));
    paint();
  }
  async function api(action,{method='POST',body={},headers={}}={}){
    const u=new URL('/functions/v1/bookstore-sales',host);
    u.searchParams.set('action',action);
    const r=await fetch(u,{method,headers:{apikey:key,...(body instanceof File?{}:{'Content-Type':'application/json'}),...headers},body:method==='GET'?undefined:body instanceof File?body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(25000)});
    const data=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(data.error||'network');
    return data;
  }
  const modal=id('sale-modal');
  const err=e=>statusText[e.message]||'ทำรายการไม่สำเร็จ กรุณาลองใหม่โดยไม่โอนซ้ำ';
  function drawQr(amount){
    id('sale-qr').replaceChildren();
    if(typeof QRCode!=='function')throw Error('network');
    new QRCode(id('sale-qr'),{text:promptPayPayload(amount/100),width:224,height:224,correctLevel:QRCode.CorrectLevel.M});
  }
  function showSlip(order){
    id('sale-total').textContent=price(order.price);
    id('sale-ref').textContent=order.id;
    id('sale-email-form').hidden=true;
    id('sale-slip-step').hidden=false;
    id('sale-new').hidden=true;
    const until=Date.parse(order.created)+30*60000;
    const receiptUntil=Date.parse(order.created)+48*3600000;
    const update=()=>{
      const expired=Date.now()>=until;
      const awaiting=order.state==='awaiting_slip';
      id('sale-qr-pay').hidden=expired||!awaiting||order.replaced;
      id('sale-new').hidden=!awaiting||!expired||order.replaced;
      id('sale-slip-form').hidden=!awaiting||Date.now()>=receiptUntil;
      id('sale-payment-tip').textContent=order.state==='sent'?'ส่งหนังสือแล้ว เช็กกล่องจดหมายหรือสแปม':
        order.state==='rejected'?'สลิปไม่ผ่าน กรุณาติดต่อร้านพร้อมเลขคำสั่งซื้อ':
        !awaiting?'ได้รับสลิปแล้ว ไม่ต้องโอนซ้ำ · '+label(order):
        Date.now()>=receiptUntil?'หมดเวลาแนบสลิปแล้ว หากโอนแล้วกรุณาติดต่อร้าน':
        expired?'QR หมดเวลาแล้ว ถ้าโอนแล้วให้ส่งสลิปเดิม ห้ามโอนซ้ำ':
        'โอนภายใน '+new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit'}).format(until)+' น. แล้วกลับมาแนบสลิปในรายการเดิม';
    };
    update();
    if(!id('sale-qr-pay').hidden)drawQr(order.price);
    clearInterval(timer);
    timer=setInterval(update,1000);
  }
  function open(row,old=cached(row.id)){
    if(busy)return;
    clearInterval(timer);
    current={row,scope:scope()};
    id('sale-title').textContent=row.title;
    id('sale-preview-total').textContent=price(row.price_satang);
    id('sale-email').value=viewer?.email||'';
    id('sale-image').value='';
    id('sale-name').value='';
    id('sale-email-form').hidden=false;
    id('sale-slip-step').hidden=true;
    message(id('sale-status'),'');
    id('sale-storage-warning').hidden=true;
    if(!modal.open)modal.showModal();
    if(old?.id){
      current.order=old;
      if(needsSlip(old)&&old.proof)markActive(old);
      try{showSlip(old);track(old)}catch(e){message(id('sale-status'),err(e));}
    }else{
      markActive(null);
      id('sale-email').focus();
    }
  }
  function purchaseCard(row,card){
    const el=document.createElement(enabled||cached(row.id)?'button':'p');
    if(el.tagName==='BUTTON'){
      el.type='button';el.className='primary';
      el.textContent=cached(row.id)?'ดู QR / แนบสลิป':'ซื้อ PDF';
      el.addEventListener('click',()=>open(row));
    }else{el.className='note';el.textContent=ready?'ยังไม่เปิดสั่งซื้อ':'กำลังตรวจสถานะร้าน…';}
    card.append(el);
  }
  window.KF_SALES={purchaseCard,history};
  id('sale-history-button').onclick=history;
  const refresh=()=>api('status',{method:'GET'}).then(data=>{enabled=data.enabled===true;}).catch(()=>{enabled=false;}).finally(()=>{ready=true;if(typeof render==='function')render();});
  function setViewer(user){
    const prev=scope();
    viewer=user?.id?user:null;
    if(prev!==scope()&&modal.open&&!busy){clearInterval(timer);current=null;modal.close();}
    if(prev!==scope()&&id('sale-history-items')?.isConnected){historyGen++;history();}
    migrate();resumer();refresh();restore();
  }
  sb.auth.getSession().then(({data})=>setViewer(data.session?.user)).catch(()=>setViewer(null));
  sb.auth.onAuthStateChange((_e,session)=>setTimeout(()=>setViewer(session?.user),0));
  addEventListener('pageshow',restore);
  addEventListener('storage',e=>{if(e.key?.startsWith(prefix()))resumer();});
  setInterval(()=>{if(!document.hidden)refresh();},60000);
  modal.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  modal.addEventListener('close',()=>{if(modal.open)return;clearInterval(timer);if(current?.scope===scope())markActive(null);current=null;});
  id('sale-close').onclick=()=>{if(!busy)modal.close()};
  const setBusy=value=>{busy=value;for(const b of modal.querySelectorAll('button'))b.disabled=value;};
  id('sale-email-form').onsubmit=async e=>{
    e.preventDefault();if(!current||busy||id('sale-name').value)return;
    setBusy(true);message(id('sale-status'),'กำลังสร้างคำสั่งซื้อ…');
    const row=current.row,email=id('sale-email').value.trim(),context=current;
    const pending=current.request?.email===email?current.request:{id:crypto.randomUUID(),proof:hex(),email,book:row.id};
    current.request=pending;
    try{
      const q=await api('quote',{body:pending});
      if(current!==context||context.scope!==scope()){modal.close();return;}
      const order={id:q.id,book:row.id,title:q.title,price:q.price,created:q.created,proof:pending.proof,state:'awaiting_slip'};
      current.order=order;
      const durable=save(order);markActive(order);resumer();
      id('sale-storage-warning').hidden=durable;
      message(id('sale-status'),'');showSlip(order);
    }catch(e){message(id('sale-status'),err(e));}
    finally{setBusy(false);}
  };
  id('sale-slip-form').onsubmit=async e=>{
    e.preventDefault();if(!current?.order||busy||current.scope!==scope()||!needsSlip(current.order))return;
    const file=id('sale-image').files[0], order=current.order;
    if(!file||file.size>3*1024*1024){message(id('sale-status'),statusText.too_large);return;}
    if(!['image/jpeg','image/png'].includes(file.type)){message(id('sale-status'),statusText.image);return;}
    setBusy(true);message(id('sale-status'),'กำลังอัปโหลดสลิป…');
    try{
      const boundScope=scope();
      const authHeaders=order.proof?{'x-order-proof':order.proof}:await token();
      await api('submit',{body:file,headers:{'x-order-id':order.id,...authHeaders}});
      if(boundScope!==scope()||current?.order!==order){modal.close();return;}
      order.state='pending';
      if(order.proof)save(order);
      markActive(null);resumer();showSlip(order);track(order);
      if(id('sale-history-items')?.isConnected)history();
      message(id('sale-status'),'ได้รับสลิปแล้ว กรุณาเก็บเลขคำสั่งซื้อไว้ ไม่ต้องโอนซ้ำ');
    }catch(e){message(id('sale-status'),err(e));}
    finally{setBusy(false);}
  };
  id('sale-new').onclick=()=>{
    if(!current||busy||!confirm('ยืนยันว่าไม่ได้โอนเงินสำหรับรายการเดิม?'))return;
    const order=current.order;
    if(!order||!needsSlip(order)||Date.now()<Date.parse(order.created)+30*60000)return;
    if(order.proof){order.replaced=true;save(order);}
    resumer();open(current.row,null);
  };
  id('sale-save-qr').onclick=()=>{
    const img=id('sale-qr').querySelector('img'), canvas=id('sale-qr').querySelector('canvas');
    const url=img?.src?.startsWith('data:image/png')?img.src:canvas?.toDataURL('image/png');
    if(!url)return;
    const a=document.createElement('a');a.href=url;a.download='KhaoFeed-PromptPay.png';a.click();
  };
})();
