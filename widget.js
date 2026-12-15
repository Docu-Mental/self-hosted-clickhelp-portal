(function () {
  if (window.__plexusWidget) return;
  window.__plexusWidget = true;

  var API = '/api/chat';
  // Test key on localhost (always passes). Paste your real Turnstile SITE key for production.
  var SITE_KEY = (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ? '1x00000000000000000000AA'
    : '0x4AAAAAAGwwN12xhcMjYG0O';
  var STORE = 'plexus-chat';
  var ROLES = { clinician: 'Clinician', supervisor: 'Supervisor' };

  function detectGuide() {
    var p = location.pathname;
    if (p.indexOf('/clinician-guide/') === 0) return 'clinician';
    if (p.indexOf('/supervisor-guide/') === 0) return 'supervisor';
    return null;
  }

  function load() {
    try {
      var s = JSON.parse(sessionStorage.getItem(STORE));
      if (s && ROLES[s.role] && Array.isArray(s.messages)) return s;
    } catch (e) {}
    var g = detectGuide();
    return { role: g || 'clinician', open: false, messages: [] };
  }

  var state = load();
  var busy = false;
  var btn, panel, list, input, select, tsBox;

  function save() {
    try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {}
  }

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function fmt(s) {
    return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
  }

  // ---------- Turnstile ----------
  var tsWidget = null, tsPending = null, tsReady = null;

  function loadTurnstile() {
    if (tsReady) return tsReady;
    tsReady = new Promise(function (resolve, reject) {
      if (window.turnstile) return resolve();
      var s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { tsReady = null; reject(new Error('Turnstile failed to load')); };
      document.head.appendChild(s);
    });
    return tsReady;
  }

  // Tokens are single use, so we ask for a fresh one for every question.
  function getToken() {
    return loadTurnstile().then(function () {
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          tsPending = null;
          reject(new Error('Verification timed out'));
        }, 30000);
        tsPending = {
          ok: function (t) { clearTimeout(timer); tsPending = null; resolve(t); },
          fail: function (e) { clearTimeout(timer); tsPending = null; reject(e); }
        };
        if (tsWidget === null) {
          tsWidget = window.turnstile.render(tsBox, {
            sitekey: SITE_KEY,
            execution: 'execute',
            appearance: 'interaction-only',
            callback: function (t) { if (tsPending) tsPending.ok(t); },
            'error-callback': function () { if (tsPending) tsPending.fail(new Error('Verification error')); }
          });
        } else {
          window.turnstile.reset(tsWidget);
        }
        window.turnstile.execute(tsWidget);
      });
    });
  }

  // ---------- Chat ----------
  function errorText(status, data) {
    if (status === 429) return 'Too many requests. Please wait a minute and try again.';
    if (status === 503) return (data && data.error) || 'The demo has reached its daily limit. Please try again tomorrow.';
    if (status === 403) return 'Verification failed. Please reload the page and try again.';
    return 'The assistant is unavailable right now. Please try again.';
  }

  function send() {
    var text = input.value.trim();
    if (!text || busy) return;
    input.value = '';
    state.messages.push({ role: 'user', content: text });
    busy = true;
    save();
    render();

    getToken()
      .then(function (token) {
        var history = state.messages
          .filter(function (m) { return m.role === 'user' || m.role === 'assistant'; })
          .map(function (m) { return { role: m.role, content: m.content }; });
        return fetch(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ turnstileToken: token, guide: state.role, messages: history })
        });
      })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          return { res: res, data: data };
        });
      })
      .then(function (r) {
        if (r.res.ok) {
          state.messages.push({ role: 'assistant', content: r.data.answer || '', sources: r.data.sources || [] });
        } else {
          state.messages.push({ role: 'error', content: errorText(r.res.status, r.data) });
        }
      })
      .catch(function () {
        state.messages.push({ role: 'error', content: 'Something went wrong. Please try again.' });
      })
      .then(function () {
        busy = false;
        save();
        render();
      });
  }

  function render() {
    list.innerHTML = '';
    if (state.messages.length === 0) {
      var hint = document.createElement('div');
      hint.className = 'pxw-hint';
      hint.textContent = 'Ask a question about Plexus CareFlow. Answers come from the ' +
        ROLES[state.role] + ' Guide and the release notes.';
      list.appendChild(hint);
    }
    state.messages.forEach(function (m) {
      var el = document.createElement('div');
      el.className = 'pxw-msg pxw-' + m.role;
      if (m.role === 'assistant') {
        el.innerHTML = fmt(m.content);
        if (m.sources && m.sources.length) {
          var src = document.createElement('div');
          src.className = 'pxw-src';
          src.appendChild(document.createTextNode('Sources: '));
          m.sources.forEach(function (s, i) {
            if (!s.url || s.url.charAt(0) !== '/') return;
            var a = document.createElement('a');
            a.href = s.url.replace(/\.html$/, '');
            a.textContent = s.title;
            if (i > 0) src.appendChild(document.createTextNode(' | '));
            src.appendChild(a);
          });
          el.appendChild(src);
        }
      } else {
        el.textContent = m.content;
      }
      list.appendChild(el);
    });
    if (busy) {
      var t = document.createElement('div');
      t.className = 'pxw-msg pxw-assistant pxw-thinking';
      t.textContent = 'Thinking\u2026';
      list.appendChild(t);
    }
    list.scrollTop = list.scrollHeight;
  }

  function setOpen(open) {
    state.open = open;
    panel.className = open ? 'open' : '';
    btn.style.display = open ? 'none' : 'block';
    save();
    if (open) input.focus();
  }

  // ---------- Build the UI ----------
  function init() {
    var css = [
      '#pxw-btn{position:fixed;right:20px;bottom:20px;z-index:9999;padding:10px 16px;border:0;border-radius:20px;background:#0b5cad;color:#fff;font:14px Arial,sans-serif;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)}',
      '#pxw-panel{position:fixed;right:20px;bottom:20px;z-index:10000;width:380px;max-width:calc(100vw - 24px);height:520px;max-height:calc(100vh - 40px);display:none;flex-direction:column;background:#fff;color:#222;border:1px solid #c5ccd6;border-radius:10px;box-shadow:0 4px 20px rgba(0,0,0,.25);font:14px/1.45 Arial,sans-serif}',
      '#pxw-panel.open{display:flex}',
      '#pxw-panel .pxw-head{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#0b5cad;color:#fff;border-radius:10px 10px 0 0}',
      '#pxw-panel .pxw-head strong{flex:1}',
      '#pxw-panel .pxw-head select{font:13px Arial,sans-serif;padding:2px 4px}',
      '#pxw-panel .pxw-close{border:0;background:transparent;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:0 4px}',
      '#pxw-panel .pxw-list{flex:1;overflow-y:auto;padding:10px 12px}',
      '#pxw-panel .pxw-hint{color:#667;font-size:13px}',
      '#pxw-panel .pxw-msg{margin:0 0 10px;padding:8px 10px;border-radius:8px;word-wrap:break-word}',
      '#pxw-panel .pxw-user{background:#e8f0fa;margin-left:30px}',
      '#pxw-panel .pxw-assistant{background:#f3f4f6;margin-right:30px}',
      '#pxw-panel .pxw-error{background:#fdecea;color:#8a1f17}',
      '#pxw-panel .pxw-thinking{color:#667;font-style:italic}',
      '#pxw-panel .pxw-src{margin-top:8px;font-size:12px;color:#556}',
      '#pxw-panel .pxw-src a{color:#0b5cad}',
      '#pxw-panel .pxw-form{display:flex;gap:6px;padding:10px 12px;border-top:1px solid #dde}',
      '#pxw-panel .pxw-form textarea{flex:1;resize:none;font:14px Arial,sans-serif;padding:6px;border:1px solid #c5ccd6;border-radius:6px}',
      '#pxw-panel .pxw-send{border:0;border-radius:6px;background:#0b5cad;color:#fff;padding:0 14px;font:14px Arial,sans-serif;cursor:pointer}'
    ].join('\n');
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    btn = document.createElement('button');
    btn.id = 'pxw-btn';
    btn.type = 'button';
    btn.textContent = 'Ask the AI Assistant';
    document.body.appendChild(btn);

    panel = document.createElement('div');
    panel.id = 'pxw-panel';
    panel.innerHTML =
      '<div class="pxw-head"><strong>AI Assistant</strong>' +
      '<select aria-label="Role"><option value="clinician">Clinician</option><option value="supervisor">Supervisor</option></select>' +
      '<button type="button" class="pxw-close" aria-label="Close">\u00d7</button></div>' +
      '<div class="pxw-list" aria-live="polite"></div>' +
      '<div class="pxw-ts"></div>' +
      '<div class="pxw-form"><textarea rows="2" maxlength="2000" placeholder="Type your question\u2026"></textarea>' +
      '<button type="button" class="pxw-send">Send</button></div>';
    document.body.appendChild(panel);

    list = panel.querySelector('.pxw-list');
    input = panel.querySelector('textarea');
    select = panel.querySelector('select');
    tsBox = panel.querySelector('.pxw-ts');

    select.value = state.role;
    select.onchange = function () {
      state.role = select.value;
      state.messages = [];
      save();
      render();
    };
    btn.onclick = function () { setOpen(true); };
    panel.querySelector('.pxw-close').onclick = function () { setOpen(false); };
    panel.querySelector('.pxw-send').onclick = send;
    input.onkeydown = function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    };

    render();
    setOpen(!!state.open);
  }

  if (document.body) init();
  else document.addEventListener('DOMContentLoaded', init);
})();