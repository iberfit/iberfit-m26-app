// A waiting release must not replace a running document. This classic script
// remains a compatible entry point for cached HTML; app.js performs the normal
// registration/update check. The browser activates the waiting worker when no
// clients of the previous worker remain. Never request SKIP_WAITING here.
