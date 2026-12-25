import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { lerContados } from './importar-xlsx';
import { AUTH_CLIENT } from '../../auth/auth.guard';

interface ImportItem { id:string; sku:string; anterior:number; proximo:number; atual:number; status:string; }
interface Produto { id: string; sku_interno: string; nome_produto: string; estoque_fisico: number; foto_url: string | null; }
@Component({
 selector: 'app-inventario',
 standalone: true,
 template: `
 <section class="page">
 <header><div><small>GESTÃO DE ESTOQUE</small><h1>Inventário físico</h1><p>Confira as quantidades físicas dos produtos simples.</p></div><button (click)="carregar()" [disabled]="loading() || importando()">Novo inventário</button></header>
 <aside>A contagem manual é temporária. A importação do Excel permite atualizar o estoque real após revisão e confirmação.</aside>
 <article class="import-panel">
 <h2>Importar inventário Excel</h2><p>Use a aba Contados. Produtos ignorados, pendentes e incompletos não serão alterados.</p>
 <input type="file" accept=".xlsx" aria-label="Planilha de inventário" [disabled]="loading() || importando()" (change)="importar($any($event.target))">
 @if(importando() && !importItens().length){<p role="status">Lendo e validando planilha...</p>}
 @if(importErro()){<p role="alert">{{importErro()}}</p>}
 @if(importItens().length){
 <p>{{prontos()}} prontos para atualização · {{processados()}} processados de {{totalEnvio()}} nesta execução</p>
 <progress [value]="processados()" [max]="totalEnvio() || 1"></progress>
 <div class="table"><table><thead><tr><th>SKU</th><th>ERP na contagem</th><th>ERP consultado</th><th>Físico</th><th>Status</th></tr></thead><tbody>
 @for(i of importItens();track i.id){<tr><td>{{i.sku}}</td><td>{{i.anterior}}</td><td>{{i.atual}}</td><td>{{i.proximo}}</td><td>{{i.status}}</td></tr>}
 </tbody></table></div>
 <button [disabled]="importando() || loading() || !prontos()" (click)="mostrarConfirmacao.set(true)">Aplicar {{prontos()}} ajustes no estoque real</button>
 @if(importando()){<button class="skip" (click)="parar.set(true)">Parar após item atual</button>}
 @if(mostrarConfirmacao()){
 <div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-label="Confirmar atualização de estoque"><h2>Confirmar atualização real</h2><p>{{prontos()}} produtos serão alterados. Confira os valores antes de enviar.</p><div class="table"><table><thead><tr><th>SKU</th><th>Antes</th><th>Depois</th></tr></thead><tbody>@for(i of importItens();track i.id){@if(i.status==='Pronto'){<tr><td>{{i.sku}}</td><td>{{i.anterior}}</td><td>{{i.proximo}}</td></tr>}}</tbody></table></div><p>Os triggers podem sincronizar os anúncios do Mercado Livre.</p><div class="toolbar"><button class="skip" (click)="mostrarConfirmacao.set(false)">Cancelar</button><button (click)="mostrarConfirmacao.set(false); aplicarImportacao()">Confirmar e enviar {{prontos()}} ajustes</button></div></section></div>
 }
 @if(acompanhar()){
 <div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-label="Acompanhar atualização">
 <h2>{{importando()?'Atualizando estoque':(processados()===totalEnvio()&&!problemas()?'Atualização concluída':'Envio encerrado — confira o resultado')}}</h2>
 <div class="live-summary" aria-live="polite"><strong>{{percentual()}}%</strong><span>{{processados()}} de {{totalEnvio()}} processados</span></div>
 <progress [value]="processados()" [max]="totalEnvio() || 1"></progress>
 <p role="status">@if(importando()){<span class="spinner"></span>} {{fase()}} @if(pausa()){ · {{pausa()}}s}</p>
 @if(skuAtual()){<p>Produto atual: <b>{{skuAtual()}}</b></p>}
 <div class="cards"><article>Atualizados<strong>{{atualizados()}}</strong></article><article>Problemas<strong>{{problemas()}}</strong></article><article>Restantes<strong>{{totalEnvio()-processados()}}</strong></article></div>
 <div class="table live-table"><table><thead><tr><th>SKU</th><th>Antes → Depois</th><th>Status</th></tr></thead><tbody>@for(i of resultados();track i.id){<tr><td>{{i.sku}}</td><td>{{i.anterior}} → {{i.proximo}}</td><td [class.ok]="i.status==='Atualizado'" [class.diff]="i.status.startsWith('Falha')||i.status.startsWith('Conflito')">{{importando()&&skuAtual()===i.sku&&i.status==='Pronto'?'Enviando...':i.status==='Pronto'?'Aguardando':i.status}}</td></tr>}</tbody></table></div>
 <p><small>Confirmação do estoque no Supabase; não confirma a conclusão da sincronização no Mercado Livre. Não feche nem recarregue a página durante o envio.</small></p>
 @if(importando()){<button class="skip" [disabled]="parar()" (click)="parar.set(true)">{{parar()?'Interrompendo...':'Parar após item atual'}}</button>} @else {<button (click)="acompanhar.set(false)">Fechar resultado</button>}
 </section></div>
 }
 <small>Uma atualização por vez, intervalo de 1 segundo e pausa de 5 segundos a cada 5 produtos. Conflitos e falhas não são reenviados automaticamente.</small>
 }
 </article>
 @if (erro()) { <p role="alert">{{erro()}}</p> }
 <div class="cards"><article>Total<strong>{{produtos().length}}</strong></article><article>Contados<strong>{{contados()}}</strong></article><article>Ignorados<strong>{{ignoradosCount()}}</strong></article><article>Pendentes<strong>{{produtos().length-contados()-ignoradosCount()}}</strong></article><article>Divergências<strong>{{divergencias()}}</strong></article></div>
 <progress [value]="contados()+ignoradosCount()" [max]="produtos().length || 1"></progress>
 <div class="toolbar"><input placeholder="Buscar nome ou SKU" aria-label="Buscar produto" [value]="busca()" (input)="buscar($any($event.target).value)"><button (click)="revisao.set(!revisao())">{{revisao()?'Voltar à contagem':'Revisar inventário'}}</button></div>
 @if (loading()) { <p>Carregando produtos...</p> }
 @else if (revisao()) {
 <div class="table"><table><thead><tr><th>Produto / SKU</th><th>ERP</th><th>Físico</th><th>Diferença</th><th>Status</th></tr></thead><tbody>
 @for(p of produtos(); track p.id){<tr><td><b>{{p.nome_produto}}</b><small>{{p.sku_interno}}</small></td><td>{{p.estoque_fisico}}</td><td>{{contagens()[p.id] ?? '—'}}</td><td>{{diferenca(p) ?? '—'}}</td><td>{{status(p)}}</td></tr>}
 </tbody></table></div>
 } @else {
 <div class="deck">
 @for(p of atual() ? [atual()!] : []; track p.id){
 <article class="product" (touchstart)="touchStart($event)" (touchend)="touchEnd($event)">
 <div class="position">Produto {{indice()+1}} de {{visiveis().length}} · {{status(p)}}</div>
 @if(p.foto_url){<img [src]="p.foto_url" alt="" loading="lazy">} @else {<div class="placeholder">Sem foto</div>}
 <h2>{{p.nome_produto}}</h2><small>{{p.sku_interno}}</small>
 <div class="stock">Estoque registrado <b>{{p.estoque_fisico}}</b></div>
 <label for="qty">Quantidade física</label><div class="stepper"><button aria-label="Diminuir" (click)="ajustar(-1)">−</button><input id="qty" type="number" min="0" step="1" inputmode="numeric" [value]="rascunho()" (input)="rascunho.set($any($event.target).value)" (keydown.enter)="confirmar()"><button aria-label="Aumentar" (click)="ajustar(1)">+</button></div>
 <button class="primary" [disabled]="!valido()" (click)="confirmar()">Confirmar e avançar →</button>
 <button class="skip" (click)="ignorar()">Estoque zero / Não comercializo</button><small>Ignora este item sem alterar o estoque registrado.</small>
 </article>
 } @empty {<p>{{visiveis().length?'Contagem concluída neste grupo.':'Nenhum produto encontrado.'}}</p><button (click)="revisao.set(true)">Revisar inventário</button>}
 <div class="navigation"><button class="skip" [disabled]="indice()===0" (click)="mover(-1)">← Anterior</button><button class="skip" [disabled]="indice()>=visiveis().length" (click)="mover(1)">Próximo →</button></div>
 </div>
 }
 </section>`,
 styles: [`
 .deck{max-width:540px;margin:24px auto}.product{text-align:center;padding:24px;animation:slide .23s ease-out}.product img,.placeholder{width:150px;height:150px;object-fit:contain;margin:18px auto;border-radius:12px;background:#f8fafc}.placeholder{display:grid;place-items:center}.position{font-size:13px;color:#64748b}.product h2{color:#0f172a;margin:8px 0}.stock{margin:20px 0;background:#f1f5f9;padding:12px;border-radius:10px}.stock b{display:block;font-size:24px;color:#0f172a}.stepper{display:flex;justify-content:center;gap:8px;margin:12px 0 20px}.stepper input{width:100px;text-align:center;font-size:22px}.primary,.product .skip{display:block;width:100%;margin:10px 0}.skip{background:#fff;color:#334155;border:1px solid #cbd5e1}.navigation{display:flex;justify-content:space-between;margin-top:16px}@keyframes slide{from{opacity:.4;transform:translateX(24px)}to{opacity:1;transform:translateX(0)}}@media(prefers-reduced-motion:reduce){.product{animation:none}}
 .modal-backdrop{position:fixed;inset:0;background:#0f172a99;display:grid;place-items:center;z-index:9999;padding:16px}.modal{background:white;border-radius:16px;padding:24px;width:min(680px,95vw);max-height:90vh;overflow:auto;box-sizing:border-box}.modal .table{max-height:45vh;overflow:auto}
 .live-summary{display:flex;justify-content:space-between;align-items:center}.live-summary strong{font-size:32px;color:#2563eb}.live-table{margin-top:16px}.ok{color:#15803d;font-weight:600}.spinner{display:inline-block;width:14px;height:14px;border:2px solid #bfdbfe;border-top-color:#2563eb;border-radius:50%;animation:spin .8s linear infinite;vertical-align:middle}@keyframes spin{to{transform:rotate(360deg)}}
 :host{display:block;color:#1e293b}.page{padding:24px;max-width:1400px;margin:auto}header,.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}h1{margin:6px 0;font-size:28px}p{color:#64748b}small{display:block;color:#64748b;font-size:12px}aside{padding:14px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;margin:16px 0;color:#1e40af}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}article{background:white;border:1px solid #e2e8f0;border-radius:12px;padding:16px;color:#64748b}strong{display:block;font-size:28px;color:#0f172a;margin-top:8px}progress{width:100%;height:10px;margin:16px 0;accent-color:#2563eb}.toolbar{margin:12px 0}input,select,button{font:inherit;border:1px solid #cbd5e1;border-radius:8px;padding:10px;background:white;color:#1e293b}button{background:#2563eb;color:white;border:0;cursor:pointer}button:disabled{opacity:.5;cursor:default}.table{overflow:auto;background:white;border:1px solid #e2e8f0;border-radius:12px}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:14px;border-bottom:1px solid #e2e8f0;white-space:nowrap}th{background:#f8fafc;font-size:13px}td input{width:95px}.diff{color:#b45309;font-weight:bold}
 `]
})
export class InventarioComponent implements OnInit {
 private supabase=inject(AUTH_CLIENT);
 mostrarConfirmacao=signal(false); acompanhar=signal(false); fase=signal(''); skuAtual=signal(''); pausa=signal(0); envioIds=signal<string[]>([]); resultados=computed(()=>this.importItens().filter(i=>this.envioIds().includes(i.id))); percentual=computed(()=>Math.round(100*this.processados()/Math.max(1,this.totalEnvio()))); atualizados=computed(()=>this.resultados().filter(i=>i.status==='Atualizado').length); problemas=computed(()=>this.resultados().filter(i=>i.status.startsWith('Conflito')||i.status.startsWith('Falha')).length); importItens=signal<ImportItem[]>([]); importErro=signal(''); importando=signal(false); parar=signal(false); processados=signal(0); totalEnvio=signal(0);
 prontos=computed(()=>this.importItens().filter(i=>i.status==='Pronto').length);
 async importar(input:HTMLInputElement){
 const file=input.files?.[0];if(!file||this.importando()||this.loading())return;
 this.importando.set(true);this.importErro.set('');this.importItens.set([]);this.processados.set(0);this.totalEnvio.set(0);
 try{
 const rows=await lerContados(file);if(rows.length>1000)throw Error('Limite de 1000 linhas por importação.');
 const seen=new Set<string>(),skus=new Set<string>();const items:ImportItem[]=[];
 for(const row of rows){
 if(!['Divergente','Conferido'].includes(row['status_contagem']))continue;
 const id=row['produto_id'].trim(),sku=row['sku_interno'].trim(),a=row['estoque_erp_na_contagem'].trim(),b=row['estoque_fisico_contado'].trim();
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!sku||!/^-?\d+$/.test(a)||!/^\d+$/.test(b)||!Number.isSafeInteger(Number(a))||!Number.isSafeInteger(Number(b))||Number(b)>2147483647||Number(a)>2147483647||Number(a)<-2147483648)throw Error('Linha inválida: '+sku);
 if(seen.has(id)||skus.has(sku))throw Error('Produto duplicado: '+sku);seen.add(id);skus.add(sku);
 const p=this.produtos().find(p=>p.id===id&&p.sku_interno===sku);
 if(!p)throw Error('Produto não encontrado ou SKU divergente: '+sku);
 const anterior=Number(a),proximo=Number(b),atual=p.estoque_fisico;
 if((row['status_contagem']==='Conferido')!==(anterior===proximo))throw Error('Status inconsistente: '+sku);
 items.push({id,sku,anterior,proximo,atual,status:atual===proximo?'Sem ajuste':atual!==anterior?'Conflito — conferir':anterior===proximo?'Sem ajuste':'Pronto'});
 }
 this.importItens.set(items);if(!items.length)throw Error('Nenhum produto contado válido.');
 }catch(e){this.importErro.set(e instanceof Error?e.message:'Erro ao ler Excel.');}finally{this.importando.set(false);input.value='';}
 }
 async aplicarImportacao(){
 if(this.importando()||this.loading()||!this.prontos())return;

 this.importando.set(true);this.parar.set(false);this.processados.set(0);this.importErro.set('');
 const items=this.importItens().filter(i=>i.status==='Pronto');this.totalEnvio.set(items.length);this.envioIds.set(items.map(i=>i.id));this.acompanhar.set(true);this.fase.set('Preparando envio');
 try{for(let n=0;n<items.length;n++){
 if(this.parar())break;const i=items[n];this.skuAtual.set(i.sku);this.fase.set('Enviando atualização ao Supabase');let status='Falha — conferir no ERP';
 try{const {data,error}=await this.supabase.from('produtos_internos').update({estoque_fisico:i.proximo}).eq('id',i.id).eq('sku_interno',i.sku).eq('tipo','SIMPLES').eq('estoque_fisico',i.anterior).select('id,estoque_fisico').maybeSingle();
 if(error)throw error;status=data?.estoque_fisico===i.proximo?'Atualizado':'Conflito — conferir';
 }catch{this.parar.set(true);this.importErro.set('Envio interrompido por falha. Confira o estoque antes de continuar.');}
 this.importItens.update(v=>v.map(x=>x.id===i.id?{...x,status}:x));this.processados.update(v=>v+1);if(status==='Atualizado')this.produtos.update(v=>v.map(p=>p.id===i.id?{...p,estoque_fisico:i.proximo}:p));this.skuAtual.set('');
 if(!this.parar()&&n+1<items.length){this.fase.set((n+1)%5===0?'Pausa entre grupos':'Intervalo entre produtos');for(let s=(n+1)%5===0?5:1;s>0&&!this.parar();s--){this.pausa.set(s);await new Promise<void>(resolve=>setTimeout(resolve,1000));}this.pausa.set(0);}
 }}finally{this.importando.set(false);this.skuAtual.set('');this.pausa.set(0);this.fase.set(this.parar()?'Envio interrompido. Confira os itens restantes.':'Processamento encerrado.');}
 }
 
 produtos=signal<Produto[]>([]); contagens=signal<Record<string,number>>({}); busca=signal(''); filtro=signal('todos'); revisao=signal(false); loading=signal(false); erro=signal('');
 contados=computed(()=>this.produtos().filter(p=>this.contagens()[p.id]!==undefined).length);
 divergencias=computed(()=>this.produtos().filter(p=>this.status(p)==='Divergente').length);
 ignorados=signal<Record<string,boolean>>({}); indice=signal(0); rascunho=signal(''); touchX=0; touchY=0;
 ignoradosCount=computed(()=>this.produtos().filter(p=>this.ignorados()[p.id]).length);
 visiveis=computed(()=>this.produtos().filter(p=>{const q=this.busca().trim().toLowerCase();return !q||[p.nome_produto,p.sku_interno].some(s=>s?.toLowerCase().includes(q));}));
 atual=computed(()=>this.visiveis()[this.indice()]);
 valido=computed(()=>this.rascunho().trim()!==''&&Number.isSafeInteger(Number(this.rascunho()))&&Number(this.rascunho())>=0);
 buscar(q:string){this.busca.set(q);this.indice.set(0);this.sincronizar();}
 sincronizar(){const p=this.atual();this.rascunho.set(p?String(this.contagens()[p.id]??''):'');}
 mover(delta:number){this.indice.set(Math.max(0,Math.min(this.visiveis().length,this.indice()+delta)));this.sincronizar();}
 ajustar(delta:number){this.rascunho.set(String(Math.max(0,(this.valido()?Number(this.rascunho()):0)+delta)));}
 confirmar(){const p=this.atual();if(!p||!this.valido())return;this.contagens.update(v=>({...v,[p.id]:Number(this.rascunho())}));this.ignorados.update(v=>({...v,[p.id]:false}));this.mover(1);}
 ignorar(){const p=this.atual();if(!p)return;this.ignorados.update(v=>({...v,[p.id]:true}));this.contagens.update(v=>{const n={...v};delete n[p.id];return n;});this.mover(1);}
 touchStart(e:TouchEvent){this.touchX=e.changedTouches[0].clientX;this.touchY=e.changedTouches[0].clientY;}
 touchEnd(e:TouchEvent){const x=e.changedTouches[0].clientX-this.touchX,y=e.changedTouches[0].clientY-this.touchY;if(Math.abs(x)>65&&Math.abs(x)>Math.abs(y)*1.5)this.mover(x<0?1:-1);}
 ngOnInit(){void this.carregar();}
 async carregar(){
 if(this.loading()||this.importando())return;
 if((this.contados() || this.ignoradosCount()) && !window.confirm('Descartar a contagem atual e iniciar outra?'))return;
 this.loading.set(true);this.erro.set('');
 try {const lista:Produto[]=[];for(let i=0;;i+=500){const {data,error}=await this.supabase.from('produtos_internos').select('id,sku_interno,nome_produto,estoque_fisico,foto_url').eq('tipo','SIMPLES').order('nome_produto').order('id').range(i,i+499).returns<Produto[]>();if(error)throw error;lista.push(...(data??[]));if(!data||data.length<500)break;}this.produtos.set(lista);this.contagens.set({});this.ignorados.set({});this.busca.set('');this.indice.set(0);this.rascunho.set('');this.revisao.set(false);}
 catch{this.erro.set('Não foi possível carregar o estoque. Tente novamente.');}finally{this.loading.set(false);}
 }
 contar(id:string,input:HTMLInputElement){const raw=input.value;const n=Number(raw);if(raw!==''&&(!Number.isSafeInteger(n)||n<0)){input.value=String(this.contagens()[id]??'');return;}this.contagens.update(old=>{const next={...old};if(raw==='')delete next[id];else next[id]=n;return next;});}
 diferenca(p:Produto):number|null{const n=this.contagens()[p.id];return n===undefined?null:n-p.estoque_fisico;}
 status(p:Produto){if(this.ignorados()[p.id])return 'Ignorado';const d=this.diferenca(p);return d===null?'Pendente':d===0?'Conferido':'Divergente';}
}
