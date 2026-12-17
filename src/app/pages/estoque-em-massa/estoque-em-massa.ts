import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AUTH_CLIENT } from '../../auth/auth.guard';

interface ProdutoEstoque {
  id: string;
  sku_interno: string;
  nome_produto: string;
  estoque_fisico: number;
  foto_url: string | null;
  tipo: string;
}

interface AlteracaoEstoque {
  produto: ProdutoEstoque;
  quantidade: number;
}

type ModoEstoque = 'entrada' | 'definir';

@Component({
  selector: 'app-estoque-em-massa',
  imports: [FormsModule, DecimalPipe],
  templateUrl: './estoque-em-massa.html',
  styleUrl: './estoque-em-massa.css',
})
export class EstoqueEmMassaComponent implements OnInit {
  private readonly supabase = inject(AUTH_CLIENT);

  readonly produtos = signal<ProdutoEstoque[]>([]);
  readonly busca = signal('');
  readonly modo = signal<ModoEstoque>('entrada');
  readonly alteracoes = signal<AlteracaoEstoque[]>([]);
  readonly carregando = signal(false);
  readonly salvando = signal(false);
  readonly erro = signal('');
  readonly aviso = signal('');
  readonly sucesso = signal('');

  readonly produtosFiltrados = computed(() => {
    const termo = this.busca().toLocaleLowerCase('pt-BR').trim();
    const selecionados = new Set(this.alteracoes().map(item => item.produto.id));
    return this.produtos().filter(produto =>
      !selecionados.has(produto.id) &&
      (!termo || [produto.sku_interno, produto.nome_produto]
        .some(texto => texto?.toLocaleLowerCase('pt-BR').includes(termo)))
    ).slice(0, 80);
  });

  readonly totalItens = computed(() => this.alteracoes().length);
  readonly totalUnidades = computed(() => this.alteracoes().reduce(
    (total, item) => total + (this.modo() === 'entrada' ? item.quantidade : this.estoqueFinal(item) - item.produto.estoque_fisico), 0
  ));
  readonly alteracoesValidas = computed(() => this.alteracoes().length > 0 &&
    this.alteracoes().every(item => this.quantidadeValida(item.quantidade) &&
      (this.modo() === 'entrada' || item.quantidade >= 0)));

  ngOnInit(): void {
    void this.carregarProdutos();
  }

  async carregarProdutos(): Promise<void> {
    if (this.carregando() || this.salvando()) return;
    this.carregando.set(true);
    this.erro.set('');
    try {
      const produtos: ProdutoEstoque[] = [];
      for (let inicio = 0; ; inicio += 500) {
        const { data, error } = await this.supabase.from('produtos_internos')
          .select('id,sku_interno,nome_produto,tipo,estoque_fisico,foto_url')
          .eq('tipo', 'SIMPLES')
          .order('nome_produto').order('id')
          .range(inicio, inicio + 499)
          .returns<ProdutoEstoque[]>();
        if (error) throw error;
        produtos.push(...(data ?? []));
        if (!data || data.length < 500) break;
      }
      this.produtos.set(produtos);
      // Revalidar os valores esperados ao recarregar, sem alterar as quantidades digitadas.
      const porId = new Map(produtos.map(produto => [produto.id, produto]));
      this.alteracoes.update(lista => lista
        .filter(item => porId.has(item.produto.id))
        .map(item => ({ ...item, produto: porId.get(item.produto.id)! })));
    } catch {
      this.erro.set('Não foi possível carregar o estoque. Tente novamente.');
    } finally {
      this.carregando.set(false);
    }
  }

  selecionar(produto: ProdutoEstoque): void {
    if (this.salvando() || this.alteracoes().some(item => item.produto.id === produto.id)) return;
    this.alteracoes.update(lista => [...lista, { produto, quantidade: this.modo() === 'entrada' ? 1 : produto.estoque_fisico }]);
    this.sucesso.set('');
    this.aviso.set('');
  }

  remover(id: string): void {
    if (this.salvando()) return;
    this.alteracoes.update(lista => lista.filter(item => item.produto.id !== id));
  }

  mudarModo(modo: ModoEstoque): void {
    if (this.salvando() || this.modo() === modo) return;
    // Reiniciar valores impede que uma entrada seja interpretada como estoque absoluto.
    this.modo.set(modo);
    this.alteracoes.update(lista => lista.map(item => ({
      ...item, quantidade: modo === 'entrada' ? 1 : item.produto.estoque_fisico,
    })));
    this.aviso.set('');
    this.sucesso.set('');
  }

  alterarQuantidade(id: string, valor: string): void {
    if (this.salvando()) return;
    const quantidade = valor.trim() === '' ? NaN : Number(valor);
    this.alteracoes.update(lista => lista.map(item =>
      item.produto.id === id ? { ...item, quantidade } : item));
  }

  quantidadeValida(valor: number): boolean {
    return Number.isSafeInteger(valor) && valor >= 0;
  }

  estoqueFinal(item: AlteracaoEstoque): number {
    return this.modo() === 'entrada'
      ? item.produto.estoque_fisico + item.quantidade
      : item.quantidade;
  }

  limpar(): void {
    if (this.salvando()) return;
    this.alteracoes.set([]);
    this.sucesso.set('');
    this.aviso.set('');
  }

  async salvar(): Promise<void> {
    if (this.salvando() || this.carregando() || !this.alteracoesValidas()) return;
    const itens = [...this.alteracoes()];
    const modo = this.modo();
    // A quantidade absoluta calculada na confirmação é estável, mesmo durante o envio.
    const alteracoes = itens.map(item => ({
      id: item.produto.id,
      anterior: item.produto.estoque_fisico,
      proximo: modo === 'entrada' ? item.produto.estoque_fisico + item.quantidade : item.quantidade,
    }));
    if (alteracoes.some(item => !Number.isSafeInteger(item.proximo) || item.proximo < 0)) {
      this.erro.set('Uma ou mais quantidades finais são inválidas.');
      return;
    }
    this.salvando.set(true);
    this.erro.set('');
    this.aviso.set('');
    this.sucesso.set('');
    const concluidos = new Set<string>();
    const falhas: string[] = [];
    try {
      for (const item of alteracoes) {
        if (item.anterior === item.proximo) {
          concluidos.add(item.id);
          continue;
        }
        try {
          // Comparação otimista: não sobrescrever um estoque alterado após a leitura.
          // Os triggers existentes recalculam kits e publicam mudanças aos marketplaces.
          const { data, error } = await this.supabase.from('produtos_internos')
            .update({ estoque_fisico: item.proximo })
            .eq('id', item.id)
            .eq('tipo', 'SIMPLES')
            .eq('estoque_fisico', item.anterior)
            .select('id,estoque_fisico')
            .maybeSingle();
          if (error) throw error;
          if (!data || data.estoque_fisico !== item.proximo) {
            falhas.push(item.id);
          } else {
            concluidos.add(item.id);
          }
        } catch {
          // Erro de rede pode ocorrer após o banco gravar; nunca repetir automaticamente.
          falhas.push(item.id);
        }
      }
      // Nunca manter tentativas ambíguas prontas para um segundo clique:
      // um erro de rede pode ter ocorrido depois da gravação no servidor.
      // Para tentar novamente, o operador precisa conferir o estoque atualizado
      // e selecionar os produtos explicitamente outra vez.
      this.alteracoes.set([]);
      if (concluidos.size) {
        this.sucesso.set(`${concluidos.size} produto(s) confirmado(s) no estoque.`);
      }
      if (falhas.length) {
        this.aviso.set(`${falhas.length} produto(s) não confirmado(s). Pode ter ocorrido atualização simultânea ou falha de conexão. Verifique o estoque antes de reenviar para evitar duplicidade.`);
      }
    } finally {
      this.salvando.set(false);
      await this.carregarProdutos();
    }
  }
}
