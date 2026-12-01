-- Deudas: plan de pago en cuotas mensuales (opcional). Los abonos cubren las cuotas en orden.
-- AlterTable
ALTER TABLE "app"."debts" ADD COLUMN     "first_due_date" DATE,
ADD COLUMN     "installments" SMALLINT;

-- Ambos o ninguno; entre 2 y 60 cuotas.
ALTER TABLE "app"."debts" ADD CONSTRAINT "debts_installments_check" CHECK (
  ("installments" IS NULL AND "first_due_date" IS NULL)
  OR ("installments" BETWEEN 2 AND 60 AND "first_due_date" IS NOT NULL)
);
