-- Çalışan bazında resmi maaş.
-- Sadece yeni kolon ekler, mevcut veriye dokunmaz. Mevcut tüm çalışanlar
-- DEFAULT ile 28075 alır; bu, güncellemeden önceki sabit değerle aynıdır,
-- yani hiçbir ayın hesaplaması değişmez.

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN "officialSalary" DOUBLE PRECISION NOT NULL DEFAULT 28075;
