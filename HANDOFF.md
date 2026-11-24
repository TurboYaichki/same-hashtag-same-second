# Хендоф интеграции

Задача [#12](https://github.com/TurboYaichki/same-hashtag-same-second/issues/12) · владелец `0kura018` · проверенный код в `main` на `fa7849a`.

- **Статус.** Демо готово к показу. Открыта проверка запуска на втором ноутбуке.
- **Что сделано.** В [PR #18](https://github.com/TurboYaichki/same-hashtag-same-second/pull/18) добавлено сравнение числа пар постов и веса независимых эпизодов. В README есть сценарий защиты. В `main` также влиты каталог каналов, граф на Python и отчёт контрольных прогонов.
- **Проверка.** `node --test` — 5 тестов. `py -m unittest -v` — 3 теста (на Linux/macOS используйте `python3`). Все 39 прогонов `py graph_controls.py` совпали с сохранённым JSON. В браузере проверены смена режима и фильтр от двух эпизодов. Проверки выполнены на синтетических данных на одном компьютере.
- **Как продолжить.** На втором ноутбуке запустить `node --test`, затем `node server.js` и пройти сценарий из README. Записать в #12 ОС, версию Node.js и результат. По [#19](https://github.com/TurboYaichki/same-hashtag-same-second/issues/19) сверить схемы и правила двух реализаций. Проверка на реальных публикациях зависит от локальной выгрузки для [#3](https://github.com/TurboYaichki/same-hashtag-same-second/issues/3) и ручной оценки в [#9](https://github.com/TurboYaichki/same-hashtag-same-second/issues/9).
- **Контракт.** Основное демо запускается через Node.js и принимает JSONL с `channel_id`, `message_id`, `published_at` и `text`. Браузерный граф использует результаты `src/analysis.js`. Python-контроли используют `episode_graph.py` и дают отдельную оценку.

Для своих задач оставляйте хендоф в issue по этому формату. Так другой участник сможет найти код, повторить проверку и взять следующий шаг.
