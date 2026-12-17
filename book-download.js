(() => {
  const button=document.getElementById('download'), status=document.getElementById('status');
  const [,id,proof]=/^#([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})[.]([a-f0-9]{64})$/.exec(location.hash)||[];
  if(!id||!window.CFG?.url||!window.CFG?.key){status.textContent='ลิงก์ไม่ถูกต้อง กรุณาเปิดจากอีเมลอีกครั้ง';return;}
  button.disabled=false;
  button.onclick=async()=>{
    button.disabled=true;status.textContent='กำลังเตรียมไฟล์…';
    try{
      const endpoint=new URL('/functions/v1/bookstore-sales?action=download',window.CFG.url);
      const r=await fetch(endpoint,{method:'POST',headers:{apikey:window.CFG.key,'Content-Type':'application/json'},body:JSON.stringify({id,proof}),cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
      if(r.status===404){status.textContent='ลิงก์ไม่พร้อมใช้งานหรือหมดอายุ กรุณาติดต่อร้านพร้อมเลขคำสั่งซื้อ '+id;return;}
      if(!r.ok)throw Error();
      const url=new URL((await r.json()).url);
      if(url.origin!==endpoint.origin||!url.pathname.startsWith('/storage/v1/object/sign/kf-bookstore-private-pdfs/')||!url.searchParams.has('token'))throw Error();
      const a=document.createElement('a');a.href=url.href;a.referrerPolicy='no-referrer';a.click();
      status.textContent='ส่งไฟล์ให้เบราว์เซอร์ดาวน์โหลดแล้ว';
    }catch{status.textContent='ดาวน์โหลดไม่สำเร็จ กรุณาลองอีกครั้ง';}
    finally{button.disabled=false;}
  };
})();
