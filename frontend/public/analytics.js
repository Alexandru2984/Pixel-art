// Keep the existing production analytics integration out of local verification.
if (location.hostname === "pixelart.micutu.com") {
  const script = document.createElement("script");
  script.src = "https://analytics.micutu.com/script.js";
  script.defer = true;
  script.dataset.websiteId = "9ec3cbb0-4814-4504-93fa-be0e7108c4b5";
  document.head.append(script);
}
