from sqlalchemy import (
    String,
    DateTime,
    BigInteger,
    CheckConstraint,
    func,
    ForeignKey,
    Date,
    Text,
    Integer,
    Float,
    Boolean,
    LargeBinary,
    Numeric,
    UniqueConstraint,
    Index,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from db import Base
from datetime import datetime, date, timezone
from typing import Optional


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

    login: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    password_hash: Mapped[str | None] = mapped_column(String(256), nullable=True)
    yandex_id: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    vk_id: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    email_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # local — подтверждено OTP, yandex — адрес получен от Яндекса.
    email_source: Mapped[str | None] = mapped_column(String(16), nullable=True)
    # Увеличивается при сбросе пароля: старые access-токены перестают действовать.
    token_version: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="0", default=0
    )
    name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    first_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    birth_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    photo_mime: Mapped[str | None] = mapped_column(String(50), nullable=True)
    photo_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    accounting_start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    chat_onboarding_step: Mapped[str | None] = mapped_column(String(40), nullable=True)
    actualization_reminders_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true", default=True
    )
    actualization_reminder_sent_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    actualization_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    planned_payment_reminders_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true", default=True
    )
    planned_payment_reminder_sent_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    planned_payment_reminder_sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    budget_reminders_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true", default=True
    )
    upcoming_payment_reminders_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true", default=True
    )
    upcoming_payment_reminder_sent_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    deposit_reminders_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true", default=True
    )
    period_summary_reminders_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false", default=False
    )
    period_summary_weekly_sent_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    period_summary_monthly_sent_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    actualization_reminder_hour: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="8", default=8
    )
    actualization_reminder_repeat: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="DAILY", default="DAILY"
    )
    planned_payment_reminder_hour: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="8", default=8
    )
    planned_payment_reminder_repeat: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="DAILY", default="DAILY"
    )
    upcoming_payment_reminder_hour: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="20", default=20
    )
    upcoming_payment_horizon_days: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="3", default=3
    )
    budget_reminder_mode: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="IMMEDIATE", default="IMMEDIATE"
    )
    budget_reminder_hour: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="8", default=8
    )
    deposit_reminder_hour: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="8", default=8
    )
    deposit_reminder_advance_days: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="3", default=3
    )
    period_summary_hour: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="8", default=8
    )
    period_summary_frequency: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="BOTH", default="BOTH"
    )
    period_summary_weekday: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="0", default=0
    )
    actualization_reminder_time: Mapped[str] = mapped_column(
        String(5), nullable=False, server_default="08:00", default="08:00"
    )
    actualization_reminder_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )
    planned_payment_reminder_time: Mapped[str] = mapped_column(
        String(5), nullable=False, server_default="08:00", default="08:00"
    )
    planned_payment_reminder_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )
    upcoming_payment_reminder_time: Mapped[str] = mapped_column(
        String(5), nullable=False, server_default="20:00", default="20:00"
    )
    upcoming_payment_reminder_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )
    budget_reminder_time: Mapped[str] = mapped_column(
        String(5), nullable=False, server_default="08:00", default="08:00"
    )
    budget_reminder_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )
    deposit_reminder_time: Mapped[str] = mapped_column(
        String(5), nullable=False, server_default="08:00", default="08:00"
    )
    deposit_reminder_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )
    period_summary_time: Mapped[str] = mapped_column(
        String(5), nullable=False, server_default="08:00", default="08:00"
    )
    period_summary_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )

    timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )
    timezone_auto: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true", default=True
    )
    timezone_detected: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Базовая валюта пользователя: в неё пересчитываются остатки, капитал,
    # отчёты, планы и бюджеты. Исходные операции и счета хранятся в своей валюте.
    base_currency: Mapped[str] = mapped_column(
        String(3), nullable=False, server_default="RUB", default="RUB"
    )

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    items: Mapped[list["Item"]] = relationship(back_populates="user")

    transactions: Mapped[list["Transaction"]] = relationship(back_populates="user")
    plans: Mapped[list["Plan"]] = relationship(back_populates="user")
    plan_snapshots: Mapped[list["PlanSnapshot"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    limits: Mapped[list["Goal"]] = relationship(back_populates="user")
    categories: Mapped[list["Category"]] = relationship(back_populates="owner")
    category_states: Mapped[list["UserCategoryState"]] = relationship(
        back_populates="user"
    )
    counterparties: Mapped[list["Counterparty"]] = relationship(back_populates="owner")
    counterparty_states: Mapped[list["UserCounterpartyState"]] = relationship(
        back_populates="user"
    )
    onboarding_states: Mapped[list["OnboardingState"]] = relationship(
        back_populates="user"
    )
    user_integrations: Mapped[list["UserIntegration"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    mcp_personal_access_tokens: Mapped[list["McpPersonalAccessToken"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    push_subscriptions: Mapped[list["PushSubscription"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    ai_provider_connections: Mapped[list["AiProviderConnection"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    ai_chat_threads: Mapped[list["AiChatThread"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    ai_chat_actions: Mapped[list["AiChatAction"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    ai_user_memories: Mapped[list["AiUserMemory"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    ai_token_usage_events: Mapped[list["AiTokenUsageEvent"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    ai_token_balance: Mapped["AiUserTokenBalance | None"] = relationship(
        back_populates="user", cascade="all, delete-orphan", uselist=False
    )

    @property
    def email_verified(self) -> bool:
        return self.email_verified_at is not None

    @property
    def has_password(self) -> bool:
        return bool(self.password_hash)

    @property
    def yandex_linked(self) -> bool:
        return bool(self.yandex_id)

    @property
    def vk_linked(self) -> bool:
        return bool(self.vk_id)


class ProviderProfileReview(Base):
    __tablename__ = "provider_profile_reviews"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    provider: Mapped[str] = mapped_column(String(16), primary_key=True)
    subject: Mapped[str] = mapped_column(String(64), nullable=False)
    version: Mapped[str] = mapped_column(String(40), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ignored: Mapped[dict] = mapped_column(JSONB, nullable=False)
    proposed: Mapped[dict] = mapped_column(JSONB, nullable=False)
    baseline: Mapped[dict] = mapped_column(JSONB, nullable=False)
    photo_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)


class AiProviderConnection(Base):
    """BYOK LLM provider credentials (DeepSeek, Yandex AI Studio, …)."""

    __tablename__ = "ai_provider_connections"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    api_key_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    default_model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    base_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Провайдер-специфичные поля, напр. {"folder_id": "..."} для Yandex AI Studio.
    settings_json: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship(back_populates="ai_provider_connections")

    __table_args__ = (
        UniqueConstraint(
            "user_id", "provider", name="ux_ai_provider_connections_user_provider"
        ),
    )


class AiChatThread(Base):
    __tablename__ = "ai_chat_threads"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False, server_default="Новый чат")
    provider: Mapped[str] = mapped_column(String(40), nullable=False, server_default="deepseek")
    model: Mapped[str] = mapped_column(String(120), nullable=False, server_default="deepseek-chat")
    is_primary: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false", default=False
    )
    summary_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    summary_until_message_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_read_message_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship(back_populates="ai_chat_threads")
    messages: Mapped[list["AiChatMessage"]] = relationship(
        back_populates="thread",
        cascade="all, delete-orphan",
        order_by="AiChatMessage.created_at, AiChatMessage.id",
    )

    __table_args__ = (
        Index(
            "ux_ai_chat_threads_user_primary",
            "user_id",
            unique=True,
            postgresql_where=text("is_primary = true"),
        ),
    )


class AiChatMessage(Base):
    __tablename__ = "ai_chat_messages"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    thread_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("ai_chat_threads.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    content: Mapped[str | None] = mapped_column(Text, nullable=True)
    tool_call_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    tool_calls_json: Mapped[list | dict | None] = mapped_column(JSONB, nullable=True)
    # DeepSeek thinking mode: must be replayed on later turns when tools are sent.
    reasoning_content: Mapped[str | None] = mapped_column(Text, nullable=True)
    ui_cards_json: Mapped[list | dict | None] = mapped_column(JSONB, nullable=True)
    quick_replies_json: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    attachments_json: Mapped[list | dict | None] = mapped_column(JSONB, nullable=True)
    # Aggregated token usage of the AI turn that produced this assistant message.
    usage_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    persona_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    thread: Mapped["AiChatThread"] = relationship(back_populates="messages")

    __table_args__ = (
        Index(
            "ix_ai_chat_messages_thread_created",
            "thread_id",
            "created_at",
            "id",
        ),
    )


class AiUserMemory(Base):
    """Долговременная память паттернов пользователя для единого AI-чата."""

    __tablename__ = "ai_user_memories"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    key: Mapped[str] = mapped_column(String(80), nullable=False)
    value: Mapped[dict | list | None] = mapped_column(JSONB, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship(back_populates="ai_user_memories")

    __table_args__ = (
        UniqueConstraint("user_id", "key", name="ux_ai_user_memories_user_key"),
        Index("ix_ai_user_memories_user_id", "user_id"),
    )


class AiUserTokenBalance(Base):
    """Aggregated AI token usage for quota checks and cabinet display."""

    __tablename__ = "ai_user_token_balances"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    used_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    platform_used_tokens: Mapped[int] = mapped_column(
        BigInteger, nullable=False, server_default="0"
    )
    prompt_tokens: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    completion_tokens: Mapped[int] = mapped_column(
        BigInteger, nullable=False, server_default="0"
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship(back_populates="ai_token_balance")


class AiTokenUsageEvent(Base):
    """Per-call AI token ledger."""

    __tablename__ = "ai_token_usage_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    source: Mapped[str] = mapped_column(String(40), nullable=False, server_default="chat")
    billed_to: Mapped[str] = mapped_column(String(20), nullable=False, server_default="platform")
    prompt_tokens: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    completion_tokens: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    total_tokens: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    cache_hit_tokens: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    cache_miss_tokens: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    reasoning_tokens: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    credits_micro: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    thread_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    turn_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    round_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stage: Mapped[str | None] = mapped_column(String(30), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="ai_token_usage_events")

    __table_args__ = (
        Index("ix_ai_token_usage_events_user_created", "user_id", "created_at", "id"),
        Index(
            "ix_ai_token_usage_events_thread_created",
            "thread_id",
            "created_at",
            "id",
        ),
    )


class AiChatAction(Base):
    """Журнал изменений данных, которые сделал ИИ в чатах пользователя.

    Строка живёт отдельно от переписки: удаление чата не стирает след,
    чтобы другой чат мог найти действие и откатить его.
    """

    __tablename__ = "ai_chat_actions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    thread_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("ai_chat_threads.id", ondelete="SET NULL"), nullable=True
    )
    thread_title: Mapped[str] = mapped_column(String(200), nullable=False, server_default="")
    tool_message_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("ai_chat_messages.id", ondelete="SET NULL"), nullable=True
    )
    tool_name: Mapped[str] = mapped_column(String(120), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    entity_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    entity_ids: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    args_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    effect_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    undo_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    reversible: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    ok: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    rolled_back_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rolled_back_by_action_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    user: Mapped["User"] = relationship(back_populates="ai_chat_actions")
    thread: Mapped[Optional["AiChatThread"]] = relationship(
        foreign_keys=[thread_id],
        passive_deletes=True,
    )

    __table_args__ = (
        UniqueConstraint("tool_message_id", name="ux_ai_chat_actions_tool_message_id"),
        Index("ix_ai_chat_actions_user_created", "user_id", "created_at"),
        Index("ix_ai_chat_actions_thread_id", "thread_id"),
    )


class McpPersonalAccessToken(Base):
    """Scoped bearer token for MCP clients (Inspector / automation)."""

    __tablename__ = "mcp_personal_access_tokens"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    user: Mapped["User"] = relationship(back_populates="mcp_personal_access_tokens")

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    token_prefix: Mapped[str] = mapped_column(String(32), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    scopes: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")

    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class McpOAuthClient(Base):
    """OAuth 2.1 dynamic client registration store for MCP ChatGPT connectors."""

    __tablename__ = "mcp_oauth_clients"

    client_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    client_secret_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    client_id_issued_at: Mapped[int] = mapped_column(Integer, nullable=False)
    client_secret_expires_at: Mapped[int | None] = mapped_column(Integer, nullable=True)
    redirect_uris: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")
    grant_types: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")
    response_types: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")
    token_endpoint_auth_method: Mapped[str | None] = mapped_column(String(64), nullable=True)
    scope: Mapped[str | None] = mapped_column(Text, nullable=True)
    client_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    client_uri: Mapped[str | None] = mapped_column(Text, nullable=True)
    metadata_extra: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class McpOAuthAuthCode(Base):
    __tablename__ = "mcp_oauth_auth_codes"

    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    client_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("mcp_oauth_clients.client_id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    redirect_uri: Mapped[str] = mapped_column(Text, nullable=False)
    redirect_uri_provided_explicitly: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true"
    )
    scopes: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")
    code_challenge: Mapped[str] = mapped_column(String(128), nullable=False)
    resource: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class McpOAuthToken(Base):
    __tablename__ = "mcp_oauth_tokens"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    token_type: Mapped[str] = mapped_column(String(20), nullable=False)  # access | refresh
    client_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("mcp_oauth_clients.client_id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    scopes: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")
    resource: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Link access↔refresh for joint revocation (hash of the sibling token).
    sibling_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint("token_type in ('access','refresh')", name="ck_mcp_oauth_tokens_type"),
    )


class McpOAuthLoginSession(Base):
    """Transient authorize state between /authorize → login → consent → code."""

    __tablename__ = "mcp_oauth_login_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    client_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("mcp_oauth_clients.client_id", ondelete="CASCADE"), nullable=False
    )
    params: Mapped[dict] = mapped_column(JSONB, nullable=False)
    user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class OnboardingState(Base):
    __tablename__ = "onboarding_states"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), primary_key=True
    )
    device_type: Mapped[str] = mapped_column(String(10), primary_key=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="PENDING"
    )

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship(back_populates="onboarding_states")

    __table_args__ = (
        CheckConstraint(
            "device_type in ('WEB','MOBILE')",
            name="ck_onboarding_states_device_type",
        ),
        CheckConstraint(
            "status in ('PENDING','POSTPONED','IN_PROGRESS','COMPLETED','SKIPPED')",
            name="ck_onboarding_states_status",
        ),
    )


class Currency(Base):
    __tablename__ = "currencies"

    iso_char_code: Mapped[str] = mapped_column(String(3), primary_key=True)
    iso_num_code: Mapped[str] = mapped_column(String(3), nullable=False)
    nominal: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    eng_name: Mapped[str] = mapped_column(String(200), nullable=False)

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    items: Mapped[list["Item"]] = relationship(back_populates="currency")


class FxRate(Base):
    __tablename__ = "fx_rates"

    rate_date: Mapped[date] = mapped_column(Date, primary_key=True)
    char_code: Mapped[str] = mapped_column(String(3), primary_key=True)
    nominal: Mapped[int] = mapped_column(Integer, nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    rate: Mapped[float] = mapped_column(Float, nullable=False)

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class MarketInstrument(Base):
    __tablename__ = "market_instruments"

    secid: Mapped[str] = mapped_column(String(50), primary_key=True)
    provider: Mapped[str] = mapped_column(String(20), nullable=False, server_default="MOEX")
    isin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    short_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    name: Mapped[str | None] = mapped_column(String(300), nullable=True)
    type_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    engine: Mapped[str | None] = mapped_column(String(50), nullable=True)
    market: Mapped[str | None] = mapped_column(String(50), nullable=True)
    default_board_id: Mapped[str | None] = mapped_column(String(20), nullable=True)
    currency_code: Mapped[str | None] = mapped_column(String(3), nullable=True)
    lot_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    face_value_cents: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    is_traded: Mapped[bool | None] = mapped_column(Boolean, nullable=True)

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    items: Mapped[list["Item"]] = relationship(back_populates="instrument")

    __table_args__ = (
        UniqueConstraint("provider", "secid", name="ux_market_instruments_provider_secid"),
    )


class MarketPrice(Base):
    __tablename__ = "market_prices"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    instrument_id: Mapped[str] = mapped_column(
        String(50), ForeignKey("market_instruments.secid"), nullable=False
    )
    board_id: Mapped[str] = mapped_column(String(20), nullable=False)
    price_date: Mapped[date] = mapped_column(Date, nullable=False)
    price_time: Mapped[DateTime | None] = mapped_column(DateTime, nullable=True)
    price_cents: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # price_usd_cents не маппим в ORM, чтобы не ломать запросы при неприменённой миграции; читаем/пишем при необходимости через raw SQL
    price_percent_bp: Mapped[int | None] = mapped_column(Integer, nullable=True)
    accint_cents: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    yield_bp: Mapped[int | None] = mapped_column(Integer, nullable=True)
    currency_code: Mapped[str | None] = mapped_column(String(3), nullable=True)
    source: Mapped[str | None] = mapped_column(String(30), nullable=True)

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    instrument: Mapped["MarketInstrument"] = relationship()

    __table_args__ = (
        UniqueConstraint(
            "instrument_id", "board_id", "price_date", name="ux_market_prices_instrument_board_date"
        ),
    )


class Counterparty(Base):
    __tablename__ = "counterparties"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    entity_type: Mapped[str] = mapped_column(String(10), nullable=False)
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    first_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    last_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    is_bank: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    logo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    logo_mime: Mapped[str | None] = mapped_column(String(50), nullable=True)
    logo_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    photo_mime: Mapped[str | None] = mapped_column(String(50), nullable=True)
    photo_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    owner_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=True
    )
    synonyms: Mapped[list] = mapped_column(
        JSONB, default=list, nullable=False, server_default="[]"
    )
    source: Mapped[str] = mapped_column(String(20), nullable=False, server_default="MANUAL")
    """MANUAL | AI — кто создал запись (UI vs ассистент/MCP)."""

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    deleted_at: Mapped[DateTime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    owner: Mapped[Optional["User"]] = relationship(back_populates="counterparties")
    items: Mapped[list["Item"]] = relationship(back_populates="counterparty")
    user_states: Mapped[list["UserCounterpartyState"]] = relationship(
        back_populates="counterparty"
    )

    __table_args__ = (
        CheckConstraint(
            "entity_type in ('LEGAL','PERSON')",
            name="ck_counterparties_entity_type",
        ),
    )


class UserCounterpartyState(Base):
    """Per-user overrides for counterparties (e.g. personal synonyms on defaults)."""

    __tablename__ = "user_counterparty_state"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    counterparty_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("counterparties.id", ondelete="CASCADE"), primary_key=True
    )
    synonyms: Mapped[list] = mapped_column(
        JSONB, default=list, nullable=False, server_default="[]"
    )

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship(back_populates="counterparty_states")
    counterparty: Mapped["Counterparty"] = relationship(back_populates="user_states")


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    parent_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("categories.id"), nullable=True
    )
    scope: Mapped[str] = mapped_column(String(10), nullable=False)
    icon_name: Mapped[str | None] = mapped_column(String(50), nullable=True)
    owner_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=True
    )
    photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    photo_mime: Mapped[str | None] = mapped_column(String(50), nullable=True)
    photo_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    photo_updated_at: Mapped[DateTime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    archived_at: Mapped[DateTime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    synonyms: Mapped[list] = mapped_column(
        JSONB, default=list, nullable=False, server_default="[]"
    )
    source: Mapped[str] = mapped_column(String(20), nullable=False, server_default="MANUAL")
    """MANUAL | AI — кто создал запись (UI vs ассистент/MCP)."""

    parent: Mapped[Optional["Category"]] = relationship(
        "Category", remote_side="Category.id", back_populates="children"
    )
    children: Mapped[list["Category"]] = relationship(back_populates="parent")
    owner: Mapped[Optional["User"]] = relationship(back_populates="categories")
    user_states: Mapped[list["UserCategoryState"]] = relationship(
        back_populates="category"
    )

    __table_args__ = (
        CheckConstraint("scope in ('INCOME','EXPENSE','BOTH')", name="ck_categories_scope"),
    )


class UserCategoryState(Base):
    __tablename__ = "user_category_state"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), primary_key=True
    )
    category_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("categories.id"), primary_key=True
    )
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    icon_override: Mapped[str | None] = mapped_column(String(50), nullable=True)

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user: Mapped["User"] = relationship(back_populates="category_states")
    category: Mapped["Category"] = relationship(back_populates="user_states")


class UserIntegration(Base):
    __tablename__ = "user_integrations"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    user: Mapped["User"] = relationship(back_populates="user_integrations")
    provider: Mapped[str] = mapped_column(String(30), nullable=False)
    token_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_sync_at: Mapped[DateTime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    sandbox: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    # T-Invest GetInfo snapshot (for cabinet + integration details)
    tbank_is_premium: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    tbank_is_qualified: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    tbank_risk_category: Mapped[str | None] = mapped_column(String(80), nullable=True)
    tbank_info_raw: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    tbank_info_fetched_at: Mapped[DateTime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    tbank_wizard_import_completed_at: Mapped[DateTime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    broker_account_links: Mapped[list["BrokerAccountLink"]] = relationship(
        back_populates="integration", cascade="all, delete-orphan"
    )
    imported_operations: Mapped[list["BrokerImportedOperation"]] = relationship(
        back_populates="integration", cascade="all, delete-orphan"
    )
    position_links: Mapped[list["BrokerPositionLink"]] = relationship(
        back_populates="integration", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint("user_id", "provider", name="ux_user_integrations_user_provider"),
    )


class BrokerAccountLink(Base):
    __tablename__ = "broker_account_links"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    integration_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("user_integrations.id", ondelete="CASCADE"), nullable=False
    )
    integration: Mapped["UserIntegration"] = relationship(back_populates="broker_account_links")
    external_account_id: Mapped[str] = mapped_column(String(100), nullable=False)
    item_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("items.id", ondelete="SET NULL"), nullable=True
    )
    item: Mapped[Optional["Item"]] = relationship(foreign_keys=[item_id])
    display_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    account_type_hint: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    __table_args__ = (
        UniqueConstraint(
            "integration_id",
            "external_account_id",
            name="ux_broker_account_links_integration_external",
        ),
    )


class BrokerImportedOperation(Base):
    __tablename__ = "broker_imported_operations"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    integration_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("user_integrations.id", ondelete="CASCADE"), nullable=False
    )
    integration: Mapped["UserIntegration"] = relationship(back_populates="imported_operations")
    external_operation_id: Mapped[str] = mapped_column(String(120), nullable=False)
    transaction_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("transactions.id", ondelete="CASCADE"), nullable=False
    )
    transaction: Mapped["Transaction"] = relationship()
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint(
            "integration_id",
            "external_operation_id",
            name="ux_broker_imported_ops_integration_extid",
        ),
    )


class BrokerPositionLink(Base):
    __tablename__ = "broker_position_links"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    integration_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("user_integrations.id", ondelete="CASCADE"), nullable=False
    )
    integration: Mapped["UserIntegration"] = relationship(back_populates="position_links")
    external_account_id: Mapped[str] = mapped_column(String(100), nullable=False)
    figi: Mapped[str] = mapped_column(String(50), nullable=False)
    item_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("items.id", ondelete="CASCADE"), nullable=False
    )
    item: Mapped["Item"] = relationship(
        "Item", back_populates="broker_position_links", foreign_keys=[item_id]
    )
    # Последние значения с синка по паре (счёт интеграции + FIGI); сумма по ссылкам → Item.position_lots / current_value_rub.
    sync_position_lots: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    sync_value_rub_kopecks: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    __table_args__ = (
        UniqueConstraint(
            "integration_id",
            "external_account_id",
            "figi",
            name="ux_broker_position_links_integration_account_figi",
        ),
    )


class Item(Base):
    __tablename__ = "items"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    user: Mapped[User] = relationship(back_populates="items")

    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    type_code: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    synonyms: Mapped[list] = mapped_column(
        JSONB, default=list, nullable=False, server_default="[]"
    )

    currency_code: Mapped[str] = mapped_column(
        String(3), ForeignKey("currencies.iso_char_code"), nullable=False
    )
    currency: Mapped[Currency] = relationship(back_populates="items")

    counterparty_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("counterparties.id"), nullable=True
    )
    counterparty: Mapped[Optional["Counterparty"]] = relationship(back_populates="items")

    account_last7: Mapped[str | None] = mapped_column(String(7), nullable=True)
    contract_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    card_last4: Mapped[str | None] = mapped_column(String(4), nullable=True)
    card_account_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("items.id"), nullable=True
    )
    card_kind: Mapped[str | None] = mapped_column(String(10), nullable=True)
    credit_limit: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    deposit_term_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    deposit_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    interest_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    interest_payout_order: Mapped[str | None] = mapped_column(String(20), nullable=True)
    interest_capitalization: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    interest_payout_account_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("items.id"), nullable=True
    )
    instrument_id: Mapped[str | None] = mapped_column(
        String(50), ForeignKey("market_instruments.secid"), nullable=True
    )
    instrument: Mapped[Optional["MarketInstrument"]] = relationship(back_populates="items")
    instrument_board_id: Mapped[str | None] = mapped_column(String(20), nullable=True)
    position_lots: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    lot_size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    face_value_cents: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    quantity_units: Mapped[float | None] = mapped_column(Numeric(20, 10), nullable=True)
    # Сделки при открытии (MOEX): список {"quantity_lots": int, "price_cents": int}
    opening_deals: Mapped[list | None] = mapped_column(JSONB, nullable=True)

    # Начальный остаток в ВАЛЮТЕ АКТИВА (минорные единицы: копейки для RUB, центы для USD и т.д.).
    initial_balance_minor: Mapped[int] = mapped_column("initial_balance_minor", BigInteger, nullable=False)
    # Текущее сальдо в валюте актива (минорные единицы). Для RUB = копейки; для не-RUB = центы в валюте.
    current_balance_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    # Рублёвый эквивалент текущего сальдо (копейки); кэш, пересчитывается при отдаче или при apply.
    current_value_rub: Mapped[int] = mapped_column(BigInteger, nullable=False)
    initial_acquisition_rub: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    start_date: Mapped[date] = mapped_column(
        Date, server_default=func.current_date(), nullable=False
    )
    open_date: Mapped[date] = mapped_column(Date, nullable=False)
    history_status: Mapped[str] = mapped_column(String(20), nullable=False)
    opening_counterparty_item_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("items.id"), nullable=True
    )
    primary_value_kind: Mapped[str | None] = mapped_column(String(20), nullable=True)

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    closed_at: Mapped[DateTime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    archived_at: Mapped[DateTime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source: Mapped[str] = mapped_column(String(20), nullable=False, server_default="MANUAL")
    """MANUAL | AI — кто создал запись (UI vs ассистент/MCP)."""

    photo_mime: Mapped[str | None] = mapped_column(String(50), nullable=True)
    photo_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    photo_updated_at: Mapped[DateTime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    actualization_frequency: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="MONTHLY", default="MONTHLY"
    )
    last_actualized_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    market_values: Mapped[list["ItemMarketValue"]] = relationship(
        back_populates="item",
        cascade="all, delete-orphan",
    )
    broker_position_links: Mapped[list["BrokerPositionLink"]] = relationship(
        back_populates="item",
    )
    balance_checkpoints: Mapped[list["ItemBalanceCheckpoint"]] = relationship(
        back_populates="item",
        cascade="all, delete-orphan",
    )

    __table_args__ = (
        CheckConstraint("kind in ('ASSET','LIABILITY')", name="ck_items_kind"),
        # Сальдо активов и обязательств может быть отрицательным (миграция w4x5y6z7a8b9 убрала ограничения)
        CheckConstraint(
            "card_kind is null or card_kind in ('DEBIT','CREDIT')",
            name="ck_items_card_kind",
        ),
        CheckConstraint(
            "credit_limit is null or credit_limit >= 0",
            name="ck_items_credit_limit_non_negative",
        ),
        CheckConstraint(
            "(card_kind != 'CREDIT') or (credit_limit is not null)",
            name="ck_items_credit_limit_required",
        ),
        CheckConstraint(
            "(card_kind = 'CREDIT') or (credit_limit is null)",
            name="ck_items_credit_limit_only_credit",
        ),
        CheckConstraint(
            "card_kind is null or type_code = 'bank_card'",
            name="ck_items_card_kind_only_bank_card",
        ),
        CheckConstraint(
            "history_status in ('NEW','HISTORICAL')",
            name="ck_items_history_status",
        ),
        CheckConstraint(
            "(position_lots is null) or (position_lots >= 0)",
            name="ck_items_position_lots_non_negative",
        ),
        CheckConstraint(
            "(quantity_units is null) or (quantity_units >= 0)",
            name="ck_items_quantity_units_non_negative",
        ),
        CheckConstraint(
            "(primary_value_kind is null) or (primary_value_kind in ('BALANCE','ACQUISITION','INVESTED','MARKET'))",
            name="ck_items_primary_value_kind",
        ),
        CheckConstraint(
            "actualization_frequency in ('DAILY','WEEKLY','MONTHLY','SEMIANNUAL','YEARLY','NEVER')",
            name="ck_items_actualization_frequency",
        ),
    )


class PushSubscription(Base):
    """Web Push subscription for a user device/browser."""

    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    user: Mapped["User"] = relationship(back_populates="push_subscriptions")
    endpoint: Mapped[str] = mapped_column(Text, nullable=False)
    p256dh: Mapped[str] = mapped_column(Text, nullable=False)
    auth: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("endpoint", name="ux_push_subscriptions_endpoint"),
        Index("ix_push_subscriptions_user_id", "user_id"),
    )


class ItemMarketValue(Base):
    __tablename__ = "item_market_values"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    user: Mapped["User"] = relationship()
    item_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("items.id"), nullable=False)
    item: Mapped["Item"] = relationship(back_populates="market_values")
    value_date: Mapped[date] = mapped_column(Date, nullable=False)
    value_rub: Mapped[int] = mapped_column(BigInteger, nullable=False)
    value_currency_cents: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    """Value in asset currency (kopecks/cents). When set, value_rub is legacy or computed for API."""
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class ItemBalanceCheckpoint(Base):
    """Контрольная точка сверки сальдо по активу на момент времени."""

    __tablename__ = "item_balance_checkpoints"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    user: Mapped["User"] = relationship()
    item_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("items.id", ondelete="CASCADE"), nullable=False)
    item: Mapped["Item"] = relationship(back_populates="balance_checkpoints")
    checkpoint_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )
    stated_balance_cents: Mapped[int] = mapped_column(BigInteger, nullable=False)
    """Указанное пользователем сальдо в валюте актива (копейки/центы)."""
    source: Mapped[str] = mapped_column(String(20), nullable=False, server_default="MANUAL")
    """MANUAL | IMPORTED | AI."""
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Plan(Base):
    """План — сущность-контейнер для плановых и фактических транзакций (без recurrence)."""

    __tablename__ = "plans"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    user: Mapped["User"] = relationship(back_populates="plans")

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    direction: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="EXPENSE"
    )  # INCOME | EXPENSE
    source: Mapped[str] = mapped_column(String(20), nullable=False, server_default="MANUAL")

    photo_mime: Mapped[str | None] = mapped_column(String(50), nullable=True)
    photo_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    photo_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    transactions: Mapped[list["Transaction"]] = relationship(back_populates="plan")

    __table_args__ = (
        CheckConstraint(
            "source in ('AI','MANUAL')",
            name="ck_plans_source",
        ),
        CheckConstraint(
            "direction in ('INCOME','EXPENSE')",
            name="ck_plans_direction",
        ),
    )


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    user: Mapped["User"] = relationship(back_populates="transactions")

    plan_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("plans.id"), nullable=True
    )
    plan: Mapped[Optional["Plan"]] = relationship(
        back_populates="transactions", foreign_keys=[plan_id]
    )
    realizes_planned_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("transactions.id"), nullable=True
    )
    realizes_planned: Mapped[Optional["Transaction"]] = relationship(
        foreign_keys=[realizes_planned_id], remote_side="Transaction.id"
    )

    transaction_date: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="Europe/Moscow", default="Europe/Moscow"
    )
    balance_applied: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true", default=True
    )
    source: Mapped[str | None] = mapped_column(String(30), nullable=True)

    primary_item_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("items.id"), nullable=False)
    primary_item: Mapped["Item"] = relationship(foreign_keys=[primary_item_id])

    primary_card_item_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("items.id"), nullable=True
    )
    primary_card_item: Mapped[Optional["Item"]] = relationship(
        foreign_keys=[primary_card_item_id]
    )

    counterparty_item_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("items.id"), nullable=True)
    counterparty_item: Mapped[Optional["Item"]] = relationship(foreign_keys=[counterparty_item_id])
    counterparty_card_item_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("items.id"), nullable=True
    )
    counterparty_card_item: Mapped[Optional["Item"]] = relationship(
        foreign_keys=[counterparty_card_item_id]
    )
    counterparty_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("counterparties.id"), nullable=True
    )
    counterparty: Mapped[Optional["Counterparty"]] = relationship(
        foreign_keys=[counterparty_id]
    )

    # Сумма в валюте счёта primary (минорные единицы: копейки, центы и т.д.). Может быть любая валюта, не только RUB.
    # Историческое имя колонки в БД — amount_rub (без миграции переименования).
    amount_primary_minor: Mapped[int] = mapped_column("amount_rub", BigInteger, nullable=False)
    amount_counterparty: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    primary_quantity_lots: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    counterparty_quantity_lots: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    primary_quantity_units: Mapped[float | None] = mapped_column(Numeric(20, 10), nullable=True)
    counterparty_quantity_units: Mapped[float | None] = mapped_column(Numeric(20, 10), nullable=True)

    direction: Mapped[str] = mapped_column(String(20), nullable=False)  # INCOME/EXPENSE/TRANSFER
    transaction_type: Mapped[str] = mapped_column(String(20), nullable=False)  # ACTUAL/PLANNED
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="CONFIRMED"
    )

    category_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("categories.id"), nullable=True
    )
    category: Mapped[Optional["Category"]] = relationship()

    comment: Mapped[str | None] = mapped_column(Text, nullable=True)

    related_item_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("items.id"), nullable=True
    )
    related_item: Mapped[Optional["Item"]] = relationship(
        foreign_keys=[related_item_id]
    )
    asset_link_type: Mapped[str | None] = mapped_column(String(30), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    parent_transaction_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("transactions.id"), nullable=True
    )
    parent_transaction: Mapped[Optional["Transaction"]] = relationship(
        foreign_keys=[parent_transaction_id], remote_side="Transaction.id"
    )
    child_transactions: Mapped[list["Transaction"]] = relationship(
        foreign_keys=[parent_transaction_id], back_populates="parent_transaction"
    )

    is_split_parent: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")

    @property
    def amount_rub(self) -> int:
        """Алиас для amount_primary_minor: API и Pydantic-схемы ожидают поле amount_rub при сериализации."""
        return self.amount_primary_minor

    @property
    def plan_name(self) -> str | None:
        return self.plan.name if self.plan else None

    __table_args__ = (
        CheckConstraint("direction in ('INCOME','EXPENSE','TRANSFER')", name="ck_transactions_direction"),
        CheckConstraint("transaction_type in ('ACTUAL','PLANNED')", name="ck_transactions_type"),
        CheckConstraint(
            "status in ('CONFIRMED','UNCONFIRMED','REALIZED','SKIPPED')",
            name="ck_transactions_status",
        ),
        CheckConstraint("amount_rub >= 0", name="ck_transactions_amount_non_negative"),
        CheckConstraint(
            "(source is null) or (source in ("
            "'AUTO_ITEM_OPENING','AUTO_ITEM_CLOSING','AUTO_ITEM_COMMISSION','MANUAL',"
            "'TBANK_IMPORT','AI_MCP_IMPORT'"
            "))",
            name="ck_transactions_source",
        ),
        CheckConstraint(
            "(asset_link_type is null) or (asset_link_type in ('ASSET_PURCHASE','ASSET_INVESTMENT','ASSET_EXPENSE','ASSET_SALE','ASSET_INCOME'))",
            name="ck_transactions_asset_link_type",
        ),
        # 1:1 план↔факт: одна PLANNED — не больше одной ACTUAL.
        Index(
            "uq_transactions_realizes_planned_id",
            "realizes_planned_id",
            unique=True,
            postgresql_where=text("realizes_planned_id IS NOT NULL"),
            sqlite_where=text("realizes_planned_id IS NOT NULL"),
        ),
    )


class Goal(Base):
    """Цель по категории (расходы или доходы) на период."""

    __tablename__ = "limits"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    user: Mapped["User"] = relationship(back_populates="limits")

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    period: Mapped[str] = mapped_column(String(20), nullable=False)
    custom_start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    custom_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    category_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("categories.id"), nullable=False
    )
    category: Mapped[Optional["Category"]] = relationship()

    amount_rub: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency_code: Mapped[str] = mapped_column(
        String(3), nullable=False, server_default="RUB", default="RUB"
    )
    status_reminders_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true", default=True
    )
    source: Mapped[str] = mapped_column(String(20), nullable=False, server_default="MANUAL")
    """MANUAL | AI — кто создал запись (UI vs ассистент/MCP)."""

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint(
            "period in ('WEEKLY','MONTHLY','YEARLY','CUSTOM')",
            name="ck_limits_period",
        ),
        CheckConstraint("amount_rub >= 0", name="ck_limits_amount_non_negative"),
        CheckConstraint(
            "(period = 'CUSTOM' and custom_start_date is not null and custom_end_date is not null) "
            "or (period <> 'CUSTOM' and custom_start_date is null and custom_end_date is null)",
            name="ck_limits_custom_dates",
        ),
        CheckConstraint(
            "(custom_start_date is null or custom_end_date is null) "
            "or (custom_start_date <= custom_end_date)",
            name="ck_limits_custom_date_order",
        ),
    )


class PlanSnapshot(Base):
    """Immutable срез планов, PLANNED-транзакций и бюджетов на момент as_of."""

    __tablename__ = "plan_snapshots"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    user: Mapped["User"] = relationship(back_populates="plan_snapshots")

    as_of: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str] = mapped_column(String(20), nullable=False)
    period_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    period_key: Mapped[str | None] = mapped_column(String(16), nullable=True)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    label: Mapped[str | None] = mapped_column(String(200), nullable=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "reason in ('period_start', 'on_change', 'manual')",
            name="ck_plan_snapshots_reason",
        ),
        CheckConstraint(
            "(period_type is null) or (period_type in ('WEEKLY', 'MONTHLY', 'YEARLY'))",
            name="ck_plan_snapshots_period_type",
        ),
        CheckConstraint(
            "(reason = 'period_start' and period_type is not null and period_key is not null) "
            "or (reason <> 'period_start' and period_type is null and period_key is null)",
            name="ck_plan_snapshots_period_fields",
        ),
        Index("ix_plan_snapshots_user_as_of", "user_id", "as_of"),
        Index("ix_plan_snapshots_user_created", "user_id", "created_at"),
        Index(
            "ux_plan_snapshots_period_baseline",
            "user_id",
            "period_type",
            "period_key",
            unique=True,
            postgresql_where=text(
                "reason = 'period_start' AND deleted_at IS NULL"
            ),
        ),
    )


class BudgetReminderSend(Base):
    """Один порог бюджета за период: 80% или превышение."""

    __tablename__ = "budget_reminder_sends"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    goal_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("limits.id"), nullable=False)
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    threshold: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "goal_id",
            "period_start",
            "threshold",
            name="ux_budget_reminder_sends_period_threshold",
        ),
    )


class DepositReminderSend(Base):
    """Напоминание о вкладе: заранее или в день окончания."""

    __tablename__ = "deposit_reminder_sends"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    item_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("items.id"), nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "item_id",
            "end_date",
            "kind",
            name="ux_deposit_reminder_sends_item_kind",
        ),
        CheckConstraint("kind in ('ADVANCE','END')", name="ck_deposit_reminder_sends_kind"),
    )


class NetWorthSnapshot(Base):
    """Чистые активы на дату итога периода, в копейках."""

    __tablename__ = "net_worth_snapshots"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    as_of: Mapped[date] = mapped_column(Date, nullable=False)
    net_worth_rub: Mapped[int] = mapped_column(BigInteger, nullable=False)

    __table_args__ = (
        UniqueConstraint("user_id", "as_of", name="ux_net_worth_snapshots_user_day"),
    )


class PendingRegistration(Base):
    """Заявка на регистрацию до подтверждения email одноразовым кодом."""

    __tablename__ = "pending_registrations"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(254), nullable=False, unique=True)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    code_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0", default=0)
    last_sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class EmailChangeRequest(Base):
    """Подтверждение нового email в личном кабинете."""

    __tablename__ = "email_change_requests"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    new_email: Mapped[str] = mapped_column(String(254), nullable=False)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    code_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0", default=0)
    last_sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class PasswordResetToken(Base):
    """Одноразовая ссылка восстановления пароля (хранится только HMAC-хеш)."""

    __tablename__ = "password_reset_tokens"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class AuthRateLimitEvent(Base):
    """События auth-эндпоинтов для БД rate limit (ключи хранятся только как HMAC)."""

    __tablename__ = "auth_rate_limit_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    action: Mapped[str] = mapped_column(String(48), nullable=False)
    key_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        Index("ix_auth_rate_limit_events_lookup", "action", "key_hash", "created_at"),
    )

