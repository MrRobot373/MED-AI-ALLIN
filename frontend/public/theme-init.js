// Apply the last-used theme before first paint (no flash of the wrong theme).
(function () {
  try {
    var p = JSON.parse(localStorage.getItem("gms.appearance") || "{}");
    var dark = p.theme === "dark" || (p.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
  } catch (e) {}
})();
