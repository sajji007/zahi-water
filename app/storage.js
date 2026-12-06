/*
 * Zahi Water Management - offline storage engine.
 *  - Windows app (Electron): every record group is a real file on disk (Zahi-Water-Data\data).
 *  - Android app / browser: records live in IndexedDB (no 5 MB localStorage limit).
 * The app (app.js) is started only after the store is loaded: see zahiStorageBoot().
 */
(function () {
  var native = window.zahiNative;
  var cache = {};
  var has = function (key) { return Object.prototype.hasOwnProperty.call(cache, key); };
  var writer = null; // function(key, value|null)

  function makeStore() {
    var store = {
      getItem: function (key) { key = String(key); return has(key) ? cache[key] : null; },
      setItem: function (key, value) {
        key = String(key); value = String(value);
        if (cache[key] === value) return;
        cache[key] = value;
        writer(key, value);
      },
      removeItem: function (key) {
        key = String(key);
        if (!has(key)) return;
        delete cache[key];
        writer(key, null);
      },
      clear: function () { Object.keys(cache).forEach(function (key) { writer(key, null); }); cache = {}; },
      key: function (index) { var keys = Object.keys(cache); return index < keys.length ? keys[index] : null; }
    };
    Object.defineProperty(store, 'length', { get: function () { return Object.keys(cache).length; } });
    return store;
  }

  function migrateFromLocalStorage() {
    try {
      if (has('__zahi_store_ready')) return;
      var ls = window.localStorage;
      for (var i = 0; i < ls.length; i += 1) {
        var key = ls.key(i);
        if (key && !has(key)) { cache[key] = ls.getItem(key); writer(key, cache[key]); }
      }
      cache.__zahi_store_ready = new Date().toISOString();
      writer('__zahi_store_ready', cache.__zahi_store_ready);
    } catch (error) { console.warn('[Zahi storage] old data check skipped', error); }
  }

  var ready = false; var waiting = [];
  function done() { ready = true; window.zahiStorage = makeStore(); waiting.splice(0).forEach(function (cb) { try { cb(); } catch (e) { console.error(e); } }); }
  window.zahiStorageBoot = function (cb) { if (ready) cb(); else waiting.push(cb); };

  // ---- Windows (Electron) : disk files ----
  if (native && typeof native.loadAll === 'function') {
    try { cache = native.loadAll() || {}; } catch (error) { console.error('[Zahi storage] load failed', error); cache = {}; }
    writer = function (key, value) { if (value === null) native.remove(key); else native.set(key, value); };
    migrateFromLocalStorage();
    done();
    return;
  }

  // ---- Android / browser : IndexedDB ----
  var fallbackToLocal = function () {
    try {
      var ls = window.localStorage;
      for (var i = 0; i < ls.length; i += 1) { var k = ls.key(i); cache[k] = ls.getItem(k); }
    } catch (e) { /* ignore */ }
    writer = function (key, value) { try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch (e) { console.error('[Zahi storage] localStorage full', e); } };
    done();
  };
  if (!window.indexedDB) { fallbackToLocal(); return; }
  var request;
  try { request = window.indexedDB.open('zahi-water-store', 1); } catch (error) { fallbackToLocal(); return; }
  request.onupgradeneeded = function () { request.result.createObjectStore('kv'); };
  request.onerror = function () { console.warn('[Zahi storage] IndexedDB unavailable, using localStorage'); fallbackToLocal(); };
  request.onsuccess = function () {
    var db = request.result;
    var pending = {}; var timer = null;
    var flush = function () {
      timer = null;
      var batch = pending; pending = {};
      try {
        var tx = db.transaction('kv', 'readwrite');
        var os = tx.objectStore('kv');
        Object.keys(batch).forEach(function (key) { if (batch[key] === null) os.delete(key); else os.put(batch[key], key); });
      } catch (error) { console.error('[Zahi storage] write failed', error); }
    };
    writer = function (key, value) { pending[key] = value; if (!timer) timer = setTimeout(flush, 120); };
    window.addEventListener('pagehide', function () { if (timer) { clearTimeout(timer); flush(); } });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && timer) { clearTimeout(timer); flush(); } });
    try {
      var tx = db.transaction('kv', 'readonly');
      var os = tx.objectStore('kv');
      var cursorReq = os.openCursor();
      cursorReq.onsuccess = function () {
        var cursor = cursorReq.result;
        if (cursor) { cache[cursor.key] = cursor.value; cursor.continue(); return; }
        migrateFromLocalStorage();
        done();
      };
      cursorReq.onerror = function () { fallbackToLocal(); };
    } catch (error) { fallbackToLocal(); }
  };
})();
