// Runs before first paint so a saved language choice does not flash Chinese first.
const root = document.documentElement;
root.classList.add("js");
try {
  if (localStorage.getItem("jtour-lang") === "en") { root.classList.add("lang-en"); root.lang = "en"; }
} catch { /* storage can be blocked; Chinese stays the default */ }
