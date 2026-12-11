create function public.usar_sku_anuncio_meli(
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
   if produto is null then select id into produto from public.produtos_internos where sku_interno=sku; end if;
 end if;
 return public.salvar_vinculo_meli(p_anuncio_id,p_variacao_id,produto,p_vinculo_esperado,p_produto_esperado);
end;
$$;
revoke execute on function public.usar_sku_anuncio_meli(uuid,text,text,uuid,uuid,boolean) from public,anon;
grant execute on function public.usar_sku_anuncio_meli(uuid,text,text,uuid,uuid,boolean) to authenticated;
