import unittest
from datetime import timedelta

from episode_graph import build_episode_graph


def post(channel, message, stamp, text):
    return dict(channel_id=channel, message_id=message, published_at=stamp, text=text)


def match(left, right):
    return dict(post_a=left, post_b=right, delta_seconds=0, similarity=1, reasons=["text"])


class EpisodeGraphTests(unittest.TestCase):
    def test_reposts_collapse_and_later_event_counts(self):
        first = post("A", 1, "2026-01-01T23:59:00Z", "Story")
        second = post("B", 1, "2026-01-02T00:00:00Z", "Story")
        repost = match(
            post("A", 2, "2026-01-02T01:00:00Z", "  STORY  "),
            post("B", 2, "2026-01-02T01:00:00Z", "Story"),
        )
        later = match(
            post("A", 3, "2026-01-03T00:00:00Z", "Story"),
            post("B", 3, "2026-01-03T00:00:00Z", "Story"),
        )
        link, = build_episode_graph([later, repost, match(first, second), match(second, first)])
        self.assertEqual((link["source"], link["target"], link["episode_count"]), ("A", "B", 2))
        self.assertEqual(link["dates"], ["2026-01-01", "2026-01-02", "2026-01-03"])
        self.assertEqual(link["episodes"][0]["matches"], [match(first, second), repost])

    def test_shared_post_bridges_different_texts_without_joining_other_channel_pairs(self):
        stamp = "2026-01-01T00:00:00+00:00"
        shared = post("A", 1, stamp, "original")
        inputs = [
            match(shared, post("B", 1, stamp, "paraphrase")),
            match(shared, post("B", 2, stamp, "another paraphrase")),
            match(shared, post("C", 1, stamp, "original")),
            match(shared, post("A", 2, stamp, "original")),
        ]
        first, second = build_episode_graph(inputs, story_window=timedelta(0))
        self.assertEqual((first["target"], second["target"]), ("B", "C"))
        self.assertEqual(first["episode_count"], 1)
        self.assertEqual(len(first["episodes"][0]["matches"]), 2)

    def test_empty_and_naive_timestamp(self):
        self.assertEqual(build_episode_graph([]), [])
        stamp = "2026-01-01T00:00:00"
        with self.assertRaisesRegex(ValueError, "UTC offset"):
            build_episode_graph([match(post("A", 1, stamp, "x"), post("B", 1, stamp, "x"))])


if __name__ == "__main__":
    unittest.main()
