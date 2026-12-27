// Handles Web Share Target POST requests when sharing PDFs/images from other phone apps
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const shareTitle = String(formData.get('title') || '');
          const shareText = String(formData.get('text') || '');
          const files = formData.getAll('files').filter((item) => item instanceof File);
          if (files.length > 0) {
            await new Promise((resolve, reject) => {
              const req = indexedDB.open('mydoc-vault-share-inbox', 1);
              req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('inbox')) {
                  db.createObjectStore('inbox', { keyPath: 'id', autoIncrement: true });
                }
              };
              req.onsuccess = () => {
                const db = req.result;
                const tx = db.transaction('inbox', 'readwrite');
                const store = tx.objectStore('inbox');
                for (const file of files) {
                  store.add({
                    name: file.name || 'shared-document',
                    type: file.type || 'application/octet-stream',
                    size: file.size || 0,
                    blob: file,
                    shareTitle: shareTitle || undefined,
                    shareText: shareText || undefined,
                    receivedAt: Date.now(),
                  });
                }
                tx.oncomplete = () => {
                  db.close();
                  resolve();
                };
                tx.onerror = () => reject(tx.error);
              };
              req.onerror = () => reject(req.error);
            });
          }
        } catch {
          // Ignore share target parse failure and redirect cleanly
        }
        return Response.redirect('/?shared=1', 303);
      })()
    );
  }
});
