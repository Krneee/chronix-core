document.querySelectorAll(".settings-nav-item[data-panel]").forEach((item) => {
    item.addEventListener("click", () => {
        const panel = item.dataset.panel;

        document.querySelectorAll(".settings-nav-item[data-panel]").forEach((el) => {
            el.classList.toggle("active", el === item);
        });

        document.querySelectorAll(".settings-panel").forEach((el) => {
            el.classList.toggle("active", el.dataset.panel === panel);
        });
    });
});

document.querySelectorAll(".theme-card").forEach((card) => {
    card.addEventListener("click", () => {
        document.querySelectorAll(".theme-card").forEach((el) => el.classList.toggle("active", el === card));
    });
});

document.getElementById("logout-btn").addEventListener("click", () => {
    localStorage.removeItem("chronix_token");
    localStorage.removeItem("chronix_user");
    window.location.href = "../login/login.html";
});

document.getElementById("close-settings").addEventListener("click", () => {
    window.history.back();
});

window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.history.back();
});
