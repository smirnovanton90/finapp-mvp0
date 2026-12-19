# Finatic MCP — локальный запуск с OAuth

MCP-сервер встроен в FastAPI backend и доступен по пути `/mcp` (Streamable HTTP).

## Что уже есть

Внутренний ИИ-чат вызывает те же зарегистрированные MCP-инструменты, что и внешние агенты. Отдельно у чата остаются только инструменты диалога: память, журнал действий и веб-поиск.

- Read-tools: `get_items` (все активы/пассивы), `get_categories`, `get_counterparties`, `get_counterparty`, `get_item`, `get_category`, `get_goal`, `get_plans`, `get_plan`, `get_transaction` (карточки + MCP Apps UI widgets), `get_entity_image` (`counterparty|category|item|plan`), `get_goals`, `search_transactions`, `get_transaction_stats`, `get_user_context`, `set_accounting_start_date`
- MCP Apps UI (`text/html+skybridge`, `openai/outputTemplate` + `openai/widgetAccessible`): HTML-виджеты в дизайне карточек приложения
  - `get_counterparty` → `ui://finatic/counterparty-card.v4.html`
  - `get_item` → `ui://finatic/item-card.v1.html` (актив / счёт / обязательство)
  - `get_category` → `ui://finatic/category-card.v1.html`
  - `get_goal` → `ui://finatic/goal-card.v1.html` (с прогрессом текущего периода)
  - `get_transaction` → `ui://finatic/transaction-card.v3.html` (mobile layout 1:1, PNG icons with alpha)
  - tools возвращают plain dict → `structuredContent` / `window.openai.toolOutput` с thumbnail `photo_data_url`
- Write-tools:
  - `create_transactions` — `ACTUAL` (по умолчанию) или `PLANNED`, `status=UNCONFIRMED`, `source=AI_MCP_IMPORT`; опционально `parts[]` делит фактическую или плановую на части по категориям и прикрепляет их к материнской
  - `split_transaction`, `create_debt_transaction`, `create_they_paid_for_me`, `create_loan_repayment` (`ACTUAL` или `PLANNED` + `plan_id`: родитель, расход процентов и перевод основного долга)
  - `confirm_transactions`, `update_transaction`, `update_transactions`, `delete_transaction`, `delete_transactions`, `restore_transaction`, `restore_transactions`
  - Recycle bin: `search_transactions` / `get_transaction_stats` принимают `include_deleted` и `deleted_only`; `get_transaction` отдаёт soft-deleted (поле `deleted_at`)
  - Entities: `create|update|delete_counterparty`, `add_counterparty_synonyms` (для default CP — персональные синонимы пользователя, без изменения глобального справочника), `create|update|delete_category`, `create|update|delete_goal`, `create|update_item`, `archive_item`, `close_item`, `add_item_synonyms`
  - Plans: `create_plan`, `create_plan_with_transactions`, `update_plan`, `delete_plan` (`soft_delete_planned`), `attach_transactions_to_plan`; плюс `link_actual_to_planned` / `unlink_actual_from_planned`
  - Photos:
    - **ChatGPT / вложения:** `upload_entity_image` (`entity_type`, `entity_id`, `file`) с `_meta["openai/fileParams"]=["file"]` — клиент передаёт временный `download_url`, сервер скачивает, ресайзит до 1024px, снимает EXIF и сохраняет; в ответе — метаданные + MCP Image (inline в чате); `entity_type`: `counterparty|category|item|plan`
    - **Показ в чате:** `get_counterparty` / `get_item` / `get_category` / `get_goal` / `get_transaction` (`include_image=true`) или `get_entity_image` — не полагаться на `photo_url` (ChatGPT часто не встраивает внешние URL)
    - Fallback: `set_counterparty_logo` / `set_counterparty_photo` / `set_category_photo` / `set_item_photo` / `set_plan_photo` (`image_base64` или `image_url`); также `logo_base64`/`photo_base64` в create/update
- `search_transactions` / `get_transaction_stats` принимают `sources` и `exclude_sources`. Для аналитики доходов/расходов без начальных остатков: `exclude_sources=["AUTO_ITEM_OPENING","AUTO_ITEM_CLOSING","AUTO_ITEM_COMMISSION"]`
- Массовые update/delete/confirm по фильтрам: сначала `apply=false` (preview), затем `apply=true`
- **OAuth 2.1** (по умолчанию): ChatGPT подключается с OAuth; пользователь логинится логином/паролем Finatic; tools работают от его `user_id`
- **PAT** (запасной канал для MCP Inspector): `Authorization: Bearer finatic_pat_…`
- Режим без auth: `MCP_AUTH_DISABLED=true` — только для изолированной отладки; tools идут от `MCP_DEV_USER_ID`

**Не оставляйте `MCP_AUTH_DISABLED=true` на публичном туннеле / проде.**

## 1. Миграция и env

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python -m alembic upgrade head
```

В `backend/.env` (обязательно публичный HTTPS-URL туннеля, **без** `/mcp`):

```env
PUBLIC_BASE_URL=https://<your-ngrok-host>
FRONTEND_PUBLIC_URL=http://localhost:3000
MCP_AUTH_DISABLED=false
```

OAuth login/consent открываются в веб-прижении (`FRONTEND_PUBLIC_URL/oauth/mcp`): тот же AuthShell и шрифт, что у обычного входа. Если пользователь уже залогинен в ФИНАТИК в этом браузере, сразу показывается экран разрешений с текущим аккаунтом.

## 2. Запуск API + туннель

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn main:app --host 127.0.0.1 --port 8001
```

```powershell
ngrok http 8001
```

Проверка discovery:

- `GET https://<host>/.well-known/oauth-protected-resource`
- `GET https://<host>/.well-known/oauth-protected-resource/mcp`
- `GET https://<host>/.well-known/oauth-authorization-server`

## 3. ChatGPT (OAuth)

В настройках custom MCP / connector:

- URL: `https://<tunnel-host>/mcp`
- Authentication: **OAuth**

При подключении откроется браузер на `http://localhost:3000/oauth/mcp` → если уже есть сессия веб-приложения, сразу экран разрешений; иначе вход (**логин/пароль** или **Яндекс**) → «Разрешить» → ChatGPT получит токен и будет видеть **данные этого пользователя**. Нужен запущенный `npm run dev` во `frontend/`.

Для входа через Яндекс в кабинете OAuth-приложения Яндекса добавьте Callback URI:

`https://<tunnel-host>/oauth/yandex/callback`

(те же `YANDEX_CLIENT_ID` / `YANDEX_CLIENT_SECRET`, что для веб-логина).

После изменений схемы tools удалите коннектор и создайте заново (новый чат).

## 4. PAT для MCP Inspector

```powershell
cd backend
python -m scripts.create_mcp_pat --user-id 1 --name inspector
```

Inspector:

- Transport: Streamable HTTP
- URL: `https://<tunnel-host>/mcp` или `http://127.0.0.1:8001/mcp`
- Header: `Authorization: Bearer finatic_pat_...`

Список / отзыв PAT: `GET/DELETE /users/me/mcp-tokens` (обычный login Bearer).

## 5. Замечания

- OAuth: DCR (`/register`), PKCE S256, refresh tokens, revocation
- Login UI: `/oauth/login`, consent: `/oauth/consent`
- Scopes: `mcp:read`, `mcp:write`
- PAT хранится как SHA-256; OAuth access/refresh — opaque (`finatic_at_` / `finatic_rt_`) + hash в БД
- DNS-rebinding protection в MCP отключён для туннельных хостов
- Не коммитьте PAT и не светите его в чатах/логах
