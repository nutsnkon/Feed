(() => {
  'use strict';
  const statusText={
    closed:'ร้านยังไม่เปิดรับชำระเงิน',rate:'ทำรายการหลายครั้งเกินไป กรุณารอสักครู่',
    expired:'หมดเวลาของรายการนี้แล้ว',unavailable:'หนังสือเล่มนี้ยังไม่พร้อมขาย',
    duplicate:'สลิปนี้เคยใช้แล้ว กรุณาอย่าโอนซ้ำ',email:'กรุณาตรวจอีเมลรับหนังสืออีกครั้ง',
    too_large:'รูปสลิปต้องไม่เกิน 3 MB',image:'ใช้รูปสลิป JPG หรือ PNG เท่านั้น',
    already_submitted:'ส่งสลิปของรายการนี้แล้ว'
  };
  const id=v=>document.getElementById(v);
  const host=window.CFG?.url;
  const key=window.CFG?.key;
  if(!host||!key)return;
  let enabled=false, ready=false, busy=false, current=null, timer=null;
  const price=n=>new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'}).format(n/100);
  const hex=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const cached=book=>{try{return JSON.parse(sessionStorage.getItem('kf-order-'+book)||'null')}catch{return null}};
  const save=(book,data)=>{try{sessionStorage.setItem('kf-order-'+book,JSON.stringify(data))}catch{}};
  const clear=book=>{try{sessionStorage.removeItem('kf-order-'+book)}catch{}};
  const message=(el,msg)=>{el.textContent=msg;};
  function resumer(){
    const group=id('sale-resume');group.replaceChildren();
    try{
      const books=Array.from({length:sessionStorage.length},(_,i)=>sessionStorage.key(i)).filter(k=>k?.startsWith('kf-order-'));
      for(const field of books){
        const book=field.slice(9),order=cached(book);
        if(!order?.title||Date.now()-Date.parse(order.created)>48*3600000)continue;
        const b=document.createElement('button');b.type='button';b.className='outline';
        b.textContent=(order.received?'ดูรายการ: ':'แนบสลิป: ')+order.title;
        b.onclick=()=>open({id:book,title:order.title,price_satang:order.price});group.append(b);
      }
    }catch{}
  }
  function track(order){
    if(!order.received)return;
    api('track',{body:{id:order.id,proof:order.proof}}).then(({state})=>{
      if(current?.order!==order)return;
      const text={sent:'ร้านส่งอีเมลแล้ว เช็กกล่องจดหมายหรือสแปมได้เลย',rejected:'ร้านไม่อนุมัติสลิปนี้ กรุณาติดต่อร้านพร้อมเลขคำสั่งซื้อ'};
      if(text[state])message(id('sale-status'),text[state]);
    }).catch(()=>{});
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
      id('sale-qr-pay').hidden=expired||order.received;
      id('sale-new').hidden=!expired||order.received;
      id('sale-slip-form').hidden=!!order.received||Date.now()>=receiptUntil;
      id('sale-payment-tip').textContent=order.received?'ส่งสลิปแล้ว รอตรวจยอดและรับหนังสือทางอีเมล'
        :expired?'QR หมดเวลาแล้ว ถ้าโอนแล้วให้ส่งสลิปเดิม ห้ามโอนซ้ำ'
        :'กรุณาโอนภายใน '+new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit'}).format(until)+' น. ตามเวลาไทย';
    };
    update();
    if(!id('sale-qr-pay').hidden)drawQr(order.price);
    clearInterval(timer);
    timer=setInterval(update,1000);
  }
  function open(row){
    current={row};
    id('sale-title').textContent=row.title;
    id('sale-preview-total').textContent=price(row.price_satang);
    id('sale-email').value='';
    id('sale-image').value='';
    id('sale-name').value='';
    id('sale-email-form').hidden=false;
    id('sale-slip-step').hidden=true;
    message(id('sale-status'),'');
    modal.showModal();
    const old=cached(row.id);
    if(old?.id&&old?.proof&&Date.now()-Date.parse(old.created)<48*3600000){
      current.order=old;
      try{showSlip(old);track(old)}catch(e){message(id('sale-status'),err(e));}
    }else id('sale-email').focus();
  }
  function purchaseCard(row,card){
    const el=document.createElement(enabled||cached(row.id)?'button':'p');
    if(el.tagName==='BUTTON'){
      el.type='button';el.className='primary';
      el.textContent=cached(row.id)?.received?'ดูคำสั่งซื้อ':cached(row.id)?'ดู QR / แนบสลิป':'ซื้อ PDF';
      el.addEventListener('click',()=>open(row));
    }else{el.className='note';el.textContent=ready?'ยังไม่เปิดสั่งซื้อ':'กำลังตรวจสถานะร้าน…';}
    card.append(el);
  }
  window.KF_SALES={purchaseCard};
  const refresh=()=>api('status',{method:'GET'}).then(data=>{enabled=data.enabled===true;}).catch(()=>{enabled=false;}).finally(()=>{ready=true;if(typeof render==='function')render();});
  resumer();refresh();setInterval(()=>{if(!document.hidden)refresh();},60000);
  modal.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  modal.addEventListener('close',()=>{clearInterval(timer);current=null;});
  id('sale-close').onclick=()=>{if(!busy)modal.close()};
  const setBusy=value=>{busy=value;for(const b of modal.querySelectorAll('button'))b.disabled=value;};
  id('sale-email-form').onsubmit=async e=>{
    e.preventDefault();if(!current||busy||id('sale-name').value)return;
    setBusy(true);message(id('sale-status'),'กำลังสร้างคำสั่งซื้อ…');
    const row=current.row,email=id('sale-email').value.trim();
    const pending=current.request?.email===email?current.request:{id:crypto.randomUUID(),proof:hex(),email,book:row.id};
    current.request=pending;
    try{
      const q=await api('quote',{body:pending});
      const order={id:q.id,title:q.title,price:q.price,created:q.created,proof:pending.proof};
      current.order=order;save(row.id,order);resumer();
      message(id('sale-status'),'');showSlip(order);
    }catch(e){message(id('sale-status'),err(e));}
    finally{setBusy(false);}
  };
  id('sale-slip-form').onsubmit=async e=>{
    e.preventDefault();if(!current?.order||busy)return;
    const file=id('sale-image').files[0], order=current.order;
    if(!file||file.size>3*1024*1024){message(id('sale-status'),statusText.too_large);return;}
    if(!['image/jpeg','image/png'].includes(file.type)){message(id('sale-status'),statusText.image);return;}
    setBusy(true);message(id('sale-status'),'กำลังอัปโหลดสลิป…');
    try{
      await api('submit',{body:file,headers:{'x-order-id':order.id,'x-order-proof':order.proof}});
      order.received=true;save(current.row.id,order);resumer();showSlip(order);
      message(id('sale-status'),'ได้รับสลิปแล้ว กรุณาเก็บเลขคำสั่งซื้อไว้ ไม่ต้องโอนซ้ำ');
    }catch(e){message(id('sale-status'),err(e));}
    finally{setBusy(false);}
  };
  id('sale-new').onclick=()=>{
    if(!current||busy||!confirm('ยืนยันว่าไม่ได้โอนเงินสำหรับรายการเดิม?'))return;
    const row=current.row;clear(row.id);resumer();modal.close();setTimeout(()=>open(row),0);
  };
  id('sale-save-qr').onclick=()=>{
    const img=id('sale-qr').querySelector('img'), canvas=id('sale-qr').querySelector('canvas');
    const url=img?.src?.startsWith('data:image/png')?img.src:canvas?.toDataURL('image/png');
    if(!url)return;
    const a=document.createElement('a');a.href=url;a.download='KhaoFeed-PromptPay.png';a.click();
  };
})();
