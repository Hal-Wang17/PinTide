'use strict';

// Keep the catalogue small. Reading a list of saved chats should never load every message.
const Snapshots = (() => {
  function open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('PinTide', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('catalogue', { keyPath: 'id' });
        db.createObjectStore('contents');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // Mutate the summary and the archive together. Report success only after commit.
  async function access(mode, operation) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(['catalogue', 'contents'], mode);
        tx.onabort = () => reject(tx.error);
        try {
          const request = operation(tx.objectStore('catalogue'), tx.objectStore('contents'));
          tx.oncomplete = () => resolve(request.result);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      });
    } finally {
      db.close();
    }
  }

  function save(source, chat, saved, demo) {
    const meta = {
      id: crypto.randomUUID(), time: Date.now(), name: chat.name,
      count: chat.messages.length, bookmarks: saved.size, demo
    };
    const record = { source, bookmarks: [...saved], demo };
    return access('readwrite', (catalogue, contents) => {
      contents.add(record, meta.id);
      return catalogue.add(meta);
    });
  }

  async function list() {
    const entries = await access('readonly', catalogue => catalogue.getAll());
    return entries.sort((a, b) => b.time - a.time);
  }

  function load(id) {
    return access('readonly', (catalogue, contents) => contents.get(id));
  }

  function remove(id) {
    return access('readwrite', (catalogue, contents) => {
      contents.delete(id);
      return catalogue.delete(id);
    });
  }

  return { save, list, load, remove };
})();
