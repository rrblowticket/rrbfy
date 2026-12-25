-- Keep Hotmart DISPUTE / PURCHASE_PROTEST separate from confirmed refund and chargeback.
alter table public.sales_orders drop constraint sales_orders_status_check;
alter table public.sales_orders add constraint sales_orders_status_check
  check (status in ('approved','pending','refunded','disputed','chargeback','refused'));
