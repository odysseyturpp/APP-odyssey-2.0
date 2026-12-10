import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bus,
  CalendarDays,
  CalendarSearch,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Filter,
  ListFilter,
  Plus,
  Users,
} from 'lucide-react';
import {
  dateLabel,
  eventDate,
  eventsOnDay,
  filterEvents,
  monthDays,
  statusLabels,
  upcomingEvents,
  type Excursion,
  type SectionPath,
} from '../../lib/odyssey/data';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';
import { EventDetails, StatusBadge } from './event-details';

type View = 'month' | 'week' | 'agenda';
const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

interface ExcursionCalendarProps {
  standalone?: boolean;
  events?: Excursion[];
  onNavigateSection?: (path: SectionPath) => void;
  onViewDetails?: (event: Excursion) => void;
  onEditEvent?: (event: Excursion) => void;
  onReserveEvent?: (event: Excursion) => void;
  onCreateExcursion?: (dateIso?: string) => void;
}

export function ExcursionCalendar({
  standalone = false,
  events = [],
  onNavigateSection,
  onViewDetails,
  onEditEvent,
  onReserveEvent,
  onCreateExcursion,
}: ExcursionCalendarProps) {
  const [date, setDate] = useState<Date>(() => new Date());
  const [view, setView] = useState<View>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 767
      ? 'agenda'
      : 'month'
  );
  const [status, setStatus] = useState('all');
  const [type, setType] = useState('all');
  const [selectedEvent, setSelectedEvent] = useState<Excursion | null>(null);
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);

  const filtered = filterEvents(events, status, type);
  const days =
    view === 'week'
      ? Array.from({ length: 7 }, (_, i) => {
          const start = new Date(date);
          start.setDate(date.getDate() - date.getDay() + i);
          return start;
        })
      : monthDays(date);
  const monthEvents = filtered
    .filter((event) => isSameMonthLocal(eventDate(event), date))
    .sort((a, b) => eventDate(a).getTime() - eventDate(b).getTime());
  const upcomingAll = upcomingEvents(events, new Date());
  const upcoming = upcomingAll.slice(0, 4);
  const dayEvents = selectedDay ? eventsOnDay(filtered, selectedDay) : [];

  const navigate = (direction: number) =>
    setDate((current) => {
      const next = new Date(current);
      if (view === 'week') next.setDate(current.getDate() + direction * 7);
      else next.setMonth(current.getMonth() + direction);
      return next;
    });

  const eventButton = (event: Excursion) => (
    <Button
      key={event.id}
      variant="event"
      className={`calendar-event status-${event.status}`}
      onClick={() => setSelectedEvent(event)}
      aria-label={`${event.name}, ${dateLabel(eventDate(event), 'dd/MM')}, ${statusLabels[event.status]}`}
    >
      <span>
        <span className="event-name">{event.name}</span>
        <span className="event-time">
          <Clock3 />
          {event.time} · {event.destination}
        </span>
      </span>
    </Button>
  );

  const countLabel =
    monthEvents.length === 0
      ? 'Nenhuma excursão no período'
      : monthEvents.length === 1
        ? '1 excursão no mês'
        : `${monthEvents.length} excursões no mês`;

  return (
    <section className="calendar-section" aria-label="Calendário de excursões">
      <div className="section-heading calendar-section-title">
        <div>
          <h2>
            <CalendarDays />
            Calendário de excursões
          </h2>
          <p>Cada destino, no seu tempo. Todas as viagens, em um só lugar.</p>
        </div>

        {!standalone && onNavigateSection && (
          <button
            type="button"
            onClick={() => onNavigateSection('/excursoes')}
            className="section-link"
          >
            Ver calendário
            <ArrowUpRight />
          </button>
        )}
      </div>

      <div className="calendar-and-agenda">
        <div className="calendar-main">
          <div className="calendar-toolbar">
            <div className="month-navigation">
              <h3 className="month-title">{dateLabel(date, 'MMMM yyyy')}</h3>
              <div className="month-nav-controls">
                <Button
                  variant="ghost"
                  aria-label={
                    view === 'week' ? 'Semana anterior' : 'Mês anterior'
                  }
                  title="Anterior"
                  onClick={() => navigate(-1)}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  variant="ghost"
                  aria-label={
                    view === 'week' ? 'Próxima semana' : 'Próximo mês'
                  }
                  title="Próximo"
                  onClick={() => navigate(1)}
                >
                  <ChevronRight />
                </Button>
                <Button
                  className="today-button"
                  variant="outline"
                  onClick={() => setDate(new Date())}
                >
                  Hoje
                </Button>
              </div>
            </div>

            <div className="view-tabs" aria-label="Visualização do calendário">
              {(
                [
                  ['agenda', 'Agenda'],
                  ['month', 'Mês'],
                  ['week', 'Semana'],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  variant="ghost"
                  aria-pressed={view === key}
                  onClick={() => setView(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div className="calendar-filters">
            <label className="filter-select">
              <Filter />
              <select
                aria-label="Filtrar por situação"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="all">Todas as situações</option>
                {Object.entries(statusLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            <label className="filter-select">
              <ListFilter />
              <select
                aria-label="Filtrar por tipo"
                value={type}
                onChange={(event) => setType(event.target.value)}
              >
                <option value="all">Todos os tipos</option>
                <option>Excursão</option>
                <option>Fim de semana</option>
                <option>Feriado</option>
              </select>
            </label>

            <span className="event-count">{countLabel}</span>
          </div>

          {view === 'agenda' ? (
            <div className="list-calendar">
              {monthEvents.length ? (
                monthEvents.map((event, index) => (
                  <div key={event.id}>
                    {(index === 0 ||
                      monthEvents[index - 1]?.date !== event.date) && (
                      <div className="agenda-date-label">
                        {dateLabel(eventDate(event), "EEEE, dd 'de' MMMM")}
                      </div>
                    )}
                    <Button
                      variant="event"
                      className={`agenda-event-row status-${event.status}`}
                      onClick={() => setSelectedEvent(event)}
                    >
                      <span className="agenda-event-time">{event.time}</span>
                      <span className="agenda-event-name">
                        {event.name}
                        <small>
                          {event.destination} · {event.passengers} passageiros
                        </small>
                      </span>
                      <StatusBadge event={event} />
                      <ChevronRight className="agenda-row-chevron" />
                    </Button>
                  </div>
                ))
              ) : (
                <div className="empty-state">
                  <CalendarSearch />
                  <h3>Nenhum compromisso para este período.</h3>
                  <p>
                    {events.length === 0
                      ? 'Nenhuma excursão cadastrada. Os dados aparecerão aqui após os primeiros cadastros.'
                      : 'Selecione outro mês ou ajuste os filtros.'}
                  </p>
                  {events.length > 0 && (status !== 'all' || type !== 'all') && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setStatus('all');
                        setType('all');
                      }}
                    >
                      Limpar filtros
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className={view === 'week' ? 'week-calendar' : 'month-calendar'}>
              <div className="calendar-grid calendar-weekdays">
                {weekdays.map((day, index) => (
                  <div className="weekday" key={day}>
                    {day}
                    {view === 'week' && days[index] && (
                      <span>{dateLabel(days[index], 'dd/MM')}</span>
                    )}
                  </div>
                ))}
              </div>

              <div className="calendar-grid calendar-cells">
                {days.map((day) => {
                  const eventsForDay = eventsOnDay(filtered, day);
                  return (
                    <div
                      key={day.toISOString()}
                      className={`calendar-day${!isSameMonthLocal(day, date) ? ' outside' : ''}${isSameDayLocal(day, new Date()) ? ' today' : ''}`}
                    >
                      <div className="calendar-day-header">
                        <Button
                          variant="ghost"
                          className="day-number"
                          aria-label={`Compromissos de ${dateLabel(day)}`}
                          onClick={() => setSelectedDay(day)}
                        >
                          <span className="day-number-value">
                            {day.getDate()}
                          </span>
                          {view === 'week' && (
                            <span className="mobile-week-day-label">
                              {dateLabel(day, "EEEE, dd 'de' MMM")}
                            </span>
                          )}
                          {eventsForDay.length > 0 && (
                            <span className="day-dots" aria-hidden="true">
                              {eventsForDay.slice(0, 3).map((ev) => (
                                <span
                                  key={ev.id}
                                  className={`day-dot status-${ev.status}`}
                                />
                              ))}
                            </span>
                          )}
                        </Button>
                      </div>

                      <div className="calendar-day-events">
                        {eventsForDay.length > 0 ? (
                          eventsForDay.map(eventButton)
                        ) : view === 'week' ? (
                          <button
                            type="button"
                            className="mobile-week-empty"
                            onClick={() => setSelectedDay(day)}
                          >
                            Nenhum compromisso neste dia
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="calendar-legend">
            {Object.entries(statusLabels).map(([key, label]) => (
              <span className="legend-item" key={key}>
                <span className={`legend-dot status-${key}`} />
                {label}
              </span>
            ))}
          </div>
        </div>

        <aside className="upcoming-agenda">
          <div className="upcoming-header">
            <h3>Próximas viagens</h3>
            <span className="count-pill">
              {upcomingAll.length > 0 ? upcomingAll.length : '—'}
            </span>
          </div>
          <p className="upcoming-subtitle">
            Os próximos destinos da nossa agenda
          </p>

          {upcoming.length > 0 ? (
            <>
              <div className="next-event-label">
                <span />
                PRÓXIMO EMBARQUE
              </div>

              {upcoming.map((event) => (
                <div className="upcoming-item" key={event.id}>
                  <div className="date-square">
                    <strong>{dateLabel(eventDate(event), 'dd')}</strong>
                    <small>{dateLabel(eventDate(event), 'MMM')}</small>
                  </div>
                  <div className="upcoming-info">
                    <Button
                      variant="ghost"
                      className="upcoming-name"
                      onClick={() => setSelectedEvent(event)}
                    >
                      {event.name}
                    </Button>
                    <p className="upcoming-destination">{event.destination}</p>
                    <div className="upcoming-meta">
                      <span>
                        <Clock3 />
                        {event.time}
                      </span>
                      <span>
                        <Users />
                        {event.passengers} passageiros
                      </span>
                    </div>
                    <StatusBadge event={event} />
                  </div>
                </div>
              ))}

              <Button
                variant="outline"
                className="agenda-all"
                onClick={() => {
                  setView('agenda');
                  setDate(new Date());
                  setStatus('all');
                  setType('all');
                }}
              >
                Ver agenda completa
                <ArrowRight />
              </Button>
            </>
          ) : (
            <div className="empty-state">
              <Bus size={24} />
              <h3>Nenhuma atividade cadastrada.</h3>
              <p>
                Não existem próximas atividades cadastradas. Os dados aparecerão
                aqui após os primeiros cadastros.
              </p>
            </div>
          )}
        </aside>
      </div>

      <EventDetails
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
        onViewDetails={onViewDetails}
        onEdit={onEditEvent}
        onReserve={onReserveEvent}
      />

      <Dialog
        open={selectedDay !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedDay(null);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {selectedDay
              ? dateLabel(selectedDay, "EEEE, dd 'de' MMMM")
              : 'Eventos do dia'}
          </DialogTitle>
          <DialogDescription>
            Compromissos programados para esta data.
          </DialogDescription>
          {dayEvents.length ? (
            dayEvents.map((event) => (
              <Button
                key={event.id}
                variant="event"
                className={`agenda-event-row status-${event.status}`}
                onClick={() => {
                  setSelectedDay(null);
                  setSelectedEvent(event);
                }}
              >
                <span className="agenda-event-time">{event.time}</span>
                <span className="agenda-event-name">
                  {event.name}
                  <small>{event.destination}</small>
                </span>
                <StatusBadge event={event} />
                <ChevronRight className="agenda-row-chevron" />
              </Button>
            ))
          ) : (
            <div className="empty-state">
              <CalendarDays />
              <h3>Nenhum compromisso para este período.</h3>
              <p>Nenhuma excursão cadastrada para esta data.</p>
              {onCreateExcursion && selectedDay && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const iso = `${selectedDay.getFullYear()}-${String(selectedDay.getMonth() + 1).padStart(2, '0')}-${String(selectedDay.getDate()).padStart(2, '0')}`;
                    setSelectedDay(null);
                    onCreateExcursion(iso);
                  }}
                >
                  <Plus size={14} />
                  Nova excursão nesta data
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function isSameMonthLocal(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

function isSameDayLocal(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
