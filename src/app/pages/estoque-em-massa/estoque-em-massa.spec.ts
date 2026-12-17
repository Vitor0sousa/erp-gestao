import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { AUTH_CLIENT } from '../../auth/auth.guard';
import { EstoqueEmMassaComponent } from './estoque-em-massa';

describe('Estoque em massa', () => {
  const produtos = [
    { id: 'p1', sku_interno: 'SOS-300', nome_produto: 'SOS 300ml', tipo: 'SIMPLES', estoque_fisico: 10, foto_url: null },
    { id: 'p2', sku_interno: 'CAUTER-500', nome_produto: 'Cauter 500g', tipo: 'SIMPLES', estoque_fisico: 3, foto_url: null },
  ];
  const getUser = jasmine.createSpy('getUser');
  const from = jasmine.createSpy('from');
  const update = jasmine.createSpy('update');

  beforeEach(() => {
    getUser.calls.reset();
    from.calls.reset();
    update.calls.reset();
    const query: any = {};
    for (const method of ['select', 'eq', 'order', 'range']) query[method] = () => query;
    query.returns = () => Promise.resolve({ data: produtos, error: null });
    query.update = update.and.returnValue(query);
    from.and.returnValue(query);
    getUser.and.resolveTo({ data: { user: { id: 'erp-user' } }, error: null });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes),
        { provide: AUTH_CLIENT, useValue: { auth: { getUser }, from } },
      ],
    });
  });

  it('exibe a rota protegida e lista produtos sem alterar o banco', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/estoque-em-massa');
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.textContent).toContain('Atualização em massa');
    expect(harness.routeNativeElement?.textContent).toContain('SOS 300ml');
    expect(update).not.toHaveBeenCalled();
  });

  it('calcula a entrada e troca para o ajuste absoluto sem reutilizar quantidades', async () => {
    const fixture = TestBed.createComponent(EstoqueEmMassaComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const componente = fixture.componentInstance;
    componente.selecionar(produtos[0]);
    componente.alterarQuantidade('p1', '5');
    expect(componente.estoqueFinal(componente.alteracoes()[0])).toBe(15);
    componente.mudarModo('definir');
    expect(componente.estoqueFinal(componente.alteracoes()[0])).toBe(10);
    componente.alterarQuantidade('p1', '-2');
    expect(componente.alteracoesValidas()).toBeFalse();
    expect(update).not.toHaveBeenCalled();
  });
});
