/* Crazy panel – service worker (v2.8): telepíthető app + push-értesítés.
 * Nem tárol adatot és nem gyorsítótáraz: a panel mindig a szerverről töltődik; hálózat nélkül egy rövid üzenetet mutat. */
self.addEventListener('install', e => { self.skipWaiting(); });   /* v2.9.421 */
/* v2.9.431: iPhone / iPad – a telepített app indulásakor fekete képernyőn ragadt; próbaképp ott a service worker eltávolítja magát (push nincs) */
const IOS = /iPhone|iPad|iPod/.test(self.navigator.userAgent || '');
self.addEventListener('activate', e => { e.waitUntil(IOS ? self.registration.unregister() : self.clients.claim()); });
/* v2.9.421 (2026-11-30): a service worker NEM veszi át az oldalbetöltést. iPhone-on a telepített appban a beragadt kérés
 * (időkorlát nélkül) örökre fekete indulóképernyőt adott. Az oldal így mindig közvetlenül a szerverről jön (offline-üzenet nélkül). */
self.addEventListener('push', e => {
	let d = {};
	try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
	const scope = self.registration.scope;
	e.waitUntil(self.registration.showNotification(d.title || 'Crazy panel', {
		body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || scope },
		icon: scope + '?cp_pwa=icon192', badge: scope + '?cp_pwa=icon192'
	}));
});
self.addEventListener('notificationclick', e => {
	e.notification.close();
	/* v2.8.3: mindig a panel saját címén belül (a hash a cél: #deals:12, #mail:3 …), így nem nyílik külső böngészőablak */
	const raw = (e.notification.data && e.notification.data.url) || '', scope = self.registration.scope;
	const hash = raw.indexOf('#') >= 0 ? raw.slice(raw.indexOf('#')) : '';
	const url = scope + hash;
	/* v2.9.58: a kattintás-napló kérése megszűnt */
	e.waitUntil((async () => {
		const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
		for (const c of all) {
			if (c.url.indexOf(self.registration.scope) === 0) { try { await c.focus(); c.postMessage({ cpNav: url }); return; } catch (x) { /* új ablak */ } }
		}
		await self.clients.openWindow(url);
	})());
});
