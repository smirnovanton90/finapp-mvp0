"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Coffee, ReceiptText, RotateCcw } from "lucide-react";
import {
  AdviceDemoStage,
  AnalyticsStage,
  BudgetsStage,
  CAPITAL_ITEMS,
  CapitalStage,
  ChatDemoStage,
  CurrencyStage,
  MONTHLY_TRAVEL_SAVINGS,
  PlannedPaymentsStage,
  onboardingCopy as copy,
} from "../onboarding-demos";
import s from "./orbit.module.css";

function Feature({ id, step, emphasis, children, preview }: {
  id: string;
  step: { title: string; body: string };
  emphasis: string;
  children?: ReactNode;
  preview: ReactNode;
}) {
  const index = step.title.indexOf(emphasis);
  return (
    <section className={s.split} id={id} aria-labelledby={id + "-title"}>
      <div className={s.copy}>
        <h2 id={id + "-title"}>
          {index < 0 ? step.title : <>{step.title.slice(0, index)}<em>{step.title.slice(index)}</em></>}
        </h2>
        <p>{step.body}{step.body.endsWith(".") ? "" : "."}</p>
        {children}
      </div>
      {preview}
    </section>
  );
}

// Keep the full example in the server HTML. Play only when it comes into view.
function Example({ label, children }: {
  label: string;
  children: (playback: "once" | "static") => ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!panel.current || !("IntersectionObserver" in window) ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setRun(1);
        observer.disconnect();
      }
    }, { threshold: 0.3 });
    observer.observe(panel.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={s.panel} ref={panel}>
      <div className={s.caption}>
        {label}
        <button type="button" className={s.replay} aria-label={"Повторить — " + label}
          onClick={() => setRun(value => value + 1)}>
          <RotateCcw size={16} /> Повторить
        </button>
      </div>
      <div key={run}>{children(run ? "once" : "static")}</div>
    </div>
  );
}

function CapitalExample() {
  const [count, setCount] = useState(CAPITAL_ITEMS.length);
  return (
    <Feature id="capital" step={copy.capital} emphasis="вместе" preview={
      <div className={s.panel + " " + s.capitalPanel}>
        <div className={s.caption}>Пример расчёта</div>
        <CapitalStage revealedCount={count} />
      </div>
    }>
      <p>У вас больше капитала, чем вы думаете. Посмотрите, как меняется сумма, если к деньгам на счетах добавить квартиру и вычесть остаток ипотеки.</p>
      <div className={s.modes} role="group" aria-label="Этап расчёта капитала">
        {["Счета", "+ Квартира", "− Ипотека"].map((label, index) => (
          <button key={label} type="button" aria-pressed={count === index + 1}
            onClick={() => setCount(index + 1)}>{label}</button>
        ))}
      </div>
    </Feature>
  );
}

function CurrencyExample() {
  return (
    <Feature
      id="currency"
      step={copy.currency}
      emphasis="любой валюте"
      preview={
        <div className={s.panel}>
          <div className={s.caption}>Пример пересчёта</div>
          <CurrencyStage autoPlay />
        </div>
      }
    >
      <p>
        Больше 40 валют: выберите базовую валюту в шапке на любом экране — капитал,
        отчёты, планы и бюджеты пересчитаются сразу. Исходные счета и операции
        остаются в своей валюте.
      </p>
    </Feature>
  );
}

function AccountingExample() {
  const [receipt, setReceipt] = useState(false);
  return (
    <Feature id="demo" step={copy.accounting} emphasis="без мучений" preview={
      <Example label="Пример диалога" key={String(receipt)}>
        {playback => <ChatDemoStage playback={playback} example={receipt ? "upload" : "coffee"} />}
      </Example>
    }>
      <p>Напишите сообщение, запишите голосовое или приложите файл. Финатик разберёт покупку и подберёт категорию.</p>
      <div className={s.modes} role="group" aria-label="Выберите пример операции">
        <button type="button" aria-pressed={!receipt} onClick={() => setReceipt(false)}><Coffee size={18} />Кофе</button>
        <button type="button" aria-pressed={receipt} onClick={() => setReceipt(true)}><ReceiptText size={18} />Чек из магазина</button>
      </div>
    </Feature>
  );
}

function BudgetExample() {
  const [plans, setPlans] = useState(true);
  return (
    <Feature id="plan" step={copy.budgets} emphasis="планирование" preview={
      <div className={s.panel}>
        <div className={s.caption}>Пример бюджета</div>
        <BudgetsStage includePlans={plans} />
      </div>
    }>
      <p>На такси уже потрачено больше, чем планировали. На продукты ещё осталось 5 000 ₽. Сравните, как изменится капитал с учётом оставшихся доходов и расходов.</p>
      <div className={s.modes} role="group" aria-label="Данные для прогноза">
        <button type="button" aria-pressed={!plans} onClick={() => setPlans(false)}>Факт</button>
        <button type="button" aria-pressed={plans} onClick={() => setPlans(true)}>Факт + план</button>
      </div>
    </Feature>
  );
}

function PurchaseExample() {
  const [price, setPrice] = useState(100_000);
  const amount = price.toLocaleString("ru-RU") + " ₽";
  return (
    <Feature id="advice" step={copy.advice} emphasis="с Финатиком" preview={
      <Example label="Пример совета">
        {playback => <AdviceDemoStage playback={playback} price={price} />}
      </Example>
    }>
      <p>Допустим, вы откладываете на отпуск по {MONTHLY_TRAVEL_SAVINGS.toLocaleString("ru-RU")} ₽ в месяц. Измените цену телефона и посмотрите, на сколько месяцев отложится поездка.</p>
      <div className={s.calculator}>
        <label htmlFor="phone-price">Цена телефона <output htmlFor="phone-price">{amount}</output></label>
        <input id="phone-price" aria-label="Цена телефона" aria-valuetext={amount}
          type="range" min={20000} max={120000} step={10000} value={price}
          onChange={event => setPrice(event.target.valueAsNumber)}
          style={{ backgroundSize: `${(price - 20000) / 1000}% 5px, 100% 5px` }} />
        <div className={s.scale}><span>20 000 ₽</span><span>120 000 ₽</span></div>
      </div>
    </Feature>
  );
}

export function OnboardingExamples() {
  return (
    <>
      <CapitalExample />
      <CurrencyExample />
      <AccountingExample />
      <Feature id="insights" step={copy.analytics} emphasis="на ладони" preview={
        <Example label="Пример отчёта">
          {playback => <AnalyticsStage playback={playback} />}
        </Example>
      }>
        <p>Финатик заметит, что поездки на такси стали обходиться дороже. Спросите, сколько вы потратили за месяц и как это сказалось на приросте капитала.</p>
      </Feature>
      <Feature id="payments" step={copy.payments} emphasis="заплатить" preview={
        <Example label="Пример напоминания">
          {playback => <PlannedPaymentsStage playback={playback} />}
        </Example>
      }>
        <p>Сегодня пора внести квартплату, а платёж за интернет уже просрочен. Откройте список платежей, чтобы увидеть, что требует внимания в первую очередь.</p>
      </Feature>
      <BudgetExample />
      <PurchaseExample />
    </>
  );
}
