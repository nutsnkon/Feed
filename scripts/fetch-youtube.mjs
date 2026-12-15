import { writeFile } from 'node:fs/promises';
const { YOUTUBE_API_KEY: KEY } = process.env;
if (!KEY) throw new Error('Missing YOUTUBE_API_KEY');
const base='https://www.googleapis.com/youtube/v3';
const since=new Date(Date.now()-48*60*60*1000).toISOString();
const search=new URL(base+'/search');
search.searchParams.set('part','snippet'); search.searchParams.set('type','video'); search.searchParams.set('order','date');
search.searchParams.set('publishedAfter',since); search.searchParams.set('maxResults','25'); search.searchParams.set('videoDuration','short');
search.searchParams.set('regionCode','TH'); search.searchParams.set('q','ข่าว ตลก การ์ตูน คลิปสั้น'); search.searchParams.set('key',KEY);
const apiHeaders={'referer':'https://nutsnkon.github.io/Feed/','x-origin':'https://nutsnkon.github.io'};
const sr=await fetch(search,{headers:apiHeaders}); if(!sr.ok) throw new Error('YouTube search '+sr.status+' '+await sr.text());
const ids=(await sr.json()).items?.map(x=>x.id?.videoId).filter(Boolean)||[];
if(!ids.length){await writeFile('trending.json','[]');process.exit(0)}
const details=new URL(base+'/videos'); details.searchParams.set('part','snippet,statistics'); details.searchParams.set('id',ids.join(',')); details.searchParams.set('key',KEY);
const dr=await fetch(details,{headers:apiHeaders}); if(!dr.ok) throw new Error('YouTube videos '+dr.status+' '+await dr.text());
const now=Date.now(); const items=(await dr.json()).items||[];
const out=items.map(v=>{const published=new Date(v.snippet.publishedAt);const age=Math.max(1,(now-published.getTime())/3600000);const views=Number(v.statistics?.viewCount||0);return {id:v.id,title:v.snippet.title,channel:v.snippet.channelTitle,thumbnail:v.snippet.thumbnails?.medium?.url||v.snippet.thumbnails?.default?.url,published_at:v.snippet.publishedAt,view_count:views,views_per_hour:Math.round(views/age),url:'https://www.youtube.com/watch?v='+v.id}}).sort((a,b)=>b.views_per_hour-a.views_per_hour).slice(0,12);
await Bun.write('trending.json',JSON.stringify(out,null,2)+'\n'); console.log('เขียนคลิปกำลังมาแรง',out.length);
