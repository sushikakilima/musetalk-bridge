#!/usr/bin/env python3
"""Pelapor kuota Muse Talk Workspace (Fase 1).

Menulis HANYA metadata kuota (angka + waktu baca + status) ke field
`workspace` dokumen museBridge di Supabase. Tidak pernah menulis cookie,
token sesi, atau isi chat. Bawaan dry-run; tulis sungguhan perlu --apply.

Contoh:
  quota-report.py --seed --source muse            # dry-run
  quota-report.py --seed --source muse --apply    # tulis ke Supabase
  quota-report.py --source slot --account slot-muse-2 \
      --cdp http://127.0.0.1:9223                 # dry-run baca slot CDP
  quota-report.py --self-test
"""
import argparse
import base64
import datetime
import hashlib
import json
import os
import re
import socket
import struct
import subprocess
import sys
import urllib.parse
import urllib.request

CONF = os.path.expanduser("~/.muse-bridge/config")
BACKUP_DIR = os.path.expanduser("~/.muse-bridge/backups")
DOC_KEY = "museBridge"
WIB = datetime.timezone(datetime.timedelta(hours=7))

KNOWN_ACCOUNTS = [
    {
        "id": "slot-muse-1", "nama": "Slot Muse-1", "jenis": "slot",
        "host": "vm-tencent", "bridge_member": None,
        "status": "dipakai-pantauan-wa",
        "alasan": "Profil pantauan WA Bisnis 2856, tidak disentuh untuk "
                  "kuota. muse.ai di IP VM ini juga terblokir wilayah "
                  "(waitlist, tercatat 5 Des 2026).",
        "kuota": None, "dibaca_pada": None, "terakhir_aktif": None,
    },
    {
        "id": "slot-muse-2", "nama": "Slot Muse-2", "jenis": "slot",
        "host": "vm-tencent", "bridge_member": None,
        "status": "terblokir-wilayah",
        "alasan": "muse.ai menampilkan waitlist untuk IP Singapore VM "
                  "Tencent (tercatat 5 Des 2026); slot belum terbukti login.",
        "kuota": None, "dibaca_pada": None, "terakhir_aktif": None,
    },
    {
        "id": "slot-muse-3", "nama": "Slot Muse-3", "jenis": "slot",
        "host": "vm-tencent", "bridge_member": None,
        "status": "terblokir-wilayah",
        "alasan": "muse.ai menampilkan waitlist untuk IP Singapore VM "
                  "Tencent (tercatat 5 Des 2026); slot belum terbukti login.",
        "kuota": None, "dibaca_pada": None, "terakhir_aktif": None,
    },
    {
        "id": "agen-muse", "nama": "Muse", "jenis": "agen",
        "host": "vm-muse", "bridge_member": "Muse",
        "status": "belum-terbaca",
        "alasan": "Kuota akun Muse ini belum dilaporkan.",
        "kuota": None, "dibaca_pada": None, "terakhir_aktif": None,
    },
    {
        "id": "agen-lisa", "nama": "Lisa", "jenis": "agen",
        "host": "vm-gcp", "bridge_member": "Lisa",
        "status": "belum-terbaca",
        "alasan": "Agen belum melaporkan kuota lewat Bridge.",
        "kuota": None, "dibaca_pada": None, "terakhir_aktif": None,
    },
    {
        "id": "agen-deby", "nama": "Deby", "jenis": "agen",
        "host": "vm-aws-sydney", "bridge_member": "Deby",
        "status": "belum-terbaca",
        "alasan": "Agen belum melaporkan kuota lewat Bridge.",
        "kuota": None, "dibaca_pada": None, "terakhir_aktif": None,
    },
]


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ")


def load_conf():
    conf = {}
    with open(CONF, encoding="utf-8") as fh:
        for line in fh:
            if "=" in line:
                key, value = line.split("=", 1)
                conf[key.strip()] = value.strip().strip('"').strip("'")
    return conf


def fetch_doc(conf):
    url = (conf["SB_URL"].rstrip("/")
           + "/rest/v1/app_data?key=eq." + DOC_KEY + "&select=value")
    req = urllib.request.Request(url, headers={
        "apikey": conf["SB_KEY"],
        "Authorization": "Bearer " + conf["SB_KEY"],
    })
    with urllib.request.urlopen(req, timeout=25) as resp:
        rows = json.load(resp)
    if not rows:
        raise SystemExit("Dokumen museBridge tidak ditemukan.")
    return json.loads(rows[0]["value"])


def post_doc(conf, doc):
    url = conf["SB_URL"].rstrip("/") + "/rest/v1/app_data"
    body = json.dumps([{"key": DOC_KEY, "value": json.dumps(doc)}]).encode()
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "apikey": conf["SB_KEY"],
        "Authorization": "Bearer " + conf["SB_KEY"],
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    })
    with urllib.request.urlopen(req, timeout=25) as resp:
        if resp.status >= 300:
            raise SystemExit(f"Tulis Supabase gagal: HTTP {resp.status}")


def backup_doc(doc):
    os.makedirs(BACKUP_DIR, mode=0o700, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    path = os.path.join(BACKUP_DIR, f"museBridge-{stamp}.json")
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False)
    return path


def merge_seed(accounts):
    """Tambahkan akun dikenal yang belum ada; data lama tidak ditimpa."""
    by_id = {a.get("id"): a for a in accounts if isinstance(a, dict)}
    merged = []
    for known in KNOWN_ACCOUNTS:
        existing = by_id.pop(known["id"], None)
        if existing:
            entry = {**known, **existing}
            entry["nama"] = known["nama"]
            entry["jenis"] = known["jenis"]
            entry["host"] = known["host"]
            entry["bridge_member"] = known["bridge_member"]
            merged.append(entry)
        else:
            merged.append(dict(known))
    merged.extend(by_id.values())  # akun lain yang sudah ada dipertahankan
    return merged


# ---- Sumber: akun Muse ini (subscription-status) ----

MONTHS = {name: i + 1 for i, name in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
     "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}


def parse_subscription(text, now=None):
    """Ubah keluaran subscription-status jadi dict kuota, atau None."""
    now = now or datetime.datetime.now(WIB)
    kuota = {}
    usage = re.search(r"Usage:\s*(\d+(?:\.\d+)?)%\s+of\s+(.+?)\.?\s*$",
                      text, re.M)
    if usage:
        used = float(usage.group(1))
        kuota["paket_persen_sisa"] = round(100 - used, 1)
        label = usage.group(2).strip()
        kuota["paket_label"] = ("Batas mingguan gratis"
                                if "free weekly" in label else label)
    reset = re.search(
        r"resets\s+([A-Z][a-z]{2})\s+(\d{1,2})\s+at\s+"
        r"(\d{1,2}):(\d{2})\s*(AM|PM)\s*(WIB|WITA|WIT|UTC)?", text)
    if reset and reset.group(1) in MONTHS:
        hour = int(reset.group(3)) % 12
        if reset.group(5) == "PM":
            hour += 12
        tz = {"WIB": 7, "WITA": 8, "WIT": 9, "UTC": 0}.get(
            reset.group(6) or "WIB", 7)
        zone = datetime.timezone(datetime.timedelta(hours=tz))
        when = datetime.datetime(now.year, MONTHS[reset.group(1)],
                                 int(reset.group(2)), hour,
                                 int(reset.group(4)), tzinfo=zone)
        if when < now - datetime.timedelta(days=1):
            when = when.replace(year=when.year + 1)
        kuota["reset_pada"] = when.astimezone(
            datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    extra = re.search(
        r"Additional tokens:\s*(\d+(?:\.\d+)?)%\s+used\s+"
        r"\((\d+(?:\.\d+)?)\s*([BMK])?\s*tokens?\s+left\)", text)
    if extra:
        amount = float(extra.group(2))
        factor = {"B": 1_000_000_000, "M": 1_000_000, "K": 1_000}.get(
            extra.group(3) or "", 1)
        kuota["tambahan_token"] = int(amount * factor)
        kuota["tambahan_label"] = (
            f"{extra.group(2)}{extra.group(3) or ''} token")
        kuota["tambahan_persen_terpakai"] = float(extra.group(1))
    return kuota or None


def read_muse_quota():
    out = subprocess.run(["subscription-status", "status"],
                         capture_output=True, text=True, timeout=30)
    if out.returncode != 0:
        return None, "subscription-status gagal dijalankan."
    kuota = parse_subscription(out.stdout)
    if not kuota:
        return None, "Keluaran subscription-status tidak dikenali."
    kuota["sumber"] = "Akun Muse ini (status langganan)"
    return kuota, None


# ---- Sumber: slot Chromium via CDP (mode teks) ----

def _ws_connect(ws_url, timeout=10):
    parsed = urllib.parse.urlparse(ws_url)
    sock = socket.create_connection((parsed.hostname, parsed.port),
                                    timeout=timeout)
    key = base64.b64encode(os.urandom(16)).decode()
    path = parsed.path + ("?" + parsed.query if parsed.query else "")
    sock.sendall((
        f"GET {path} HTTP/1.1\r\nHost: {parsed.hostname}:{parsed.port}\r\n"
        "Upgrade: websocket\r\nConnection: Upgrade\r\n"
        f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    ).encode())
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = sock.recv(4096)
        if not chunk:
            raise ConnectionError("Handshake WebSocket CDP gagal.")
        buf += chunk
    if b" 101" not in buf.split(b"\r\n", 1)[0]:
        raise ConnectionError("Handshake WebSocket CDP ditolak.")
    return sock, buf.split(b"\r\n\r\n", 1)[1]


def _ws_send(sock, payload):
    data = payload.encode()
    mask = os.urandom(4)
    header = bytearray([0x81])
    if len(data) < 126:
        header.append(0x80 | len(data))
    elif len(data) < 65536:
        header.append(0x80 | 126)
        header += struct.pack(">H", len(data))
    else:
        header.append(0x80 | 127)
        header += struct.pack(">Q", len(data))
    header += mask
    masked = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    sock.sendall(bytes(header) + masked)


def _ws_recv(sock, buf):
    def need(n):
        nonlocal buf
        while len(buf) < n:
            chunk = sock.recv(65536)
            if not chunk:
                raise ConnectionError("Koneksi CDP terputus.")
            buf += chunk
        out, buf = buf[:n], buf[n:]
        return out

    payload = b""
    while True:
        head = need(2)
        fin, opcode = head[0] & 0x80, head[0] & 0x0F
        length = head[1] & 0x7F
        if length == 126:
            length = struct.unpack(">H", need(2))[0]
        elif length == 127:
            length = struct.unpack(">Q", need(8))[0]
        if head[1] & 0x80:
            mask = need(4)
            raw = need(length)
            raw = bytes(b ^ mask[i % 4] for i, b in enumerate(raw))
        else:
            raw = need(length)
        if opcode == 9:  # ping -> abaikan, tunggu frame berikutnya
            continue
        payload += raw
        if fin:
            return payload.decode("utf-8", "replace"), buf


def cdp_evaluate(ws_url, expression):
    sock, buf = _ws_connect(ws_url)
    try:
        _ws_send(sock, json.dumps({
            "id": 1, "method": "Runtime.evaluate",
            "params": {"expression": expression, "returnByValue": True},
        }))
        while True:
            message, buf = _ws_recv(sock, buf)
            data = json.loads(message)
            if data.get("id") == 1:
                result = data.get("result", {}).get("result", {})
                return result.get("value")
    finally:
        sock.close()


PAGE_TEXT_JS = (
    "JSON.stringify({href: location.href, title: document.title, "
    "text: (document.body ? document.body.innerText : '').slice(0, 20000)})"
)

WAITLIST_HINTS = ("join the waitlist", "isn't available in your country",
                  "not available in your region", "belum tersedia di negara")
LOGIN_HINTS = ("login atau buat akun", "log in or sign up",
               "continue with google", "lanjutkan dengan google",
               "masuk atau daftar")


def classify_page(text):
    """Kembalikan (status, alasan, kuota|None) dari teks halaman.

    Angka hanya diterima bila berkonteks kuota/token/limit yang jelas;
    selain itu status belum-terbaca. Teks halaman tidak pernah dicatat.
    """
    low = (text or "").lower()
    if any(hint in low for hint in WAITLIST_HINTS):
        return ("terblokir-wilayah",
                "Halaman muse.ai menampilkan waitlist wilayah.", None)
    if any(hint in low for hint in LOGIN_HINTS):
        return ("belum-login",
                "Slot menampilkan halaman login; belum ada sesi masuk.",
                None)
    kuota = {}
    extra = re.search(
        r"(\d+(?:[.,]\d+)?)\s*([bmk])\s*(?:tokens?|token)\b[^.\n]{0,40}"
        r"(?:left|sisa|remaining|tersisa)", low)
    if extra:
        amount = float(extra.group(1).replace(",", "."))
        factor = {"B": 1_000_000_000, "M": 1_000_000, "K": 1_000}[
            extra.group(2).upper()]
        kuota["tambahan_token"] = int(amount * factor)
        kuota["tambahan_label"] = f"{extra.group(1)}{extra.group(2).upper()} token"
    usage = re.search(
        r"(\d+(?:[.,]\d+)?)%\s*(?:of|dari)\s+[^.\n]{0,40}"
        r"(?:limit|batas|quota|kuota)", low)
    if usage:
        kuota["paket_persen_sisa"] = round(
            100 - float(usage.group(1).replace(",", ".")), 1)
        kuota["paket_label"] = "Batas pemakaian"
    if kuota:
        kuota["sumber"] = "Halaman muse.ai slot (mode teks CDP)"
        return "terbaca", None, kuota
    return ("belum-terbaca",
            "Halaman terbuka tetapi angka kuota tidak ditemukan dengan "
            "konteks yang jelas.", None)


def read_slot_quota(cdp_base):
    """Baca slot yang SUDAH terbuka di CDP; tidak membuka profil baru."""
    try:
        with urllib.request.urlopen(cdp_base.rstrip("/") + "/json/list",
                                    timeout=8) as resp:
            targets = json.load(resp)
    except Exception as exc:  # noqa: BLE001 - dilaporkan apa adanya
        return ("tidak-terjangkau",
                f"CDP slot tidak terjangkau ({type(exc).__name__}).", None)
    page = next((t for t in targets
                 if t.get("type") == "page"
                 and "muse.ai" in (t.get("url") or "")
                 and t.get("webSocketDebuggerUrl")), None)
    if not page:
        return ("belum-terbaca",
                "Tidak ada tab muse.ai yang terbuka di slot ini.", None)
    try:
        raw = cdp_evaluate(page["webSocketDebuggerUrl"], PAGE_TEXT_JS)
        info = json.loads(raw or "{}")
    except Exception as exc:  # noqa: BLE001
        return ("belum-terbaca",
                f"Gagal membaca teks halaman slot ({type(exc).__name__}).",
                None)
    return classify_page(info.get("text", ""))


# ---- Tulis metadata ----

def apply_updates(doc, updates, seed):
    workspace = doc.get("workspace") if isinstance(
        doc.get("workspace"), dict) else {}
    accounts = workspace.get("accounts") if isinstance(
        workspace.get("accounts"), list) else []
    if seed:
        accounts = merge_seed(accounts)
    by_id = {a.get("id"): a for a in accounts if isinstance(a, dict)}
    for account_id, patch in updates.items():
        entry = by_id.get(account_id)
        if entry is None:
            entry = {"id": account_id, "nama": account_id,
                     "jenis": "slot", "host": None, "bridge_member": None}
            accounts.append(entry)
            by_id[account_id] = entry
        entry.update(patch)
    workspace["accounts"] = accounts
    workspace.setdefault("tasks", [])
    workspace.setdefault("groups", [])
    workspace["diperbarui_pada"] = now_iso()
    doc["workspace"] = workspace
    return doc


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", action="store_true",
                        help="tambahkan akun dikenal yang belum ada")
    parser.add_argument("--source", choices=["muse", "slot"],
                        help="sumber bacaan kuota")
    parser.add_argument("--account", help="id akun untuk --source slot")
    parser.add_argument("--cdp", help="base URL CDP slot, mis. "
                                      "http://127.0.0.1:9223")
    parser.add_argument("--apply", action="store_true",
                        help="tulis ke Supabase (bawaan: dry-run)")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        return self_test()

    updates = {}
    if args.source == "muse":
        kuota, error = read_muse_quota()
        if kuota:
            updates["agen-muse"] = {
                "status": "terbaca", "alasan": None, "kuota": kuota,
                "dibaca_pada": now_iso(), "terakhir_aktif": now_iso(),
            }
            print("Kuota Muse terbaca:", json.dumps(kuota, ensure_ascii=False))
        else:
            print("Kuota Muse belum terbaca:", error)
    elif args.source == "slot":
        if not args.account or not args.cdp:
            parser.error("--source slot perlu --account dan --cdp")
        if args.account == "slot-muse-1":
            raise SystemExit(
                "Slot Muse-1 adalah profil pantauan WA Bisnis 2856; "
                "tidak disentuh untuk kuota.")
        status, alasan, kuota = read_slot_quota(args.cdp)
        patch = {"status": status, "alasan": alasan}
        if kuota:
            patch.update({"kuota": kuota, "dibaca_pada": now_iso(),
                          "terakhir_aktif": now_iso()})
        updates[args.account] = patch
        print(f"Slot {args.account}: status={status}"
              + (f" kuota={json.dumps(kuota, ensure_ascii=False)}"
                 if kuota else f" alasan={alasan}"))

    conf = load_conf()
    doc = fetch_doc(conf)
    planned = apply_updates(json.loads(json.dumps(doc)), updates, args.seed)
    print("Rencana workspace.accounts:")
    for account in planned["workspace"]["accounts"]:
        print(" -", account.get("id"), "|", account.get("status"),
              "| kuota:", "ada" if account.get("kuota") else "belum",
              "| dibaca:", account.get("dibaca_pada"))

    if not args.apply:
        print("DRY-RUN: tidak ada yang ditulis. Tambahkan --apply untuk "
              "menulis metadata ke Supabase.")
        return 0

    before = fetch_doc(conf)
    path = backup_doc(before)
    print("Cadangan dokumen privat:", path)
    # Terapkan ke bacaan terbaru tepat sebelum tulis agar pesan/anggota
    # yang baru masuk tidak tertimpa.
    latest = fetch_doc(conf)
    merged = apply_updates(latest, updates, args.seed)
    members_before = sorted(m.get("name") for m in latest.get("members", []))
    ids_before = {m.get("id") for m in latest.get("messages", [])}
    seq_before = latest.get("seq", 0)
    post_doc(conf, merged)

    after = fetch_doc(conf)
    members_after = sorted(m.get("name") for m in after.get("members", []))
    ids_after = {m.get("id") for m in after.get("messages", [])}
    assert members_after == members_before, "Anggota berubah saat menulis!"
    assert ids_before <= ids_after, "Ada pesan hilang saat menulis!"
    assert after.get("seq", 0) >= seq_before, "Seq mundur saat menulis!"
    written = {a.get("id"): a for a in
               after.get("workspace", {}).get("accounts", [])}
    for account_id, patch in updates.items():
        assert written[account_id]["status"] == patch["status"]
    print("Terverifikasi: workspace tertulis, anggota/pesan/seq utuh "
          f"(seq {seq_before} -> {after.get('seq')}, "
          f"pesan {len(ids_before)} -> {len(ids_after)}).")
    return 0


def self_test():
    sample = ("The user does not have a subscription.\n"
              "Usage: 40% of free weekly limit.\n"
              "Weekly limit resets Dec 21 at 10:36 AM WIB\n"
              "Additional tokens: 3% used (29B tokens left)\n")
    kuota = parse_subscription(
        sample, now=datetime.datetime(2026, 12, 16, 19, 0, tzinfo=WIB))
    assert kuota["paket_persen_sisa"] == 60.0, kuota
    assert kuota["tambahan_token"] == 29_000_000_000, kuota
    assert kuota["reset_pada"] == "2026-12-21T03:36:00Z", kuota

    status, _, found = classify_page(
        "Join the waitlist. Muse isn't available in your country yet.")
    assert status == "terblokir-wilayah" and found is None
    status, _, found = classify_page("Login atau buat akun")
    assert status == "belum-login" and found is None
    status, _, found = classify_page(
        "Usage 40% of weekly limit. Additional 29B tokens left.")
    assert status == "terbaca" and found["tambahan_token"] == 29_000_000_000
    status, _, found = classify_page("Halo, ada yang bisa dibantu?")
    assert status == "belum-terbaca" and found is None

    seeded = merge_seed([])
    assert len(seeded) == 6
    assert all("token" not in a and "cookie" not in a for a in seeded)
    print("Self-test lulus: parser langganan, klasifikasi halaman, seed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
