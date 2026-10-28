import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Тренажёр к курсу для НОП",
  description: "AI-тренажёр управленческих симуляций для начальников отдела продаж"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
