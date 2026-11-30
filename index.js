/* Landing page: set the year and swap the buttons when the visitor is already signed in. */
(function () {
  "use strict";
  document.getElementById("year").textContent = new Date().getFullYear();

  Kelp.api("/api/me")
    .then((data) => {
      if (!data || !data.user) return;
      document.getElementById("nav").innerHTML = '<a class="btn btn-hero" href="/dashboard">Open dashboard</a>';
      document.getElementById("hero-actions").innerHTML = '<a class="btn btn-hero btn-lg" href="/dashboard">Go to my dashboard →</a>';
    })
    .catch(() => {
      /* offline or API down: keep the sign in buttons */
    });
})();
