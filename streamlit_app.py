from base64 import b64encode
from pathlib import Path

import altair as alt
import pandas as pd
import streamlit as st

from channel_graph import analyze, graph_rows, group_episodes, link_matches, read_posts

DEMO = Path(__file__).with_name("ui_demo.jsonl")
ASSETS = Path(__file__).with_name("public")
MATCH_LIMIT = 200


def show_avatar():
    primary, alternate = (
        b64encode((ASSETS / name).read_bytes()).decode("ascii")
        for name in ("petrik-avatar.jpg", "petrik-logo.jpg")
    )
    st.html(f"""
        <style>
          #petrik-avatar-switch {{
            display: inline-grid; position: relative; width: 96px;
            aspect-ratio: 1061 / 1280; cursor: pointer;
          }}
          #petrik-avatar-switch:focus-within {{ outline: 2px solid currentColor; outline-offset: 3px; }}
          #petrik-avatar-switch input {{ position: absolute; inset: 0; opacity: 0; cursor: pointer; }}
          #petrik-avatar-switch img {{ width: 100%; height: 100%; object-fit: contain; }}
          #petrik-avatar-switch input:checked ~ .primary,
          #petrik-avatar-switch input:not(:checked) ~ .alternate {{ display: none; }}
        </style>
        <label id="petrik-avatar-switch" title="Switch avatar">
          <input type="checkbox" aria-label="Use alternate Pэtrik avatar">
          <img class="primary" src="data:image/jpeg;base64,{primary}" alt="">
          <img class="alternate" src="data:image/jpeg;base64,{alternate}" alt="">
        </label>
    """)


def select_graph_link():
    picked = st.session_state.channel_graph.selection.link
    if picked:
        st.session_state.selected_link = (picked[0]["source"], picked[0]["target"])


def show_graph(links):
    nodes, edges = graph_rows(links)
    points = pd.DataFrame(nodes)
    lines = pd.DataFrame(edges)
    positions = dict(
        x=alt.X("x:Q", axis=None, scale=alt.Scale(domain=[-1.3, 1.3])),
        y=alt.Y("y:Q", axis=None, scale=alt.Scale(domain=[-1.3, 1.3])),
    )
    select_link = alt.selection_point(
        name="link", fields=["source", "target"], clear=False, toggle=False
    )
    connections = alt.Chart(lines).mark_rule(color="#6982ad", opacity=0.8).encode(
        **positions,
        x2="x2:Q",
        y2="y2:Q",
        size=alt.Size("matches:Q", legend=None, scale=alt.Scale(range=[5, 10])),
        tooltip=[
            alt.Tooltip("source:N", title="Channel"),
            alt.Tooltip("target:N", title="Linked channel"),
            alt.Tooltip("matches:Q", title="Matches"),
        ],
    ).add_params(select_link)
    channels = alt.Chart(points).encode(**positions)
    dots = channels.mark_circle(size=220, color="#3269e9", opacity=1).encode(
        tooltip=alt.Tooltip("channel:N", title="Channel")
    )
    labels = channels.mark_text(dy=-15, limit=180, color="#7789a6", fontSize=12).encode(
        text="channel:N"
    )
    chart = (connections + dots + labels).properties(height=380).configure_view(stroke=None)
    st.altair_chart(
        chart, width="stretch", key="channel_graph",
        on_select=select_graph_link, selection_mode="link",
    )


def time_label(moment):
    return moment.isoformat(sep=" ").replace("+00:00", " UTC")


def show_timeline(episodes):
    points = {}
    for number, episode in enumerate(episodes, 1):
        for match in episode:
            for post in (match.source, match.target):
                points[post.channel, post.message_id, number] = {
                    "channel": post.channel,
                    "timestamp": post.published_at,
                    "utc": time_label(post.published_at),
                    "episode": number,
                    "message": post.message_id,
                }
    chart = alt.Chart(pd.DataFrame(points.values())).mark_circle(size=100).encode(
        x=alt.X("timestamp:T", title="Publication time (UTC)", scale=alt.Scale(type="utc")),
        y=alt.Y("channel:N", title=None),
        color=alt.Color("channel:N", legend=None),
        tooltip=[
            alt.Tooltip("channel:N", title="Channel"),
            alt.Tooltip("utc:N", title="Time"),
            alt.Tooltip("episode:Q", title="Episode"),
            alt.Tooltip("message:N", title="Post ID"),
        ],
    ).properties(height=130).interactive(bind_y=False)
    st.altair_chart(chart, width="stretch")


def show_link_details(posts, link, window):
    matches = link_matches(posts, link, window, MATCH_LIMIT)
    episodes = group_episodes(matches)
    st.subheader("Post timeline")
    if link.matches > len(matches):
        st.info(f"Showing the first {len(matches)} of {link.matches} pairs by the later publication time.")
    st.caption("The demo groups identical text pairs whose time intervals overlap.")
    show_timeline(episodes)

    episode_by_label = {
        f"{number} · {time_label(episode[0].start)} · pairs: {len(episode)}": episode
        for number, episode in enumerate(episodes, 1)
    }
    selected_episode = st.selectbox("Episode", list(episode_by_label))
    st.subheader("Match evidence")
    st.caption(
        f"A score of 1.0 means the text matches after case and whitespace normalization. "
        f"Posts in a pair may be up to {window} seconds apart."
    )
    for index, match in enumerate(episode_by_label[selected_episode], 1):
        with st.expander(
            f"Pair {index} · {match.delta_seconds:g} s apart · score 1.0",
            expanded=index == 1,
        ):
            columns = st.columns(2)
            for column, post in zip(columns, (match.source, match.target)):
                with column:
                    st.text(f"{post.channel} · post {post.message_id}")
                    st.caption(time_label(post.published_at))
                    st.text(post.text)


def main():
    st.set_page_config(page_title="Pэtrik", layout="wide")
    show_avatar()
    st.title("Pэtrik")
    st.write("Find channels that publish identical text within a short time window.")
    with st.sidebar:
        source = st.radio("Source", ["Demo", "Upload a file"])
        uploaded = None
        if source == "Upload a file":
            uploaded = st.file_uploader(
                "Post export",
                type=["jsonl", "json"],
                max_upload_size=5,
                help="Fields: channel_id, message_id, published_at (with a UTC offset), text.",
            )
        window = st.slider("Maximum time gap (s)", 5, 300, 60, step=5)
        run = st.button("Run analysis", type="primary")

    if source == "Upload a file" and uploaded is None:
        st.info("Upload a JSONL or JSON file containing posts.")
        return

    raw, name = (DEMO.read_bytes(), DEMO.name) if uploaded is None else (
        uploaded.getvalue(),
        uploaded.name,
    )
    if run:
        try:
            posts = read_posts(raw, name)
        except ValueError as error:
            st.session_state.pop("analysis", None)
            st.error(f"Import failed. {error}")
            return
        channels, links = analyze(posts, window)
        st.session_state.analysis = (source, name, raw, window, posts, channels, links)
        st.session_state.pop("selected_link", None)

    result = st.session_state.get("analysis")
    if result is None or result[:4] != (source, name, raw, window):
        st.info("Select Run analysis to build the graph.")
        return

    _, _, _, _, posts, channels, links = result
    st.caption(
        "Source: demo dataset." if source == "Demo" else f"Source: {name}."
    )
    summary = st.columns(3)
    summary[0].metric("Posts", len(posts))
    summary[1].metric("Channels", len(channels))
    summary[2].metric("Links before filtering", len(links))

    if not links:
        st.info("No matches in the selected time window.")
        return

    left, right = st.columns(2)
    selected = left.multiselect(
        "Links involving selected channels", channels, help="Leave empty to show all channels."
    )
    threshold = right.number_input("Minimum matches per link", min_value=1, value=1)
    visible = [
        link for link in links
        if link.matches >= threshold and (
            not selected or link.source in selected or link.target in selected
        )
    ]
    if not visible:
        st.info("No links match the filters.")
        return

    st.subheader("Channel graph")
    st.caption("Select a line on the graph or a link from the list. Thicker lines indicate more post pairs.")
    if len(visible) > 300:
        st.info("The graph shows the 300 links with the most matches. The table lists all links.")
    show_graph(visible[:300])
    st.dataframe(
        [
            {"Channel": item.source, "Linked channel": item.target, "Matches": item.matches}
            for item in visible
        ],
        hide_index=True,
        width="stretch",
    )
    by_pair = {(link.source, link.target): link for link in visible}
    if st.session_state.get("selected_link") not in by_pair:
        st.session_state.selected_link = next(iter(by_pair))
    pair = st.selectbox(
        "Link to inspect", list(by_pair), key="selected_link",
        format_func=lambda item: f"{item[0]} ↔ {item[1]}",
    )
    show_link_details(posts, by_pair[pair], window)


if __name__ == "__main__":
    main()
