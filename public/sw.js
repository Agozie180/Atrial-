self.addEventListener("push", (event) => {
  let notificationId;
  try {
    notificationId = event.data?.json().id;
  } catch {
    return;
  }
  if (typeof notificationId !== "string" || !/^[0-9a-f-]{36}$/i.test(notificationId)) return;
  const tag = "atrial-" + notificationId;
  event.waitUntil((async () => {
    const shown = await self.registration.getNotifications({ tag });
    if (shown.length) return;
    await self.registration.showNotification("Atrial reminder", {
      body: "Open Atrial to view a healthcare reminder.",
      tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const destination = new URL("/notifications", self.location.origin).href;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => client.url === destination);
    if (existing) return existing.focus();
    return self.clients.openWindow(destination);
  })());
});
