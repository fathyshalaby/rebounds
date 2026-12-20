/* Landing-page motion. Fails quietly; the page still reads without it. */
(function () {
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduce) document.documentElement.classList.add("motion");

  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var sel = btn.getAttribute("data-copy");
      var node = sel ? document.querySelector(sel) : null;
      if (!node || !navigator.clipboard) return;
      navigator.clipboard.writeText(node.textContent || "").then(function () {
        var old = btn.textContent;
        btn.textContent = "Copied";
        setTimeout(function () {
          btn.textContent = old;
        }, 1400);
      }).catch(function () {});
    });
  });

  if (!reduce && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.16 },
    );
    document.querySelectorAll(".reveal").forEach(function (el) {
      io.observe(el);
    });
  } else {
    document.querySelectorAll(".reveal").forEach(function (el) {
      el.classList.add("in");
    });
  }
  window.setTimeout(function () {
    document.querySelectorAll(".reveal").forEach(function (el) {
      el.classList.add("in");
    });
  }, 1400);

  var demo = document.getElementById("group-demo");
  if (!demo) return;
  var rows = Array.prototype.slice.call(demo.querySelectorAll("[data-step]"));
  var status = demo.querySelector("[data-demo-status]");
  var replay = document.querySelector("[data-replay]");
  var timer = 0;

  function setStatus(text) {
    if (status) status.textContent = text;
  }

  function reset() {
    rows.forEach(function (row) {
      row.classList.remove("show", "linked");
    });
    demo.classList.remove("grouped");
    setStatus("Watching new sign-ups…");
  }

  function play() {
    window.clearTimeout(timer);
    reset();
    if (reduce) {
      rows.forEach(function (row) {
        row.classList.add("show", "linked");
      });
      demo.classList.add("grouped");
      setStatus("4 accounts · same mailbox");
      return;
    }
    var i = 0;
    function next() {
      if (i < rows.length) {
        rows[i].classList.add("show");
        if (i > 0) {
          rows[i].classList.add("linked");
          rows[i - 1].classList.add("linked");
          setStatus("Same mailbox as an earlier sign-up");
        } else {
          setStatus("First free sign-up");
        }
        i += 1;
        timer = window.setTimeout(next, 900);
        return;
      }
      demo.classList.add("grouped");
      setStatus("4 accounts · one person");
    }
    timer = window.setTimeout(next, 350);
  }

  if (replay) replay.addEventListener("click", play);
  play();
})();
