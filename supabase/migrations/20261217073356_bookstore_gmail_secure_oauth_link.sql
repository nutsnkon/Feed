alter table public.kf_book_sales_settings
  add column gmail_oauth_state_hash text,
  add column gmail_oauth_verifier text,
  add column gmail_oauth_until timestamptz,
  add column gmail_ciphertext text,
  add column gmail_connected_at timestamptz;
