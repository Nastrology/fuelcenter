-- 023 Monitoring PO (2026-12-23): kolom monitoring dari upload Master PO format SAP. Idempotent.
ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS tanggal_po date,
  ADD COLUMN IF NOT EXISTS material text,
  ADD COLUMN IF NOT EXISTS qty_po numeric,
  ADD COLUMN IF NOT EXISTS sisa_po numeric,
  ADD COLUMN IF NOT EXISTS deletion text;
