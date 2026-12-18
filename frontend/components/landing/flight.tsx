"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { mountFlight } from "./flight-motion";
import f from "./flight.module.css";

export function Flight({ children }: { children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (root.current) return mountFlight(root.current, "/flight/");
  }, []);

  return (
    <section className={f.flight} ref={root} aria-label="Как работает Финатик">
      <div className={f.stage} data-stage="">
        <canvas data-stars="" className={f.stars} aria-hidden="true"></canvas>
        <div className={f.planet} aria-hidden="true"></div>
        {children}
        <div className={f.inner}>
          <div className={f.words}>
            <div data-chapter="" data-current="">
              <div className={f.kicker}>
                <svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M10 2Q11 12 20 13Q11 14 10 23Q9 14 0 13Q9 12 10 2M19 0Q19.5 4.5 24 5Q19.5 5.5 19 10Q18.5 5.5 14 5Q18.5 4.5 19 0"/>
                </svg>Личный ИИ-ассистент
              </div>
              <h1>Все финансы.<br /><em>Один чат.</em></h1>
              <p>Расскажите о покупке, запишите голосовое или пришлите выписку. Финатик ведёт учёт за вас — от чашки кофе до квартиры в ипотеке.</p>
              <div className={f.links}>
                <Link className={f.action} href="/register">Начать</Link>
                <button type="button" data-next="" className={f.more}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" />
                    <path d="M10 7.8L16.3 12 10 16.2Z" fill="currentColor" />
                  </svg>Как это работает
                </button>
              </div>
            </div>
            <div data-chapter="" inert>
              <div className={f.kicker}>Учёт без мучений</div>
              <h2>«Кофе и круассан,<br /><em>450 ₽ с карты»</em></h2>
              <p>Так звучит вся запись о покупке. Финатик сам разберёт сумму, определит счёт и подберёт категорию. Если чего-то не хватает, он спросит.</p>
              <div className={f.result}><span>Кафе и рестораны</span><strong>−450 ₽</strong></div>
              <button type="button" data-next="" className={f.more}>А сколько у меня всего?</button>
            </div>
            <div data-chapter="" inert>
              <div className={f.kicker}>Чистый капитал</div>
              <h2>На счетах 350 000 ₽.<br /><em>А всего 3 150 000 ₽.</em></h2>
              <p>У вас больше капитала, чем вы думаете. Добавьте квартиру за 8 млн ₽ и вычтите 5,2 млн ₽ долга по ипотеке. Теперь видна вся картина.</p>
              <div className={f.result}><span>Ваша доля в квартире</span><strong>2 800 000 ₽</strong></div>
              <button type="button" data-next="" className={f.more}>Что я могу себе позволить?</button>
            </div>
            <div data-chapter="" inert>
              <div className={f.kicker}>Планирование</div>
              <h2>Новый телефон<br /><em>или отпуск?</em></h2>
              <p>Вы откладываете на поездку по 40 000 ₽ в месяц. Телефон за 80 000 ₽ из этих денег отодвинет отпуск на два месяца. Спросите Финатика до покупки.</p>
              <div className={f.links}>
                <a className={f.action} href="#advice">Изменить цену</a>
                <a className={f.more} href="#capital">Все примеры</a>
              </div>
            </div>
          </div>
          <div className={f.system} aria-hidden="true">
            <svg className={f.tracks} data-tracks="" viewBox="0 0 600 600" fill="none">
              <defs>
                <linearGradient id="lunar" x1="0%" y1="0%" x2="95%" y2="100%">
                  <stop stopColor="#b89cff" stopOpacity=".16" />
                  <stop offset=".32" stopColor="#eedfff" stopOpacity=".85" />
                  <stop offset=".64" stopColor="#966dff" stopOpacity=".17" />
                  <stop offset="1" stopColor="#d5cdff" stopOpacity=".72" />
                </linearGradient>
                <path id="glint" d="M0 -15 Q1 -1 11 0 Q1 1 0 15 Q-1 1 -11 0 Q-1 -1 0 -15Z" />
              </defs>
              <g stroke="url(#lunar)" strokeWidth="1">
                <ellipse cx="300" cy="300" rx="316" ry="126" transform="rotate(-32 300 300)" />
                <ellipse cx="300" cy="300" rx="303" ry="151" transform="rotate(36 300 300)" />
                <ellipse cx="300" cy="300" rx="260" ry="248" opacity=".75" />
              </g>
              <g fill="#f3edff">
                <use href="#glint" transform="translate(192 75) scale(.8)" />
                <use href="#glint" transform="translate(555 273) scale(.68)" />
                <use href="#glint" transform="translate(215 532) scale(.62)" />
                <use href="#glint" transform="translate(41 306) scale(.88)" />
                <use href="#glint" transform="translate(425 84) scale(.4)" />
              </g>
            </svg>
            <div className={f.model} data-model="">
              <Image src="/flight/start.webp" width={720} height={720} alt="" priority unoptimized />
              <canvas width="600" height="600"></canvas>
            </div>
            <div data-satellite=""><Image src="/images/assets/bank_card_debit.png" width={165} height={165} alt="" priority /></div>
            <div data-satellite=""><Image src="/images/assets/townhouse.png" width={165} height={165} alt="" priority /></div>
            <div data-satellite=""><Image src="/images/assistant-prompts/balance.png" width={165} height={165} alt="" priority /></div>
            <div data-satellite=""><Image src="/images/assets/pif.png" width={165} height={165} alt="" priority /></div>
          </div>
        </div>
        <div className={f.deck}>
          <div className={f.stops} role="group" aria-label="Главы">
            <button type="button" data-stop="" aria-current="step">Знакомство</button>
            <button type="button" data-stop="">Покупка</button>
            <button type="button" data-stop="">Капитал</button>
            <button type="button" data-stop="">Планы</button>
          </div>
          <span className={f.hint}><i></i> Листайте вниз</span>
        </div>
      </div>
    </section>
  );
}
