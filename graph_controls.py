"""Reproducible synthetic comparison for the episode graph."""

import json
from collections import Counter, defaultdict, deque
from datetime import datetime, timedelta, timezone
from random import Random

from episode_graph import Match, Post, build_episode_graph


WINDOW = timedelta(seconds=60)
START = datetime(2026, 1, 1, tzinfo=timezone.utc)
SCENARIOS = {
    "repeated_sync": ("sync-a", "sync-b"),
    "shared_news": ("news-a", "news-b"),
    "independent": ("independent-a", "independent-b"),
}


def synthetic_posts() -> list[Post]:
    posts = []

    def add(channel, offset, text):
        posts.append(Post(
            channel_id=channel,
            message_id=len(posts) + 1,
            published_at=(START + timedelta(seconds=offset)).isoformat(),
            text=text,
        ))

    for day in range(3):
        offset = day * 86400
        add("sync-a", offset, f"Bulletin {day}")
        add("sync-b", offset + 10, f"Bulletin {day}")
        add("independent-a", offset, f"Road repairs {day}")
        add("independent-b", offset + 10, f"Park opening {day}")
    for offset in (0, 20, 40):
        add("news-a", offset, "City announces transit changes")
        add("news-b", offset + 5, "City announces transit changes")
    return posts


def exact_matches(posts: list[Post]) -> list[Match]:
    """Use the UI prototype's exact normalized text and inclusive time window."""
    by_text = defaultdict(list)
    for post in posts:
        text = " ".join(post["text"].casefold().split())
        if text:
            by_text[text].append((datetime.fromisoformat(post["published_at"]), post))

    matches = []
    for rows in by_text.values():
        active = deque()
        for stamp, post in sorted(rows, key=lambda row: row[0]):
            while active and stamp - active[0][0] > WINDOW:
                active.popleft()
            for previous_stamp, previous in active:
                if previous["channel_id"] != post["channel_id"]:
                    matches.append(Match(
                        post_a=previous,
                        post_b=post,
                        delta_seconds=(stamp - previous_stamp).total_seconds(),
                        similarity=1.0,
                        reasons=["normalized_text_equal"],
                    ))
            active.append((stamp, post))
    return matches


def score(posts: list[Post]) -> dict:
    matches = exact_matches(posts)
    raw = Counter(
        tuple(sorted(str(match[key]["channel_id"]) for key in ("post_a", "post_b")))
        for match in matches
    )
    episodes = {
        (link["source"], link["target"]): link["episode_count"]
        for link in build_episode_graph(matches)
    }
    return {
        name: {"raw_matches": raw[pair], "episodes": episodes.get(pair, 0)}
        for name, pair in SCENARIOS.items()
    }


def run_controls() -> dict:
    posts = synthetic_posts()
    channels = sorted({post["channel_id"] for post in posts})
    rng = Random(7)
    controls = []
    for _ in range(39):
        offsets = {channel: rng.randint(-240, 240) for channel in channels}
        shifted = [
            Post(
                **(post | {"published_at": (
                    datetime.fromisoformat(post["published_at"])
                    + timedelta(seconds=offsets[post["channel_id"]])
                ).isoformat()})
            )
            for post in posts
        ]
        controls.append({"offset_seconds": offsets, "scores": score(shifted)})
    return {"observed": score(posts), "controls": controls}


if __name__ == "__main__":
    print(json.dumps(run_controls(), indent=2))
