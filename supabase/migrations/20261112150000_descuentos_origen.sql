-- Descuentos a clientes (2026-11-12): origen contable del asiento de descuento.
-- Migración separada: un valor nuevo de un enum no puede usarse en la misma
-- transacción que lo agrega.

alter type public.origen_financiero add value if not exists 'descuento';
