async function handleLogin(e) {
    e.preventDefault();
    const status = document.getElementById("login-status");
    status.textContent = "";

    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;

    try {
        const data = await api.post("/auth/login", { email, password });
        localStorage.setItem("chronix_token", data.token);
        localStorage.setItem("chronix_user", JSON.stringify(data.user));
        if (window.parent !== window) {
            window.parent.postMessage({ type: 'login-success' }, '*');
        } else {
            window.location.href = "../../index.html";
        }
    } catch (err) {
        status.textContent = `Login failed: ${err.message}`;
    }
}

async function handleRegister(e) {
    e.preventDefault();
    const status = document.getElementById("register-status");
    status.textContent = "";

    const username = document.getElementById("register-username").value.trim();
    const displayName = document.getElementById("register-displayname").value.trim();
    const email = document.getElementById("register-email").value.trim();
    const password = document.getElementById("register-password").value;

    try {
        const data = await api.post("/auth/register", { username, displayName, email, password });
        localStorage.setItem("chronix_token", data.token);
        localStorage.setItem("chronix_user", JSON.stringify(data.user));
        if (window.parent !== window) {
            window.parent.postMessage({ type: 'login-success' }, '*');
        } else {
            window.location.href = "../../index.html";
        }
    } catch (err) {
        status.textContent = `Registration failed: ${err.message}`;
    }
}

const loginForm = document.getElementById("login-form");
if (loginForm) loginForm.addEventListener("submit", handleLogin);

const registerForm = document.getElementById("register-form");
if (registerForm) registerForm.addEventListener("submit", handleRegister);

if (typeof module !== "undefined" && module.exports) {
    module.exports = { handleLogin, handleRegister };
}
