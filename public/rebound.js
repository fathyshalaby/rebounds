/*
 * Rebound browser snippet (MIT).
 *   <script src="https://YOUR-REBOUND-ADDRESS/rebound.js" data-key="rb_pub_..." data-consent="wait"></script>
 *   Rebound.consent(true)             once the visitor has agreed, on each page (false if they refuse)
 *   Rebound.signup(accountId, email)  after someone creates an account, and at each sign-in
 *   Rebound.track("exports")          when someone uses a feature (a short name you choose)
 *   Rebound.offer()                   where you show an upgrade prompt; resolves to an offer or null
 *   Rebound.accepted()                when they click the offer
 * With data-consent="wait" nothing is stored or sent until consent(true). signup() answers null
 * meanwhile, and is sent when you pass true. Without the attribute it starts straight away.
 * Stores one random id in the browser's local storage. With a sign-up it also sends the time
 * zone, language and screen size, which Rebound fingerprints and wipes after 30 days.
 * Every call fails quietly: Rebound never breaks your page.
 */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var key = script.getAttribute("data-key");
  var base = new URL(script.src).origin + "/api/public";
  var tracked = {};
  var allowed = script.getAttribute("data-consent") !== "wait";
  var refused = false;
  // Sign-ups reported before the visitor answered, sent or dropped once they do.
  var waiting = [];

  function deviceId() {
    if (!allowed) return null;
    var id = null;
    try {
      id = localStorage.getItem("rebound_device");
    } catch (e) {}
    if (!id) {
      id =
        window.crypto && crypto.randomUUID
          ? crypto.randomUUID()
          : Date.now().toString(16) + Math.random().toString(16).slice(2);
      try {
        localStorage.setItem("rebound_device", id);
      } catch (e) {}
    }
    return id;
  }

  function post(path, body) {
    return fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    })
      .then(function (res) {
        return res.json();
      })
      .catch(function () {
        return null;
      });
  }

  // Coarse settings many browsers share; they only count next to the network neighbourhood.
  function setup() {
    var out = {};
    try {
      out.tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch (e) {}
    try {
      out.lang = navigator.language;
      out.screen = screen.width + "x" + screen.height;
    } catch (e) {}
    return out;
  }

  function sendSignup(accountId, email) {
    var body = { key: key, account_id: String(accountId), device: deviceId(), setup: setup() };
    if (email) body.email = String(email);
    return post("/signup", body);
  }

  window.Rebound = {
    deviceId: deviceId,
    consent: function (yes) {
      allowed = yes === true;
      refused = !allowed;
      var held = waiting;
      waiting = [];
      if (!allowed) {
        try {
          localStorage.removeItem("rebound_device");
        } catch (e) {}
        return;
      }
      held.forEach(function (item) {
        sendSignup(item.accountId, item.email);
      });
    },
    signup: function (accountId, email) {
      if (allowed) return sendSignup(accountId, email);
      // Never leave the page waiting: keep the sign-up, to send if they agree.
      if (!refused) waiting.push({ accountId: accountId, email: email });
      return Promise.resolve(null);
    },
    track: function (feature) {
      var name = String(feature || "")
        .trim()
        .toLowerCase();
      // One report per feature per page load is enough to learn what people use.
      if (!allowed || !name || tracked[name]) return Promise.resolve(null);
      tracked[name] = true;
      return post("/usage", { key: key, device: deviceId(), feature: name });
    },
    offer: function () {
      if (!allowed) return Promise.resolve(null);
      var url = base + "/offer?key=" + encodeURIComponent(key) + "&device=" + encodeURIComponent(deviceId());
      return fetch(url)
        .then(function (res) {
          return res.json();
        })
        .then(function (data) {
          return (data && data.offer) || null;
        })
        .catch(function () {
          return null;
        });
    },
    accepted: function () {
      if (!allowed) return Promise.resolve(null);
      return post("/offer-accepted", { key: key, device: deviceId() });
    },
  };
})();
