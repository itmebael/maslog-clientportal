(function () {
  function restoreSession() {
    // Let an explicit OAuth login finish before restoring a previous account.
    const params = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.slice(1));
    if (params.has('code') || params.has('error') || hash.has('access_token') || hash.has('error')) return;
    const session = window.MaslogConfig?.getSession();
    if (session?.role === 'client' && session.userId) {
      location.replace('user-dashboard.html');
    }
  }
  restoreSession();
  window.addEventListener('pageshow', restoreSession);
})();
