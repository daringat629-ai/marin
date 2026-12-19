// Записывает адрес сервера (Docker-шлюза) в конфиг Capacitor и в локальный экран офлайна.
import { writeFileSync } from "node:fs";

const url = (process.env.APP_URL || "").replace(/\/+$/, "");
if (!/^https?:\/\/[^\s/]+/.test(url)) {
  console.error("APP_URL не задан или некорректен. Пример: https://hub.example.kg или http://192.168.1.50:3000");
  process.exit(1);
}
const host = new URL(url).host;
writeFileSync("capacitor.config.json", JSON.stringify({
  appId: "kg.freelancehub.app",
  appName: "Freelance Hub",
  webDir: "www",
  server: {
    url,                      // приложение грузит интерфейс с твоего сервера
    errorPath: "offline.html", // если сервер недоступен при запуске — локальный экран
    cleartext: url.startsWith("http:"), // http разрешён только для теста в локальной сети
    allowNavigation: [host],
  },
  android: { allowMixedContent: false, backgroundColor: "#0a0d0c" },
}, null, 2));
writeFileSync("www/config.js", `window.FH_URL = ${JSON.stringify(url)};\n`);
console.log("APP_URL =", url);
