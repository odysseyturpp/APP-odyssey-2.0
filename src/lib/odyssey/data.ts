import {
  addDays,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type { PermissaoSistema } from '../../types/odyssey';

export type Status = 'scheduled' | 'confirmed' | 'attention' | 'cancelled';
export type EventType = 'Excursão' | 'Fim de semana' | 'Feriado';

export interface Excursion {
  id: number;
  excursaoId?: string;
  name: string;
  destination: string;
  date: string;
  time: string;
  status: Status;
  type: EventType;
  passengers: number;
  capacity: number;
  price: number;
  boarding: string;
}

export const statusLabels: Record<Status, string> = {
  scheduled: 'Programada',
  confirmed: 'Confirmada',
  attention: 'Poucas vagas',
  cancelled: 'Cancelada',
};

export function eventDate(event: Excursion): Date {
  return new Date(`${event.date}T${event.time}:00`);
}

export function monthDays(date: Date): Date[] {
  const start = startOfWeek(startOfMonth(date), { weekStartsOn: 0 });
  const end = endOfWeek(endOfMonth(date), { weekStartsOn: 0 });
  const result: Date[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) {
    result.push(day);
  }
  return result;
}

export function eventsOnDay(events: Excursion[], day: Date): Excursion[] {
  return events.filter((event) => isSameDay(eventDate(event), day));
}

export function filterEvents(
  events: Excursion[],
  status: string,
  type: string,
  query = ''
): Excursion[] {
  return events.filter(
    (event) =>
      (status === 'all' || event.status === status) &&
      (type === 'all' || event.type === type) &&
      `${event.name} ${event.destination}`
        .toLocaleLowerCase('pt-BR')
        .includes(query.toLocaleLowerCase('pt-BR'))
  );
}

export function upcomingEvents(events: Excursion[], today: Date): Excursion[] {
  return events
    .filter((event) => eventDate(event) >= today && event.status !== 'cancelled')
    .sort((a, b) => eventDate(a).getTime() - eventDate(b).getTime());
}

export function occupancy(event: Excursion): number {
  return event.capacity > 0
    ? Math.round((event.passengers / event.capacity) * 100)
    : 0;
}

export const money = (value: number, fractionDigits = 0): string =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(Number(value || 0));

export const moneyExact = (value: number): string => money(value, 2);

export const dateLabel = (
  date: Date,
  pattern = "d 'de' MMMM 'de' yyyy"
): string => format(date, pattern, { locale: ptBR });

export const sectionNames = {
  '/': 'Visão geral',
  '/excursoes': 'Excursões',
  '/passeios': 'Passeios',
  '/produtos': 'Produtos e pacotes',
  '/clientes': 'Clientes',
  '/crm': 'CRM',
  '/cotacoes': 'Cotações',
  '/vendas': 'Vendas e reservas',
  '/financeiro': 'Financeiro',
  '/fornecedores': 'Fornecedores',
  '/relatorios': 'Relatórios',
  '/configuracoes': 'Configurações',
} as const;

export type SectionPath = keyof typeof sectionNames;

export const sectionPermissions: Record<SectionPath, PermissaoSistema[]> = {
  '/': [],
  '/excursoes': ['excursoes:ler'],
  '/passeios': ['produtos:ler', 'excursoes:ler'],
  '/produtos': ['produtos:ler'],
  '/clientes': ['clientes:ler', 'passageiros:ler'],
  '/crm': ['crm:ler'],
  '/cotacoes': ['cotacoes:ler'],
  '/vendas': ['vendas:ler', 'reservas:ler'],
  '/financeiro': ['financeiro:ler'],
  '/fornecedores': ['cadastros:ler'],
  '/relatorios': [
    'excursoes:ler',
    'reservas:ler',
    'vendas:ler',
    'crm:ler',
    'cotacoes:ler',
    'financeiro:ler',
    'simulacoes:ler',
    'auditoria:ler',
  ],
  '/configuracoes': ['*'],
};

