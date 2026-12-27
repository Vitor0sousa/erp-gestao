alter table public.produtos_internos add column if not exists codigo_barras text;
comment on column public.produtos_internos.codigo_barras is 'Código de barras do produto; texto para preservar zeros à esquerda.';
