/**
 * Живой переливающийся фон приложения — те же слои свечения,
 * что и на онбординге (вращающийся conic-orbit + три плавающих пятна).
 * Используется в разделе отчётов и в AI-чате.
 */
export function AmbientGradientBackground() {
  return (
    <div className="ambient-gradient-bg" aria-hidden>
      <div className="ambient-gradient-orbit" />
      <div className="ambient-gradient-wash-a" />
      <div className="ambient-gradient-wash-b" />
      <div className="ambient-gradient-wash-c" />
    </div>
  );
}
