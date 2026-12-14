/* MfiSerli Чат — Service Worker: Web Push уведомления */
'use strict';

self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'MfiSerli Чат', {
    body: d.body || 'Новое сообщение',
    icon: '/assets/img/logo-192.png',
    badge: '/assets/img/logo-64.png',
    tag: d.tag || 'mfi-chat',
    data: { url: d.url || '/chat/' },
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || '/chat/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf('/chat') !== -1 && 'focus' in c) return c.focus();
    }
    return self.clients.openWindow(url);
  }));
});
