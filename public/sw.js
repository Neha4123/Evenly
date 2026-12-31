// Shows Evenly's notifications and opens the app when one is tapped. It stores nothing and never touches page requests.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
      const tab = tabs[0];
      if (!tab) return self.clients.openWindow('/alerts');
      tab.postMessage('open-alerts');
      return tab.focus();
    })
  );
});
