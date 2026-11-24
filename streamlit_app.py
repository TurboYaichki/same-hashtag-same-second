from pathlib import Path

import altair as alt
import pandas as pd
import streamlit as st

from channel_graph import analyze, graph_rows, group_episodes, link_matches, read_posts

DEMO = Path(__file__).with_name("ui_demo.jsonl")
MATCH_LIMIT = 200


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
            alt.Tooltip("source:N", title="Канал"),
            alt.Tooltip("target:N", title="Связанный канал"),
            alt.Tooltip("matches:Q", title="Совпадения"),
        ],
    ).add_params(select_link)
    channels = alt.Chart(points).encode(**positions)
    dots = channels.mark_circle(size=220, color="#3269e9", opacity=1).encode(
        tooltip=alt.Tooltip("channel:N", title="Канал")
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
        x=alt.X("timestamp:T", title="Время публикации (UTC)", scale=alt.Scale(type="utc")),
        y=alt.Y("channel:N", title=None),
        color=alt.Color("channel:N", legend=None),
        tooltip=[
            alt.Tooltip("channel:N", title="Канал"),
            alt.Tooltip("utc:N", title="Время"),
            alt.Tooltip("episode:Q", title="Эпизод"),
            alt.Tooltip("message:N", title="ID поста"),
        ],
    ).properties(height=130).interactive(bind_y=False)
    st.altair_chart(chart, width="stretch")


def show_link_details(posts, link, window):
    matches = link_matches(posts, link, window, MATCH_LIMIT)
    episodes = group_episodes(matches)
    st.subheader("Таймлайн публикаций")
    if link.matches > len(matches):
        st.info(f"Показаны первые {len(matches)} из {link.matches} пар по времени поздней публикации.")
    st.caption("Демо объединяет пары с одинаковым текстом и пересекающимися интервалами.")
    show_timeline(episodes)

    episode_by_label = {
        f"{number} · {time_label(episode[0].start)} · пар: {len(episode)}": episode
        for number, episode in enumerate(episodes, 1)
    }
    selected_episode = st.selectbox("Эпизод", list(episode_by_label))
    st.subheader("Признаки совпадения")
    st.caption(
        f"Балл 1,0 означает точное совпадение текста после нормализации регистра и пробелов. "
        f"В анализ попадают пары с разницей до {window} сек."
    )
    for index, match in enumerate(episode_by_label[selected_episode], 1):
        with st.expander(
            f"Пара {index} · разница {match.delta_seconds:g} сек. · балл 1,0",
            expanded=index == 1,
        ):
            columns = st.columns(2)
            for column, post in zip(columns, (match.source, match.target)):
                with column:
                    st.text(f"{post.channel} · пост {post.message_id}")
                    st.caption(time_label(post.published_at))
                    st.text(post.text)


def main():
    st.set_page_config(page_title="Same hashtag, same second", layout="wide")
    st.title("Same hashtag, same second")
    st.write("Найдите каналы, которые публикуют одинаковые тексты с небольшим интервалом.")
    with st.sidebar:
        source = st.radio("Источник", ["Демо", "Загрузить файл"])
        uploaded = None
        if source == "Загрузить файл":
            uploaded = st.file_uploader(
                "Выгрузка проекта",
                type=["jsonl", "json"],
                max_upload_size=5,
                help="Поля: channel_id, message_id, published_at (со смещением UTC), text.",
            )
        window = st.slider("Максимальный интервал, сек.", 5, 300, 60, step=5)
        run = st.button("Запустить анализ", type="primary")

    if source == "Загрузить файл" and uploaded is None:
        st.info("Загрузите файл с публикациями в формате JSONL или JSON.")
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
            st.error(f"Ошибка импорта. {error}")
            return
        channels, links = analyze(posts, window)
        st.session_state.analysis = (source, name, raw, window, posts, channels, links)
        st.session_state.pop("selected_link", None)

    result = st.session_state.get("analysis")
    if result is None or result[:4] != (source, name, raw, window):
        st.info("Нажмите «Запустить анализ», чтобы построить граф.")
        return

    _, _, _, _, posts, channels, links = result
    st.caption(
        "Данные: синтетический пример." if source == "Демо" else f"Данные: {name}."
    )
    summary = st.columns(3)
    summary[0].metric("Публикации", len(posts))
    summary[1].metric("Каналы", len(channels))
    summary[2].metric("Связи до фильтрации", len(links))

    if not links:
        st.info("Совпадений в заданном интервале нет.")
        return

    left, right = st.columns(2)
    selected = left.multiselect(
        "Связи с выбранными каналами", channels, help="Пустой список показывает все каналы."
    )
    threshold = right.number_input("Минимум совпадений на связь", min_value=1, value=1)
    visible = [
        link for link in links
        if link.matches >= threshold and (
            not selected or link.source in selected or link.target in selected
        )
    ]
    if not visible:
        st.info("Нет связей, подходящих под фильтры.")
        return

    st.subheader("Граф каналов")
    st.caption("Нажмите на линию или выберите связь в списке. Толщина линии показывает число пар.")
    if len(visible) > 300:
        st.info("На графе показаны 300 связей с наибольшим числом совпадений. Полный список — в таблице.")
    show_graph(visible[:300])
    st.dataframe(
        [
            {"Канал": item.source, "Связанный канал": item.target, "Совпадения": item.matches}
            for item in visible
        ],
        hide_index=True,
        width="stretch",
    )
    by_pair = {(link.source, link.target): link for link in visible}
    if st.session_state.get("selected_link") not in by_pair:
        st.session_state.selected_link = next(iter(by_pair))
    pair = st.selectbox(
        "Связь для просмотра", list(by_pair), key="selected_link",
        format_func=lambda item: f"{item[0]} ↔ {item[1]}",
    )
    show_link_details(posts, by_pair[pair], window)


if __name__ == "__main__":
    main()
