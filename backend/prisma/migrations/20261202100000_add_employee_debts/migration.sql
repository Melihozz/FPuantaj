-- Personel borçları (taksitli kesinti). Sadece yeni tablolar ve boş bırakılabilir
-- bir kolon ekler; mevcut veriye dokunmaz, hiçbir hesap değişmez.

-- AlterTable
ALTER TABLE "PayrollAdjustment" ADD COLUMN     "debtId" TEXT;

-- CreateTable
CREATE TABLE "EmployeeDebt" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "monthlyAmount" DOUBLE PRECISION NOT NULL,
    "startMonth" INTEGER NOT NULL,
    "startYear" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "givenDate" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeDebt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DebtMonthOverride" (
    "id" TEXT NOT NULL,
    "debtId" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "DebtMonthOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DebtPayment" (
    "id" TEXT NOT NULL,
    "debtId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DebtPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmployeeDebt_employeeId_idx" ON "EmployeeDebt"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "DebtMonthOverride_debtId_month_year_key" ON "DebtMonthOverride"("debtId", "month", "year");

-- CreateIndex
CREATE INDEX "DebtPayment_debtId_idx" ON "DebtPayment"("debtId");

-- CreateIndex
CREATE INDEX "PayrollAdjustment_debtId_idx" ON "PayrollAdjustment"("debtId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollAdjustment_debtId_month_year_key" ON "PayrollAdjustment"("debtId", "month", "year");

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "EmployeeDebt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeDebt" ADD CONSTRAINT "EmployeeDebt_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DebtMonthOverride" ADD CONSTRAINT "DebtMonthOverride_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "EmployeeDebt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DebtPayment" ADD CONSTRAINT "DebtPayment_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "EmployeeDebt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

