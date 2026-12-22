export const theme = {
  brand: "#1E5AAA",
  brandDark: "#15427F",
  brandSoft: "#E8EFF8",
  brandRed: "#ED1B2F",
  reward: "#F2B33D",
  success: "#1F9D6B",
  ink: "#0F1B2D",
  muted: "#5B6B80",
  line: "#D9E1EC",
  bg: "#F5F7FA"
} as const;

export const scoreBands = {
  high: { min: 10, max: 12, label: "управленческий уровень, цикл замкнут", color: "success" },
  middle: { min: 7, max: 9, label: "рабочий уровень с пробелами", color: "brand" },
  low: { min: 0, max: 6, label: "не освоено: администрирование вместо управления", color: "brandRed" }
} as const;
