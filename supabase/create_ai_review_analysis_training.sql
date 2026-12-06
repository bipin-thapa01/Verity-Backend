create table if not exists public.ai_review_analysis_training (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  product_item_id text not null,
  product_name text,
  provider text not null,
  model_name text not null,
  prompt_version text not null,
  product_signals jsonb not null default '{}'::jsonb,
  product_signals_score numeric(4, 3) not null
    check (product_signals_score between 0 and 1),
  review_sentiment_score numeric(4, 3) not null
    check (review_sentiment_score between 0 and 1),
  combined_trust_score numeric(4, 3) not null
    check (combined_trust_score between 0 and 1),
  review_count integer check (review_count is null or review_count >= 0),
  comment_count integer not null check (comment_count >= 0),
  model_input jsonb not null,
  prompt_text text not null,
  generation_config jsonb not null default '{}'::jsonb,
  model_output jsonb not null,
  normalized_analysis jsonb not null
);

create index if not exists ai_review_analysis_training_created_at_idx
  on public.ai_review_analysis_training (created_at desc);

create index if not exists ai_review_analysis_training_product_item_id_idx
  on public.ai_review_analysis_training (product_item_id);

create index if not exists ai_review_analysis_training_model_name_idx
  on public.ai_review_analysis_training (model_name);

alter table public.ai_review_analysis_training enable row level security;
revoke all on table public.ai_review_analysis_training from public, anon, authenticated;
grant insert on table public.ai_review_analysis_training to service_role;
revoke all on sequence public.ai_review_analysis_training_id_seq from public, anon, authenticated;
grant usage, select on sequence public.ai_review_analysis_training_id_seq to service_role;
