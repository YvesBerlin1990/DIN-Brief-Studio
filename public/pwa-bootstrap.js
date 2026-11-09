const SERVICE_WORKER_VERSION = "2026-11-09-14";

if (location.protocol !== "studio:" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const registerServiceWorker = () => {
      navigator.serviceWorker
        .register(`service-worker.js?v=${SERVICE_WORKER_VERSION}`, { updateViaCache: "none" })
        .catch(() => {});
    };

    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(registerServiceWorker, { timeout: 2500 });
    } else {
      window.setTimeout(registerServiceWorker, 900);
    }
  }, { once: true });
}
