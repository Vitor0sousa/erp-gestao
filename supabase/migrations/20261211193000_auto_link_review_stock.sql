-- Publish current ERP stock when an existing product receives a new listing link.
create function private.enqueue_meli_link_stock()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
   if new.produto_interno_id is not distinct from old.produto_interno_id
      and new.anuncio_id is not distinct from old.anuncio_id
      and new.variacao_id_meli is not distinct from old.variacao_id_meli then return new; end if;
 end if;
 -- A newly created zero-stock product needs initial stock confirmation.
 if current_setting('erp.defer_new_product_stock',true)=new.produto_interno_id::text then return new; end if;
 insert into private.stock_outbox(produto_id,estoque_fisico)
 select id,estoque_fisico from public.produtos_internos where id=new.produto_interno_id;
 return new;
end; $$;
revoke all on function private.enqueue_meli_link_stock() from public,anon,authenticated;
create trigger trg_meli_link_stock after insert or update of produto_interno_id,anuncio_id,variacao_id_meli on public.anuncio_skus
for each row execute function private.enqueue_meli_link_stock();

-- Only review-mode accounts: auto-link unambiguous SKUs, never create or replace products.
create function private.auto_link_review_meli_listing()
returns trigger language plpgsql security definer set search_path='' as $$
declare linha record; produto uuid; quantidade bigint;
begin
 if not exists(select 1 from public.meli_contas where id=new.conta_id and revisar_vinculos) then return new; end if;
 for linha in
   select null::text as variacao,new.sku_marketplace as sku
   where jsonb_array_length(coalesce(new.variacoes_marketplace,'[]'::jsonb))=0
   union all
   select v->>'id',v->>'sku' from jsonb_array_elements(coalesce(new.variacoes_marketplace,'[]'::jsonb)) v
   where nullif(v->>'id','') is not null
 loop
   if nullif(btrim(linha.sku),'') is null then continue; end if;
   if exists(select 1 from public.anuncio_skus where anuncio_id=new.id and variacao_id_meli is not distinct from linha.variacao) then continue; end if;
   select count(*) into quantidade from public.produtos_internos where lower(btrim(sku_interno))=lower(btrim(linha.sku));
   if quantidade<>1 then continue; end if;
   select id into produto from public.produtos_internos where lower(btrim(sku_interno))=lower(btrim(linha.sku));
   if produto is not null then
     perform public.salvar_vinculo_meli(new.id,linha.variacao,produto,null,null);
   end if;
 end loop;
 return new;
end; $$;
revoke all on function private.auto_link_review_meli_listing() from public,anon,authenticated;
create trigger trg_auto_link_review_meli after insert or update of sku_marketplace,variacoes_marketplace on public.meli_anuncios
for each row execute function private.auto_link_review_meli_listing();
create or replace function public.usar_sku_anuncio_meli(
 p_anuncio_id uuid, p_variacao_id text, p_sku_esperado text,
 p_vinculo_esperado uuid, p_produto_esperado uuid, p_permitir_criar boolean
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
 a public.meli_anuncios%rowtype;
 sku text;
 nome text;
 produto uuid;
 quantidade bigint;
begin
 select * into a from public.meli_anuncios where id=p_anuncio_id for update;
 if not found then raise exception 'Anúncio não encontrado.'; end if;
 nome := a.titulo_anuncio;
 if p_variacao_id is null then
   sku := a.sku_marketplace;
 else
   select v->>'sku', concat_ws(' · ', a.titulo_anuncio, nullif(v->>'nome',''))
     into sku,nome from jsonb_array_elements(a.variacoes_marketplace) v where v->>'id'=p_variacao_id;
 end if;
 sku := nullif(btrim(sku),'');
 if sku is null or sku is distinct from p_sku_esperado then
   raise exception 'SKU ausente ou alterado. Atualize o painel.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(lower(sku),0));
 select count(*) into quantidade from public.produtos_internos where lower(btrim(sku_interno))=lower(sku);
 if quantidade > 1 then raise exception 'Há SKUs internos duplicados. Escolha o produto manualmente.'; end if;
 select id into produto from public.produtos_internos where lower(btrim(sku_interno))=lower(sku);
 if produto is null then
   if not p_permitir_criar then raise exception 'SKU não cadastrado. Confirme a criação.'; end if;
   insert into public.produtos_internos(sku_interno,nome_produto,tipo,estoque_fisico,custo_unitario,foto_url)
   values(sku,nome,'SIMPLES',0,0,a.foto_url)
   on conflict(sku_interno) do nothing returning id into produto;
   if produto is null then select id into produto from public.produtos_internos where sku_interno=sku; else perform set_config('erp.defer_new_product_stock',produto::text,true); end if;
 end if;
 return public.salvar_vinculo_meli(p_anuncio_id,p_variacao_id,produto,p_vinculo_esperado,p_produto_esperado);
end;
$$;
revoke execute on function public.usar_sku_anuncio_meli(uuid,text,text,uuid,uuid,boolean) from public,anon;
grant execute on function public.usar_sku_anuncio_meli(uuid,text,text,uuid,uuid,boolean) to authenticated;
