/* Profile page: display name and the user's own AI key. */
(function () {
  "use strict";

  const { api, toast } = Kelp;
  const $ = (id) => document.getElementById(id);

  const KEY_LINKS = {
    gemini: "https://aistudio.google.com/app/apikey",
    openai: "https://platform.openai.com/api-keys",
    anthropic: "https://console.anthropic.com/settings/keys",
    groq: "https://console.groq.com/keys",
    openrouter: "https://openrouter.ai/keys",
  };
  const NAMES = { gemini: "Google Gemini", openai: "OpenAI", anthropic: "Anthropic (Claude)", groq: "Groq", openrouter: "OpenRouter" };

  let profile = null;

  function updateKeyLink() {
    $("key-link").href = KEY_LINKS[$("provider").value];
  }
  $("provider").addEventListener("change", updateKeyLink);

  function render() {
    $("email").value = profile.profile.email;
    $("display-name").value = profile.profile.display_name || "";

    const ai = profile.ai;
    if (ai) {
      $("ai-status").textContent = "Using your own key: " + NAMES[ai.provider] + ", model " + ai.model + ", key ending in " + ai.key_hint + ". Summaries have no daily limit.";
      $("provider").value = ai.provider;
      $("model").value = ai.model;
      $("api-key").placeholder = "Leave empty to keep the saved key";
      $("key-hint").textContent = "Your key is encrypted and never shown again. Paste a new one only if you want to replace it.";
      $("ai-remove").hidden = false;
    } else {
      $("ai-status").textContent = profile.server_ai
        ? "Using the built-in AI (up to " + profile.daily_limit + " summaries per day). Add your own key below for no daily limit."
        : "No AI is set up yet. Add your own key below to use the money coach.";
      $("ai-remove").hidden = true;
    }

    const warn = $("ai-warning");
    if (!profile.can_store_key) {
      warn.hidden = false;
      warn.textContent = "Saving your own key is not switched on for this site yet. The site owner needs to add a secret called KEY_ENCRYPTION_SECRET in Cloudflare (Settings, Variables and Secrets).";
      $("ai-save").disabled = true;
    } else {
      warn.hidden = true;
      $("ai-save").disabled = false;
    }
    updateKeyLink();
  }

  async function load() {
    try {
      const me = await api("/api/me");
      if (!me.user) return location.replace("/account?mode=signin&next=/profile");
      profile = await api("/api/profile");
      render();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  $("name-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("display-name").value.trim();
    if (!name) return toast("Enter a name", "error");
    const btn = $("name-save");
    btn.disabled = true;
    try {
      await api("/api/profile", { method: "PATCH", body: { display_name: name } });
      toast("Name saved");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("ai-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const provider = $("provider").value;
    const model = $("model").value.trim();
    const apiKey = $("api-key").value.trim();
    if (!model) return toast("Enter the model name", "error");
    if (!apiKey && !(profile.ai && profile.ai.provider === provider)) return toast("Paste your API key", "error");

    const btn = $("ai-save");
    btn.disabled = true;
    try {
      const body = { provider, model };
      if (apiKey) body.api_key = apiKey;
      await api("/api/profile/ai", { method: "PUT", body });
      $("api-key").value = "";
      toast("AI settings saved");
      profile = await api("/api/profile");
      render();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = !profile.can_store_key;
    }
  });

  $("ai-remove").addEventListener("click", async () => {
    if (!confirm("Remove your saved AI key? The built-in AI will be used instead.")) return;
    try {
      await api("/api/profile/ai", { method: "DELETE" });
      $("model").value = "";
      $("api-key").value = "";
      $("api-key").placeholder = "Paste your key";
      $("key-hint").textContent = "Your key is encrypted before it is stored and is never shown again.";
      toast("Key removed");
      profile = await api("/api/profile");
      render();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  load();
})();
