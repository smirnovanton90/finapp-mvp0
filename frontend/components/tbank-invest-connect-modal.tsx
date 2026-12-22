"use client";

import * as React from "react";
import { Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmModal } from "@/components/confirm-modal";
import { Button } from "@/components/ui/button";
import { AuthInput } from "@/components/ui/auth-input";
import { FormField } from "@/components/ui/form-field";
import { TbankProfileInfoBadges } from "@/components/tbank-profile-info-badges";
import { CreateCounterpartyModal } from "@/components/create-counterparty-modal";
import {
  TbankAccountCard,
  getInitialTbankAccountCardState,
  getTbankAccountValidationError,
  tbankAccountDisplayName,
  type TbankAccountCardAccount,
  type TbankAccountCardState,
} from "@/components/tbank-account-card";
import { useAccountingStart } from "@/components/accounting-start-context";
import {
  ACTIVE_TEXT_DARK,
  ACCENT,
  ACCENT2,
  BACKGROUND_DT,
  MODAL_BG,
  PLACEHOLDER_COLOR_DARK,
} from "@/lib/colors";
import { cn } from "@/lib/utils";
import {
  API_BASE,
  completeTbankImport,
  createItem,
  fetchCounterparties,
  fetchItems,
  fetchTbankAccounts,
  fetchTbankInfo,
  patchIntegration,
  previewTbankImport,
  putAccountLinks,
  type TbankAccountOut,
} from "@/lib/api";
import { parseRubToCents } from "@/lib/format-rub";
import { getTypeOptionsForKind, normalizeDisplayTypeCode } from "@/lib/item-type-options";
import {
  getTbankOperationTypeLabel,
  sortedTbankTypeEntries,
} from "@/lib/tbank-operation-type-labels";

/** Минимальная длина токена перед запросом профиля (debounce после ввода). */
const TBANK_TOKEN_PROBE_MIN_LEN = 12;
const TBANK_TOKEN_PROBE_DEBOUNCE_MS = 650;

const STEPS_TBANK_INVEST = [
  { key: 1, label: "Токен" },
  { key: 2, label: "Счета" },
  { key: 3, label: "Импорт" },
] as const;

type TbankStep = 1 | 2 | 3;

export type TbankInvestConnectModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Идентификатор интеграции T-Invest (tbank_invest_api) */
  tbankIntegrationId?: number | null;
  /** Вызывается при завершении подключения/импорта */
  onFinish?: () => void;
};

function toCardAccount(account: TbankAccountOut): TbankAccountCardAccount {
  return {
    external_account_id: account.external_account_id,
    name: tbankAccountDisplayName(account),
    currency: "RUB",
    opened_date: account.opened_date ?? null,
  };
}

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function namesMatch(a: string, b: string): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function findMatchingItemId(
  importedAccountName: string,
  existingItems: Awaited<ReturnType<typeof fetchItems>>
): number | null {
  if (!importedAccountName?.trim() || !existingItems?.length) return null;
  for (const item of existingItems) {
    const itemName = (item.name ?? "").trim();
    if (itemName && namesMatch(importedAccountName, itemName)) return item.id;
    const syns = item.synonyms ?? [];
    for (const s of syns) {
      const t = (s ?? "").trim();
      if (t && namesMatch(importedAccountName, t)) return item.id;
    }
  }
  return null;
}

export function TbankInvestConnectModal({
  open,
  onOpenChange,
  tbankIntegrationId = null,
  onFinish,
}: TbankInvestConnectModalProps) {
  const { accountingStartDate } = useAccountingStart();
  const [step, setStep] = React.useState<TbankStep>(1);
  const [tbankToken, setTbankToken] = React.useState("");
  const [tbankInfo, setTbankInfo] = React.useState<Awaited<ReturnType<typeof fetchTbankInfo>> | null>(null);
  const [tbankAccounts, setTbankAccounts] = React.useState<TbankAccountOut[]>([]);
  const [tbankError, setTbankError] = React.useState<string | null>(null);
  const [tbankLoading, setTbankLoading] = React.useState(false);
  const [tbankProfileLoading, setTbankProfileLoading] = React.useState(false);
  const [tbankPreview, setTbankPreview] = React.useState<Awaited<ReturnType<typeof previewTbankImport>> | null>(null);
  const [isImporting, setIsImporting] = React.useState(false);
  const [accountCardStates, setAccountCardStates] = React.useState<
    Map<string, TbankAccountCardState>
  >(new Map());
  const [items, setItems] = React.useState<Awaited<ReturnType<typeof fetchItems>>>([]);
  const [counterparties, setCounterparties] = React.useState<
    Awaited<ReturnType<typeof fetchCounterparties>>
  >([]);
  const [addCounterpartyModalOpen, setAddCounterpartyModalOpen] = React.useState(false);
  const [addCounterpartyForAccountKey, setAddCounterpartyForAccountKey] = React.useState<string | null>(null);
  const [addCounterpartyDraftName, setAddCounterpartyDraftName] = React.useState("");
  const [confirmCloseOpen, setConfirmCloseOpen] = React.useState(false);
  const tbankProbeSeqRef = React.useRef(0);
  const tbankLastSuccessfulTokenRef = React.useRef<string | null>(null);
  const accountsStepAutoLinkApplied = React.useRef(false);
  const contentScrollRef = React.useRef<HTMLDivElement>(null);

  const stepAccounts = 2;
  const stepConfirm = 3;
  const isLastStep = step === stepConfirm;
  const stepLineWidth = 110;

  const cardAccounts = React.useMemo(
    () => tbankAccounts.map(toCardAccount),
    [tbankAccounts]
  );
  const cardAccountByKey = React.useMemo(() => {
    const map = new Map<string, TbankAccountCardAccount>();
    for (const account of cardAccounts) map.set(account.external_account_id, account);
    return map;
  }, [cardAccounts]);

  React.useEffect(() => {
    if (contentScrollRef.current) contentScrollRef.current.scrollTop = 0;
  }, [step]);

  React.useEffect(() => {
    if (open) {
      setStep(1);
      setTbankError(null);
      return;
    }
    setTbankToken("");
    setTbankInfo(null);
    setTbankAccounts([]);
    setTbankPreview(null);
    setTbankError(null);
    setTbankLoading(false);
    setTbankProfileLoading(false);
    setAccountCardStates(new Map());
    setConfirmCloseOpen(false);
    tbankProbeSeqRef.current += 1;
    tbankLastSuccessfulTokenRef.current = null;
    accountsStepAutoLinkApplied.current = false;
  }, [open]);

  const applyTbankTokenForStep1 = React.useCallback(
    async (tokenTrimmed: string, loadingKind: "profile" | "next"): Promise<boolean> => {
      if (!tbankIntegrationId) {
        setTbankError("Не выбран идентификатор интеграции.");
        return false;
      }
      const seq = ++tbankProbeSeqRef.current;
      if (loadingKind === "profile") setTbankProfileLoading(true);
      else setTbankLoading(true);
      setTbankError(null);
      try {
        await patchIntegration(tbankIntegrationId, {
          token: tokenTrimmed,
          sandbox: false,
        });
        const inf = await fetchTbankInfo(tbankIntegrationId);
        const acc = await fetchTbankAccounts(tbankIntegrationId);
        if (seq !== tbankProbeSeqRef.current) return false;
        setTbankInfo(inf);
        setTbankAccounts(acc);
        const nextStates = new Map<string, TbankAccountCardState>();
        for (const account of acc) {
          nextStates.set(
            account.external_account_id,
            getInitialTbankAccountCardState(toCardAccount(account))
          );
        }
        setAccountCardStates(nextStates);
        accountsStepAutoLinkApplied.current = false;
        tbankLastSuccessfulTokenRef.current = tokenTrimmed;
        return true;
      } catch (e) {
        if (seq !== tbankProbeSeqRef.current) return false;
        setTbankError(e instanceof Error ? e.message : "Ошибка проверки токена");
        setTbankInfo(null);
        setTbankAccounts([]);
        setAccountCardStates(new Map());
        tbankLastSuccessfulTokenRef.current = null;
        return false;
      } finally {
        if (seq === tbankProbeSeqRef.current) {
          if (loadingKind === "profile") setTbankProfileLoading(false);
          else setTbankLoading(false);
        }
      }
    },
    [tbankIntegrationId]
  );

  /** После ввода токена — с задержкой запрашиваем профиль и счета (без перехода на шаг 2). */
  React.useEffect(() => {
    if (!open || step !== 1) return;
    const t = tbankToken.trim();
    if (!tbankIntegrationId) return;

    if (!t) {
      tbankProbeSeqRef.current += 1;
      setTbankProfileLoading(false);
      setTbankInfo(null);
      setTbankAccounts([]);
      setAccountCardStates(new Map());
      tbankLastSuccessfulTokenRef.current = null;
      return;
    }

    if (t.length < TBANK_TOKEN_PROBE_MIN_LEN) {
      tbankProbeSeqRef.current += 1;
      setTbankProfileLoading(false);
      setTbankInfo(null);
      setTbankAccounts([]);
      setAccountCardStates(new Map());
      tbankLastSuccessfulTokenRef.current = null;
      setTbankError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      if (t !== tbankLastSuccessfulTokenRef.current) {
        setTbankInfo(null);
        setTbankAccounts([]);
        setAccountCardStates(new Map());
      }
      void applyTbankTokenForStep1(t, "profile");
    }, TBANK_TOKEN_PROBE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [open, step, tbankToken, tbankIntegrationId, applyTbankTokenForStep1]);

  React.useEffect(() => {
    if (step !== stepAccounts || !tbankAccounts.length) return;
    Promise.all([fetchItems(), fetchCounterparties()])
      .then(([itemsData, counterpartiesData]) => {
        setItems(itemsData);
        setCounterparties(counterpartiesData);
      })
      .catch(() => {
        setItems([]);
        setCounterparties([]);
      });
  }, [step, tbankAccounts.length]);

  React.useEffect(() => {
    if (step !== stepAccounts) {
      accountsStepAutoLinkApplied.current = false;
    }
  }, [step]);

  // Авто-сопряжение счетов: при совпадении названия с существующим активом/обязательством включаем режим привязки и выбираем его.
  React.useEffect(() => {
    if (
      step !== stepAccounts ||
      items.length === 0 ||
      accountCardStates.size === 0 ||
      accountsStepAutoLinkApplied.current
    ) {
      return;
    }
    accountsStepAutoLinkApplied.current = true;
    setAccountCardStates((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const [key, state] of next) {
        if (state.linkEnabled) continue;
        const account = cardAccountByKey.get(key);
        const accountName = account?.name ?? key;
        const matchId = findMatchingItemId(state.name || accountName, items);
        if (matchId != null) {
          next.set(key, {
            ...state,
            linkEnabled: true,
            linkedItemId: matchId,
          });
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [step, stepAccounts, items, accountCardStates.size, cardAccountByKey]);

  const getCounterpartyForItemId = React.useCallback(
    (id: number) => {
      const item = items.find((i) => i.id === id);
      if (!item?.counterparty_id) return null;
      return counterparties.find((c) => c.id === item.counterparty_id) ?? null;
    },
    [items, counterparties]
  );

  const accountValidationErrors = React.useMemo(() => {
    const map = new Map<string, string | null>();
    for (const account of cardAccounts) {
      const key = account.external_account_id;
      const state = accountCardStates.get(key) ?? getInitialTbankAccountCardState(account);
      map.set(key, getTbankAccountValidationError(account, state));
    }
    return map;
  }, [cardAccounts, accountCardStates]);

  const isoToDateKey = React.useCallback(
    (iso: string | null): string => {
      if (!iso) return (accountingStartDate ?? "").slice(0, 10) || "1970-01-01";
      try {
        const d = new Date(iso);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
      } catch {
        return iso.slice(0, 10);
      }
    },
    [accountingStartDate]
  );

  const getTbankAccountTitle = React.useCallback(
    (externalId: string) => {
      const a = tbankAccounts.find((x) => x.external_account_id === externalId);
      if (a?.name) return `${a.name} · ${externalId}`;
      return `Счёт ${externalId}`;
    },
    [tbankAccounts]
  );

  const runTbankCompleteImport = React.useCallback(async () => {
    if (!tbankIntegrationId) {
      setTbankError("Не выбран идентификатор интеграции.");
      return;
    }
    if (!accountingStartDate) {
      setTbankError("Сначала установите дату начала учёта.");
      return;
    }
    if (!tbankAccounts.length) {
      setTbankError("Сначала загрузите счета на шаге 1.");
      return;
    }
    setIsImporting(true);
    setTbankError(null);
    try {
      const createdIds: Record<string, number> = {};
      for (const acc of tbankAccounts) {
        const account = toCardAccount(acc);
        const key = account.external_account_id;
        const state = accountCardStates.get(key) ?? getInitialTbankAccountCardState(account);
        if (state.linkEnabled && state.linkedItemId) {
          createdIds[key] = state.linkedItemId;
          continue;
        }
        const openDateKey = isoToDateKey(acc.opened_date ?? null);
        const initial = parseRubToCents(state.balanceStr || "0");
        const item = await createItem({
          kind: state.kind,
          type_code: state.typeCode || "brokerage",
          name: (state.name || account.name || "").replace(/ · .+$/, ""),
          currency_code: state.currency ?? account.currency ?? "RUB",
          counterparty_id: state.counterpartyId ?? null,
          open_date: openDateKey,
          initial_balance_minor: Number.isFinite(initial) ? initial : 0,
        });
        createdIds[key] = item.id;
      }

      await putAccountLinks(
        tbankIntegrationId,
        Object.entries(createdIds).map(([external_account_id, item_id]) => ({
          external_account_id,
          item_id,
        }))
      );

      await completeTbankImport(tbankIntegrationId, {
        mappings: Object.entries(createdIds).map(([external_account_id, item_id]) => ({
          external_account_id,
          item_id,
          create_new: false,
          new_item_name: null,
        })),
      });

      onOpenChange(false);
      onFinish?.();
    } catch (e) {
      setTbankError(e instanceof Error ? e.message : "Ошибка импорта");
    } finally {
      setIsImporting(false);
    }
  }, [
    tbankIntegrationId,
    accountingStartDate,
    tbankAccounts,
    accountCardStates,
    isoToDateKey,
    onOpenChange,
    onFinish,
  ]);

  React.useEffect(() => {
    if (!open || step !== stepConfirm || !tbankIntegrationId) return;
    let cancelled = false;
    setTbankLoading(true);
    setTbankError(null);
    setTbankPreview(null);
    previewTbankImport(tbankIntegrationId)
      .then((p) => {
        if (!cancelled) setTbankPreview(p);
      })
      .catch((e) => {
        if (!cancelled) {
          setTbankError(e instanceof Error ? e.message : "Не удалось получить превью");
        }
      })
      .finally(() => {
        if (!cancelled) setTbankLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, step, stepConfirm, tbankIntegrationId]);

  const handleNext = async () => {
    if (step === 1) {
      if (!tbankIntegrationId) {
        setTbankError("Не выбран идентификатор интеграции.");
        return;
      }
      const t = tbankToken.trim();
      if (!t) {
        setTbankError("Введите токен.");
        return;
      }
      if (
        tbankLastSuccessfulTokenRef.current === t &&
        tbankInfo &&
        tbankAccounts.length > 0
      ) {
        setStep(2);
        return;
      }
      const ok = await applyTbankTokenForStep1(t, "next");
      if (ok) setStep(2);
      return;
    }
    if (step === 2) {
      setTbankError(null);
      if (!tbankAccounts.length) {
        setTbankError("Сначала загрузите счета на шаге 1.");
        return;
      }
      for (const account of cardAccounts) {
        const key = account.external_account_id;
        const state =
          accountCardStates.get(key) ?? getInitialTbankAccountCardState(account);
        const error = getTbankAccountValidationError(account, state);
        if (error) {
          setTbankError(error);
          return;
        }
      }
      setStep(3);
      return;
    }
    if (step === stepConfirm) {
      await runTbankCompleteImport();
    }
  };

  const handleBack = () => {
    if (step > 1) {
      setTbankError(null);
      setStep((s) => (s - 1) as TbankStep);
    }
  };

  const hasProgress = step > 1;

  const handleRequestClose = () => {
    if (hasProgress) {
      setConfirmCloseOpen(true);
    } else {
      onOpenChange(false);
    }
  };

  const handleConfirmClose = () => {
      onOpenChange(false);
  };

  const handleCancel = () => {
    handleRequestClose();
  };

  const stepperBox = (
    <div
      className="flex flex-col w-full"
      style={{
        backgroundColor: BACKGROUND_DT,
        borderRadius: 9,
        padding: "48px 24px 24px",
      }}
    >
      <div className="flex flex-row justify-center items-center w-full gap-0">
        {STEPS_TBANK_INVEST.map(({ key }, idx) => {
          const isPassed = step > key;
          const isCurrent = step === key;
          const isFilled = isPassed || isCurrent;
          return (
            <React.Fragment key={key}>
              <div
                className="flex items-center justify-center shrink-0 box-border"
                style={{
                  width: 50,
                  height: 50,
                  backgroundColor: isFilled ? ACCENT2 : "transparent",
                  border: `2px solid ${ACCENT2}`,
                  borderRadius: 9,
                  boxShadow: isCurrent ? `0px 0px 50px ${ACCENT}` : undefined,
                }}
              >
                <span
                  style={{
                    color: ACTIVE_TEXT_DARK,
                    fontSize: 24,
                    fontWeight: 500,
                    lineHeight: "27px",
                  }}
                >
                  {key}
                </span>
              </div>
              {idx < STEPS_TBANK_INVEST.length - 1 && (
                <div
                  className="flex items-center shrink-0"
                  style={{ width: stepLineWidth, height: 50 }}
                >
                  <div
                    className="w-full"
                    style={{ height: 0, borderTop: `2px solid ${ACCENT2}` }}
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
      <div className="flex flex-row justify-center items-start w-full gap-0 mt-6">
        {STEPS_TBANK_INVEST.map(({ key, label }, idx) => {
          const isPassed = step > key;
          const isCurrent = step === key;
          const isFilled = isPassed || isCurrent;
          return (
            <React.Fragment key={key}>
              <div className="flex justify-center shrink-0" style={{ width: 50 }}>
                <span
                  className="text-center block"
                  style={{
                    color: isFilled ? ACTIVE_TEXT_DARK : PLACEHOLDER_COLOR_DARK,
                    fontSize: 14,
                    fontWeight: 400,
                    lineHeight: "20px",
                    width: 120,
                    maxWidth: 120,
                    overflowWrap: "break-word",
                  }}
                >
                  {label}
                </span>
              </div>
              {idx < STEPS_TBANK_INVEST.length - 1 && (
                <div className="shrink-0" style={{ width: stepLineWidth }} />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (next === false) {
            handleRequestClose();
          } else {
            onOpenChange(next);
          }
        }}
        modal={true}
      >
        <DialogContent
          title="Подключение Т-Инвестиции"
          overlayClassName="z-[100] bg-black/60"
          containerClassName="z-[100]"
          onInteractOutside={(e) => {
            const target = e.target as HTMLElement;
            if (
              target.closest?.("[data-selector-dropdown]") ||
              target.closest?.(".selector-dropdown") ||
              target.closest?.(".import-add-counterparty-modal")
            ) {
              e.preventDefault();
            }
          }}
          onPointerDownOutside={(e) => {
            const target = e.target as HTMLElement;
            if (
              target.closest?.("[data-selector-dropdown]") ||
              target.closest?.(".selector-dropdown") ||
              target.closest?.(".import-add-counterparty-modal")
            ) {
              e.preventDefault();
            }
          }}
          className={cn(
            "w-full max-w-[calc(100%-2rem)] h-[920px] max-h-[min(920px,100dvh)] p-0 gap-0 overflow-hidden flex flex-col",
            "border-0 rounded-[9px]"
          )}
          style={{
            backgroundColor: MODAL_BG,
            width: 1000,
            maxWidth: "min(1000px, calc(100vw - 2rem))",
          }}
        >
          <div className="flex flex-col w-full h-full min-h-0">
            <DialogHeader className="px-6 pt-6 pb-4 shrink-0">
              <DialogTitle
                className="flex items-center gap-3 text-[32px] font-medium"
                style={{ color: ACTIVE_TEXT_DARK }}
              >
                <Download className="w-8 h-8 shrink-0" />
                Подключение Т-Инвестиции
              </DialogTitle>
            </DialogHeader>

            <div className="shrink-0 px-6 pb-6">{stepperBox}</div>

            <div
              ref={contentScrollRef}
              className="flex-1 min-h-0 overflow-auto overscroll-contain px-6 py-6"
              style={{
                color: ACTIVE_TEXT_DARK,
                fontSize: 18,
                fontWeight: 400,
              }}
            >
              {step === 1 && (
                <div className="flex flex-col gap-6">
                  <h3
                    className="text-2xl font-medium"
                    style={{ color: ACTIVE_TEXT_DARK }}
                  >
                    Т-Инвестиции
                  </h3>
                  <p style={{ lineHeight: 1.4 }}>
                    Укажите токен доступа к API Т-Инвестиций. После проверки покажем
                    параметры профиля и перейдём к сопоставлению счетов.
                  </p>

                  {tbankError && (
                    <div
                      className="text-sm rounded-md border p-3"
                      style={{
                        color: "#FB4C4F",
                        backgroundColor: "rgba(251, 76, 79, 0.08)",
                        borderColor: "rgba(251, 76, 79, 0.3)",
                      }}
                    >
                      {tbankError}
                    </div>
                  )}

                  <div className="w-full">
                    <FormField label="Токен API T‑Invest">
                      <AuthInput
                        type="password"
                        autoComplete="off"
                        value={tbankToken}
                        onChange={(e) => setTbankToken(e.target.value)}
                        placeholder="Введите токен"
                        className="w-full min-w-0"
                      />
                    </FormField>
                  </div>

                  {tbankProfileLoading && !tbankInfo && (
                    <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                      Загрузка профиля…
                    </p>
                  )}

                  {tbankInfo && (
                    <TbankProfileInfoBadges info={tbankInfo} variant="modal" />
                  )}
                </div>
              )}

              {step === stepAccounts && (
                <div className="flex flex-col gap-4">
                  <div
                    className="shrink-0 text-center"
                    style={{
                      fontSize: 18,
                      fontWeight: 400,
                      color: ACTIVE_TEXT_DARK,
                      lineHeight: 1.4,
                    }}
                  >
                    <p className="mb-2">
                      Выберите, какие счета вы хотите импортировать, с каким типом,
                      названием, а также укажите текущий остаток
                    </p>
                    <p className="mb-2">
                      Также Вы можете связать импортируемый счет с уже имеющимся
                      активом/обязательством — для этого включите движок «Связать»
                    </p>
                  </div>
                  {tbankError && (
                    <p
                      className="text-base shrink-0"
                      style={{ color: "#FB4C4F" }}
                    >
                      {tbankError}
                    </p>
                  )}
                  <div className="flex flex-col gap-4 overflow-auto min-w-0">
                    {cardAccounts.map((account) => {
                      const key = account.external_account_id;
                      const cardState =
                        accountCardStates.get(key) ??
                        getInitialTbankAccountCardState(account);
                      return (
                        <TbankAccountCard
                          key={key}
                          account={account}
                          items={items}
                          state={cardState}
                          onChange={(next) => {
                            setAccountCardStates((prev) => {
                              const m = new Map(prev);
                              m.set(key, next);
                              return m;
                            });
                          }}
                          apiBase={API_BASE}
                          counterparties={counterparties}
                          onAddCounterparty={(draft) => {
                            setAddCounterpartyDraftName(draft);
                            setAddCounterpartyForAccountKey(key);
                            setAddCounterpartyModalOpen(true);
                          }}
                          validationError={accountValidationErrors.get(key) ?? null}
                          getCounterpartyForItemId={getCounterpartyForItemId}
                        />
                      );
                    })}
                  </div>
                </div>
              )}

              {step === stepConfirm && (
                <div className="flex flex-col gap-6">
                  {tbankError && (
                    <div
                      className="text-sm rounded-md border p-3"
                      style={{
                        color: "#FB4C4F",
                        backgroundColor: "rgba(251, 76, 79, 0.08)",
                        borderColor: "rgba(251, 76, 79, 0.3)",
                      }}
                    >
                      {tbankError}
                    </div>
                  )}

                  <div
                    className="rounded-[10px] p-5"
                    style={{ backgroundColor: BACKGROUND_DT }}
                  >
                    <div
                      className="text-base font-medium mb-3"
                      style={{ color: ACTIVE_TEXT_DARK }}
                    >
                      Превью операций
                    </div>

                    {tbankLoading && (
                      <p className="text-sm" style={{ color: PLACEHOLDER_COLOR_DARK }}>
                        Загрузка превью…
                      </p>
                    )}

                    {!tbankLoading && tbankPreview && (
                      <div className="space-y-4 mt-1">
                        {tbankPreview.accounts.map((a) => {
                          const impRows = sortedTbankTypeEntries(
                            a.importable_by_type ?? {}
                          );
                          const skipRows = sortedTbankTypeEntries(
                            a.not_imported_by_type ?? {}
                          );
                          return (
                            <div
                              key={a.external_account_id}
                              className="rounded-md border p-4"
                              style={{ borderColor: "rgba(255,255,255,0.1)" }}
                            >
                              <div
                                className="text-sm font-medium mb-3"
                                style={{ color: ACTIVE_TEXT_DARK }}
                              >
                                {getTbankAccountTitle(a.external_account_id)}
                              </div>

                              <div
                                className="text-xs font-medium uppercase tracking-wide mb-2"
                                style={{ color: PLACEHOLDER_COLOR_DARK }}
                              >
                                Импортируется
                              </div>
                              {impRows.length === 0 ? (
                                <p
                                  className="text-sm mb-4"
                                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                                >
                                  Нет операций
                                </p>
                              ) : (
                                <ul className="space-y-1.5 mb-4">
                                  {impRows.map(([typeKey, n]) => (
                                    <li
                                      key={`imp-${a.external_account_id}-${typeKey}`}
                                      className="flex justify-between gap-3 text-sm min-w-0"
                                      style={{ color: ACTIVE_TEXT_DARK }}
                                    >
                                      <span className="min-w-0 break-words">
                                        {getTbankOperationTypeLabel(typeKey)}
                                      </span>
                                      <span className="shrink-0 tabular-nums font-medium">
                                        {n}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}

                              <div
                                className="text-xs font-medium uppercase tracking-wide mb-2"
                                style={{ color: PLACEHOLDER_COLOR_DARK }}
                              >
                                Не импортируется
                              </div>
                              {skipRows.length === 0 ? (
                                <p
                                  className="text-sm"
                                  style={{ color: PLACEHOLDER_COLOR_DARK }}
                                >
                                  Нет операций
                                </p>
                              ) : (
                                <ul className="space-y-1.5">
                                  {skipRows.map(([typeKey, n]) => (
                                    <li
                                      key={`skip-${a.external_account_id}-${typeKey}`}
                                      className="flex justify-between gap-3 text-sm min-w-0"
                                      style={{ color: ACTIVE_TEXT_DARK }}
                                    >
                                      <span className="min-w-0 break-words">
                                        {getTbankOperationTypeLabel(typeKey)}
                                      </span>
                                      <span className="shrink-0 tabular-nums font-medium">
                                        {n}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {!tbankLoading && !tbankPreview && !tbankError && (
                      <p
                        className="text-sm mt-1"
                        style={{ color: PLACEHOLDER_COLOR_DARK }}
                      >
                        Нет данных превью.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 shrink-0 px-6 pb-6 pt-2">
              <Button
                variant="glass"
                className="h-12 rounded-lg border-0 px-6 font-normal"
                style={
                  {
                    "--glass-bg": "rgba(108, 93, 215, 0.22)",
                    "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
                    fontSize: 18,
                    fontWeight: 400,
                  } as React.CSSProperties
                }
                onClick={handleCancel}
              >
                Отмена
              </Button>
              {step > 1 && (
                <Button
                  variant="glass"
                  className="h-12 rounded-lg border-0 px-6 font-normal"
                  style={
                    {
                      "--glass-bg": "rgba(108, 93, 215, 0.22)",
                      "--glass-bg-hover": "rgba(108, 93, 215, 0.4)",
                      fontSize: 18,
                      fontWeight: 400,
                    } as React.CSSProperties
                  }
                  onClick={handleBack}
                >
                  Назад
                </Button>
              )}
              <Button
                variant="authPrimary"
                className="h-12 rounded-lg border-0 px-8 font-normal"
                style={
                  {
                    "--auth-primary-bg":
                      "linear-gradient(135deg, #483BA6 0%, #6C5DD7 57%, #6C5DD7 79%, #9487F3 100%)",
                    "--auth-primary-bg-hover":
                      "linear-gradient(315deg, #9487F3 0%, #6C5DD7 57%, #6C5DD7 79%, #483BA6 100%)",
                    fontSize: 18,
                    fontWeight: 400,
                  } as React.CSSProperties
                }
                onClick={() => void handleNext()}
                disabled={
                  isImporting ||
                  (step === 1 && (tbankLoading || tbankProfileLoading)) ||
                  (isLastStep && tbankLoading)
                }
              >
                {step === 1 && (tbankLoading || tbankProfileLoading)
                  ? "Проверка…"
                  : isImporting
                    ? "Импорт…"
                    : isLastStep
                      ? "Подключить"
                      : "Далее"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmModal
        open={confirmCloseOpen}
        onOpenChange={setConfirmCloseOpen}
        title="Закрыть подключение?"
        description="Прогресс подключения будет потерян."
        onConfirm={handleConfirmClose}
        confirmLabel="Закрыть"
        cancelLabel="Отмена"
        variant="primary"
        overlayClassName="z-[110] bg-black/60"
        containerClassName="z-[110]"
      />
      <CreateCounterpartyModal
        open={addCounterpartyModalOpen}
        onOpenChange={(next) => {
          setAddCounterpartyModalOpen(next);
          if (!next) {
            setAddCounterpartyForAccountKey(null);
            setAddCounterpartyDraftName("");
          }
        }}
        initialName={addCounterpartyDraftName || undefined}
        modal={false}
        onSuccess={(created) => {
          setCounterparties((prev) => [...prev, created]);
          if (addCounterpartyForAccountKey) {
            setAccountCardStates((prev) => {
              const m = new Map(prev);
              const state = m.get(addCounterpartyForAccountKey);
              if (state) {
                m.set(addCounterpartyForAccountKey, {
                  ...state,
                  counterpartyId: created.id,
                });
              }
              return m;
            });
          }
          setAddCounterpartyModalOpen(false);
          setAddCounterpartyForAccountKey(null);
        }}
        initialIsBank={(() => {
          if (!addCounterpartyForAccountKey) return false;
          const cardState = accountCardStates.get(addCounterpartyForAccountKey);
          if (!cardState) return false;
          const typeOptions = getTypeOptionsForKind(cardState.kind);
          const displayType = normalizeDisplayTypeCode(
            cardState.typeCode || "",
            cardState.kind
          );
          const effectiveType =
            cardState.typeCode && typeOptions.some((o) => o.code === cardState.typeCode)
              ? cardState.typeCode
              : displayType && typeOptions.some((o) => o.code === displayType)
                ? displayType
                : (typeOptions[0]?.code ?? "");
          return [
            "bank_account",
            "bank_card_debit",
            "bank_card_credit",
            "deposit",
            "savings_account",
          ].includes(effectiveType);
        })()}
        overlayClassName="z-[100] import-add-counterparty-modal"
        containerClassName="z-[100] import-add-counterparty-modal"
      />
    </>
  );
}
