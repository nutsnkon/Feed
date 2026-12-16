import {writeFile,readFile} from 'node:fs/promises';
const channels=[['Thai PBS','UC5TOFhyb_LxL2VG_Zenhpzw'],['TNN','UCqUBA96OsqMgSFvTwLXY9yw'],['ไทยรัฐ','UCrFDdD-EE05N7gjwZho2wqw'],['MCOT','UC3SaG2jCoWuI50eC41OJ53Q'],['อมรินทร์','UCzMoibQRslh_1bTuW0YXc6A'],['PPTV','UC7FCQJFK1sfwD_uobB45Xng'],['BBC News ไทย','UCuO3Kt58tnucNMQVDaKDjWw'],['ครอบครัวข่าว 3','UCirZPTc9IoKM_DsA9aKbc4g']];
function initial(html){
 const pos=html.indexOf('var ytInitialData =');if(pos<0)return null;
 const start=html.indexOf('{',pos);let depth=0,quoted=false,escape=false;
 for(let i=start;i<html.length;i++){const ch=html[i];if(quoted){if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch==='"')quoted=false;continue}if(ch==='"')quoted=true;else if(ch==='{')depth++;else if(ch==='}'&&--depth===0){try{return JSON.parse(html.slice(start,i+1))}catch{return null}}}return null;
}
const videos=[];
await Promise.all(channels.map(async ([channel,id])=>{
 try{
 const res=await fetch('https://www.youtube.com/channel/'+id+'/shorts?hl=en',{headers:{'Accept-Language':'en-US,en;q=0.9'},signal:AbortSignal.timeout(20000)});
 if(!res.ok)throw Error('HTTP '+res.status);
 const data=initial(await res.text());if(!data)throw Error('No channel data');
 const walk=o=>{
 if(!o||typeof o!=='object')return;
 const m=o.shortsLockupViewModel||o.reelItemRenderer;
 if(m){const raw=JSON.stringify(m);const video=raw.match(/"videoId":"([A-Za-z0-9_-]{11})"/)?.[1]||m.videoId;
 const title=m.overlayMetadata?.primaryText?.content||m.headline?.simpleText||m.accessibilityText||'คลิปสั้น';
 const count=m.overlayMetadata?.secondaryText?.content||m.viewCountText?.simpleText||'';
 const n=String(count).replaceAll(',','').match(/([0-9.]+)\s*([KMB]|พัน|หมื่น|แสน|ล้าน)?/i);
 const scale={K:1000,M:1000000,B:1000000000,'พัน':1000,'หมื่น':10000,'แสน':100000,'ล้าน':1000000};
 if(video&&/^[A-Za-z0-9_-]{11}$/.test(video))videos.push({id:video,title,channel,view_count:n?Math.round(+n[1]*(scale[(n[2]||'').toUpperCase()]||1)):0,thumbnail:'https://i.ytimg.com/vi/'+video+'/hqdefault.jpg',url:'https://www.youtube.com/shorts/'+video});
 }
 for(const v of Object.values(o))if(typeof v==='object')walk(v);
 };walk(data);
 }catch(e){console.warn(channel,e.message)}
}));
if(!videos.length){console.warn('No Shorts returned; retaining previous data');process.exit(0)}
const unique=[...new Map(videos.map(v=>[v.id,v])).values()].sort((a,b)=>b.view_count-a.view_count);
await writeFile('story-shorts.json',JSON.stringify(unique,null,2)+'\n');
console.log('Shorts',unique.length);
