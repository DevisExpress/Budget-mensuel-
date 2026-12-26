'use strict';
const SCOPE=new URL(self.registration.scope);
const PREFIX='orion-rc3-scope-'+Array.from(SCOPE.pathname,c=>c.codePointAt(0).toString(16).padStart(6,'0')).join('')+'-';
const BUILD='orion-a3-periode-premium-r02';
const CACHE=PREFIX+BUILD;
const PREVIOUS=[];
const CORE=['./','./index.html','./css/app.css','./css/orion-home.css','./css/orion-expenses.css','./css/orion-planning.css','./css/orion-analysis.css','./css/orion-savings.css','./css/orion-goals.css','./css/orion-consolidation.css','./js/orion-core.js','./js/brands.js','./js/app.js','./js/orion-a3-navigation.js','./css/orion-a3.css','./js/orion-intelligence.js','./js/orion-bilan.js','./js/orion-assistant.js','./js/orion-bilan-scenarios.js','./css/orion-bilan.css','./manifest.webmanifest','./icons/orion-icon.svg','./icons/orion-192.png','./icons/orion-512.png','./confidentialite.html','./assistance.html','./css/orion-bilan-premium.css','./js/orion-premium-decisions.js','./js/orion-bilan-premium.js','./css/orion-master-overview.css','./css/orion-master-icons.css','./css/orion-master-shell.css','./js/orion-master-expense-icons.js','./js/orion-master-overview.js','./js/orion-master-expenses.js'];
const within=x=>x.origin===SCOPE.origin&&x.pathname.startsWith(SCOPE.pathname);
const root=new URL('./',SCOPE).href,index=new URL('./index.html',SCOPE).href;
const versionedStyle=new URL('./css/orion-consolidation.css',SCOPE).href;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 try {
  for(const x of CORE){
   const url=new URL(x,SCOPE);
   const req=new Request(url,{cache:'reload',credentials:'same-origin',redirect:'error'});
   const response=await fetch(req);
   if(!response.ok||!within(new URL(response.url)))throw Error('Perimeter or HTTP status outside precache.');
   const mime=(response.headers.get('content-type')||'').toLowerCase();
   if((x.endsWith('.js')&&!/javascript|ecmascript/.test(mime))||(x.endsWith('.css')&&!mime.startsWith('text/css')))throw Error('Unexpected resource content type.');
   await cache.put(req,response);
  }
 } catch(e) {await caches.delete(CACHE);throw e;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys()){
  if(key===CACHE||!PREVIOUS.includes(key))continue;
  const cache=await caches.open(key);
  const requests=await cache.keys();
  if(requests.length&&requests.every(r=>within(new URL(r.url))))await caches.delete(key);
 }
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,u=new URL(request.url);
 if(request.method!=='GET'||!within(u))return;
 event.respondWith((async()=>{
  const canonical=u.origin+u.pathname;
  const page=request.mode==='navigate'&&(canonical===root||canonical===index);
  const cache=await caches.open(CACHE);
  const hit=page||canonical===versionedStyle&&u.search==='?v=7.3'?await cache.match(canonical):!u.search?await cache.match(request):null;
  if(hit)return hit;
  try{return await fetch(request);}catch(e){if(page){const fallback=await cache.match(index);if(fallback)return fallback;}throw e;}
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{const ws=await clients.matchAll({type:'window',includeUncontrolled:true});const local=ws.find(w=>within(new URL(w.url)));return local?local.focus():clients.openWindow(root);})());
});
self.addEventListener('message',e=>{
 if(e.data==='orion:cache-version')e.ports[0]?.postMessage(BUILD);
 if(e.data==='orion:cache-status')e.waitUntil((async()=>{
  const keys=await caches.keys(),cache=await caches.open(CACHE);
  e.ports[0]?.postMessage({build:BUILD,scope:SCOPE.pathname,count:(await cache.keys()).length,keys});
 })().catch(error=>{e.ports[0]?.postMessage({build:BUILD,error:String(error.message||error)});}));
});
