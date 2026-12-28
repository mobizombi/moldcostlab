/* 3-step quote form.
   data-mode="disabled" (default, preview): the form is a <div>, personal fields are
   disabled, and nothing is ever sent or stored. There is no network call on this path.
   data-mode="live": validates, checks consent and the honeypot, then POSTs JSON to the
   form's action (lead.endpoint) and goes to the thanks page. */
(function () {
  'use strict';
  document.querySelectorAll('.quote-form').forEach(init);

  function init(form) {
    var live = form.getAttribute('data-mode') === 'live';
    var steps = form.querySelectorAll('.step');
    var dots = form.querySelectorAll('.steps li');
    var msg = form.querySelector('.form-msg');
    var thanks = form.getAttribute('data-thanks');
    var cur = 0;

    var m = /[#&]city=([a-z0-9-]+)/.exec(location.hash);
    var city = form.querySelector('select[name="city"]');
    if (m && city) {
      for (var i = 0; i < city.options.length; i++) if (city.options[i].value === m[1]) city.selectedIndex = i;
    }

    function say(text, cls) { msg.textContent = text; msg.className = 'form-msg' + (cls ? ' ' + cls : ''); }

    function show(i) {
      for (var j = 0; j < steps.length; j++) steps[j].hidden = j !== i;
      for (var k = 0; k < dots.length; k++) dots[k].classList.toggle('on', k <= i);
      cur = i;
      var first = steps[i].querySelector('input:not([disabled]):not([tabindex="-1"]), select:not([disabled])');
      if (first) first.focus();
    }

    function validStep(i) {
      var ok = true, firstBad = null;
      steps[i].querySelectorAll('input, select').forEach(function (f) {
        if (f.disabled || f.closest('.hp')) return;
        if (!f.checkValidity()) {
          ok = false;
          f.setAttribute('aria-invalid', 'true');
          if (!firstBad) firstBad = f;
        } else {
          f.removeAttribute('aria-invalid');
        }
      });
      if (!ok) { say('Please complete the highlighted fields.', 'err'); firstBad.focus(); } else { say(''); }
      return ok;
    }

    form.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-next')) { if (validStep(cur)) show(cur + 1); }
      else if (b.hasAttribute('data-back')) { show(cur - 1); say(''); }
      else if (b.hasAttribute('data-submit') && !live) {
        say('Preview only: quote requests are not open yet. Nothing was sent or stored.', 'ok');
      }
    });

    if (!live) return; /* preview mode ends here: no submit handler, no network code runs */

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!validStep(cur)) return;
      var consent = form.querySelector('input[name="consent"]');
      if (!consent || !consent.checked) { say('Please tick the consent box to send your request.', 'err'); return; }
      var hp = form.querySelector('input[name="website"]');
      if (hp && hp.value) { location.href = thanks; return; } /* bot: pretend success, send nothing */
      var data = {};
      form.querySelectorAll('input, select').forEach(function (f) {
        if (!f.name || f.name === 'website') return;
        data[f.name] = f.type === 'checkbox' ? f.checked : f.value.trim();
      });
      var label = form.querySelector('label[for="' + consent.id + '"]');
      data.consentText = label ? label.textContent.trim() : '';
      data.page = location.pathname;
      data.submittedAt = new Date().toISOString();
      var btn = form.querySelector('[data-submit]');
      btn.disabled = true;
      say('Sending...');
      fetch(form.getAttribute('action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }).then(function (r) {
        if (!r.ok) throw new Error('status ' + r.status);
        location.href = thanks;
      }).catch(function () {
        btn.disabled = false;
        say('Sorry, your request could not be sent. Please try again.', 'err');
      });
    });
  }
})();
