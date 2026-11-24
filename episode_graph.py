"""Aggregate detector matches into evidence-backed channel links."""

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import NotRequired, TypedDict


class Post(TypedDict):
    channel_id: str | int
    message_id: str | int
    published_at: str
    text: str
    url: NotRequired[str]


class Match(TypedDict):
    post_a: Post
    post_b: Post
    delta_seconds: float
    similarity: float
    reasons: list[str]


class Episode(TypedDict):
    started_at: str
    ended_at: str
    matches: list[Match]


class Link(TypedDict):
    source: str
    target: str
    episode_count: int
    dates: list[str]
    episodes: list[Episode]


def _utc(post: Post) -> datetime:
    stamp = datetime.fromisoformat(post["published_at"])
    if stamp.utcoffset() is None:
        raise ValueError("published_at must include a UTC offset")
    return stamp.astimezone(timezone.utc)


def build_episode_graph(
    matches: list[Match], *, story_window: timedelta = timedelta(hours=6)
) -> list[Link]:
    """Group each channel pair's matches by shared posts or nearby exact text.

    Nearby uses the gap between match start times. Shared posts and nearby
    text join transitively. Link strength is the number of resulting episodes.
    """
    if story_window < timedelta(0):
        raise ValueError("story_window must be nonnegative")

    by_pair = defaultdict(list)
    seen = set()
    for match in matches:
        posts = match["post_a"], match["post_b"]
        ids = tuple(sorted((str(post["channel_id"]), str(post["message_id"])) for post in posts))
        pair = ids[0][0], ids[1][0]
        if pair[0] == pair[1] or ids in seen:
            continue
        seen.add(ids)
        times = sorted(_utc(post) for post in posts)
        by_pair[pair].append((times[0], times[1], ids, match))

    links = []
    for (source, target), rows in by_pair.items():
        rows.sort(key=lambda row: row[:3])
        parents = list(range(len(rows)))
        by_post = {}
        by_text = {}

        def root(index: int) -> int:
            while parents[index] != index:
                parents[index] = parents[parents[index]]
                index = parents[index]
            return index

        for index, (start, _, ids, match) in enumerate(rows):
            for post_id in ids:
                previous = by_post.setdefault(post_id, index)
                parents[root(index)] = root(previous)
            for post in (match["post_a"], match["post_b"]):
                normalized = " ".join(post["text"].casefold().split())
                if normalized:
                    previous = by_text.get(normalized)
                    if previous is not None and start - rows[previous][0] <= story_window:
                        parents[root(index)] = root(previous)
                    by_text[normalized] = index

        groups = defaultdict(list)
        for index, row in enumerate(rows):
            groups[root(index)].append(row)
        episodes = [
            Episode(
                started_at=group[0][0].isoformat(),
                ended_at=max(row[1] for row in group).isoformat(),
                matches=[row[3] for row in group],
            )
            for group in sorted(groups.values(), key=lambda group: group[0][:3])
        ]
        links.append(Link(
            source=source,
            target=target,
            episode_count=len(episodes),
            dates=sorted({stamp.date().isoformat() for row in rows for stamp in row[:2]}),
            episodes=episodes,
        ))
    return sorted(links, key=lambda link: (-link["episode_count"], link["source"], link["target"]))
