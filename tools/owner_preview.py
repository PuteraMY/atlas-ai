"""Package the built ATLAS client as a downloadable offline review page."""
import argparse
import base64
from pathlib import Path
import re


def pack(dist: Path) -> str:
    html = (dist / 'index.html').read_text()
    mime = {'.webp': 'image/webp', '.woff2': 'font/woff2'}

    def embed_asset(match):
        path = dist / match.group()[1:]
        data = base64.b64encode(path.read_bytes()).decode('ascii')
        return f'data:{mime[path.suffix]};base64,{data}'

    def bundle(path):
        text = (dist / path.lstrip('/')).read_text()
        return re.sub(r'/(?:assets|fonts)/[\w.-]+\.(?:webp|woff2)', embed_asset, text)

    script = re.search(r'<script\b[^>]*\bsrc="([^"]+)"[^>]*></script>', html)
    style = re.search(r'<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>', html)
    if not script or not style:
        raise ValueError('Expected one built module and stylesheet')
    js = bundle(script[1]).replace('</script', r'<\/script')
    html = html.replace(script[0], f'<script type="module">{js}</script>')
    html = html.replace(style[0], f'<style>{bundle(style[1])}</style>')
    policy = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'"
    return html.replace('<head>', f'<head><meta http-equiv="Content-Security-Policy" content="{policy}">')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    args.output.write_text(pack(Path(__file__).resolve().parents[1] / 'dist'))
