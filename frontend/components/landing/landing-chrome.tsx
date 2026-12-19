import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { APP_ICON_PATH } from "@/lib/image-paths";
import { HeaderMenu } from "./interactive";
import s from "./orbit.module.css";

export function LandingBrand({ href = "#top" }: { href?: string }) {
  return (
    <a className={s.brand} href={href} aria-label="Финатик, начало страницы">
      <Image src={APP_ICON_PATH} width={60} height={60} alt="" priority />
      Финатик
    </a>
  );
}

export function LandingStart() {
  return <Link className={s.primary} href="/register">Начать <ArrowRight size={22} /></Link>;
}

export function LandingHeader({ page }: { page: "home" | "advantages" }) {
  return (
    <header className={page === "advantages" ? `${s.header} ${s.headerWide}` : s.header}>
      {page === "home" ? <LandingBrand /> : (
        <Link className={s.brand} href="/?landing=1" aria-label="Финатик, на главную">
          <Image src={APP_ICON_PATH} width={60} height={60} alt="" priority />
          Финатик
        </Link>
      )}
      <HeaderMenu page={page} />
    </header>
  );
}

export function LandingFooter() {
  return (
    <footer className={s.footer}>
      <LandingBrand href="/?landing=1" />
      <div className={s.footerLinks}>
        <Link href="/advantages">Все возможности</Link>
        <Link href="/login">Войти в Финатик <ArrowUpRight size={18} /></Link>
      </div>
    </footer>
  );
}
