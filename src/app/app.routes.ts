import { Routes } from '@angular/router';
import {  LoginComponent } from './pages/login/login';
import { DashboardComponent } from './pages/dashboard/dashboard';
import { AnunciosComponent } from './pages/anuncios/anuncios';
import { LayoutComponent } from './layout/layout';
import { AssistenteIaComponent } from './pages/assistente/assistente';
import { DashboardFinanceiroComponent } from './pages/dashboard-financeiro/dashboard-financeiro';
import { CalculadoraPrecosComponent } from './calculadora-precos/calculadora-precos';
import { authGuard } from './auth/auth.guard';

export const routes: Routes = [
  { path: 'login', component: LoginComponent },
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
 
  // Todas as páginas autenticadas vivem dentro do LayoutComponent
  // que carrega a sidebar uma única vez e nunca a destrói
  {
    path: '',
    component: LayoutComponent,
    canActivateChild: [authGuard],
    children: [
      { path: 'dashboard', component: DashboardComponent },
      {
        path: 'estoque-em-massa',
        loadComponent: () => import('./pages/estoque-em-massa/estoque-em-massa').then(m => m.EstoqueEmMassaComponent),
      },
      { path: 'inventario', loadComponent: () => import('./pages/inventario/inventario').then(m => m.InventarioComponent) },
      { path: 'anuncios',  component: AnunciosComponent  },
      {
        path: 'vinculos',
        loadComponent: () => import('./pages/vinculos/vinculos').then(module => module.VinculosComponent),
      },
      {path: 'assitente', component:AssistenteIaComponent},
      { path: 'financeiro', component: DashboardFinanceiroComponent },
      {
        path: 'integracoes',
        loadComponent: () => import('./pages/integracoes/integracoes')
          .then(module => module.IntegracoesComponent),
      },
      { path: 'calculadora', component: CalculadoraPrecosComponent }

    ]
  }
];
