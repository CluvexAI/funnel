"""Runs the GEO-SEO skill's own scripts (CluvexAI/geo-seo-claude, commit d553534) on the parity fixtures and writes reference.json.

Usage (from the skill's own virtual environment):  python make-reference.py <fixtures dir> <skill scripts dir>
Each fixture is served from a throw-away local web server, because the skill's scripts take a URL.
"""
import sys, os, json, threading, functools, http.server, socketserver

fx, scripts = sys.argv[1], sys.argv[2]
sys.path.insert(0, scripts)
os.environ['NO_PROXY'] = '127.0.0.1,localhost'
os.environ['no_proxy'] = '127.0.0.1,localhost'
import citability_scorer, fetch_page, llmstxt_generator  # noqa: E402

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def serve(directory, port, files=None):
    """Serve `directory` (or an in-memory {path: body} map) on 127.0.0.1:port."""
    if files is None:
        h = functools.partial(Quiet, directory=directory)
    else:
        class H(Quiet):
            def do_GET(self):
                body = files.get(self.path)
                if body is None:
                    self.send_response(404); self.end_headers(); return
                self.send_response(200); self.send_header('Content-Type', 'text/plain; charset=utf-8'); self.end_headers(); self.wfile.write(body.encode('utf8'))
        h = H
    class S(socketserver.ThreadingTCPServer):
        allow_reuse_address = True
        daemon_threads = True
    srv = S(('127.0.0.1', port), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

ref = {'source': 'CluvexAI/geo-seo-claude d5535343743332cb9e34085bf01f07ea54871b20', 'html': {}, 'robots': {}, 'llms': {}}

serve(os.path.join(fx, 'html'), 8801)
for name in sorted(f[:-5] for f in os.listdir(os.path.join(fx, 'html'))):
    url = f'http://127.0.0.1:8801/{name}.html'
    cit = citability_scorer.analyze_page_citability(url)
    page = fetch_page.fetch_page(url)
    ref['html'][name] = {
        'blocks': [{'heading': b['heading'], 'word_count': b['word_count'], 'total': b['total_score'], 'breakdown': b['breakdown'], 'grade': b['grade']} for b in cit.get('all_blocks', [])],
        'average': cit.get('average_citability_score', 0),
        'has_ssr_content': page['has_ssr_content'],
        'word_count': page['word_count'],
    }

port = 8810
for name in sorted(f[:-4] for f in os.listdir(os.path.join(fx, 'robots'))):
    body = open(os.path.join(fx, 'robots', name + '.txt'), encoding='utf8').read()
    serve(None, port, {'/robots.txt': body})
    r = fetch_page.fetch_robots_txt(f'http://127.0.0.1:{port}/')
    ref['robots'][name] = {'status': r['ai_crawler_status'], 'sitemaps': r['sitemaps']}
    port += 1
# no robots.txt at all
serve(None, port, {})
r = fetch_page.fetch_robots_txt(f'http://127.0.0.1:{port}/')
ref['robots']['none'] = {'status': r['ai_crawler_status'], 'sitemaps': r['sitemaps']}
port += 1

full = json.load(open(os.path.join(fx, 'llms', '_full-exists.json')))
for name in sorted(f[:-4] for f in os.listdir(os.path.join(fx, 'llms')) if f.endswith('.txt')):
    body = open(os.path.join(fx, 'llms', name + '.txt'), encoding='utf8').read()
    files = {'/llms.txt': body}
    if full.get(name): files['/llms-full.txt'] = 'full text'
    serve(None, port, files)
    v = llmstxt_generator.validate_llmstxt(f'http://127.0.0.1:{port}/')
    ref['llms'][name] = {k: v[k] for k in ('exists', 'format_valid', 'has_title', 'has_description', 'has_sections', 'has_links', 'section_count', 'link_count', 'issues')} | {'full': v['full_version']['exists']}
    port += 1
serve(None, port, {})
v = llmstxt_generator.validate_llmstxt(f'http://127.0.0.1:{port}/')
ref['llms']['absent'] = {'exists': v['exists'], 'format_valid': v['format_valid'], 'issues': v['issues']}

json.dump(ref, open(os.path.join(fx, 'reference.json'), 'w', encoding='utf8'), indent=1)
print('reference written:', len(ref['html']), 'pages,', len(ref['robots']), 'robots,', len(ref['llms']), 'llms')
