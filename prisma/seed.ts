import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

const categories = [
  ["design", "Дизайн", "Дизайн", "Design"], ["dev", "Разработка", "Иштеп чыгуу", "Development"],
  ["bots", "Telegram-боты", "Telegram-боттор", "Telegram bots"], ["smm", "SMM и маркетинг", "SMM жана маркетинг", "SMM & Marketing"],
  ["texts", "Тексты и переводы", "Тексттер жана котормо", "Writing & Translation"], ["video", "Видео и монтаж", "Видео жана монтаж", "Video"],
  ["edu", "Обучение", "Окутуу", "Tutoring"], ["other", "Другое", "Башка", "Other"],
];

async function main() {
  for (const [slug, nameRu, nameKy, nameEn] of categories)
    await prisma.category.upsert({ where: { slug }, create: { slug, nameRu, nameKy, nameEn }, update: { nameRu, nameKy, nameEn } });

  // Суперадмин назначается ТОЛЬКО здесь по SUPERADMIN_TELEGRAM_ID (не через регистрацию).
  const sa = process.env.SUPERADMIN_TELEGRAM_ID;
  if (sa && /^\d+$/.test(sa)) {
    await prisma.user.upsert({
      where: { telegramId: BigInt(sa) }, update: { adminRole: "SUPERADMIN" },
      create: { telegramId: BigInt(sa), firstName: "Admin", adminRole: "SUPERADMIN", notificationSettings: { create: {} } },
    });
    console.log("superadmin:", sa);
  }
  console.log("seed ok");
}
main().finally(() => prisma.$disconnect());
