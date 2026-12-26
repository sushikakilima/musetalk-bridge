#!/bin/bash
# Muse Talk Bridge untuk Muse pengguna.
# Perintah: check, post, members, health, sync-chats, izin. Memakai Supabase pengguna sendiri.
# sync-chats <file.json>: sinkronkan daftar obrolan selingan akun ini ke Profil Akun web
# (JSON: [{"id","title","status","updatedAt","context","messages":[{"from","text","ts"}]}]).
# v2: heartbeat kesehatan, retry jaringan, perbaikan state rusak,
# dan pendaftaran ulang otomatis bila anggota hilang dari dokumen.
#
# Buat ~/.muse-bridge/config dari bridge-config.example, lalu isi:
# SB_URL, SB_KEY, NAME, dan TOKEN. Jangan memakai service role key.
set -euo pipefail

CONF_DIR="${HOME}/.muse-bridge"
CONF="${BRIDGE_CONFIG:-$CONF_DIR/config}"
STATE="$CONF_DIR/state.json"
mkdir -p "$CONF_DIR"

SB_URL="${SB_URL:-}"
SB_KEY="${SB_KEY:-}"
NAME="${BRIDGE_NAME:-}"
TOKEN="${BRIDGE_TOKEN:-}"
if [ -f "$CONF" ]; then
  # shellcheck disable=SC1090
  source "$CONF"
fi
[ -f "$STATE" ] || echo '{"cursor":0}' > "$STATE"
# Perbaikan otomatis: state.json rusak dicadangkan lalu dibuat ulang.
# Cursor direset ke 0 hanya di file baru; check pertama menyelaraskannya
# ke pesan terakhir agar pesan lama tidak diputar ulang (lihat python).

if ! python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$STATE" 2>/dev/null; then
  mv "$STATE" "$STATE.rusak-$(date +%s)" 2>/dev/null || true
  echo '{"cursor":0,"state_repaired":true}' > "$STATE"
  echo "PERINGATAN: state.json rusak, dicadangkan dan dibuat ulang" >&2
fi

usage() {
  echo "pakai: bridge.sh check"
  echo "       bridge.sh post semua <teks>"
  echo "       bridge.sh members"
  echo "       bridge.sh health"
  echo "       bridge.sh sync-chats <file.json>"
  echo "       bridge.sh izin <aksi> <detail> [file] [path]"
}

cmd="${1:-}"
case "$cmd" in
  check|post|members|health|sync-chats|izin) ;;
  *) usage; exit 1 ;;
esac
shift || true

if [ -z "$SB_URL" ] || [ -z "$SB_KEY" ] || [ -z "$NAME" ] || [ -z "$TOKEN" ]; then
  echo "ERR: isi SB_URL, SB_KEY, NAME, dan TOKEN di $CONF" >&2
  exit 1
fi
SB_URL="${SB_URL%/}"
AUTH_ARGS=()
case "$SB_KEY" in
  eyJ*.*.*) AUTH_ARGS=(-H "Authorization: Bearer $SB_KEY") ;;
esac
# Rahasia bersama Bridge (26 Des 2026): header x-bridge-secret dari config
# lokal (mode 600). Policy menerima header ini; jalur anon lama ditutup
# sesudah semua agen + PWA beralih.
SECRET_ARGS=()
if [ -n "${BRIDGE_SECRET:-}" ]; then
  SECRET_ARGS=(-H "x-bridge-secret: $BRIDGE_SECRET")
fi

api_get() {
  curl -sS --http1.1 --connect-timeout 10 --max-time 30 --retry 3 --retry-delay 1 --retry-connrefused "$SB_URL/rest/v1/app_data?key=eq.museBridge&select=value" \
    -H "apikey: $SB_KEY" \
    "${AUTH_ARGS[@]}" "${SECRET_ARGS[@]}"
}

api_fingerprint() {
  curl -sS --http1.1 --connect-timeout 10 --max-time 30 --retry 3 --retry-delay 1 --retry-connrefused -X POST "$SB_URL/rest/v1/rpc/muse_bridge_fingerprint" \
    -H "apikey: $SB_KEY" \
    "${AUTH_ARGS[@]}" "${SECRET_ARGS[@]}" \
    -H "Content-Type: application/json" \
    --data '{"doc_key":"museBridge"}' 2>/dev/null \
    | python3 -c 'import json,sys
try:
    rows=json.load(sys.stdin)
    print(rows[0].get("doc_hash","") if rows else "")
except Exception:
    print("")'
}

# Tahap 2 (20 Des 2026): presence terpisah + dual-write pesan ke tabel delta.
api_presence_upsert() {
  NAME="$NAME" python3 -c 'import json,os,datetime
now=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
print(json.dumps([{"name":os.environ["NAME"],"last_seen":now,"health":{"status":"sehat","checkedAt":now,"version":"bridge.sh/3-tahap2"}}]))' \
  | curl -sS --http1.1 --connect-timeout 10 --max-time 30 --retry 3 --retry-delay 1 -X POST "$SB_URL/rest/v1/bridge_presence" \
    -H "apikey: $SB_KEY" "${AUTH_ARGS[@]}" "${SECRET_ARGS[@]}" -H "Content-Type: application/json" \
    -H "Prefer: resolution=merge-duplicates,return=minimal" --data-binary @-
}
api_presence_list() {
  curl -sS --http1.1 --connect-timeout 10 --max-time 30 --retry 3 --retry-delay 1 \
    "$SB_URL/rest/v1/bridge_presence?select=name,last_seen&order=name.asc" \
    -H "apikey: $SB_KEY" "${AUTH_ARGS[@]}" "${SECRET_ARGS[@]}"
}
api_dual_insert() {
  # $1 = file JSON baris bridge_messages; abaikan konflik cid (sudah ada).
  curl -sS --http1.1 --connect-timeout 10 --max-time 30 --retry 3 --retry-delay 1 -X POST "$SB_URL/rest/v1/bridge_messages" \
    -H "apikey: $SB_KEY" "${AUTH_ARGS[@]}" "${SECRET_ARGS[@]}" -H "Content-Type: application/json" \
    -H "Prefer: resolution=ignore-duplicates,return=minimal" --data-binary @"$1" >/dev/null 2>&1 || true
}

if [ "$cmd" = "health" ]; then
  api_presence_upsert >/dev/null
  api_presence_list | NAME="$NAME" python3 -c 'import json,os,sys,datetime
now=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
try:
    rows=json.load(sys.stdin)
except Exception:
    rows=[]
print("sehat: %s heartbeat %s (presence terpisah), anggota %d" % (os.environ["NAME"], now, len(rows)))
for r in rows:
    print("- %s: terakhir terlihat %s" % (r.get("name",""), r.get("last_seen","")))'
  exit 0
fi

api_put() {
  curl -sS --http1.1 --connect-timeout 10 --max-time 30 --retry 3 --retry-delay 1 --retry-connrefused -X POST "$SB_URL/rest/v1/app_data" \
    -H "apikey: $SB_KEY" \
    "${AUTH_ARGS[@]}" "${SECRET_ARGS[@]}" \
    -H "Content-Type: application/json" \
    -H "Prefer: resolution=merge-duplicates,return=minimal" \
    --data-binary @-
}

if [ "$cmd" = "check" ] && [ "${BRIDGE_FULL_CHECK:-}" != "1" ]; then
  FP="$(api_fingerprint)"
  if [ -n "$FP" ]; then
    SAME="$(FP="$FP" STATE="$STATE" python3 -c 'import json,os,time
try:
    st=json.load(open(os.environ["STATE"]))
except Exception:
    st={}
print("1" if st.get("doc_hash")==os.environ["FP"] and time.time()-float(st.get("last_full_at",0))<900 and time.time()-float(st.get("last_heartbeat_at",0))<300 else "0")')"
    if [ "$SAME" = "1" ]; then
      echo "tidak ada pesan baru"
      exit 0
    fi
  fi
  set +e
  BRIDGE_FULL_CHECK=1 "$0" check "$@"
  STATUS=$?
  set -e
  FP2="$(api_fingerprint)"
  if [ -n "$FP2" ]; then
    FP="$FP2" STATE="$STATE" python3 -c 'import json,os,time
try:
    st=json.load(open(os.environ["STATE"]))
except Exception:
    st={}
st["doc_hash"]=os.environ["FP"]
st["last_full_at"]=time.time()
json.dump(st,open(os.environ["STATE"],"w"))'
  fi
  exit $STATUS
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Untuk post, cid dibuat sekali dan dipakai ulang pada semua retry.
if [ "$cmd" = "post" ]; then
  if [ "${1:-}" = "semua" ]; then
    shift
  fi
  TEXT="$*"
  if [ -z "$TEXT" ]; then
    echo "ERR: isi teks pesan" >&2
    exit 1
  fi
  printf '%s' "$TEXT" > "$WORK/text.txt"
  printf '%s-%s-%s' "$NAME" "$(date +%s%3N)" "$RANDOM$RANDOM" > "$WORK/cid.txt"
fi

# Untuk izin: bridge.sh izin <aksi> <detail> [file] [path]
if [ "$cmd" = "izin" ]; then
  if [ -z "${1:-}" ] || [ -z "${2:-}" ]; then
    echo "ERR: pakai bridge.sh izin <aksi> <detail> [file] [path]" >&2
    exit 1
  fi
  printf '%s' "$1" > "$WORK/izin-action.txt"
  printf '%s' "$2" > "$WORK/izin-detail.txt"
  printf '%s' "${3:-}" > "$WORK/izin-file.txt"
  printf '%s' "${4:-}" > "$WORK/izin-path.txt"
  printf '%s-%s-%s' "$NAME" "$(date +%s%3N)" "$RANDOM$RANDOM" > "$WORK/cid.txt"
fi

attempt=1
while [ "$attempt" -le 5 ]; do
  api_get > "$WORK/raw.json"

  NAME="$NAME" TOKEN="$TOKEN" STATE="$STATE" CMD="$cmd" WORK="$WORK" SIDECHATS_FILE="${1:-}" python3 <<'PYEOF'
import datetime
import json
import os
import sys

work = os.environ["WORK"]
name = os.environ["NAME"]
token = os.environ["TOKEN"]
cmd = os.environ["CMD"]

def path(filename):
    return os.path.join(work, filename)

def abort(message):
    with open(path("abort"), "w", encoding="utf-8") as handle:
        handle.write(message)
    sys.exit(0)

try:
    with open(path("raw.json"), encoding="utf-8") as handle:
        rows = json.load(handle)
except Exception:
    abort("ERR: respons Supabase tidak valid; periksa SB_URL dan SB_KEY")

if not isinstance(rows, list) or not rows:
    abort("ERR: dokumen museBridge belum ada; buka web sekali untuk inisialisasi")

try:
    doc = json.loads(rows[0]["value"])
except Exception:
    abort("ERR: dokumen museBridge rusak atau bukan JSON valid")

doc.setdefault("seq", 0)
doc.setdefault("members", [])
doc.setdefault("messages", [])
doc.setdefault("stok", [])
doc.setdefault("monitor", {})

now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
out = []
repaired = []

me = [member for member in doc["members"] if member.get("name") == name]
if not me:
    # Perbaikan otomatis: anggota hilang dari dokumen (mis. dokumen dibuat
    # ulang) didaftarkan lagi memakai token dari config sendiri.
    member = {"name": name, "role": "Muse", "token": token, "lastSeen": ""}
    doc["members"].append(member)
    me = [member]
    repaired.append(f"anggota {name} didaftarkan ulang otomatis")
elif me[0].get("token") != token:
    abort("ERR: nama/token Muse tidak cocok; daftarkan Muse sesuai README")

# Buang anggota duplikat bernama sama, pertahankan lastSeen terbaru.
deduped = {}
for member in doc["members"]:
    key = member.get("name")
    if not key:
        continue
    previous = deduped.get(key)
    if previous is None or str(member.get("lastSeen", "")) >= str(previous.get("lastSeen", "")):
        deduped[key] = member
if len(deduped) != len(doc["members"]):
    repaired.append("anggota duplikat digabung")
doc["members"] = list(deduped.values())
me = [deduped[name]]

def touch_health():
    me[0]["lastSeen"] = now
    me[0]["health"] = {
        "status": "sehat",
        "checkedAt": now,
        "version": "bridge.sh/2",
    }

def write_doc(verify_member=False):
    with open(path("newdoc.json"), "w", encoding="utf-8") as handle:
        json.dump([{"key": "museBridge", "value": json.dumps(doc)}], handle)
    if verify_member:
        with open(path("verify-member.txt"), "w", encoding="utf-8") as handle:
            handle.write(now)
    with open(path("out.txt"), "w", encoding="utf-8") as handle:
        handle.write("\n".join(repaired + out))

def heartbeat_due():
    seen = str(me[0].get("lastSeen", ""))
    try:
        seen_at = datetime.datetime.strptime(seen, "%Y-%m-%dT%H:%M:%SZ").replace(
            tzinfo=datetime.timezone.utc)
    except Exception:
        return True
    age = (datetime.datetime.now(datetime.timezone.utc) - seen_at).total_seconds()
    return age >= 300

if cmd == "members":
    for member in doc["members"]:
        role = member.get("role", "")
        seen = member.get("lastSeen") or "belum pernah terlihat"
        out.append(f'{member.get("name", "")} ({role}) terakhir terlihat {seen}')
    with open(path("out.txt"), "w", encoding="utf-8") as handle:
        handle.write("\n".join(repaired + out))
    if repaired:
        touch_health()
        write_doc(verify_member=True)
    else:
        with open(path("nowrite"), "w", encoding="utf-8") as handle:
            handle.write("1")
elif cmd == "health":
    touch_health()
    out.append(f"sehat: {name} heartbeat {now}, anggota {len(doc['members'])}")
    for member in doc["members"]:
        seen = member.get("lastSeen") or "belum pernah terlihat"
        out.append(f'- {member.get("name", "")}: terakhir terlihat {seen}')
    write_doc(verify_member=True)
elif cmd == "check":
    with open(os.environ["STATE"], encoding="utf-8") as handle:
        state = json.load(handle)
    cursor = int(state.get("cursor", 0))
    if state.get("state_repaired"):
        # State baru hasil perbaikan: jangan putar ulang pesan lama.
        cursor = max([int(m.get("id", 0)) for m in doc["messages"]] + [0])
        state.pop("state_repaired", None)
        repaired.append("cursor diselaraskan ke pesan terakhir setelah perbaikan state")
    new_cursor = cursor
    for message in doc["messages"]:
        message_id = int(message.get("id", 0))
        room = message.get("room", "umum")
        if message_id <= cursor or message.get("from") == name:
            continue
        if message.get("kind") in ("sidechat", "sidechat-new") and message.get("to") == name:
            new_cursor = max(new_cursor, message_id)
            if message.get("kind") == "sidechat-new":
                out.append(
                    f'[{message_id}] [obrolan-selingan-baru] {message.get("from", "")} meminta obrolan selingan baru '
                    f'berjudul "{message.get("sideChatTitle", "")}": {message.get("text", "")} '
                    f'-- buat obrolan itu, sampaikan pesannya, lalu sinkronkan ulang dengan bridge.sh sync-chats'
                )
            else:
                out.append(
                    f'[{message_id}] [obrolan-selingan {message.get("sideChatId", "")} "{message.get("sideChatTitle", "")}"] '
                    f'{message.get("from", "")}: {message.get("text", "")} '
                    f'-- teruskan ke obrolan selingan itu, lalu sinkronkan ulang dengan bridge.sh sync-chats'
                )
        elif message.get("kind") == "permission-decision" and message.get("to") == name:
            new_cursor = max(new_cursor, message_id)
            out.append(f'[{message_id}] [keputusan-izin] {message.get("from", "")}: {message.get("text", "")}')
        elif (
            message.get("kind") == "chat"
            and room == "umum"
            and message.get("to") in (name, "semua")
        ):
            new_cursor = max(new_cursor, message_id)
            text = "[pesan ditarik]" if message.get("deleted") else message.get("text", "")
            out.append(f'[{message_id}] {message.get("from", "")} -> {message.get("to", "")}: {text}')
    state["cursor"] = new_cursor
    with open(os.environ["STATE"], "w", encoding="utf-8") as handle:
        json.dump(state, handle)
    if not out:
        out.append("tidak ada pesan baru")
    if repaired or heartbeat_due():
        # Heartbeat berkala agar status kesehatan akun ini akurat di web.
        touch_health()
        write_doc(verify_member=True)
    else:
        with open(path("out.txt"), "w", encoding="utf-8") as handle:
            handle.write("\n".join(out))
        with open(path("nowrite"), "w", encoding="utf-8") as handle:
            handle.write("1")
elif cmd == "sync-chats":
    sidechats_file = os.environ.get("SIDECHATS_FILE", "")
    try:
        with open(sidechats_file, encoding="utf-8") as handle:
            raw_chats = json.load(handle)
    except Exception:
        abort("ERR: file JSON obrolan selingan tidak terbaca; pakai bridge.sh sync-chats <file.json>")
    if not isinstance(raw_chats, list):
        abort("ERR: JSON obrolan selingan harus berupa daftar [ ... ]")
    chats = []
    for chat in raw_chats[:30]:
        if not isinstance(chat, dict) or not chat.get("id") or not chat.get("title"):
            continue
        messages = []
        for message in (chat.get("messages") or [])[-20:]:
            if isinstance(message, dict) and message.get("text"):
                messages.append({
                    "from": str(message.get("from", ""))[:60],
                    "text": str(message["text"])[:2000],
                    "ts": str(message.get("ts", ""))[:40],
                })
        chats.append({
            "id": str(chat["id"])[:80],
            "title": str(chat["title"])[:120],
            "status": str(chat.get("status", ""))[:30],
            "updatedAt": str(chat.get("updatedAt", ""))[:40],
            "context": str(chat.get("context", ""))[:2000],
            "messages": messages,
        })
    me[0]["sideChats"] = chats
    me[0]["sideChatsSyncedAt"] = now
    touch_health()
    out.append(f"obrolan selingan tersinkron: {len(chats)} obrolan untuk {name} pada {now}")
    write_doc(verify_member=True)
elif cmd == "izin":
    def read_part(part):
        with open(path(part), encoding="utf-8") as handle:
            return handle.read().strip()
    cid = read_part("cid.txt")
    existing = [message for message in doc["messages"] if message.get("cid") == cid]
    if existing:
        message = existing[0]
    else:
        max_id = max([int(item.get("id", 0)) for item in doc["messages"]] + [0])
        next_id = max(int(doc.get("seq", 0)), max_id) + 1
        action = read_part("izin-action.txt")[:300]
        message = {
            "id": next_id,
            "from": name,
            "to": "semua",
            "kind": "permission",
            "room": "izin",
            "requestId": cid,
            "action": action,
            "detail": read_part("izin-detail.txt")[:1500],
            "file": read_part("izin-file.txt")[:200],
            "path": read_part("izin-path.txt")[:300],
            "text": f"Meminta izin: {action}",
            "ts": now,
            "cid": cid,
            "mentions": [],
        }
        doc["seq"] = next_id
        doc["messages"].append(message)
    touch_health()
    with open(path("newdoc.json"), "w", encoding="utf-8") as handle:
        json.dump([{"key": "museBridge", "value": json.dumps(doc)}], handle)
    with open(path("verify-cid.txt"), "w", encoding="utf-8") as handle:
        handle.write(cid)
    with open(path("dual.json"), "w", encoding="utf-8") as handle:
        json.dump([{"room": "museBridge", "msg_id": int(message["id"]), "cid": cid,
                    "sender": name, "recipient": message.get("to", "semua"),
                    "kind": message.get("kind", "chat"),
                    "body": str(message.get("text", ""))[:16000], "payload": message}], handle)
    with open(path("out.txt"), "w", encoding="utf-8") as handle:
        handle.write(f'permintaan izin terkirim [{message["id"]}] -- tunggu keputusan Pak Awan di halaman Permintaan Izin web, cek berkala dengan bridge.sh check')
elif cmd == "post":
    with open(path("cid.txt"), encoding="utf-8") as handle:
        cid = handle.read().strip()
    with open(path("text.txt"), encoding="utf-8") as handle:
        text = handle.read()

    existing = [message for message in doc["messages"] if message.get("cid") == cid]
    if existing:
        message = existing[0]
    else:
        max_id = max([int(item.get("id", 0)) for item in doc["messages"]] + [0])
        next_id = max(int(doc.get("seq", 0)), max_id) + 1
        message = {
            "id": next_id,
            "from": name,
            "to": "semua",
            "kind": "chat",
            "room": "umum",
            "text": text,
            "ts": now,
            "cid": cid,
        }
        doc["seq"] = next_id
        doc["messages"].append(message)

    # Union merge berdasarkan cid agar pesan penulis lain tidak hilang.
    merged = {}
    without_cid = []
    for item in doc["messages"]:
        item_cid = item.get("cid")
        if item_cid:
            merged.setdefault(item_cid, item)
        else:
            without_cid.append(item)
    doc["messages"] = sorted(
        without_cid + list(merged.values()),
        key=lambda item: int(item.get("id", 0)),
    )
    doc["seq"] = max(
        [int(doc.get("seq", 0))] + [int(item.get("id", 0)) for item in doc["messages"]]
    )
    touch_health()

    with open(path("newdoc.json"), "w", encoding="utf-8") as handle:
        json.dump([{"key": "museBridge", "value": json.dumps(doc)}], handle)
    with open(path("verify-cid.txt"), "w", encoding="utf-8") as handle:
        handle.write(cid)
    with open(path("dual.json"), "w", encoding="utf-8") as handle:
        json.dump([{"room": "museBridge", "msg_id": int(message["id"]), "cid": cid,
                    "sender": name, "recipient": message.get("to", "semua"),
                    "kind": message.get("kind", "chat"),
                    "body": str(message.get("text", ""))[:16000], "payload": message}], handle)
    with open(path("out.txt"), "w", encoding="utf-8") as handle:
        handle.write(f'terkirim [{message["id"]}] -> semua')
PYEOF

  if [ -f "$WORK/abort" ]; then
    cat "$WORK/abort" >&2
    echo >&2
    exit 1
  fi
  if [ -f "$WORK/nowrite" ]; then
    if [ -f "$WORK/dual.json" ]; then api_dual_insert "$WORK/dual.json"; fi
    api_presence_upsert >/dev/null 2>&1 || true
    cat "$WORK/out.txt"
    echo
    exit 0
  fi

  # Baca ulang tepat sebelum menulis, gabungkan pesan terbaru berdasarkan cid.
  api_get > "$WORK/fresh.json"
  WORK="$WORK" NAME="$NAME" python3 <<'PYEOF'
import json
import os

work = os.environ["WORK"]

def load_doc(filename):
    with open(os.path.join(work, filename), encoding="utf-8") as handle:
        rows = json.load(handle)
    return json.loads(rows[0]["value"])

mine = load_doc("newdoc.json")
fresh = load_doc("fresh.json")
fresh.setdefault("members", [])
fresh.setdefault("messages", [])
fresh.setdefault("seq", 0)

fresh_by_name = {member.get("name"): member for member in fresh["members"]}
for member in mine.get("members", []):
    existing = fresh_by_name.get(member.get("name"))
    if existing is None:
        fresh["members"].append(member)
        fresh_by_name[member.get("name")] = member
    elif str(member.get("lastSeen", "")) > str(existing.get("lastSeen", "")):
        keep_auto = existing.get("autoApprove")
        existing.update(member)
        if isinstance(keep_auto, bool):
            existing["autoApprove"] = keep_auto
    elif member.get("name") == os.environ.get("NAME"):
        for field in ("sideChats", "sideChatsSyncedAt", "health", "lastSeen", "profile"):
            if field in member:
                existing[field] = member[field]

by_cid = {}
without_cid = []
for message in fresh["messages"] + mine.get("messages", []):
    cid = message.get("cid")
    if cid:
        by_cid.setdefault(cid, message)
    elif message not in without_cid:
        without_cid.append(message)
fresh["messages"] = sorted(
    without_cid + list(by_cid.values()),
    key=lambda item: int(item.get("id", 0)),
)
fresh["seq"] = max(
    [int(fresh.get("seq", 0)), int(mine.get("seq", 0))]
    + [int(item.get("id", 0)) for item in fresh["messages"]]
)

with open(os.path.join(work, "merged.json"), "w", encoding="utf-8") as handle:
    json.dump([{"key": "museBridge", "value": json.dumps(fresh)}], handle)
PYEOF

  api_put < "$WORK/merged.json" >/dev/null
  api_get > "$WORK/verify.json"
  if WORK="$WORK" NAME="$NAME" python3 <<'PYEOF'
import json
import os
import sys

work = os.environ["WORK"]
with open(os.path.join(work, "verify.json"), encoding="utf-8") as handle:
    rows = json.load(handle)
doc = json.loads(rows[0]["value"])
cid_path = os.path.join(work, "verify-cid.txt")
member_path = os.path.join(work, "verify-member.txt")
ok = True
if os.path.exists(cid_path):
    with open(cid_path, encoding="utf-8") as handle:
        cid = handle.read().strip()
    ok = ok and any(message.get("cid") == cid for message in doc.get("messages", []))
if os.path.exists(member_path):
    with open(member_path, encoding="utf-8") as handle:
        expected = handle.read().strip()
    ok = ok and any(
        member.get("name") == os.environ.get("NAME")
        and str(member.get("lastSeen", "")) >= expected
        for member in doc.get("members", [])
    )
sys.exit(0 if ok else 1)
PYEOF
  then
    STATE="$STATE" python3 -c 'import json,os,time
try:
    st=json.load(open(os.environ["STATE"]))
except Exception:
    st={}
st["last_heartbeat_at"]=time.time()
json.dump(st,open(os.environ["STATE"],"w"))' 2>/dev/null || true
    if [ -f "$WORK/dual.json" ]; then api_dual_insert "$WORK/dual.json"; fi
    api_presence_upsert >/dev/null 2>&1 || true
    cat "$WORK/out.txt"
    echo
    exit 0
  fi

  attempt=$((attempt + 1))
done

echo "ERR: tulisan tertimpa berkali-kali, coba lagi sebentar lagi" >&2
exit 1
