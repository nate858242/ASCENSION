import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from urllib.request import Request

import collect


ENV = {"SOUNDCLOUD_CLIENT_ID": " example ", "SOUNDCLOUD_CLIENT_SECRET": " mock "}
NEXT = "https://api.soundcloud.com/users/soundcloud%3Ausers%3A42/tracks?cursor=test"


def response(payload):
    return io.BytesIO(json.dumps(payload).encode())


class CollectorTests(unittest.TestCase):
    def test_cli_publishes_paginated_catalog_and_preserves_history(self):
        opener = Mock()
        opener.open.side_effect = [
            response({"access_token": "mock-access-token"}),
            response({"urn": "soundcloud:users:42", "followers_count": 12}),
            response({"collection": [{"title": "First", "playback_count": 9,
                                      "likes_count": 2, "comment_count": 1, "reposts_count": 0}],
                      "next_href": NEXT}),
            response({"collection": [{"title": "Second", "playback_count": 17,
                                      "favoritings_count": 3, "reposts_count": 2}],
                      "next_href": None}),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            original_cwd = Path.cwd()
            try:
                os.chdir(tmp)
                Path("stats.json").write_text('{"history":[{"t":5,"plays":20}]}')
                with patch.dict(os.environ, ENV, clear=True), \
                        patch("urllib.request.build_opener", return_value=opener), \
                        patch("time.time", return_value=10), \
                        contextlib.redirect_stdout(io.StringIO()):
                    runpy.run_module("collect", run_name="__main__")
                snapshot = json.loads(Path("stats.json").read_text())
            finally:
                os.chdir(original_cwd)
        self.assertEqual(snapshot["plays"], 26)
        self.assertEqual(snapshot["likes"], 5)
        self.assertIsNone(snapshot["comments"])
        self.assertEqual(snapshot["reposts"], 2)
        self.assertEqual(snapshot["followers"], 12)
        self.assertEqual([row["title"] for row in snapshot["tracks"]], ["Second", "First"])
        self.assertEqual(snapshot["history"], [{"t": 5, "plays": 20}, {"t": 10000, "plays": 26, "likes": 5,
                           "comments": None, "reposts": 2, "followers": 12, "count": 2}])
        token_request, profile, tracks, page_two = [c.args[0] for c in opener.open.call_args_list]
        self.assertEqual(token_request.get_method(), "POST")
        self.assertEqual(token_request.full_url, collect.TOKEN_URL)
        self.assertEqual(token_request.get_header("Authorization"), "Basic ZXhhbXBsZTptb2Nr")
        self.assertEqual(token_request.get_header("Content-type"), "application/x-www-form-urlencoded")
        self.assertEqual(token_request.data, b"grant_type=client_credentials")
        self.assertEqual(profile.get_header("Authorization"), "OAuth mock-access-token")
        self.assertIn("soundcloud%3Ausers%3A42", tracks.full_url)
        self.assertEqual(page_two.full_url, NEXT)

    def test_rejected_app_credentials_do_not_retry_or_overwrite_snapshot(self):
        opener = Mock()
        opener.open.side_effect = HTTPError(collect.TOKEN_URL, 401, "mock", {}, io.BytesIO(b"secret-detail"))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "stats.json")
            before = b'{"history":[]}'
            path.write_bytes(before)
            with self.assertRaisesRegex(collect.SyncError, "rejected the app credentials") as caught:
                collect.collect(path, ENV, opener, 10)
            self.assertEqual(path.read_bytes(), before)
        opener.open.assert_called_once()
        self.assertNotIn("secret-detail", str(caught.exception))

    def test_empty_secret_never_sends_request(self):
        opener = Mock()
        with self.assertRaisesRegex(collect.SyncError, "SOUNDCLOUD_CLIENT_SECRET"):
            collect.app_token(opener, {**ENV, "SOUNDCLOUD_CLIENT_SECRET": " "})
        opener.open.assert_not_called()

    def test_bad_catalog_preserves_snapshot(self):
        opener = Mock()
        opener.open.side_effect = [
            response({"access_token": "token"}),
            response({"urn": "soundcloud:users:42"}),
            response({"collection": "malformed"}),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "stats.json")
            path.write_text('{"history":[]}')
            with self.assertRaisesRegex(collect.SyncError, "invalid catalog page"):
                collect.collect(path, ENV, opener, 10)
            self.assertEqual(path.read_text(), '{"history":[]}')

    def test_redirect_policy_never_forwards_tokens_outside_https_api(self):
        policy = collect.SafeRedirect()
        req = Request("https://api.soundcloud.com/resolve", headers={"Authorization": "OAuth mock"})
        with self.assertRaisesRegex(collect.SyncError, "unexpected redirect"):
            policy.redirect_request(req, None, 302, "", {}, "https://example.invalid/tracks")
        with self.assertRaisesRegex(collect.SyncError, "unexpected redirect"):
            policy.redirect_request(req, None, 302, "", {}, "http://api.soundcloud.com/tracks")
        with self.assertRaisesRegex(collect.SyncError, "unexpected redirect"):
            policy.redirect_request(Request(collect.TOKEN_URL, data=b"x"), None, 302, "", {},
                                    collect.TOKEN_URL)
        moved = policy.redirect_request(req, None, 302, "", {}, "https://api.soundcloud.com/users/42")
        self.assertEqual(moved.get_header("Authorization"), "OAuth mock")

    def test_pagination_cannot_send_token_off_host_or_loop(self):
        for next_url in ("https://example.invalid/tracks",
                         "https://api.soundcloud.com/users/soundcloud%3Ausers%3A42/tracks?linked_partitioning=true&limit=200"):
            with self.subTest(next_url=next_url):
                opener = Mock()
                opener.open.side_effect = [
                    response({"urn": "soundcloud:users:42"}),
                    response({"collection": [], "next_href": next_url}),
                ]
                with self.assertRaises(collect.SyncError):
                    collect.snapshot(opener, "mock", {}, 10)
                self.assertEqual(opener.open.call_count, 2)

    def test_metadata_allowlist_and_history(self):
        opener = Mock()
        row = dict(urn="soundcloud:tracks:123", title="Same", playback_count=5,
                   created_at="2026-01-10T12:01:00Z", artwork_url="https://i1.sndcdn.com/a.jpg?key=test",
                   permalink_url="https://soundcloud.com/theyfwnate/a?test", description="unrelated")
        opener.open.side_effect = [
            response({"urn": "soundcloud:users:42", "followers_count": 3}),
            response({"collection": [row, dict(row, urn="soundcloud:tracks:999"),
                                      dict(row, sharing="private", title="private")]})]
        old = dict(t=1, plays=2, followers=1, tracks=[{"title": "Same", "plays": 2}],
                   history=[{"t": 1, "plays": 2}])
        data = collect.snapshot(opener, "mock", old, 2)
        self.assertEqual(data["history"][0]["followers"], 1)
        self.assertEqual(data["plays"], 10)
        self.assertEqual(data["series"], {"123": [[2, 5]], "999": [[2, 5]]})
        self.assertEqual(data["tracks"][0]["created_at"], "2026-01-10")
        self.assertEqual(data["tracks"][0]["art"], "https://i1.sndcdn.com/a.jpg")
        self.assertNotIn("unrelated", json.dumps(data))
        self.assertNotIn("private", json.dumps(data))
        self.assertIsNone(collect.public_url("https://bad.invalid/a", "art"))

    def test_block_repeated_scheduled_auth_and_rate_limit(self):
        for code in (401, 429):
            with self.subTest(code=code), tempfile.TemporaryDirectory() as tmp:
                path, status = Path(tmp, "stats.json"), Path(tmp, "sync-state.json")
                path.write_text('{"history":[]}')
                opener = Mock()
                opener.open.side_effect = HTTPError(collect.TOKEN_URL, code, "mock", {}, io.BytesIO())
                args = (path, status, {**ENV, "GITHUB_EVENT_NAME": "schedule"}, opener)
                with self.assertRaises(collect.SyncError):
                    collect.run_sync(*args, 500)
                collect.run_sync(*args, 600)
                opener.open.assert_called_once()
                self.assertEqual(path.read_text(), '{"history":[]}')
                self.assertNotIn("mock", status.read_text())

    def test_empty_and_incomplete_catalog_do_not_replace_good_reading(self):
        for rows in ([], [{"title": "A"}]):
            opener = Mock()
            opener.open.side_effect = [
                response({"urn": "soundcloud:users:1"}), response({"collection": rows})]
            with self.assertRaises(collect.SyncError):
                collect.snapshot(opener, "mock", {"t": 1, "plays": 1, "tracks": [{"plays": 1}]}, 2)

    def test_track_sampling_keeps_points_on_new_days(self):
        series = {}
        for t in (1, 2, 3, 86400001, 86400002, 86400003):
            series = collect.track_series({"series": series}, [{"id": "1", "plays": 10}], t)
        self.assertEqual([pt[0] for pt in series["1"]], [1, 3, 86400001, 86400003])
