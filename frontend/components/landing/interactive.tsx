"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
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
        <a href="#demo">Учёт</a>
        <a href="#capital">Капитал</a>
        <a href="#insights">Аналитика</a>
        <a href="#plan">Планы</a>
        <a href="#faq">Вопросы</a>
      </nav>
    </div>
  );
}
