"""Collect publicly available SoundCloud catalog metrics, never private insights."""
import base64
import datetime
import re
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


class AuthError(SyncError):
    """Stop unattended collection until an explicit, successful manual run."""


class RateLimitError(SyncError):
    """Pause collection after a provider rate limit."""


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
        if code in (401, 403) or (stage == "authentication" and code == 400):
            raise AuthError(
                f"SoundCloud rejected the app credentials (HTTP {code}). "
                "Check that SOUNDCLOUD_CLIENT_ID and SOUNDCLOUD_CLIENT_SECRET "
                "match the same registered SoundCloud app. No retry was attempted."
            ) from None
        if code == 429:
            raise RateLimitError(f"SoundCloud rate limited {stage} (HTTP 429). No retry was attempted.") from None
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
        raise AuthError("Missing GitHub Actions secret(s): " + ", ".join(missing))
    basic = base64.b64encode(":".join(values).encode()).decode("ascii")
    payload = get_json(opener, urllib.request.Request(
        TOKEN_URL, data=b"grant_type=client_credentials",
        headers={"Authorization": "Basic " + basic,
                 "Content-Type": "application/x-www-form-urlencoded",
                 "Accept": ACCEPT},
    ), "authentication")
    token = payload.get("access_token") if isinstance(payload, dict) else None
    if not isinstance(token, str) or not token or any(c.isspace() for c in token):
        raise AuthError("SoundCloud did not return a usable access token.")
    return token


def public_url(value, kind):
    if not isinstance(value, str):
        return None
    try:
        url = urllib.parse.urlsplit(value)
    except ValueError:
        return None
    allowed = (url.netloc in {"soundcloud.com", "www.soundcloud.com"} if kind == "link"
               else re.fullmatch(r"[a-z0-9-]+\.sndcdn\.com", url.netloc))
    if url.scheme != "https" or not allowed or (kind == "link" and len(url.path.strip("/").split("/")) != 2):
        return None
    return f"https://{url.netloc}{url.path}"


def release_date(track):
    for key in ("release_date", "created_at"):
        value = track.get(key)
        if isinstance(value, str):
            try:
                date = datetime.date.fromisoformat(value[:10].replace("/", "-"))
                return {key: date.isoformat()}
            except ValueError:
                pass
    return {}


def track_series(previous, tracks, timestamp):
    # Group by stable API ID. Never match legacy tracks by ambiguous titles.
    series = previous.get("series", {})
    if not isinstance(series, dict):
        raise SyncError("Invalid track history. Existing data preserved.")
    series = dict(series)
    for row in tracks:
        key = row.get("id")
        if not key or row["plays"] is None:
            continue
        points = series.get(key, [])
        if not isinstance(points, list) or any(
            not isinstance(pt, list) or len(pt) != 2 or any(count(i) is None for i in pt)
            for pt in points
        ):
            raise SyncError("Invalid track measurements. Existing data preserved.")
        # Keep first measurement per UTC day plus the most recent reading.
        if len(points) > 1 and points[-2][0] // 86400000 == points[-1][0] // 86400000 == timestamp // 86400000:
            points = points[:-1]
        series[key] = points + [[timestamp, row["plays"]]]
    return series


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
    seen = set()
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
            if track.get("sharing", "public") != "public" or track.get("secret_token"):
                continue
            meta = release_date(track)
            ident = str(track.get("urn") or track.get("id", ""))
            if re.fullmatch(r"(?:soundcloud:tracks:)?[0-9]+", ident):
                key = ident.split(":")[-1]
                if key in seen:
                    raise SyncError("Duplicate catalog ID. Existing data preserved.")
                seen.add(key)
                meta["id"] = key
            for field, source, kind in (("url", "permalink_url", "link"), ("art", "artwork_url", "art")):
                clean = public_url(track.get(source), kind)
                if clean:
                    meta[field] = clean
            likes = track.get("likes_count")
            tracks.append(dict(**meta, title=track["title"], plays=count(track.get("playback_count")),
                               likes=count(likes if likes is not None else track.get("favoritings_count")),
                               comments=count(track.get("comment_count")),
                               reposts=count(track.get("reposts_count"))))
        url = page.get("next_href")

    if not isinstance(previous, dict) or (previous.get("tracks") and not tracks):
        raise SyncError("Empty catalog or invalid previous data. Existing data preserved.")
    if previous.get("t", 0) >= timestamp:
        raise SyncError("Snapshot time did not advance.")
    result = dict(t=timestamp, followers=count(user.get("followers_count")),
                  tracks=sorted(tracks, key=lambda row: row["plays"] or 0, reverse=True))
    for key in ("plays", "likes", "comments", "reposts"):
        values = [row[key] for row in tracks]
        result[key] = None if None in values else sum(values)
    history = previous.get("history", []) if isinstance(previous, dict) else []
    if not isinstance(history, list):
        raise SyncError("The existing snapshot has invalid history; it was not overwritten.")
    if previous.get("plays") is not None and result["plays"] is None:
        raise SyncError("Incomplete catalog play counts. Existing data preserved.")
    if any(not isinstance(pt, dict) or count(pt.get("t")) is None for pt in history):
        raise SyncError("Invalid snapshot history. Existing data preserved.")
    fields = ("t", "plays", "followers", "likes", "comments", "reposts")
    def measurement(data):
        return {**{k: data.get(k) for k in fields}, "count": len(data["tracks"])}
    if previous.get("t") and isinstance(previous.get("tracks"), list):
        if history and history[-1]["t"] == previous["t"]:
            history[-1] = {**measurement(previous), **history[-1]}
        else:
            history.append(measurement(previous))
    result["history"] = history + [measurement(result)]
    result["series"] = track_series(previous, tracks, timestamp)
    result["avatar"] = public_url(user.get("avatar_url"), "art")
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
            json.dump(result, out, separators=(",", ":"))
            out.write("\n")
        os.replace(name, path)
    finally:
        if name is not None:
            pathlib.Path(name).unlink(missing_ok=True)


def run_sync(path, status, env, opener, timestamp):
    state = json.loads(status.read_text()) if status.exists() else {}
    if env.get("GITHUB_EVENT_NAME") != "workflow_dispatch" and state.get("state") == "auth":
        print("Automatic collection paused. Fix credentials and run manually once.")
        return
    if state.get("retryAfter", 0) > timestamp:
        print("SoundCloud cooldown is still active.")
        return
    if env.get("GITHUB_EVENT_NAME") == "schedule" and not path.exists():
        print("Complete an initial manual sync before scheduling.")
        return
    try:
        collect(path, env, opener, timestamp)
    except SyncError as exc:
        failure = {"state": "unavailable", "attempt": timestamp}
        if isinstance(exc, AuthError):
            failure["state"] = "auth"
        if isinstance(exc, RateLimitError):
            failure.update(state="limited", retryAfter=timestamp + 86400000)
        status.write_text(json.dumps(failure) + "\n")
        raise
    status.write_text(json.dumps({"state": "ok", "attempt": timestamp}) + "\n")


def main():
    try:
        run_sync(pathlib.Path("stats.json"), pathlib.Path("sync-state.json"), os.environ,
                 urllib.request.build_opener(SafeRedirect()), int(time.time() * 1000))
    except SyncError as exc:
        raise SystemExit(f"SoundCloud sync: {exc}") from None
    except (OSError, ValueError):
        raise SystemExit("SoundCloud sync could not read or write the local stats snapshot.") from None


if __name__ == "__main__":
    main()
