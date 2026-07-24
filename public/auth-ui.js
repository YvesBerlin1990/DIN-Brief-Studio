{
  const showLogin = document.querySelector("#showLogin");
  const showRegister = document.querySelector("#showRegister");
  const form = document.querySelector("#authForm");
  const title = document.querySelector("#authTitle");
  const cardCopy = document.querySelector("#authCardCopy");
  const submitButton = document.querySelector("#authSubmitButton");
  const password = document.querySelector("#authPassword");
  const passwordConfirm = document.querySelector("#authPasswordConfirm");
  const message = document.querySelector("#authMessage");
  const trust = document.querySelector("#authTrust");
  document.documentElement.dataset.authReady ||= "false";

  const modeContent = {
    login: {
      title: "Willkommen zurück",
      copy: "Melde dich an und arbeite direkt an deinem letzten Brief weiter oder beginne einen neuen Entwurf.",
      submit: "Anmelden",
      trust: "Deine Entwürfe werden lokal gespeichert und deinem angemeldeten Konto zugeordnet.",
    },
    register: {
      title: "Konto erstellen",
      copy: "Erstelle dein persönliches Konto, damit deine lokalen Briefentwürfe auf diesem Gerät eindeutig zugeordnet bleiben.",
      submit: "Konto erstellen",
      trust: "Deine Entwürfe bleiben lokal und werden ausschließlich deinem neuen Konto zugeordnet.",
    },
  };

  function showMode(mode) {
    const isRegister = mode === "register";
    const content = modeContent[mode];
    document.body.classList.toggle("auth-register", isRegister);
    showLogin?.classList.toggle("active", !isRegister);
    showRegister?.classList.toggle("active", isRegister);
    showLogin?.setAttribute("aria-pressed", String(!isRegister));
    showRegister?.setAttribute("aria-pressed", String(isRegister));
    if (title) title.textContent = content.title;
    if (cardCopy) cardCopy.textContent = content.copy;
    if (submitButton) submitButton.textContent = content.submit;
    if (trust) trust.textContent = content.trust;
    if (password) password.autocomplete = isRegister ? "new-password" : "current-password";
    if (passwordConfirm) passwordConfirm.required = isRegister;
    if (message) {
      message.textContent =
        document.documentElement.dataset.authReady === "true" ? "" : "Anmeldung wird vorbereitet …";
    }
  }

  showLogin?.addEventListener("click", () => showMode("login"));
  showRegister?.addEventListener("click", () => showMode("register"));
  form?.addEventListener(
    "submit",
    (event) => {
      if (document.documentElement.dataset.authReady === "true") return;
      event.preventDefault();
      if (message) message.textContent = "Anmeldung wird vorbereitet. Bitte einen Moment warten …";
    },
    { capture: true },
  );

  if (message) message.textContent = "Anmeldung wird vorbereitet …";
  window.setTimeout(() => {
    if (document.documentElement.dataset.authReady !== "true" && message) {
      message.textContent = "Die Anmeldung konnte nicht geladen werden. Bitte lade die Seite neu.";
    }
  }, 10000);
}
