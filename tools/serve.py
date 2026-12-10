"""Local dev server for the game: serves D:/gameBuild/game with caching disabled,
so a browser refresh always picks up the latest scripts.
Usage: python tools/serve.py [port]
"""
import functools, http.server, os, sys

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "game")

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()
    def log_message(self, *args):
        pass

http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(NoCache, directory=root)).serve_forever()
