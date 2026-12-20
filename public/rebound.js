/*
 * Rebound browser snippet (MIT).
 *   <script src="https://YOUR-REBOUND-ADDRESS/rebound.js" data-key="rb_pub_..."></script>
 *   Rebound.signup(accountId, email)  after someone creates an account
 *   Rebound.track("exports")          when someone uses a feature (a short name you choose)
 *   Rebound.offer()                   where you show an upgrade prompt; resolves to an offer or null
 *                                     (offers come with Rebound Cloud; self-hosted it resolves null)
 *   Rebound.accepted()                when they click the offer
 * Stores one random id in the browser's local storage. Collects nothing else.
 * Every call fails quietly: Rebound never breaks your page.
 */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var key = script.getAttribute("data-key");
  var base = new URL(script.src).origin + "/api/public";
  var tracked = {};

  function deviceId() {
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

  window.Rebound = {
    deviceId: deviceId,
    signup: function (accountId, email) {
      var body = { key: key, account_id: String(accountId), device: deviceId() };
      if (email) body.email = String(email);
      return post("/signup", body);
    },
    track: function (feature) {
      var name = String(feature || "")
        .trim()
        .toLowerCase();
      // One report per feature per page load is enough to learn what people use.
      if (!name || tracked[name]) return Promise.resolve(null);
      tracked[name] = true;
      return post("/usage", { key: key, device: deviceId(), feature: name });
    },
    offer: function () {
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
      return post("/offer-accepted", { key: key, device: deviceId() });
    },
  };
})();
