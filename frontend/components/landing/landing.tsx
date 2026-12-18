import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Plus } from "lucide-react";
import { APP_ICON_PATH, AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import { AssistantDemo, HeaderMenu, Orbit, PurchaseDemo } from "./interactive";
import s from "./orbit.module.css";

const questions = [
  ["Как начать вести учёт?", "После регистрации расскажите ассистенту, что у вас есть и сколько вы должны. Начать можно с одной карты и её остатка. Имущество, инвестиции и кредиты можно добавить позже."],
  ["Нужно ли вводить каждую операцию вручную?", "Можно надиктовать расходы, написать о покупке в чате или прикрепить выписку. Если для учёта не хватает деталей, уточните их в диалоге. Проверяйте распознанные суммы, счета и категории."],
  ["Как Финатик считает чистый капитал?", "Из общей стоимости ваших активов Финатик вычитает остаток обязательств. Например, для квартиры в ипотеке учтите стоимость квартиры и оставшуюся сумму долга по кредиту."],
  ["На чём основан прогноз?", "Финатик учитывает остатки на счетах, фактические операции и запланированные поступления и платежи. Чем полнее вы ведёте учёт, тем точнее прогноз. Если планы изменились, обновите их и сравните результат."],
];

function Brand() {
  return (
    <a className={s.brand} href="#top" aria-label="Финатик, начало страницы">
      <Image src={APP_ICON_PATH} width={60} height={60} alt="" priority />
      Финатик
    </a>
  );
}

function Start() {
  return <Link className={s.primary} href="/register">Начать <ArrowRight size={22} /></Link>;
}

function Capital() {
  const assets = [
    ["assets/bank_card_debit", "Деньги на счетах", "160 000"],
    ["assets/securities", "Инвестиции", "540 000"],
    ["assets/townhouse", "Квартира", "8 500 000"],
    ["assets/car", "Автомобиль", "1 200 000"],
    ["assets/mortgage", "Остаток ипотеки", "−3 600 000"],
  ];
  return (
    <section className={s.split} id="capital">
      <div className={s.copy}>
        <h2>У вас больше капитала, <em>чем вы думаете</em></h2>
        <p>Остаток на карте показывает лишь часть картины. Финатик складывает деньги, инвестиции и стоимость имущества, затем вычитает долги.</p>
        <p>Скажите ассистенту, сколько стоит квартира и сколько осталось выплатить банку. Вы увидите, какая часть стоимости уже ваша.</p>
      </div>
      <div className={s.balance}>
        <div className={s.caption}>Чистый капитал <small>Пример</small></div>
        <strong>6 800 000 ₽</strong>
        <dl>
          {assets.map(([icon, name, value]) => (
            <div key={name}>
              <dt><Image src={`/images/${icon}.png`} width={38} height={38} alt="" />{name}</dt>
              <dd className={value.startsWith("−") ? s.debt : ""}>{value} ₽</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Insights() {
  return (
    <section className={s.split} id="insights">
      <div className={s.copy}>
        <h2>На что уходит <em>больше денег?</em></h2>
        <p>Сравните расходы по месяцам, найдите категории, где вышли за бюджет, и спросите ассистента, что можно изменить.</p>
        <p>В отчётах также видно, как меняются ваши доходы и капитал и где план разошёлся с фактом.</p>
      </div>
      <figure className={s.report}>
        <figcaption className={s.caption}>Кафе и рестораны <small>Пример отчёта</small></figcaption>
        <div className={s.columns}>
          {["8 000", "10 000", "18 000"].map((amount, index) => (
            <div key={amount}>
              <b>{amount} ₽</b>
              <span style={{ height: [60, 75, 135][index] }} />
              {["Сентябрь", "Октябрь", "Ноябрь"][index]}
            </div>
          ))}
        </div>
        <div className={s.advice}>
          <Image src={AI_ASSISTANT_ICON_PATH} width={56} height={56} alt="Финатик" />
          <p>В ноябре вы потратили на кафе на 8 000 ₽ больше, чем в октябре. Если выделить на них 12 000 ₽ в месяц, ещё 6 000 ₽ можно откладывать на поездку.</p>
        </div>
      </figure>
    </section>
  );
}

export function Landing() {
  return (
    <div className={s.page} id="top">
      <header className={s.header}>
        <Brand />
        <HeaderMenu />
      </header>
      <main>
        <section className={s.hero}>
          <div className={s.heroInner}>
            <div className={s.headline}>
              <h1>Ваш личный<br /><em>ИИ-ассистент</em><br />по финансам</h1>
              <p>Финатик ведёт учёт за вас, показывает весь ваш капитал и помогает понять, как сегодняшние покупки повлияют на ваши планы.</p>
              <div className={s.actions}>
                <Start />
                <a className={s.secondary} href="#demo">Как это работает <ArrowDown size={18} /></a>
              </div>
            </div>
            <Orbit />
          </div>
        </section>
        <div className={s.content}>
          <AssistantDemo />
          <Capital />
          <PurchaseDemo />
          <Insights />
          <section className={s.faq} id="faq">
            <h2>Частые вопросы</h2>
            <div>
              {questions.map(([question, answer]) => (
                <details key={question} name="finatik-faq">
                  <summary>{question} <Plus aria-hidden size={24} /></summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </section>
        </div>
        <section className={s.end}>
          <Image src={AI_ASSISTANT_ICON_PATH} width={144} height={144} alt="" />
          <h2>С чего начнём?</h2>
          <p>Расскажите Финатику о своих счетах. Это первый шаг к полной картине ваших финансов.</p>
          <Start />
        </section>
      </main>
      <footer className={s.footer}>
        <Brand />
        <Link href="/login">Войти в Финатик <ArrowUpRight size={18} /></Link>
      </footer>
    </div>
  );
}
