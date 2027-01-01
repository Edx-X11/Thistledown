# A Thistledown bot in Python, with nothing to install.
import json, urllib.error, urllib.request

ADDR = "ADDRESS"
KEY = "KEY_HERE"


def call(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    return urllib.request.urlopen(urllib.request.Request(ADDR + path, data, {"Authorization": "Bearer " + KEY}))


def reply(m, text):
    call("/send", {"channel": m["channel_id"], "text": text, "reply_to": m["id"]})


events = call("/events")
print("Listening. Ctrl and C stops it.")
for line in events:
    if not line.strip():
        continue  # an empty line only means it's still there
    m = json.loads(line)
    try:
        if m["type"] == "ready":
            call("/commands", {"hello": "Say hello", "shout": "Say it louder"})
        elif m["type"] == "command" and m["command"] == "hello":
            reply(m, f"Hello, {m['from']}!")
        elif m["type"] == "command" and m["command"] == "shout":
            reply(m, m["args"].upper() or "WHAT?")
        elif m["type"] == "message" and m["mention"]:
            call("/react", {"message": m["id"], "emoji": "👋"})
    except urllib.error.HTTPError as e:
        print("Thistledown said no:", json.load(e)["error"])
