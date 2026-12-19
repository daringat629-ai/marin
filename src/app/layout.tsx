import "./globals.css";
import Script from "next/script";

export const metadata = { title: "Freelance Hub", description: "Биржа фриланса в Telegram" };
export const viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" data-theme="dark">
      <head><Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" /></head>
      <body>{children}</body>
    </html>
  );
}
