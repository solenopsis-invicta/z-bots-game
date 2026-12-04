# Dev server for the game: like `python3 -m http.server`, but threaded and with caching
# disabled so the browser always picks up edited modules on reload.
import http.server, functools, os, sys, json, threading

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # no-cache (not no-store): the browser keeps its copies and asks each load -- unchanged files come back as a
        # quick 304, edited ones fresh. (no-store re-downloaded every model and map on every reload.)
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *a):
        pass
    # POST /api/krobarr-mask {KB_S, KB_MIDX, KB_EYEY, KB_PROUD, KB_TILT}: save the face fit and rebuild Krobarr
    # (the enemy viewer's Bake button). Local dev only: numbers only, one bake at a time.
    def do_POST(self):
        if self.path.startswith('/api/krobarr-sculpt'):
            return self.sculpt()
        if self.path != '/api/krobarr-mask':
            self.send_error(404); return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0)) or 0) or b'{}')
            keys = ('KB_S', 'KB_MIDX', 'KB_EYEY', 'KB_PROUD', 'KB_TILT', 'KB_ROLL', 'KB_SHELL', 'KB_PRESS', 'KB_LENS')
            params = {k: float(body[k]) for k in keys if k in body}
            if not BAKE.acquire(blocking=False):
                raise RuntimeError('a bake is already running')
            try:
                tools = os.path.join(root, 'tools', 'krobarr')
                pf = os.path.join(tools, 'mask_params.json')
                cur = json.load(open(pf)) if os.path.exists(pf) else {}
                cur.update(params)
                json.dump(cur, open(pf, 'w'), indent=1)
                sys.path.insert(0, tools)
                import importlib, bake
                importlib.reload(bake)
                log = bake.bake()
            finally:
                BAKE.release()
            res = {'ok': True, 'params': cur, 'log': log[-2000:]}
            code = 200
        except Exception as e:
            res, code = {'ok': False, 'error': str(e)[-2000:]}, 500
        data = json.dumps(res).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)

    # POST /api/krobarr-sculpt  {"strokes": [[dab, ...], ...]} from the viewer's flatten brush (replayed on
    # the finished model after every bake: tools/krobarr/sculpt.mjs); ?clear=1 removes them. Then rebakes.
    def sculpt(self):
        from urllib.parse import urlparse, parse_qs
        try:
            q = parse_qs(urlparse(self.path).query)
            data = self.rfile.read(int(self.headers.get('Content-Length', 0)) or 0)
            tools = os.path.join(root, 'tools', 'krobarr')
            sf = os.path.join(tools, 'sculpt.json')
            if not BAKE.acquire(blocking=False):
                raise RuntimeError('a bake is already running')
            try:
                if q.get('clear'):
                    if os.path.exists(sf): os.remove(sf)
                else:
                    body = json.loads(data or b'{}')
                    strokes = body.get('strokes')
                    if not isinstance(strokes, list): raise ValueError('no strokes')
                    clean = []
                    for st in strokes:
                        clean.append([{'m': str(d['m'])[:64], 'c': [float(v) for v in d['c']][:3], 'n': [float(v) for v in d['n']][:3],
                                       'r': float(d['r']), 'k': float(d['k']), 'mode': str(d.get('mode', 'flatten'))[:10]} for d in st])
                    json.dump({'strokes': clean}, open(sf, 'w'))
                sys.path.insert(0, tools)
                import importlib, bake
                importlib.reload(bake)
                log = bake.bake()
            finally:
                BAKE.release()
            res, code = {'ok': True, 'log': log[-1500:]}, 200
        except Exception as e:
            res, code = {'ok': False, 'error': str(e)[-1500:]}, 500
        out = json.dumps(res).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(out))); self.end_headers(); self.wfile.write(out)

BAKE = threading.Lock()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8099
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
handler = functools.partial(NoCache, directory=root)
http.server.ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()
