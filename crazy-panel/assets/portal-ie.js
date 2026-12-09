/* EventCrazy ügyfélportál – Internet Explorer 11 pótlások (csak IE-ben töltődik be, a portal.js előtt).
 * Promise, fetch (XHR-rel), Element.closest/matches, classList.toggle(név, kényszer),
 * és ÓÓ:PP / ÉÉÉÉ-HH-NN minta a szövegmezővé visszaesett idő- és dátummezőkbe. */
(function () {
  'use strict';
  var E = window.Element && Element.prototype;
  if (E && !E.matches) E.matches = E.msMatchesSelector || E.webkitMatchesSelector;
  if (E && !E.closest) {
    E.closest = function (s) {
      var el = this;
      while (el && el.nodeType === 1) { if (el.matches(s)) return el; el = el.parentNode; }
      return null;
    };
  }
  /* IE a toggle második paraméterét figyelmen kívül hagyja */
  if (window.DOMTokenList) {
    var t = document.createElement('i');
    t.classList.toggle('x', false);
    if (t.classList.contains('x')) {
      var orig = DOMTokenList.prototype.toggle;
      DOMTokenList.prototype.toggle = function (n, f) {
        if (arguments.length > 1) { if (f) this.add(n); else this.remove(n); return !!f; }
        return orig.call(this, n);
      };
    }
  }

  if (!window.Promise) {
    var later = function (f) { setTimeout(f, 0); };
    var P = function (fn) {
      var st = 0, val, q = [], self = this;
      function settle(s, v) {
        if (st) return;
        if (s === 1 && v && (typeof v === 'object' || typeof v === 'function')) {
          var th;
          try { th = v.then; } catch (e) { return settle(2, e); }
          if (typeof th === 'function') {
            var done = false;
            try { th.call(v, function (x) { if (!done) { done = true; settle(1, x); } }, function (x) { if (!done) { done = true; settle(2, x); } }); }
            catch (e) { if (!done) { done = true; settle(2, e); } }
            return;
          }
        }
        st = s; val = v;
        later(function () { for (var i = 0; i < q.length; i++) run(q[i]); q = null; });
      }
      function run(h) {
        var cb = st === 1 ? h.ok : h.no;
        if (typeof cb !== 'function') { (st === 1 ? h.res : h.rej)(val); return; }
        try { h.res(cb(val)); } catch (e) { h.rej(e); }
      }
      self.then = function (ok, no) {
        return new P(function (res, rej) {
          var h = { ok: ok, no: no, res: res, rej: rej };
          if (q) q.push(h); else later(function () { run(h); });
        });
      };
      self['catch'] = function (no) { return self.then(null, no); };
      try { fn(function (v) { settle(1, v); }, function (e) { settle(2, e); }); } catch (e) { settle(2, e); }
    };
    P.resolve = function (v) { return new P(function (r) { r(v); }); };
    P.reject = function (e) { return new P(function (r, j) { j(e); }); };
    P.all = function (a) {
      return new P(function (res, rej) {
        var out = [], n = a.length;
        if (!n) { res(out); return; }
        for (var i = 0; i < a.length; i++) (function (i) {
          P.resolve(a[i]).then(function (v) { out[i] = v; if (--n === 0) res(out); }, rej);
        })(i);
      });
    };
    window.Promise = P;
  }

  if (!window.fetch) {
    window.fetch = function (url, o) {
      o = o || {};
      return new Promise(function (res, rej) {
        var x = new XMLHttpRequest();
        x.open(o.method || 'GET', url, true);
        var h = o.headers || {};
        for (var k in h) if (Object.prototype.hasOwnProperty.call(h, k)) x.setRequestHeader(k, h[k]);
        x.onload = function () {
          var txt = x.responseText;
          res({
            ok: x.status >= 200 && x.status < 300,
            status: x.status,
            text: function () { return Promise.resolve(txt); },
            json: function () { return new Promise(function (r, j) { try { r(JSON.parse(txt)); } catch (e) { j(e); } }); }
          });
        };
        x.onerror = function () { rej(new TypeError('Hálózati hiba')); };
        x.ontimeout = x.onerror;
        x.send(o.body === undefined ? null : o.body);
      });
    };
  }

  /* idő- és dátummező IE-ben sima szövegmező: minta, hogy jó formában írják be */
  function hints() {
    var l = document.querySelectorAll('input[type=time], input[type=date]');
    for (var i = 0; i < l.length; i++) {
      var el = l[i], want = el.getAttribute('type');
      if (el.type === 'text' && !el.getAttribute('placeholder')) el.setAttribute('placeholder', want === 'time' ? 'ÓÓ:PP (pl. 18:30)' : 'ÉÉÉÉ-HH-NN');
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hints); else hints();
})();
