"""Local preview with the same headers the real host sends."""
import http.server,sys,functools
CSP="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript','.wasm':'application/wasm','.whl':'application/octet-stream'}
    def end_headers(s):
        s.send_header('Cross-Origin-Opener-Policy','same-origin');s.send_header('Cross-Origin-Embedder-Policy','require-corp');s.send_header('Content-Security-Policy',CSP);s.path.startswith('/engine') and s.send_header('Cache-Control','public, max-age=31536000, immutable');super().end_headers()
    def log_message(s,*a):pass
http.server.ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1]) if len(sys.argv)>1 else 4000),functools.partial(H,directory=sys.argv[2] if len(sys.argv)>2 else 'site')).serve_forever()
