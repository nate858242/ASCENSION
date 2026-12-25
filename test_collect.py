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
        self.assertEqual(snapshot["history"], [{"t": 5, "plays": 20}, {"t": 10000, "plays": 26}])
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
