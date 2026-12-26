import Image from "next/image";
import { ArrowDown, Plus } from "lucide-react";
import { AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import { Orbit } from "./interactive";
import { OnboardingExamples } from "./examples";
import { LandingFooter, LandingHeader, LandingStart } from "./landing-chrome";
import s from "./orbit.module.css";

const questions = [
  ["Как начать вести учёт?", "Финатик предложит собрать картину на сегодня. Напишите названия счетов и остатки или пришлите скриншот из банка. Затем можно добавить имущество и долги, загрузить историю операций и настроить планы."],
  ["Нужно ли вводить каждую операцию вручную?", "Можно надиктовать расходы, написать о покупке в чате или прикрепить выписку. Если для учёта не хватает деталей, уточните их в диалоге. Проверяйте распознанные суммы, счета и категории."],
  ["Как Финатик считает чистый капитал?", "Из общей стоимости ваших активов Финатик вычитает остаток обязательств. Например, для квартиры в ипотеке учтите стоимость квартиры и оставшуюся сумму долга по кредиту."],
  ["Можно ли смотреть суммы в другой валюте?", "Да. В Финатике больше 40 валют: выберите базовую валюту в шапке на любом экране — капитал, отчёты, планы и бюджеты пересчитаются сразу. Исходные счета и операции остаются в своей валюте."],
  ["Можно ли добавить свои категории и контрагентов?", "Да. В Финатике уже есть готовые категории и контрагенты. Свои можно добавить в чате с ассистентом или в справочниках."],
  ["На чём основан прогноз?", "Финатик учитывает остатки на счетах, фактические операции и запланированные поступления и платежи. Чем полнее вы ведёте учёт, тем точнее прогноз. Если планы изменились, обновите их и сравните результат."],
];

export function Landing() {
  return (
    <div className={s.page} id="top">
      <LandingHeader page="home" />
      <main>
        <section className={s.hero}>
          <div className={s.heroInner}>
            <div className={s.headline}>
              <h1>Ваш личный<br /><em>ИИ-ассистент</em><br />по финансам</h1>
              <p>Финатик ведёт учёт за вас — от покупки кофе до ипотеки. Узнайте свой реальный капитал и посмотрите, как покупка сегодня повлияет на ваши планы.</p>
              <div className={s.actions}>
                <LandingStart />
                <a className={s.secondary} href="#capital">Как это работает <ArrowDown size={18} /></a>
              </div>
            </div>
            <Orbit />
          </div>
        </section>
        <div className={s.content}>
          <OnboardingExamples />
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
          <h2>Соберём картину на сегодня?</h2>
          <p>Начните со счетов. Напишите Финатику названия и остатки или пришлите скриншот из банка.</p>
          <LandingStart />
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}
