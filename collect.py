"""Collect publicly available SoundCloud catalog metrics, never private insights."""
import base64
import json
import os
import pathlib
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

API_HOST = "api.soundcloud.com"
TOKEN_URL = "https://secure.soundcloud.com/oauth/token"
PROFILE_URL = "https://soundcloud.com/theyfwnate"
ACCEPT = "application/json; charset=utf-8"


class SyncError(Exception):
    """A failure that can safely be reported in public Actions logs."""


def is_api_url(url):
    parsed = urllib.parse.urlsplit(url)
    return parsed.scheme == "https" and parsed.netloc == API_HOST


class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Resolve can redirect within the API. Never forward credentials to
        # another host or follow any redirects from the token endpoint.
        if req.get_method() != "GET" or not (
            is_api_url(req.full_url) and is_api_url(newurl)
        ):
            raise SyncError("SoundCloud returned an unexpected redirect.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def get_json(opener, request, stage):
    try:
        with opener.open(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        code = exc.code
        exc.close()
        if stage == "authentication" and code in (400, 401, 403):
            raise SyncError(
                f"SoundCloud rejected the app credentials (HTTP {code}). "
                "Check that SOUNDCLOUD_CLIENT_ID and SOUNDCLOUD_CLIENT_SECRET "
                "match the same registered SoundCloud app. No retry was attempted."
            ) from None
        if code == 429:
            raise SyncError(f"SoundCloud rate limited {stage} (HTTP 429). No retry was attempted.") from None
        raise SyncError(f"SoundCloud {stage} failed (HTTP {code}).") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise SyncError(f"Could not reach SoundCloud during {stage}.") from None
    except (UnicodeError, ValueError):
        raise SyncError(f"SoundCloud returned invalid JSON during {stage}.") from None


def app_token(opener, env):
    names = ("SOUNDCLOUD_CLIENT_ID", "SOUNDCLOUD_CLIENT_SECRET")
    values = [env.get(name, "").strip() for name in names]
    missing = [name for name, value in zip(names, values) if not value]
    if missing:
        raise SyncError("Missing GitHub Actions secret(s): " + ", ".join(missing))
    basic = base64.b64encode(":".join(values).encode()).decode("ascii")
    payload = get_json(opener, urllib.request.Request(
        TOKEN_URL, data=b"grant_type=client_credentials",
        headers={"Authorization": "Basic " + basic,
                 "Content-Type": "application/x-www-form-urlencoded",
                 "Accept": ACCEPT},
    ), "authentication")
    token = payload.get("access_token") if isinstance(payload, dict) else None
    if not isinstance(token, str) or not token or any(c.isspace() for c in token):
        raise SyncError("SoundCloud did not return a usable access token.")
    return token


def snapshot(opener, token, previous, timestamp):
    def api(url, stage):
        if not is_api_url(url):
            raise SyncError("SoundCloud returned an unexpected API URL.")
        return get_json(opener, urllib.request.Request(
            url, headers={"Authorization": "OAuth " + token, "Accept": ACCEPT},
        ), stage)

    root = "https://" + API_HOST
    user = api(root + "/resolve?" + urllib.parse.urlencode({"url": PROFILE_URL}), "profile lookup")
    if not isinstance(user, dict) or not isinstance(user.get("urn"), str) or not user["urn"]:
        raise SyncError("SoundCloud did not return a valid profile identifier.")
    url = root + "/users/" + urllib.parse.quote(user["urn"], safe="") + "/tracks?linked_partitioning=true&limit=200"
    tracks = []
    visited = set()
    while url:
        if not isinstance(url, str) or url in visited:
            raise SyncError("SoundCloud returned invalid catalog pagination.")
        visited.add(url)
        page = api(url, "catalog lookup")
        if not isinstance(page, dict) or not isinstance(page.get("collection"), list):
            raise SyncError("SoundCloud returned an invalid catalog page.")
        for track in page["collection"]:
            if not isinstance(track, dict) or not isinstance(track.get("title"), str):
                raise SyncError("SoundCloud returned an invalid catalog track.")
            likes = track.get("likes_count")
            tracks.append(dict(title=track["title"], plays=count(track.get("playback_count")),
                               likes=count(likes if likes is not None else track.get("favoritings_count")),
                               comments=count(track.get("comment_count")),
                               reposts=count(track.get("reposts_count"))))
        url = page.get("next_href")

    result = dict(t=timestamp, followers=count(user.get("followers_count")),
                  tracks=sorted(tracks, key=lambda row: row["plays"] or 0, reverse=True))
    for key in ("plays", "likes", "comments", "reposts"):
        values = [row[key] for row in tracks]
        result[key] = None if None in values else sum(values)
    history = previous.get("history", []) if isinstance(previous, dict) else []
    if not isinstance(history, list):
        raise SyncError("The existing snapshot has invalid history; it was not overwritten.")
    result["history"] = (history + [dict(t=timestamp, plays=result["plays"])])[-10000:]
    return result


def count(value):
    return value if type(value) is int and value >= 0 else None


def collect(path, env, opener, timestamp):
    previous = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    token = app_token(opener, env)
    result = snapshot(opener, token, previous, timestamp)
    name = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                         prefix=".stats-", delete=False) as out:
            name = out.name
            json.dump(result, out)
            out.write("\n")
        os.replace(name, path)
    finally:
        if name is not None:
            pathlib.Path(name).unlink(missing_ok=True)


def main():
    try:
        collect(pathlib.Path("stats.json"), os.environ,
                urllib.request.build_opener(SafeRedirect()), int(time.time() * 1000))
    except SyncError as exc:
        raise SystemExit(f"SoundCloud sync: {exc}") from None
    except (OSError, ValueError):
        raise SystemExit("SoundCloud sync could not read or write the local stats snapshot.") from None


if __name__ == "__main__":
    main()
