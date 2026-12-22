const t = document.getElementById("soon"); let timer;
document.querySelectorAll("[data-soon]").forEach((b) => b.addEventListener("click", () => { t.hidden = false; clearTimeout(timer); timer = setTimeout(() => { t.hidden = true; }, 2500); }));
