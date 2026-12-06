"""Local server with caching off, so a phone reload always gets the new build."""
import http.server
import os

os.chdir(os.path.dirname(os.path.abspath(__file__)))


class NoCache(http.server.SimpleHTTPRequestHandler):
    # GitHub Pages serves the manifest as this; older Pythons don't know it.
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".webmanifest": "application/manifest+json"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()


http.server.ThreadingHTTPServer(("127.0.0.1", 8000), NoCache).serve_forever()
