"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState, type PointerEvent } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { Finatik3DMark } from "@/components/finatik-3d-mark";
import { AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import s from "./orbit.module.css";

export function HeaderMenu({ page = "home" }: { page?: "home" | "advantages" }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className={s.navigation} data-page={page} onKeyDown={(event) => {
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
        {page === "home" ? (
          <>
            <a href="#capital">Капитал</a>
            <a href="#demo">Учёт</a>
            <a href="#insights">Аналитика</a>
            <a href="#payments">Платежи</a>
            <a href="#plan">Планы</a>
            <a href="#advice">Советы</a>
            <a href="#faq">Вопросы</a>
            <Link href="/advantages">Возможности</Link>
          </>
        ) : (
          <>
            <Link href="/?landing=1">Главная</Link>
            <a href="#capital">Капитал</a>
            <a href="#values">Стоимости</a>
            <a href="#accounting">Учёт</a>
            <a href="#checkpoints">Сверка</a>
            <a href="#analytics">Аналитика</a>
            <a href="#payments">Платежи</a>
            <a href="#planning">Планы</a>
            <a href="#reminders">Напоминания</a>
            <a href="#advice">Советы</a>
          </>
        )}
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
        {satellites.map(([file, style]) => (
          <div className={style} key={file}>
            <Image src={`/images/${file}.png`} width={160} height={160} alt="" draggable={false} priority />
          </div>
        ))}
        <i className={s.dotOne} /><i className={s.dotTwo} /><i className={s.dotThree} />
      </div>
      <div className={s.markLayer}>
        <Finatik3DMark
          variant="landing"
          fallback={
            <Image
              src={AI_ASSISTANT_ICON_PATH}
              width={760}
              height={760}
              sizes="(max-width: 760px) 64vw, 36vw"
              alt=""
              priority
              draggable={false}
            />
          }
        />
      </div>
    </div>
  );
}
