// First-party, minimal visits for the existing self-hosted Umami property.
// No external executable tracker, accounts, room IDs, query strings or fragments.
if (
  location.hostname === "pixelart.micutu.com" &&
  ["/", "/demo"].includes(location.pathname) &&
  navigator.doNotTrack !== "1" &&
  !navigator.globalPrivacyControl
) {
  void fetch("https://analytics.micutu.com/api/send", {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "event",
      payload: {
        website: "9ec3cbb0-4814-4504-93fa-be0e7108c4b5",
        hostname: "pixelart.micutu.com",
        url: location.pathname,
        title: "Pixel Art Studio",
        language: navigator.language.slice(0, 35),
      },
    }),
  }).catch(() => {});
}
