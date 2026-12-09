(() => {
  const token = sessionStorage.getItem("gis_admin_token");
  const clearCookie = () => {
    document.cookie = "gis_admin_token=; Path=/; Max-Age=0; Secure; SameSite=Lax";
  };

  if (!token) {
    clearCookie();
    location.replace("index.html");
    return;
  }

  const button = document.getElementById("logoutButton");
  if (!button) return;

  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await fetch((window.GIS_API_BASE || "https://gis-curtain-api.giscurtains.workers.dev/api") + "/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (_) {
      // Local credentials are cleared even if the logout request cannot reach the Worker.
    } finally {
      sessionStorage.removeItem("gis_admin_token");
      clearCookie();
      location.replace("index.html");
    }
  });
})();
