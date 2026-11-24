# Проверка детектора

## Плотный всплеск

Из корня проекта запустите `node --test` и `npm run benchmark:detector`. Замер использует 400 синтетических постов из 20 каналов. Каждый канал публикует одинаковый текст раз в секунду в течение 19 секунд от первого до последнего поста. При окне 120 секунд и пороге 0,55 ожидается 76 000 пар между разными каналами. Скрипт проверяет число пар в каждом прогоне.

На Windows x64 с Node.js 24.15.0 и Intel Core i7-13650HX медиана семи измерений после одного прогрева составила 94,47 мс, диапазон — 76,21–116,75 мс. Замер включает TF-IDF и построение пар. Импорт файла, группировка эпизодов и отрисовка графа выполняются отдельно. Продолжительность зависит от машины, а число пар даёт воспроизводимую проверку.

Базовый режим «похожий текст + близкое время» возвращает `detectMatches(posts, settings)`. В демо ему соответствует подсчёт найденных пар. Тест сверяет пары базового режима с парами полного анализа на одних настройках.

## Поля для сверки с Python в #19

| Смысл | Node.js | Python |
| --- | --- | --- |
| Исходные посты | `left` и `right` | `post_a` и `post_b` |
| Разница по времени и сходство | `delta_seconds`, `similarity` | `delta_seconds`, `similarity` |
| Основания совпадения | Объект `evidence` с общими словами, хештегами и данными о пересылке | Список строк `reasons` |
| Каналы связи | `channels` | `source` и `target` |
| Эпизоды и даты UTC | `episode_count` и даты начала независимых эпизодов в `dates` | `episode_count` и даты всех постов, вошедших в связь, в `dates` |
| Оценка связи | `score` суммирует веса независимых эпизодов | Сила связи равна `episode_count` |

Обе реализации можно прогнать на `data/examples/posts.jsonl` из корня репозитория. Для сравнения ниже окно детектора в обоих запусках составляет 60 секунд. В JS порог равен 0,55 и предел эпизода — 30 минут. Python ищет точное совпадение нормализованных текстов и использует окно группировки в шесть часов.

```sh
node --input-type=module -e "import { readFileSync } from 'node:fs'; import { readPosts } from './src/import.js'; import { analyze } from './src/analysis.js'; const {posts} = readPosts(readFileSync('data/examples/posts.jsonl','utf8')); for (const link of analyze(posts, {windowSeconds:60}).links) console.log(link.channels.join(' / '),link.episodes.reduce((sum,episode)=>sum+episode.matches.length,0),link.episode_count,link.score);"
py -c "import json; from graph_controls import exact_matches; from episode_graph import build_episode_graph; posts=[json.loads(line) for line in open('data/examples/posts.jsonl', encoding='utf-8') if line.strip()]; [print(link['source'], '/', link['target'], sum(len(ep['matches']) for ep in link['episodes']), link['episode_count']) for link in build_episode_graph(exact_matches(posts))]"
```

На Linux и macOS используйте `python3` вместо `py`.

| Сценарий | Node.js | Python |
| --- | --- | --- |
| «Вечерний выпуск» и «Утренний дайджест», массовая пересылка | 9 пар, 1 эпизод, балл 0,25 | 9 пар, 1 эпизод |
| «Городская сводка» и «Север · сегодня», повторная синхронизация | 4 пары, 3 эпизода, балл 3 | 3 пары, 2 эпизода |

Python пропускает эпизод про библиотеку из-за дополнительного слова «старых» в одном посте. Оценку браузерного демо воспроизводит команда Node.js выше. Для ручной проверки реальных совпадений см. #9, для сценария показа — #12.
