/**
 * 첫 화면(/) 배경 효과 — 색 번짐 세 개가 천천히 떠다니고, 오선(물결 다섯 줄)이 왼쪽으로 흐른다.
 *
 * CSS 애니메이션만 쓴다 (index.css의 `--animate-landing-*`). 기기에서 '동작 줄이기'를 켠 사람에게는 멈춘 그림으로 보인다.
 * 빌드할 때 HTML로 미리 그리므로(scripts/prerender.mjs) 브라우저 전용 API를 쓰지 않는다.
 * `PublicLayout`의 `backdrop`으로 넘기면 화면 전체 뒤에 깔리고, 화면 밖으로 나간 부분은 잘린다.
 */

/** 오선 그림의 너비와 물결 한 주기 — 너비가 주기의 4배라 왼쪽으로 반(두 주기)만큼 옮기면 처음과 같은 그림이 된다 */
const STAFF_WIDTH = 2400
const STAFF_PERIOD = 600
const STAFF_HEIGHT = 140

/** 높이 y를 중심으로 위아래로 amplitude만큼 출렁이는 물결 한 줄 */
function staffLine(y: number, amplitude: number): string {
  const half = STAFF_PERIOD / 2
  let d = `M0 ${y} Q${half / 2} ${y - amplitude} ${half} ${y}`
  for (let x = STAFF_PERIOD; x <= STAFF_WIDTH; x += half) d += ` T${x} ${y}`
  return d
}

// 아래 줄일수록 조금 더 크게 출렁여서 리본처럼 보인다
const STAFF_LINES = [0, 1, 2, 3, 4].map(i => staffLine(36 + i * 14, 18 + i * 3))

export function LandingBackdrop() {
  return (
    <>
      {/* 색 번짐 — 왼쪽 위 파랑, 오른쪽 연보라, 아래 하늘색 */}
      <div className="absolute -left-[25vmax] -top-[25vmax] h-[70vmax] w-[70vmax] rounded-full bg-[radial-gradient(circle,var(--color-primary-300)_0%,transparent_65%)] opacity-70 will-change-transform motion-safe:animate-landing-drift-a" />
      <div className="absolute -right-[30vmax] top-[5%] h-[75vmax] w-[75vmax] rounded-full bg-[radial-gradient(circle,#d6cdfb_0%,transparent_65%)] opacity-80 will-change-transform motion-safe:animate-landing-drift-b" />
      <div className="absolute -bottom-[35vmax] left-[5%] h-[70vmax] w-[70vmax] rounded-full bg-[radial-gradient(circle,#bfe6fa_0%,transparent_65%)] opacity-80 will-change-transform motion-safe:animate-landing-drift-c" />
      {/* 점 무늬 — 가운데에서 가장자리로 갈수록 흐려진다 */}
      <div className="absolute inset-0 bg-[radial-gradient(circle,var(--color-neutral-400)_1px,transparent_1.5px)] bg-[length:24px_24px] opacity-40 [mask-image:radial-gradient(ellipse_at_center,#000_25%,transparent_75%)]" />
      {/* 오선 — 버튼 아래쪽을 지나 왼쪽으로 흐른다 */}
      <svg
        className="absolute left-0 top-[63%] h-24 w-[200%] text-primary-400 opacity-50 will-change-transform motion-safe:animate-landing-staff sm:h-32"
        viewBox={`0 0 ${STAFF_WIDTH} ${STAFF_HEIGHT}`}
        preserveAspectRatio="none"
      >
        {STAFF_LINES.map(d => (
          <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </>
  )
}
