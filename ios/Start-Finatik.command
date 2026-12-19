#!/usr/bin/python3
"""Local simulator API. Run from Finder, stop with Ctrl+C."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sqlite3
from http.server import BaseHTTPRequestHandler, HTTPServer

os.umask(0o077)
folder = Path(__file__).resolve().parent / ".simulator-data"
folder.mkdir(parents=True, exist_ok=True)
db = sqlite3.connect(folder / "accounts.sqlite3")
db.execute("""CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, login TEXT UNIQUE, salt BLOB, verifier BLOB, session BLOB
)""")


def digest(token):
    return hashlib.sha256(token.encode()).digest()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def valid_host(self):
        if self.headers.get("Host") in ("localhost:8000", "127.0.0.1:8000") and not self.headers.get("Origin"):
            return True
        self.reply(403, {"detail": "Только локальный клиент"})
        return False

    def do_GET(self):
        if not self.valid_host():
            return
        if self.path == "/health":
            return self.reply(200, {"status": "ok", "mode": "simulator"})
        if self.path != "/items":
            return self.reply(404, {})
        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Bearer ") or not db.execute(
            "SELECT id FROM users WHERE session=?", (digest(auth[7:]),)
        ).fetchone():
            return self.reply(401, {"detail": "Войдите снова"})
        return self.reply(200, [])

    def do_POST(self):
        if not self.valid_host():
            return
        if self.path not in ("/auth/register", "/auth/login"):
            return self.reply(404, {})
        try:
            self.connection.settimeout(8)
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192 or self.headers.get_content_type() != "application/json":
                raise ValueError
            data = json.loads(self.rfile.read(size))
            login, password = data["login"].strip().lower(), data["password"]
            if not isinstance(password, str) or not 3 <= len(login) <= 64 or not 8 <= len(password) <= 128:
                raise ValueError
            password = password.encode()
            login.encode()
        except (ValueError, KeyError, TypeError, AttributeError, OSError):
            return self.reply(422, {"detail": "Логин — от 3 до 64 символов, пароль — от 8 до 128."})
        row = db.execute("SELECT id,salt,verifier FROM users WHERE login=?", (login,)).fetchone()
        register = self.path == "/auth/register"
        if register and row:
            return self.reply(409, {"detail": "Логин уже занят. Нажмите «Войти»."})
        salt = row[1] if row else secrets.token_bytes(16)
        verifier = hashlib.pbkdf2_hmac("sha256", password, salt, 600000)
        token = secrets.token_urlsafe(32)
        with db:
            if register:
                uid = db.execute("INSERT INTO users(login,salt,verifier,session) VALUES(?,?,?,?)",
                                 (login, salt, verifier, digest(token))).lastrowid
            elif row and hmac.compare_digest(row[2], verifier):
                uid = row[0]
                db.execute("UPDATE users SET session=? WHERE id=?", (digest(token), uid))
            else:
                return self.reply(401, {"detail": "Неверный логин или пароль"})
        self.reply(200, {"access_token": token, "token_type": "Bearer",
                         "user": {"id": uid, "login": login, "name": login}})


class LocalServer(HTTPServer):
    def get_request(self):
        conn, addr = super().get_request()
        conn.settimeout(8)
        return conn, addr


if __name__ == "__main__":
    with LocalServer(("127.0.0.1", 8000), Handler) as server:
        print("Финатик запущен на localhost:8000. Можно регистрироваться в симуляторе.", flush=True)
        print("Оставьте это окно открытым. Для остановки нажмите Control+C.")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("Сервер остановлен.")
