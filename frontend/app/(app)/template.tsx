/**
 * Remount на каждый переход внутри (app) — чтобы на мобилке
 * срабатывала та же плавная появка, что у экрана настроек.
 * На десктопе без flex-1: иначе justify-center уезжает длинные страницы вверх.
 */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return (
    <div className="mobile-page-enter flex min-h-0 w-full flex-1 flex-col md:block md:flex-none md:min-h-0">
      {children}
    </div>
  );
}
