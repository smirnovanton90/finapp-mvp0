"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState, type PointerEvent } from "react";
import { ArrowUpRight, FileText, Menu, MessageCircle, Mic, X } from "lucide-react";
import { AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import s from "./orbit.module.css";

export function HeaderMenu() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className={s.navigation} onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        trigger.current?.focus();
      }
    }} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <Link href="/login" className={s.login}>Войти <ArrowUpRight size={19} /></Link>
      <button type="button" ref={trigger} className={s.menu} aria-label={open ? "Закрыть меню" : "Открыть меню"}
        aria-expanded={open} aria-controls="landing-nav" onClick={() => setOpen(!open)}>
        {open ? <X /> : <Menu />}
      </button>
      <nav id="landing-nav" aria-label="На странице" data-open={open} onClick={() => setOpen(false)}>
        <a href="#demo">Ассистент</a>
        <a href="#capital">Капитал</a>
        <a href="#plan">Планирование</a>
        <a href="#insights">Аналитика</a>
        <a href="#faq">Вопросы</a>
      </nav>
    </div>
  );
}

const satellites = [
  ["assets/townhouse", s.house],
  ["assets/bank_card_debit", s.card],
  ["assistant-prompts/balance", s.coins],
  ["assets/pif", s.pie],
];

export function Orbit() {
  function tilt(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") return;
    const scene = event.currentTarget;
    const box = scene.getBoundingClientRect();
    scene.style.setProperty("--x", String((event.clientX - box.left) / box.width - 0.5));
    scene.style.setProperty("--y", String((event.clientY - box.top) / box.height - 0.5));
  }

  return (
    <div className={s.scene} aria-hidden="true" onPointerMove={tilt}
      onPointerLeave={({ currentTarget }) => {
        currentTarget.style.removeProperty("--x");
        currentTarget.style.removeProperty("--y");
      }}>
      <div className={s.space}>
        <svg className={s.trails} viewBox="0 0 700 700" fill="none">
          <defs>
            <linearGradient id="lunar" x1="0%" y1="0%" x2="95%" y2="100%">
              <stop stopColor="#b499ff" stopOpacity=".15"/>
              <stop offset=".38" stopColor="#e0ccff" stopOpacity=".85"/>
              <stop offset=".56" stopColor="#9b7aff" stopOpacity=".2"/>
              <stop offset="1" stopColor="#d5cdff" stopOpacity=".76"/>
            </linearGradient>
            <path id="spark" d="M0 -13 Q1 -1 10 0 Q1 1 0 13 Q-1 1 -10 0 Q-1 -1 0 -13Z"/>
          </defs>
          <g stroke="url(#lunar)" strokeWidth="1.25">
            <ellipse cx="350" cy="350" rx="351" ry="155" transform="rotate(-31 350 350)" />
            <ellipse cx="350" cy="350" rx="335" ry="185" transform="rotate(32 350 350)" opacity=".74" />
            <ellipse cx="350" cy="350" rx="283" ry="270" transform="rotate(-28 350 350)" opacity=".48"/>
          </g>
          <g fill="#e1d7ff">
            <use href="#spark" transform="translate(287 92) scale(1.13)" />
            <use href="#spark" transform="translate(665 363) scale(.8)" />
            <use href="#spark" transform="translate(211 586) scale(.7)" />
            <use href="#spark" transform="translate(36 308) scale(.65)" />
            <use href="#spark" transform="translate(486 74) scale(.52)" />
            <use href="#spark" transform="translate(435 658) scale(.56)" />
          </g>
          <g fill="#b9a2ff">
            {Array.from({ length: 68 }, (_, i) => (
              <circle key={i} cx={(i * 163 + 37) % 700} cy={(i * i * 31 + 60) % 671}
                r={i % 5 === 0 ? 1.8 : 1} opacity={0.25 + (i % 6) / 10} />
            ))}
          </g>
        </svg>
        <div className={s.robot}>
          <Image src={AI_ASSISTANT_ICON_PATH} width={760} height={760}
            sizes="(max-width: 760px) 64vw, 36vw" alt="" priority draggable={false} />
        </div>
        {satellites.map(([file, style]) => (
          <div className={style} key={file}>
            <Image src={`/images/${file}.png`} width={160} height={160} alt="" draggable={false} priority />
          </div>
        ))}
        <i className={s.dotOne} /><i className={s.dotTwo} /><i className={s.dotThree} />
      </div>
    </div>
  );
}

const examples = [
  { title: "Сообщение", Icon: MessageCircle, prompt: "Купил продукты на 2 450 ₽, оплатил с карты.", reply: "Записал расход в «Продукты питания». На продукты в этом месяце осталось 7 550 ₽ из 20 000 ₽." },
  { title: "Голос", Icon: Mic, prompt: "Квартира сейчас стоит восемь с половиной миллионов. По ипотеке осталось три миллиона шестьсот тысяч.", reply: "Обновил стоимость квартиры и остаток ипотеки. За вычетом долга квартира добавляет к вашему капиталу 4 900 000 ₽." },
  { title: "Файл", Icon: FileText, prompt: "Разбери выписку за ноябрь и покажи расходы на кафе.", file: "Выписка за ноябрь.xlsx", reply: "Нашёл 12 оплат в кафе и ресторанах на 18 000 ₽. Это на 8 000 ₽ больше, чем в октябре. Показать самые крупные покупки?" },
];

export function AssistantDemo() {
  const [index, setIndex] = useState(0);
  const example = examples[index];
  return (
    <section className={s.split} id="demo">
      <div className={s.copy}>
        <h2>Вы говорите.<br /><em>Финатик ведёт учёт.</em></h2>
        <p>Напишите о покупке, надиктуйте остаток по ипотеке или отправьте выписку. Ассистент разберёт данные, внесёт операции и ответит на вопросы о ваших деньгах.</p>
        <div className={s.modes} role="group" aria-label="Выберите пример диалога">
          {examples.map(({ title, Icon }, i) => (
            <button type="button" key={title} aria-pressed={i === index} onClick={() => setIndex(i)}>
              <Icon size={18} /> {title}
            </button>
          ))}
        </div>
      </div>
      <div className={s.chat}>
        <div className={s.caption}>Финатик <small>Пример диалога</small></div>
        <div aria-live="polite" aria-atomic="true">
          <div className={s.messages} key={index}>
            <div className={s.ask}>
              {example.file && <strong><FileText size={18} />{example.file}</strong>}
              {example.Icon === Mic && <strong><Mic size={18} />Расшифровка</strong>}
              {example.prompt}
            </div>
            <div className={s.reply}>
              <Image src={AI_ASSISTANT_ICON_PATH} width={56} height={56} alt="Финатик" />
              <p>{example.reply}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const rubles = new Intl.NumberFormat("ru-RU");
const money = (value: number) => rubles.format(value) + "\u00a0₽";

export function PurchaseDemo() {
  const [price, setPrice] = useState(60000);
  const balance = 160000 - 40000 - price;
  const months = Math.ceil((180000 - balance) / 20000);
  const delay = months - 3;
  return (
    <section className={s.split} id="plan">
      <div className={s.copy}>
        <h2>Купить ноутбук сейчас <em>или после отпуска?</em></h2>
        <p>Задайте цель и запланируйте доходы и платежи. Сравните варианты плана, чтобы увидеть, как одна покупка изменит сроки.</p>
        <p>Допустим, у вас 160 000 ₽. До конца месяца нужно заплатить 40 000 ₽. На поездку нужно 180 000 ₽, а со следующего месяца вы сможете откладывать по 20 000 ₽.</p>
      </div>
      <div className={s.calculator}>
        <div className={s.caption}>Цена ноутбука <small>Пример расчёта</small></div>
        <output htmlFor="price">{money(price)}</output>
        <input id="price" aria-label="Цена ноутбука" aria-valuetext={money(price)}
          type="range" min={0} max={120000} step={10000} value={price}
          onChange={(e) => setPrice(e.target.valueAsNumber)}
          style={{ backgroundSize: `${price / 1200}% 5px, 100% 5px` }} />
        <div className={s.scale}><span>Без покупки</span><span>120 000 ₽</span></div>
        <div className={s.result} aria-live="polite" aria-atomic="true">
          <p>В конце месяца останется <b>{money(balance)}</b></p>
          <p>На поездку накопите через <b>{months} мес.</b></p>
          <div className={s.advice}>
            <Image src="/images/categories/Путешествия.png" width={56} height={56} alt="" />
            <p>{delay ? `Покупка отложит поездку на ${delay} мес. Без неё вы накопите нужную сумму за 3 месяца.` : "Без покупки вы отложите на поездку 120 000 ₽ уже в этом месяце. Останется накопить 60 000 ₽."}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
