import json
from collections import Counter, defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timezone
from math import cos, pi, sin
from pathlib import Path


@dataclass(frozen=True)
class Post:
    channel: str
    message_id: str
    published_at: datetime
    text: str


@dataclass(frozen=True)
class Link:
    source: str
    target: str
    matches: int


@dataclass(frozen=True)
class Match:
    source: Post
    target: Post

    @property
    def start(self) -> datetime:
        return min(self.source.published_at, self.target.published_at)

    @property
    def end(self) -> datetime:
        return max(self.source.published_at, self.target.published_at)

    @property
    def delta_seconds(self) -> float:
        return (self.end - self.start).total_seconds()


def read_posts(content: bytes, filename: str) -> list[Post]:
    """Read the shared post format until the project's importer is ready."""
    try:
        content_text = content.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError("Сохраните файл в кодировке UTF-8.") from error

    if Path(filename).suffix.lower() == ".jsonl":
        records = []
        for line_number, line in enumerate(content_text.splitlines(), start=1):
            if line.strip():
                try:
                    records.append((f"Строка {line_number}", json.loads(line)))
                except json.JSONDecodeError as error:
                    raise ValueError(f"Строка {line_number}: некорректный JSON.") from error
    else:
        try:
            data = json.loads(content_text)
        except json.JSONDecodeError as error:
            raise ValueError(f"Строка {error.lineno}: некорректный JSON.") from error
        if not isinstance(data, list):
            raise ValueError("JSON должен содержать массив публикаций.")
        records = [(f"Публикация {number}", item) for number, item in enumerate(data, 1)]

    posts = {}
    for location, item in records:
        if not isinstance(item, dict):
            raise ValueError(f"{location}: ожидался объект публикации.")
        channel = read_id(item.get("channel_id"), "channel_id", location)
        message = read_id(item.get("message_id"), "message_id", location)
        stamp = item.get("published_at")
        if not isinstance(stamp, str):
            raise ValueError(f"{location}: укажите published_at в формате ISO 8601.")
        try:
            published = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
            if published.utcoffset() is None:
                raise ValueError("missing offset")
            published = published.astimezone(timezone.utc)
        except (ValueError, OverflowError) as error:
            raise ValueError(
                f"{location}: укажите published_at в ISO 8601 со смещением, например +00:00."
            ) from error
        text = item.get("text")
        if not isinstance(text, str):
            raise ValueError(f"{location}: поле text должно быть строкой.")
        posts.setdefault((channel, message), Post(channel, message, published, text))
    return list(posts.values())


def read_id(value, field, location):
    if type(value) not in (int, str) or not str(value).strip():
        raise ValueError(f"{location}: укажите непустое поле {field}.")
    return str(value).strip()


def normalize_text(text: str) -> str:
    return " ".join(text.casefold().split())


def analyze(posts: list[Post], window: int) -> tuple[list[str], list[Link]]:
    """Temporary adapter: count identical text pairs in a rolling time window."""
    by_text = defaultdict(list)
    for post in posts:
        normalized = normalize_text(post.text)
        if normalized:
            by_text[normalized].append(post)

    counts = Counter()
    for group in by_text.values():
        active = deque()
        channels_in_window = Counter()
        for post in sorted(group, key=lambda item: item.published_at):
            while active and (post.published_at - active[0].published_at).total_seconds() > window:
                expired = active.popleft().channel
                channels_in_window[expired] -= 1
                if not channels_in_window[expired]:
                    del channels_in_window[expired]
            for other, count in channels_in_window.items():
                if other != post.channel:
                    counts[tuple(sorted((other, post.channel)))] += count
            active.append(post)
            channels_in_window[post.channel] += 1

    channels = sorted({post.channel for post in posts})
    links = [Link(*pair, count) for pair, count in sorted(
        counts.items(), key=lambda item: (-item[1], item[0])
    )]
    return channels, links


def link_matches(posts: list[Post], link: Link, window: int, limit: int) -> list[Match]:
    """Return up to limit pairs for one link in order of their later timestamp."""
    selected = sorted(
        (post for post in posts if post.channel in (link.source, link.target)),
        key=lambda post: post.published_at,
    )
    active = defaultdict(deque)
    matches = []
    for post in selected:
        normalized = normalize_text(post.text)
        if not normalized:
            continue
        is_source = post.channel == link.source
        opposite = link.target if is_source else link.source
        candidates = active[normalized, opposite]
        while candidates and (post.published_at - candidates[0].published_at).total_seconds() > window:
            candidates.popleft()
        for previous in candidates:
            matches.append(Match(post, previous) if is_source else Match(previous, post))
            if len(matches) >= limit:
                return matches
        active[normalized, post.channel].append(post)
    return matches


def group_episodes(matches: list[Match]) -> list[list[Match]]:
    """Group overlapping match intervals for the same text in the demo."""
    by_text = defaultdict(list)
    for match in matches:
        by_text[normalize_text(match.source.text)].append(match)

    episodes = []
    for group in by_text.values():
        episode = []
        end = None
        for match in sorted(group, key=lambda pair: (pair.start, pair.end)):
            if end is not None and match.start > end:
                episodes.append(episode)
                episode = []
                end = None
            episode.append(match)
            end = match.end if end is None else max(end, match.end)
        episodes.append(episode)
    return sorted(episodes, key=lambda episode: episode[0].start)


def graph_rows(links: list[Link]) -> tuple[list[dict], list[dict]]:
    channels = sorted({channel for link in links for channel in (link.source, link.target)})
    positions = {
        channel: (cos(2 * pi * index / len(channels)), sin(2 * pi * index / len(channels)))
        for index, channel in enumerate(channels)
    }
    nodes = [{"channel": channel, "x": x, "y": y} for channel, (x, y) in positions.items()]
    edges = []
    for link in links:
        x, y = positions[link.source]
        x2, y2 = positions[link.target]
        edges.append({
            "source": link.source, "target": link.target, "matches": link.matches,
            "x": x, "y": y, "x2": x2, "y2": y2,
        })
    return nodes, edges
