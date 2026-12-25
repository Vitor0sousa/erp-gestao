import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { AUTH_CLIENT } from '../../auth/auth.guard';

interface Produto { id: string; sku_interno: string; nome_produto: string; estoque_fisico: number; }
@Component({
 selector: 'app-inventario',
 standalone: true,
 template: `
 <section class="page">
 <header><div><small>GESTÃO DE ESTOQUE</small><h1>Inventário físico</h1><p>Confira as quantidades físicas dos produtos simples.</p></div><button (click)="carregar()" [disabled]="loading()">Novo inventário</button></header>
 <aside>Modo preview: consulta o estoque real, mas nenhuma contagem altera o banco ou o Mercado Livre. Os dados digitados são temporários.</aside>
 @if (erro()) { <p role="alert">{{erro()}}</p> }
 <div class="cards"><article>Total de produtos<strong>{{produtos().length}}</strong></article><article>Contados<strong>{{contados()}}</strong></article><article>Pendentes<strong>{{produtos().length-contados()}}</strong></article><article>Divergências<strong>{{divergencias()}}</strong></article></div>
 <progress [value]="contados()" [max]="produtos().length || 1"></progress>
 <div class="toolbar"><input placeholder="Buscar nome ou SKU" aria-label="Buscar produto" [value]="busca()" (input)="busca.set($any($event.target).value)">
 <select aria-label="Filtrar produtos" (change)="filtro.set($any($event.target).value)"><option value="todos">Todos</option><option value="pendentes">Pendentes</option><option value="conferidos">Conferidos</option><option value="divergentes">Divergentes</option></select>
 <button [disabled]="!contados() || loading()" (click)="revisao.set(!revisao())">{{revisao()?'Voltar à contagem':'Revisar contagem'}}</button></div>
 @if (loading()) { <p>Carregando produtos...</p> }
 @else {
 @if (revisao()) { <h2>Revisão das divergências</h2><p>{{divergencias()}} divergências; {{produtos().length-contados()}} produtos ainda pendentes. Nenhum ajuste será aplicado.</p> }
 <div class="table"><table><thead><tr><th>Produto / SKU</th><th>Estoque ERP</th><th>Contagem física</th><th>Diferença</th><th>Status</th></tr></thead><tbody>
 @for (p of visiveis(); track p.id) {
 <tr><td><b>{{p.nome_produto}}</b><small>{{p.sku_interno}}</small></td><td>{{p.estoque_fisico}}</td><td><input type="number" min="0" step="1" [attr.aria-label]="'Contagem de '+p.nome_produto" [disabled]="revisao()" [value]="contagens()[p.id] ?? ''" (input)="contar(p.id,$any($event.target))"></td><td [class.diff]="diferenca(p)!==null && diferenca(p)!==0">{{diferenca(p) ?? '—'}}</td><td>{{status(p)}}</td></tr>
 } @empty { <tr><td colspan="5">Nenhum produto encontrado.</td></tr> }
 </tbody></table></div>
 }
 </section>`,
 styles: [`
 :host{display:block;color:#1e293b}.page{padding:24px;max-width:1400px;margin:auto}header,.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}h1{margin:6px 0;font-size:28px}p{color:#64748b}small{display:block;color:#64748b;font-size:12px}aside{padding:14px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;margin:16px 0;color:#1e40af}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px}article{background:white;border:1px solid #e2e8f0;border-radius:12px;padding:16px;color:#64748b}strong{display:block;font-size:28px;color:#0f172a;margin-top:8px}progress{width:100%;height:10px;margin:16px 0;accent-color:#2563eb}.toolbar{margin:12px 0}input,select,button{font:inherit;border:1px solid #cbd5e1;border-radius:8px;padding:10px;background:white;color:#1e293b}button{background:#2563eb;color:white;border:0;cursor:pointer}button:disabled{opacity:.5;cursor:default}.table{overflow:auto;background:white;border:1px solid #e2e8f0;border-radius:12px}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:14px;border-bottom:1px solid #e2e8f0;white-space:nowrap}th{background:#f8fafc;font-size:13px}td input{width:95px}.diff{color:#b45309;font-weight:bold}
 `]
})
export class InventarioComponent implements OnInit {
 private supabase=inject(AUTH_CLIENT);
 produtos=signal<Produto[]>([]); contagens=signal<Record<string,number>>({}); busca=signal(''); filtro=signal('todos'); revisao=signal(false); loading=signal(false); erro=signal('');
 contados=computed(()=>this.produtos().filter(p=>this.contagens()[p.id]!==undefined).length);
 divergencias=computed(()=>this.produtos().filter(p=>this.status(p)==='Divergente').length);
 visiveis=computed(()=>this.produtos().filter(p=>{
 const q=this.busca().trim().toLowerCase(); if(this.revisao()) return this.status(p)==='Divergente';
 return (!q || [p.nome_produto,p.sku_interno].some(s=>s?.toLowerCase().includes(q))) && (this.filtro()==='todos'||(this.filtro()==='pendentes'&&this.status(p)==='Pendente')||(this.filtro()==='conferidos'&&this.status(p)==='Conferido')||(this.filtro()==='divergentes'&&this.status(p)==='Divergente'));
 }));
 ngOnInit(){void this.carregar();}
 async carregar(){
 if(this.loading())return;
 if(this.contados() && !window.confirm('Descartar a contagem atual e iniciar outra?'))return;
 this.loading.set(true);this.erro.set('');
 try {const lista:Produto[]=[];for(let i=0;;i+=500){const {data,error}=await this.supabase.from('produtos_internos').select('id,sku_interno,nome_produto,estoque_fisico').eq('tipo','SIMPLES').order('nome_produto').order('id').range(i,i+499).returns<Produto[]>();if(error)throw error;lista.push(...(data??[]));if(!data||data.length<500)break;}this.produtos.set(lista);this.contagens.set({});this.revisao.set(false);}
 catch{this.erro.set('Não foi possível carregar o estoque. Tente novamente.');}finally{this.loading.set(false);}
 }
 contar(id:string,input:HTMLInputElement){const raw=input.value;const n=Number(raw);if(raw!==''&&(!Number.isSafeInteger(n)||n<0)){input.value=String(this.contagens()[id]??'');return;}this.contagens.update(old=>{const next={...old};if(raw==='')delete next[id];else next[id]=n;return next;});}
 diferenca(p:Produto):number|null{const n=this.contagens()[p.id];return n===undefined?null:n-p.estoque_fisico;}
 status(p:Produto){const d=this.diferenca(p);return d===null?'Pendente':d===0?'Conferido':'Divergente';}
}
