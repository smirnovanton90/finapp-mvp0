import Image from "next/image";
import { AI_ASSISTANT_ICON_PATH } from "@/lib/image-paths";
import { ADVANTAGES } from "./advantages-data";
import { LandingFooter, LandingHeader, LandingStart } from "./landing-chrome";
import orbit from "./orbit.module.css";
import s from "./advantages.module.css";

export function AdvantagesPage() {
  return (
    <div className={`${orbit.page} ${s.page}`} id="top">
      <LandingHeader page="advantages" />
      <main>
        <section className={s.hero}>
          <div className={s.heroInner}>
            <h1>Что умеет<br /><em>Финатик</em></h1>
            <p>
              Капитал, стоимости, учёт, сверка, аналитика, платежи, планы,
              напоминания, любая валюта и совет перед покупкой.
            </p>
            <div className={s.heroActions}>
              <LandingStart />
            </div>
          </div>
        </section>

        <div className={s.list}>
          {ADVANTAGES.map((item) => (
            <section className={s.item} id={item.id} key={item.id}>
              <h2>{item.title}</h2>
              <p>{item.body}</p>
              <p>{item.detail}</p>
              {item.points ? (
                <dl className={s.points}>
                  {item.points.map((point) => (
                    <div key={point.name}>
                      <dt>{point.name}</dt>
                      <dd>{point.text}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {item.closing ? <p>{item.closing}</p> : null}
            </section>
          ))}
        </div>

        <section className={orbit.end}>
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
