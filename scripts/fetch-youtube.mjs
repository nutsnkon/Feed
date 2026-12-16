import {writeFile} from 'node:fs/promises';
const channels=[['Thai PBS','UC5TOFhyb_LxL2VG_Zenhpzw'],['TNN','UCqUBA96OsqMgSFvTwLXY9yw'],['ไทยรัฐ','UCrFDdD-EE05N7gjwZho2wqw'],['MCOT','UC3SaG2jCoWuI50eC41OJ53Q'],['อมรินทร์','UCzMoibQRslh_1bTuW0YXc6A'],['PPTV','UC7FCQJFK1sfwD_uobB45Xng'],['BBC News ไทย','UCuO3Kt58tnucNMQVDaKDjWw'],['ครอบครัวข่าว 3','UCirZPTc9IoKM_DsA9aKbc4g']];
const decode=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n));
const videos=[];
await Promise.all(channels.map(async ([channel,id])=>{
 try{
 const r=await fetch('https://www.youtube.com/feeds/videos.xml?channel_id='+id,{signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('HTTP '+r.status);
 const xml=await r.text();
 for(const entry of xml.match(/<entry>[\s\S]*?<\/entry>/g)||[]){
 const tag=t=>decode(entry.match(new RegExp('<'+t+'>([\\s\\S]*?)</'+t+'>'))?.[1]||'');
 const video=tag('yt:videoId'),title=tag('title'),published=tag('published');
 const views=Number(entry.match(/<media:statistics views="(\d+)"/)?.[1]||0);
 if(!/^[\w-]{11}$/.test(video)||!title)continue;
 videos.push({id:video,title,channel,published_at:published,view_count:views,thumbnail:'https://i.ytimg.com/vi/'+video+'/hqdefault.jpg',url:'https://www.youtube.com/watch?v='+video});
 }
 }catch(e){console.warn(channel,e.message)}
}));
if(!videos.length)throw Error('No videos retrieved');
const unique=[...new Map(videos.map(v=>[v.id,v])).values()].sort((a,b)=>b.view_count-a.view_count||Date.parse(b.published_at)-Date.parse(a.published_at));
await writeFile('trending.json',JSON.stringify(unique,null,2)+'\n');

