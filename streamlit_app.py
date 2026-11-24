from pathlib import Path

import altair as alt
import pandas as pd
import streamlit as st

from channel_graph import analyze, graph_rows, read_posts

DEMO = Path(__file__).with_name("ui_demo.jsonl")


def show_graph(links):
    nodes, edges = graph_rows(links)
    points = pd.DataFrame(nodes)
    lines = pd.DataFrame(edges)
    positions = dict(
        x=alt.X("x:Q", axis=None, scale=alt.Scale(domain=[-1.3, 1.3])),
        y=alt.Y("y:Q", axis=None, scale=alt.Scale(domain=[-1.3, 1.3])),
    )
    connections = alt.Chart(lines).mark_rule(color="#6982ad", opacity=0.65).encode(
        **positions,
        x2="x2:Q",
        y2="y2:Q",
        size=alt.Size("matches:Q", legend=None, scale=alt.Scale(range=[2, 8])),
        tooltip=[
            alt.Tooltip("source:N", title="Канал"),
            alt.Tooltip("target:N", title="Связанный канал"),
            alt.Tooltip("matches:Q", title="Совпадения"),
        ],
    )
    channels = alt.Chart(points).encode(**positions)
    dots = channels.mark_circle(size=220, color="#3269e9", opacity=1).encode(
        tooltip=alt.Tooltip("channel:N", title="Канал")
    )
    labels = channels.mark_text(dy=-15, limit=180).encode(text="channel:N")
    chart = (connections + dots + labels).properties(height=380).configure_view(stroke=None)
    st.altair_chart(chart, width="stretch")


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
        st.session_state.analysis = (source, name, raw, window, len(posts), channels, links)

    result = st.session_state.get("analysis")
    if result is None or result[:4] != (source, name, raw, window):
        st.info("Нажмите «Запустить анализ», чтобы построить граф.")
        return

    _, _, _, _, post_count, channels, links = result
    st.caption(
        "Данные: синтетический пример." if source == "Демо" else f"Данные: {name}."
    )
    summary = st.columns(3)
    summary[0].metric("Публикации", post_count)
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
    st.caption("Толщина линии показывает число совпадений. Совпадения требуют ручной проверки.")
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


if __name__ == "__main__":
    main()
