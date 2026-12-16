'use strict';
const SCOPE=new URL(self.registration.scope);
const PREFIX='orion-rc3-scope-'+Array.from(SCOPE.pathname,c=>c.codePointAt(0).toString(16).padStart(6,'0')).join('')+'-';
const BUILD='orion-rc5-candidat-production-master-v1';
const CACHE=PREFIX+BUILD;
const PREVIOUS=[PREFIX+'orion-rc5-secours-production-master-v1',PREFIX+'orion-rc3-candidat-release-master-consomme',PREFIX+'orion-rc3-secours-release-master-consomme',PREFIX+'orion-rc4-candidat-release-master',PREFIX+'orion-rc4-secours-release-master','budget-orion-v7.3-a3-emeraude-v1','orion-hybrid-v7-candidat-release-rc2','orion-hybrid-v7-secours-release-rc2',PREFIX+'orion-rc3-candidat-v1',PREFIX+'orion-rc3-secours-v1',PREFIX+'orion-rc3-candidat-lot04d',PREFIX+'orion-rc3-secours-lot04d',PREFIX+'orion-rc3-candidat-lot05-route',PREFIX+'orion-rc3-secours-lot05-route',PREFIX+'orion-rc3-candidat-release-master',PREFIX+'orion-rc3-secours-release-master'];
const CORE=['./css/orion-release-plus.css','./css/orion-analyse-premium.css','./css/orion-depenses-premium.css','./css/orion-planning-premium.css','./css/orion-accueil-premium.css','./','./index.html','./css/app.css','./css/orion-home.css','./css/orion-expenses.css','./css/orion-planning.css','./css/orion-analysis.css','./css/orion-savings-release.css','./css/orion-goals-release.css','./css/orion-consolidation.css','./js/orion-core.js','./js/brands.js','./js/orion-app-rc3-release-master.js','./js/orion-hybrid.js','./js/orion-hybrid-role.js','./js/orion-hybrid-app.js','./js/orion-hybrid-reconcile.js','./js/orion-hybrid-reserve.js','./js/orion-rc-goals.js','./js/orion-rc-rules.js','./js/orion-rc-expense.js','./js/orion-rc-credit.js','./js/orion-rc2-credit-model.js','./js/orion-rc4-release-plan.js','./js/orion-rc2-history.js','./js/orion-a3-navigation.js','./css/orion-a3.css','./js/orion-intelligence.js','./js/orion-bilan.js','./js/orion-assistant.js','./js/orion-bilan-scenarios.js','./css/orion-bilan.css','./manifest.webmanifest','./icons/orion-icon.svg','./icons/orion-192.png','./icons/orion-512.png','./confidentialite.html','./assistance.html','./css/orion-bilan-premium.css','./js/orion-premium-decisions.js','./js/orion-bilan-premium.js','./css/orion-master-overview.css','./css/orion-master-icons.css','./css/orion-master-shell.css','./js/orion-master-expense-icons.js','./js/orion-master-overview-release.js','./js/orion-master-expenses.js'];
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
