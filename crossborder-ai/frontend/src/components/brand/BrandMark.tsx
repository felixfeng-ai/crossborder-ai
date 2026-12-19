export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 96 96"
      className={className}
      role="img"
      aria-label="VeyaShip"
      fill="none"
    >
      {/* 不内嵌背景底板；V 与底线跟随主题文字色，星芒固定为暖金。 */}
      <g transform="translate(55 45) scale(1.3) translate(-55 -45)">
        <path
          d="M31 28 46 60 61 28"
          stroke="currentColor"
          strokeWidth="8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M35 76h26"
          stroke="currentColor"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M72 11Q73 17.5 80 20Q73 22.5 72 29Q71 22.5 64 20Q71 17.5 72 11Z"
          fill="#E7A33A"
        />
      </g>
    </svg>
  )
}
