/* Generic cost calculator. Everything it knows comes from the niche settings file,
   embedded in the page as #calc-config. No network requests, no storage. */
(function () {
  'use strict';
  var root = document.getElementById('calc');
  if (!root) return;
  var cfg = JSON.parse(document.getElementById('calc-config').textContent);
  var form = root.querySelector('.calc-inputs');
  var citySel = document.getElementById('c-city');
  var out = {
    range: root.querySelector('[data-range]'),
    adjust: root.querySelector('[data-adjust]'),
    breakdown: root.querySelector('[data-breakdown]'),
    refs: root.querySelector('[data-refs]'),
    notes: root.querySelector('[data-notes]'),
    sources: root.querySelector('[data-sources]'),
    quote: root.querySelector('[data-quote-link]'),
    missing: root.querySelector('[data-missing]')
  };
  var quoteBase = root.getAttribute('data-quote');

  /* ---- tiny safe arithmetic parser: numbers, names, + - * / ( ) ---- */
  function evalExpr(src, vars) {
    var toks = String(src).match(/\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_]*|[-+*/()]/g) || [];
    var i = 0;
    function peek() { return toks[i]; }
    function next() { return toks[i++]; }
    function factor() {
      var t = next();
      if (t === '-') return -factor();
      if (t === '(') { var v = expr(); next(); return v; }
      if (t === undefined) return 0;
      if (/^\d/.test(t)) return parseFloat(t);
      var x = vars[t];
      return typeof x === 'number' && isFinite(x) ? x : (x === true ? 1 : 0);
    }
    function term() {
      var v = factor();
      while (peek() === '*' || peek() === '/') {
        var op = next(), r = factor();
        v = op === '*' ? v * r : (r === 0 ? 0 : v / r);
      }
      return v;
    }
    function expr() {
      var v = term();
      while (peek() === '+' || peek() === '-') {
        var op = next(), r = term();
        v = op === '+' ? v + r : v - r;
      }
      return v;
    }
    var v = expr();
    return isFinite(v) ? v : 0;
  }

  var cur = cfg.currency;
  var nf;
  try { nf = new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cur.code, maximumFractionDigits: 0 }); } catch (e) { nf = null; }
  function money(v) {
    var r = cur.roundTo || 1;
    v = Math.round((isFinite(v) ? v : 0) / r) * r;
    return nf ? nf.format(v) : cur.symbol + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  /* unit rates are shown exactly as published, never rounded */
  function rate(v) { return cur.symbol + (v % 1 ? v.toFixed(2) : v.toLocaleString(cfg.locale)); }
  function num(v) { return (Math.round(v * 10) / 10).toLocaleString(cfg.locale); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function read() {
    var vals = {}, capped = [];
    cfg.inputs.forEach(function (inp) {
      var el = document.getElementById('c-' + inp.id);
      if (!el) return;
      if (inp.type === 'number') {
        var v = parseFloat(String(el.value).replace(/,/g, ''));
        if (!isFinite(v) || v < 0) v = 0;
        if (v > inp.max) { v = inp.max; capped.push(inp.label + ' capped at ' + num(inp.max) + ' ' + inp.unit); }
        vals[inp.id] = v;
      } else if (inp.type === 'checkbox') {
        vals[inp.id] = !!el.checked;
      } else {
        vals[inp.id] = el.value;
      }
    });
    (cfg.derived || []).forEach(function (d) { vals[d.id] = Math.max(0, evalExpr(d.expr, vals)); });
    return { vals: vals, capped: capped };
  }

  function matches(when, vals) {
    if (!when) return true;
    for (var k in when) {
      if (!Object.prototype.hasOwnProperty.call(when, k)) continue;
      if (k === 'areaBelow') { if (!(vals.area > 0 && vals.area < when.areaBelow)) return false; continue; }
      if (k === 'areaRange') { if (!(vals.area > 0 && vals.area >= when.areaRange[0] && vals.area < when.areaRange[1])) return false; continue; }
      if (when[k].indexOf(vals[k]) < 0) return false;
    }
    return true;
  }

  function updateVisibility(vals) {
    root.querySelectorAll('[data-show-when]').forEach(function (el) {
      el.hidden = !matches(JSON.parse(el.getAttribute('data-show-when')), vals);
    });
  }

  function calc() {
    var r = read(), vals = r.vals;
    updateVisibility(vals);
    var opt = citySel && citySel.options[citySel.selectedIndex];
    var rpp = opt && opt.value ? parseFloat(opt.getAttribute('data-rpp')) : 100;
    if (!isFinite(rpp) || rpp <= 0) rpp = 100;
    var f = rpp / 100;
    var lines = [], low = 0, high = 0, needs = false, notes = [], used = {}, missing = [];
    /* Every measurement a selected item needs must be filled in and above zero.
       If one is missing, no total is shown at all: a partial job never gets a price. */
    function need(id) {
      if (vals[id] > 0) return true;
      if (missing.indexOf(id) < 0) missing.push(id);
      return false;
    }
    cfg.items.forEach(function (it) {
      if (!matches(it.when, vals)) return;
      var req = (it.requires || []).concat(it.requiresPositive ? [it.requiresPositive] : []);
      var ok = true;
      req.forEach(function (id) { if (!need(id)) ok = false; });
      if (!ok) { needs = true; return; }
      var q = Math.max(0, evalExpr(it.qty, vals));
      if (q <= 0) { if (req.length) needs = true; return; }
      var lo = q * it.low, hi = q * it.high, desc = '';
      if (it.unitLabel) desc = num(q) + ' ' + it.unitLabel + ' x ' + rate(it.low) + '-' + rate(it.high);
      if (it.minLow && lo < it.minLow) { lo = it.minLow; desc += (desc ? ', ' : '') + 'our minimum job applies'; }
      if (it.minHigh && hi < it.minHigh) hi = it.minHigh;
      if (it.capAbove && q > it.capAbove) { lo = it.capLow; hi = it.capHigh; desc = "HomeGuide's whole-home band"; if (it.capNote) notes.push(it.capNote); }
      if (it.basis) desc += (desc ? '. ' : '') + it.basis;
      lo *= f; hi *= f;
      low += lo; high += hi;
      used[it.source] = true;
      lines.push('<tr><td>' + esc(it.label) + (desc ? '<br><span class="small">' + esc(desc) + '</span>' : '') + '</td><td>' + money(lo) + '-' + money(hi) + '</td></tr>');
    });
    (cfg.notes || []).forEach(function (n) { if (matches(n.when, vals)) notes.push(n.text); });
    r.capped.forEach(function (c) { notes.push(c + '.'); });

    var labels = {};
    cfg.inputs.forEach(function (inp) { labels[inp.id] = inp; });
    cfg.inputs.forEach(function (inp) {
      var el = document.getElementById('c-' + inp.id);
      if (el && inp.type === 'number') {
        if (missing.indexOf(inp.id) >= 0) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
      }
    });
    if (out.missing) {
      out.missing.textContent = missing.length
        ? 'Still needed: ' + missing.map(function (id) {
          var inp = labels[id];
          return inp ? inp.label + (inp.unit ? ' (' + inp.unit + ')' : '') : id;
        }).join(', ') + '. Enter a number above zero.'
        : '';
      out.missing.hidden = !missing.length;
    }
    if (needs || !(high > 0)) {
      out.range.textContent = 'Enter your measurements to see an estimate';
      out.range.classList.add('empty');
      out.breakdown.innerHTML = '';
    } else {
      out.range.textContent = money(low) + ' - ' + money(high);
      out.range.classList.remove('empty');
      out.breakdown.innerHTML = '<table class="breakdown"><caption class="small">How the range is built</caption><tbody>' + lines.join('') + '</tbody></table>';
    }
    out.adjust.textContent = opt && opt.value
      ? 'Adjusted to ' + opt.textContent + ' prices (BEA price level ' + rpp.toFixed(1) + ')'
      : 'National average prices';
    var refs = [];
    (cfg.references || []).forEach(function (ref) {
      if (!matches(ref.when, vals)) return;
      used[ref.source] = true;
      refs.push('<p>' + esc(ref.label) + ' (national): <strong>' + money(ref.low) + '-' + money(ref.high) + '</strong></p>');
    });
    out.refs.innerHTML = refs.length ? '<div class="refs">' + refs.join('') + '</div>' : '';
    out.notes.innerHTML = notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('');
    var src = Object.keys(used).filter(function (k) { return cfg.sources[k]; }).map(function (k) {
      var s = cfg.sources[k];
      return '<a href="' + esc(s.url) + '" rel="noopener">' + esc(s.publisher) + '</a> (' + esc(s.date) + ')';
    });
    if (opt && opt.value) src.push(esc(cfg.rppSource));
    out.sources.innerHTML = src.length ? 'Sources: ' + src.join('; ') + '.' : '';
    if (out.quote) out.quote.setAttribute('href', quoteBase + (opt && opt.value ? '#city=' + encodeURIComponent(opt.value) : ''));
  }

  var m = /[#&]city=([a-z0-9-]+)/.exec(location.hash);
  if (m && citySel) {
    for (var i = 0; i < citySel.options.length; i++) if (citySel.options[i].value === m[1]) citySel.selectedIndex = i;
  }
  form.addEventListener('input', calc);
  form.addEventListener('change', calc);
  calc();
})();
