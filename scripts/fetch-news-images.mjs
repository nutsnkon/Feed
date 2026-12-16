import {writeFile,readFile} from 'node:fs/promises';
const {SUPABASE_URL:url,SUPABASE_SERVICE_KEY:key}=process.env;
if(!url||!key) throw Error('Missing database configuration');
const r=await fetch(url+'/rest/v1/news?select=id,source_url&order=created_at.desc&limit=100',{headers:{apikey:key}});
if(!r.ok) throw Error('News fetch failed '+r.status);
let images={};try{images=JSON.parse(await readFile('news-images.json','utf8'))}catch{}
let times={};try{times=JSON.parse(await readFile('news-times.json','utf8'))}catch{}
for(const item of await r.json()){
 if((images[item.id] && times[item.id]) || !/^https:\/\/(www\.)?thaipbs\.or\.th\//i.test(item.source_url||''))continue;
 try{
 const res=await fetch(item.source_url,{signal:AbortSignal.timeout(12000)});
 if(!res.ok)continue;
 const html=await res.text();
 const tags=html.match(/<meta\b[^>]*>/gi)||[];
 const attr=(tag,k)=>tag.match(new RegExp('(?:^|\\s)'+k+'\\s*=\\s*["\\x27]([^"\\x27]*)["\\x27]','i'))?.[1];
 const tag=tags.find(t=>attr(t,'property')==='og:image'||attr(t,'name')==='og:image');
 const dateTag=tags.find(t=>['article:published_time','datePublished','pubdate'].includes(attr(t,'property')||attr(t,'itemprop')||attr(t,'name'))); const date=dateTag&&attr(dateTag,'content'); if(date&&Number.isFinite(Date.parse(date)))times[item.id]=date;
 const src=tag&&attr(tag,'content');
 if(src){const img=new URL(src,item.source_url);if(img.protocol==='https:')images[item.id]=img.href.replaceAll('&amp;','&')}
 }catch{}
}
await writeFile('news-images.json',JSON.stringify(images,null,2)+'\n');
await writeFile('news-times.json',JSON.stringify(times,null,2)+'\n');
