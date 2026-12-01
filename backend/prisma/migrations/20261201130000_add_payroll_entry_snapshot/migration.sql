-- Puantaj satırına o ayın çalışan bilgilerini (maaş, resmi maaş, sigorta,
-- çalışma günü, çalışma alanı) ekler. Böylece çalışan sonradan düzenlense
-- bile geçmiş ayların hesabı değişmez.
--
-- Veri silmez. Mevcut satırlar, çalışanın ŞU ANKİ bilgileriyle doldurulur;
-- bu, güncellemeden hemen önce ekranda görülen hesapla birebir aynıdır.

-- 1) Kolonları boş olarak ekle
ALTER TABLE "PayrollEntry" ADD COLUMN "salary" DOUBLE PRECISION;
ALTER TABLE "PayrollEntry" ADD COLUMN "officialSalary" DOUBLE PRECISION;
ALTER TABLE "PayrollEntry" ADD COLUMN "isInsured" BOOLEAN;
ALTER TABLE "PayrollEntry" ADD COLUMN "workingDays" INTEGER;
ALTER TABLE "PayrollEntry" ADD COLUMN "workArea" TEXT;

-- 2) Mevcut satırları çalışanın güncel bilgileriyle doldur
UPDATE "PayrollEntry" AS p
SET "salary"         = e."salary",
    "officialSalary" = e."officialSalary",
    "isInsured"      = e."isInsured",
    "workingDays"    = e."workingDays",
    "workArea"       = e."workArea"
FROM "Employee" AS e
WHERE e."id" = p."employeeId";

-- 3) Artık hepsi dolu; zorunlu yap
ALTER TABLE "PayrollEntry" ALTER COLUMN "salary" SET NOT NULL;
ALTER TABLE "PayrollEntry" ALTER COLUMN "officialSalary" SET NOT NULL;
ALTER TABLE "PayrollEntry" ALTER COLUMN "isInsured" SET NOT NULL;
ALTER TABLE "PayrollEntry" ALTER COLUMN "workingDays" SET NOT NULL;
ALTER TABLE "PayrollEntry" ALTER COLUMN "workArea" SET NOT NULL;
