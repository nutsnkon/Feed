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

const shorts=[];
try{
 const key=process.env.YOUTUBE_API_KEY;
 if(!key)throw Error('Missing key');
 for(let i=0;i<unique.length;i+=50){
 const batch=unique.slice(i,i+50);
 const url=new URL('https://www.googleapis.com/youtube/v3/videos');
 url.searchParams.set('part','contentDetails,status,snippet');
 url.searchParams.set('id',batch.map(v=>v.id).join(','));
 const response=await fetch(url,{headers:{'x-goog-api-key':key}});
 if(!response.ok)throw Error('YouTube API '+response.status);
 for(const d of (await response.json()).items||[]){
 const m=(d.contentDetails?.duration||'').match(/^PT(?:([0-9]+)H)?(?:([0-9]+)M)?(?:([0-9]+)S)?$/);
 if(!m||d.snippet?.liveBroadcastContent!=='none'||!d.status?.embeddable||d.status?.privacyStatus!=='public')continue;
 const seconds=(+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0);
 if(seconds<1||seconds>30)continue;
 const v=batch.find(x=>x.id===d.id);if(v)shorts.push({...v,duration_seconds:seconds});
 }
 }
}catch(e){console.warn('Shorts unavailable:',e.message);shorts.length=0}
await writeFile('story-shorts.json',JSON.stringify(shorts,null,2)+'\n');
