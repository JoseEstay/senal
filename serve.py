#!/usr/bin/env python3
"""
Servidor de desarrollo para SEÑAL.

python3 -m http.server no manda cabeceras de caché, así que el navegador
decide por su cuenta y a veces sirve un módulo viejo junto a otro nuevo.
El síntoma es un error del tipo:

    The requested module './world.js' does not provide an export named 'X'

...cuando el archivo en disco SÍ lo exporta. Este servidor manda
Cache-Control: no-store y el problema desaparece.

Uso:
    python3 serve.py          # http://localhost:8000
    python3 serve.py 3000     # otro puerto
"""
import http.server
import socketserver
import sys

PUERTO = int(sys.argv[1]) if len(sys.argv) > 1 else 8000


class SinCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def send_head(self):
        # Ignoramos las peticiones condicionales: si el navegador pregunta
        # "¿cambió?", siempre respondemos con el archivo entero, nunca un 304.
        self.headers.replace_header('If-Modified-Since', '') \
            if 'If-Modified-Since' in self.headers else None
        if 'If-None-Match' in self.headers:
            del self.headers['If-None-Match']
        return super().send_head()


if __name__ == '__main__':
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(('', PUERTO), SinCache) as httpd:
        print(f'SEÑAL  ->  http://localhost:{PUERTO}')
        print('Sin caché: cada recarga trae los archivos frescos.')
        print('Ctrl+C para parar.')
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('\nParado.')
