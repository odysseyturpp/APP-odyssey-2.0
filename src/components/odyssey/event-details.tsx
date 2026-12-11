import {
  Bus,
  CalendarDays,
  CircleCheck,
  Clock3,
  Eye,
  MapPin,
  Pencil,
  Route,
  Ticket,
  Users,
} from 'lucide-react';
import {
  dateLabel,
  eventDate,
  money,
  occupancy,
  statusLabels,
  type Excursion,
} from '../../lib/odyssey/data';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';

export function StatusBadge({ event }: { event: Excursion }) {
  return (
    <span className={`status-badge status-${event.status}`}>
      <span />
      {statusLabels[event.status]}
    </span>
  );
}

export function EventDetailsBody({
  event,
  onClose,
  onReserve,
  onViewDetails,
  onEdit,
}: {
  event: Excursion;
  onClose: () => void;
  onReserve?: (event: Excursion) => void;
  onViewDetails?: (event: Excursion) => void;
  onEdit?: (event: Excursion) => void;
}) {
  return (
    <>
      <div className="detail-icon">
        <Bus size={25} />
      </div>
      <DialogTitle className="detail-title">{event.name}</DialogTitle>
      <DialogDescription>
        {event.destination} · {event.type}
      </DialogDescription>
      <StatusBadge event={event} />

      <div className="detail-grid">
        <div>
          <CalendarDays />
          <span>
            Data
            <strong>{dateLabel(eventDate(event), "dd 'de' MMMM")}</strong>
          </span>
        </div>
        <div>
          <Clock3 />
          <span>
            Saída<strong>{event.time}</strong>
          </span>
        </div>
        <div>
          <Users />
          <span>
            Passageiros
            <strong>
              {event.passengers} de {event.capacity}
            </strong>
          </span>
        </div>
        <div>
          <Ticket />
          <span>
            Por passageiro<strong>{money(event.price)}</strong>
          </span>
        </div>
      </div>

      <div className="detail-boarding">
        <MapPin size={18} />
        <div>
          <small>Ponto de embarque</small>
          <p>{event.boarding}</p>
        </div>
      </div>

      <div className="detail-occupancy">
        <div>
          <span>Ocupação da excursão</span>
          <strong>{occupancy(event)}%</strong>
        </div>
        <progress max={100} value={occupancy(event)} />
        <small>
          {event.status === 'cancelled'
            ? 'Esta excursão foi cancelada.'
            : `${Math.max(0, event.capacity - event.passengers)} vagas disponíveis`}
        </small>
      </div>

      <div className="detail-footer flex-wrap gap-2">
        <span>
          <CircleCheck size={14} /> Detalhes da excursão
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {onViewDetails && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onClose();
                onViewDetails(event);
              }}
            >
              <Eye size={14} />
              Ver detalhes
            </Button>
          )}
          {onEdit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onClose();
                onEdit(event);
              }}
            >
              <Pencil size={14} />
              Editar
            </Button>
          )}
          {onReserve ? (
            <Button
              type="button"
              size="sm"
              disabled={event.status === 'cancelled'}
              onClick={() => {
                onClose();
                onReserve(event);
              }}
            >
              <Route size={14} />
              Nova reserva
            </Button>
          ) : !onViewDetails && !onEdit ? (
            <Button type="button" variant="outline" onClick={onClose}>
              Fechar
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}

export function EventDetails({
  event,
  onClose,
  onReserve,
  onViewDetails,
  onEdit,
}: {
  event: Excursion | null;
  onClose: () => void;
  onReserve?: (event: Excursion) => void;
  onViewDetails?: (event: Excursion) => void;
  onEdit?: (event: Excursion) => void;
}) {
  return (
    <Dialog
      open={event !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="event-dialog">
        {event && (
          <EventDetailsBody
            event={event}
            onClose={onClose}
            onReserve={onReserve}
            onViewDetails={onViewDetails}
            onEdit={onEdit}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
