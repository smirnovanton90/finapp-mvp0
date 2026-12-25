from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class AiConnectionOut(BaseModel):
    provider: str
    has_key: bool
    platform_available: bool = False
    chat_available: bool = False
    default_model: str | None = None
    base_url: str | None = None
    folder_id: str | None = None
    updated_at: datetime | None = None


class AiProviderTokenUsageOut(BaseModel):
    provider: str
    used_tokens: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    credits_micro: int = 0


class AiTokenUsageOut(BaseModel):
    used_tokens: int = 0
    platform_used_tokens: int = 0
    byok_used_tokens: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    quota_tokens: int = 0
    remaining_tokens: int | None = None
    quota_exhausted: bool = False
    # Monthly credits: 1 credit = 0.01 RUB, limit 5000 credits (50 RUB).
    used_credits_micro: int = 0
    platform_used_credits_micro: int = 0
    byok_used_credits_micro: int = 0
    monthly_limit_credits_micro: int = 0
    remaining_credits_micro: int | None = None
    period_start: datetime | None = None
    period_end: datetime | None = None
    period_timezone: str = "Europe/Moscow"
    # Monthly BYOK tokens/credits broken down by provider ("deepseek", "yandex").
    byok_by_provider: dict[str, AiProviderTokenUsageOut] = Field(default_factory=dict)


class AiConnectionPut(BaseModel):
    api_key: str = Field(min_length=8, max_length=500)
    default_model: str | None = Field(default=None, max_length=200)
    base_url: str | None = Field(default=None, max_length=500)
    folder_id: str | None = Field(default=None, max_length=64)

    @field_validator("folder_id")
    @classmethod
    def _strip_folder(cls, v: str | None) -> str | None:
        if v is None:
            return None
        s = v.strip()
        return s or None


class AiThreadCreate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    model: str | None = Field(default="deepseek-chat", max_length=200)
    provider: str = Field(default="deepseek", max_length=40)


class AiThreadOut(BaseModel):
    id: int
    title: str
    provider: str
    model: str
    is_primary: bool = False
    has_summary: bool = False
    created_at: datetime
    updated_at: datetime


class AiConversationOut(BaseModel):
    """Primary unified conversation (one per user)."""

    id: int
    title: str
    provider: str
    model: str
    has_summary: bool = False
    created_at: datetime
    updated_at: datetime
    unread_count: int = 0


class AiPersonaOut(BaseModel):
    id: str
    display_name: str
    short_bio: str
    avatar_key: str


class AiThreadPatch(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    model: str | None = Field(default=None, max_length=200)
    provider: str | None = Field(default=None, max_length=40)


class AiAttachmentIn(BaseModel):
    """Вложение: текст (CSV/TXT) или изображение (vision base64)."""

    filename: str = Field(max_length=260)
    mime: str | None = Field(default=None, max_length=120)
    kind: Literal["text", "image"] = "text"
    text: str = Field(default="", max_length=120_000)
    data_base64: str | None = Field(default=None, max_length=8_000_000)
    char_count: int | None = Field(default=None, ge=0)

    @field_validator("filename")
    @classmethod
    def _strip_filename(cls, v: str) -> str:
        name = (v or "").strip() or "file"
        return name[:260]

    @field_validator("data_base64")
    @classmethod
    def _normalize_b64(cls, v: str | None) -> str | None:
        if v is None:
            return None
        raw = v.strip()
        if not raw:
            return None
        if raw.startswith("data:"):
            # data:image/jpeg;base64,AAAA...
            comma = raw.find(",")
            if comma < 0:
                raise ValueError("Некорректный data URL изображения")
            raw = raw[comma + 1 :].strip()
        # убрать пробелы/переносы
        raw = "".join(raw.split())
        if len(raw) < 32:
            raise ValueError("Слишком короткие данные изображения")
        return raw

    @model_validator(mode="after")
    def _require_text_or_image(self) -> AiAttachmentIn:
        text = (self.text or "").strip()
        data = (self.data_base64 or "").strip() if self.data_base64 else ""
        kind = self.kind or "text"

        if kind == "image" or (not text and data):
            if not data:
                raise ValueError("Для изображения нужны данные data_base64")
            mime = (self.mime or "image/jpeg").strip()[:120] or "image/jpeg"
            if not mime.startswith("image/"):
                mime = "image/jpeg"
            self.kind = "image"
            self.text = ""
            self.data_base64 = data
            self.mime = mime
            self.char_count = 0
            return self

        if not text:
            raise ValueError(
                "Не удалось прочитать содержимое файла. "
                "Пришлите изображение, PDF, XLSX, CSV/TXT или вставьте текст вручную."
            )
        self.kind = "text"
        self.text = text
        self.data_base64 = None
        if self.char_count is None:
            self.char_count = len(text)
        return self


class AiAttachmentOut(BaseModel):
    filename: str
    mime: str | None = None
    kind: Literal["text", "image"] = "text"
    char_count: int = 0
    # Для превью в чате (только image); текст/CSV не отдаём.
    data_base64: str | None = None


class AiMessageUsageOut(BaseModel):
    input_cache_tokens: int = 0
    input_cache_miss_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    credits_micro: int = 0
    calls: int = 0


class AiMessageOut(BaseModel):
    id: int
    role: str
    content: str | None = None
    tool_call_id: str | None = None
    name: str | None = None
    tool_calls_json: Any | None = None
    ui_cards: list[dict[str, Any]] = Field(default_factory=list)
    quick_replies: list[str] = Field(default_factory=list)
    attachments: list[AiAttachmentOut] = Field(default_factory=list)
    persona_id: str | None = None
    usage: AiMessageUsageOut | None = None
    created_at: datetime


class AiMessagesPageOut(BaseModel):
    items: list[AiMessageOut]
    has_more: bool = False


class AiMessageCreate(BaseModel):
    content: str = Field(default="", max_length=32000)
    model: str | None = Field(default=None, max_length=200)
    provider: str | None = Field(default=None, max_length=40)
    attachments: list[AiAttachmentIn] = Field(default_factory=list, max_length=16)

    @model_validator(mode="after")
    def _require_text_or_files(self) -> AiMessageCreate:
        if not self.content.strip() and not self.attachments:
            raise ValueError("Нужен текст сообщения или хотя бы один файл")
        total_chars = sum(len(a.text or "") for a in self.attachments)
        if total_chars > 160_000:
            raise ValueError("Слишком большой суммарный текст вложений")
        total_b64 = sum(len(a.data_base64 or "") for a in self.attachments)
        if total_b64 > 24_000_000:
            raise ValueError("Слишком большой суммарный размер изображений")
        image_count = sum(1 for a in self.attachments if a.kind == "image")
        if image_count > 16:
            raise ValueError("Слишком много изображений во вложении")
        return self


class AiToolTraceItem(BaseModel):
    name: str
    ok: bool = True
    summary: str | None = None


class AiEntityCard(BaseModel):
    kind: str
    payload: dict[str, Any]


class AiMessageSendResponse(BaseModel):
    user_message: AiMessageOut
    assistant_message: AiMessageOut
    tool_trace: list[AiToolTraceItem] = Field(default_factory=list)
    entity_cards: list[AiEntityCard] = Field(default_factory=list)
    thread: AiThreadOut
    conversation: AiConversationOut | None = None


class AiDashboardBriefIn(BaseModel):
    """Сводка с дашборда; полный учёт подмешивается на бэкенде из БД пользователя."""

    net_worth_rub: float | None = None
    assets_rub: float | None = None
    liabilities_rub: float | None = None
    income_rub: float | None = None
    expense_rub: float | None = None
    period_label: str | None = Field(default=None, max_length=120)
    # Уже показанные советы — модель должна дать другой.
    previous_tips: list[str] = Field(default_factory=list, max_length=8)
    # Ракурс: expenses / savings / liabilities / goals / cashflow / recent_transactions / ...
    focus_hint: str | None = Field(default=None, max_length=40)


class AiDashboardBriefOut(BaseModel):
    text: str
    source: Literal["ai", "fallback"] = "ai"
