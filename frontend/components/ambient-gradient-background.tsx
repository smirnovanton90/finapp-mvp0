/**
 * Живой переливающийся фон приложения.
 * - "aurora" — «северное сияние» для раздела отчётов.
 * - "onboarding" — градиент и анимация как на онбординге (вращающийся conic-orbit
 *   и три плавающих пятна) для AI-чата.
 */
export function AmbientGradientBackground({
  variant = "aurora",
}: {
  variant?: "aurora" | "onboarding";
}) {
  if (variant === "onboarding") {
    return (
      <div
        className="ambient-gradient-bg ambient-gradient-bg-onboarding"
        aria-hidden
      >
        <div className="onboarding-wash-orbit" />
        <div className="onboarding-wash-a" />
        <div className="onboarding-wash-b" />
        <div className="onboarding-wash-c" />
      </div>
    );
  }

  return (
    <div className="ambient-gradient-bg" aria-hidden>
      <div className="ambient-gradient-ribbon ambient-gradient-ribbon-a" />
      <div className="ambient-gradient-ribbon ambient-gradient-ribbon-b" />
      <div className="ambient-gradient-orb ambient-gradient-orb-teal" />
      <div className="ambient-gradient-orb ambient-gradient-orb-blue" />
      <div className="ambient-gradient-orb ambient-gradient-orb-amber" />
      <div className="ambient-gradient-orb ambient-gradient-orb-indigo" />
    </div>
  );
}
