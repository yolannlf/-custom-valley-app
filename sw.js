/* Keep notifications inside the installed app and preserve unsaved forms in an already open window. */
function cvNotificationInScope(value,scope){
 try{const base=new URL(scope),target=new URL(value,base);return target.origin===base.origin&&!target.username&&!target.password&&(target.pathname===base.pathname.replace(/\/$/,'')||target.pathname.startsWith(base.pathname))}catch(_){return false}
}
function cvNotificationTarget(value,scope){
 const base=new URL(scope);try{const target=new URL(typeof value==='string'&&value?value:'./',base);if(!cvNotificationInScope(target.href,base.href))return base.href;
 if(/^#(?:cvsync|cvemployee)=/i.test(target.hash))target.hash='';target.searchParams.delete('cvsync');target.searchParams.delete('cvemployee');return target.href
 }catch(_){return base.href}
}
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = { body: event.data ? event.data.text() : '' };
  }

  if(!data||typeof data!=='object')data={};
  const title = typeof data.title==='string'&&data.title ? data.title : 'Custom Valley';
  const options = {
    body: typeof data.body==='string'&&data.body ? data.body : 'Nouvelle notification',
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: typeof data.tag==='string'&&data.tag ? data.tag : 'custom-valley',
    renotify: true,
    data: {
      ...(data.data&&typeof data.data==='object'?data.data:{}),
      url: cvNotificationTarget(data.url||data.data?.url,self.registration.scope)
    }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scope=self.registration.scope,targetUrl=cvNotificationTarget(event.notification.data?.url,scope);

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client&&cvNotificationInScope(client.url,scope)) {
        try {
          return await client.focus();
        } catch (_) {}
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
  })());
});
