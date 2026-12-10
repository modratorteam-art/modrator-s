ALTER TYPE public.data_transfer_reference_status
  RENAME VALUE 'ready' TO 'complete_ready_for_testing';

ALTER TYPE public.data_transfer_reference_status
  ADD VALUE 'tested_ready_for_work';
