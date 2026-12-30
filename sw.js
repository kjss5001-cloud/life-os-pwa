// Revalidate the app shell and versioned landing module without clearing stored data or caches.
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  const request=e.request, url=new URL(request.url);
  const revalidate=request.method==='GET'&&url.origin===self.location.origin&&
    (request.mode==='navigate'||url.pathname===new URL('landing-client.js',self.registration.scope).pathname);
  e.respondWith((revalidate?fetch(request,{cache:'no-cache'}):fetch(request)).catch(()=>caches.match(request)));
});
