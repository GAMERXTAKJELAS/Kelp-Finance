/* Sign in / sign up page. */
(function () {
  "use strict";

  const params = new URLSearchParams(location.search);
  let mode = params.get("mode") === "signup" ? "signup" : "signin";

  // Only allow redirects to pages on this site.
  const next = params.get("next");
  const dest = next && /^\/[A-Za-z0-9_\-./?=&%]*$/.test(next) && !next.startsWith("//") ? next : "/dashboard";

  const $ = (id) => document.getElementById(id);
  const form = $("form");
  const submit = $("submit");

  function render() {
    const signup = mode === "signup";
    $("title").textContent = signup ? "Create your account" : "Welcome back";
    $("subtitle").textContent = signup ? "Free, private, and made for student budgets." : "Sign in to see your accounts.";
    $("name-field").hidden = !signup;
    $("pw-hint").hidden = !signup;
    $("password").autocomplete = signup ? "new-password" : "current-password";
    submit.textContent = signup ? "Create account" : "Sign in";
    document.title = (signup ? "Sign up" : "Sign in") + " — Kelp Finance";
    $("switch").innerHTML = signup
      ? 'Already have an account? <button type="button" class="link-btn" id="swap">Sign in</button>'
      : 'New here? <button type="button" class="link-btn" id="swap">Create an account</button>';
    $("swap").addEventListener("click", () => {
      mode = signup ? "signin" : "signup";
      render();
    });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("email").value.trim();
    const password = $("password").value;
    if (!email || !password) return Kelp.toast("Enter your email and password", "error");
    if (mode === "signup" && password.length < 8) return Kelp.toast("Password must be at least 8 characters", "error");

    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = "Please wait…";
    try {
      if (mode === "signin") {
        await Kelp.api("/api/auth/login", { method: "POST", body: { email, password } });
      } else {
        const name = $("name").value.trim();
        await Kelp.api("/api/auth/signup", { method: "POST", body: { email, password, name: name || undefined } });
      }
      location.replace(dest);
    } catch (err) {
      Kelp.toast(err.message, "error");
      submit.disabled = false;
      submit.textContent = label;
    }
  });

  render();

  // Errors sent back from the Google sign-in redirect.
  const GOOGLE_ERRORS = {
    google_unavailable: "Google sign-in is not set up yet.",
    google_cancelled: "Google sign-in was cancelled.",
    google_unverified: "Your Google email is not verified.",
    google_failed: "Google sign-in failed. Please try again.",
  };
  const authError = params.get("error");
  if (authError && GOOGLE_ERRORS[authError]) {
    Kelp.toast(GOOGLE_ERRORS[authError], "error");
    history.replaceState(null, "", location.pathname);
  }

  // Already signed in? Skip the form.
  Kelp.api("/api/me")
    .then((data) => {
      if (data && data.user) location.replace(dest);
    })
    .catch(() => {});
})();
