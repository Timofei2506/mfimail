# MfiSerli Mail

Почтовый клиент и страницы доступа MfiSerli ID. Чистая статика без зависимостей.

- https://mfimail.de5.net → `/mail/`
- https://mfiserli.de5.net/mail/ — тот же клиент на основном домене

## Что внутри

| Путь | Назначение |
|---|---|
| `mail/` | клиент: три колонки — папки, список писем, чтение; поиск, клавиатура (J/K, Enter, Esc, R, /), автообновление раз в 8 секунд |
| `login/` `register/` `forgot/` `reset/` `verify/` `auth/` | вход, регистрация, восстановление пароля, подтверждение адреса, обмен токена |
| `id/` | аккаунт MfiSerli ID: профиль, сервисы, смена имени и пароля |
| `docs/` | правовые документы (те же, что на основном сайте) |
| `404.html` | страница «не найдено» |
| `assets/css/tokens.css` | дизайн-токены — те же, что на mfiserli.de5.net |
| `assets/css/auth.css` | страницы доступа и MfiSerli ID |
| `assets/css/inbox.css` | интерфейс почты |
| `assets/css/main.css`, `docs.css` | общие компоненты для документов |
| `assets/js/auth.js` | адрес API, вход, регистрация, восстановление |
| `assets/js/inbox.js` | список, чтение, поиск, автообновление |

## API

Клиент ходит в `/api/auth/*` и `/api/me/mail/*`. Если домен обслуживает и статику, и API
(`mfiserli.de5.net`, `mfimail.de5.net` через Vercel-прокси), запросы относительные;
иначе — `https://mfiserli.de5.net/api` (CORS разрешён). Сессия хранится в `localStorage` (`mfimail.token`).

## Деплой

- Vercel: проект `mfimail-web`, `vercel.json` проксирует все пути на `mfiserli.de5.net`.
- GitHub Pages: домен в `CNAME`.
