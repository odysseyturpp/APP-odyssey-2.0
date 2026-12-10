import { useMemo, useState } from 'react';
import { Check, Loader2, Plus, Search, UserCheck } from 'lucide-react';
import { odysseyClient } from '../../services/odysseyClient';
import type { ClienteRegistro } from '../../types/odyssey';
import { Button } from '../ui/button';

export interface PersonPickerProps {
  clientes: ClienteRegistro[];
  value: string;
  onChange: (clienteId: string, cliente?: ClienteRegistro) => void;
  onClienteCreated?: (novo: ClienteRegistro) => void;
  label?: string;
  placeholder?: string;
  allowCreate?: boolean;
  disabled?: boolean;
}

export function PersonPicker({
  clientes,
  value,
  onChange,
  onClienteCreated,
  label = 'Pessoa / Cliente',
  placeholder = 'Buscar por nome, WhatsApp ou CPF...',
  allowCreate = true,
  disabled = false,
}: PersonPickerProps) {
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [cidadeUf, setCidadeUf] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const selected = useMemo(
    () => clientes.find((c) => c.id === value) ?? null,
    [clientes, value]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    const ativos = clientes.filter((c) => c.status !== 'BLOQUEADO');
    if (!q) return ativos.slice(0, 8);
    return ativos
      .filter((c) =>
        `${c.nome_completo} ${c.telefone_whatsapp} ${c.cpf_mascarado || ''} ${c.cpf_numero || ''} ${c.email || ''}`
          .toLocaleLowerCase('pt-BR')
          .includes(q)
      )
      .slice(0, 10);
  }, [clientes, search]);

  const handleQuickCreate = async () => {
    setErr(null);
    if (!nome.trim() || !whatsapp.trim()) {
      setErr('Informe pelo menos o nome completo e o WhatsApp.');
      return;
    }
    setSaving(true);
    try {
      const created = (await odysseyClient.salvarCliente({
        nome_completo: nome.trim(),
        telefone_whatsapp: whatsapp.trim(),
        ...(cpf.trim() ? { cpf_numero: cpf.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(cidadeUf.trim() ? { cidade_uf: cidadeUf.trim() } : {}),
      })) as ClienteRegistro;
      onClienteCreated?.(created);
      onChange(created.id, created);
      setCreating(false);
      setNome('');
      setWhatsapp('');
      setCpf('');
      setEmail('');
      setCidadeUf('');
      setSearch('');
    } catch (e) {
      setErr(
        e instanceof Error
          ? e.message
          : 'Erro ao cadastrar pessoa no cadastro central.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-300">{label}</span>
        {allowCreate && !disabled && (
          <button
            type="button"
            className="text-xs text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"
            onClick={() => {
              setCreating((prev) => !prev);
              setErr(null);
            }}
          >
            <Plus size={12} />
            {creating ? 'Cancelar novo cadastro' : 'Cadastrar nova pessoa'}
          </button>
        )}
      </div>

      {selected && !creating && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <UserCheck size={14} className="text-emerald-400 shrink-0" />
            <div className="truncate">
              <strong className="text-slate-100">{selected.nome_completo}</strong>
              <span className="text-slate-300 ml-2">
                {selected.telefone_whatsapp}
                {selected.cpf_mascarado ? ` · ${selected.cpf_mascarado}` : ''}
              </span>
            </div>
          </div>
          {!disabled && (
            <button
              type="button"
              className="text-[11px] text-slate-300 hover:text-white shrink-0"
              onClick={() => onChange('', undefined)}
            >
              Trocar
            </button>
          )}
        </div>
      )}

      {!selected && !creating && (
        <div className="space-y-1.5">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              disabled={disabled}
              className="w-full rounded-lg border border-white/10 bg-slate-900/80 pl-8 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              placeholder={placeholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="max-h-40 overflow-y-auto rounded-lg border border-white/10 bg-slate-950/60 divide-y divide-white/5">
            {filtered.length > 0 ? (
              filtered.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(c.id, c)}
                  className="w-full text-left px-3 py-2 text-xs hover:bg-white/[0.04] flex items-center justify-between gap-2"
                >
                  <span className="font-medium text-slate-100 truncate">
                    {c.nome_completo}
                  </span>
                  <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                    {c.telefone_whatsapp}
                    {c.cpf_mascarado ? ` · ${c.cpf_mascarado}` : ''}
                  </span>
                </button>
              ))
            ) : (
              <div className="px-3 py-3 text-xs text-slate-400 text-center">
                Nenhuma pessoa encontrada no cadastro central.
              </div>
            )}
          </div>
        </div>
      )}

      {creating && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2.5">
          <div className="text-xs font-medium text-sky-300">
            Cadastro único na base central (reutilizável em toda a agência)
          </div>
          {err && (
            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded px-2.5 py-1.5">
              {err}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Nome completo *"
              className="rounded-lg border border-white/10 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-100"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
            <input
              type="text"
              placeholder="WhatsApp (DDD + número) *"
              className="rounded-lg border border-white/10 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-100"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
            />
            <input
              type="text"
              placeholder="CPF (opcional)"
              className="rounded-lg border border-white/10 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-100"
              value={cpf}
              onChange={(e) => setCpf(e.target.value)}
            />
            <input
              type="email"
              placeholder="E-mail (opcional)"
              className="rounded-lg border border-white/10 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-100"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              placeholder="Cidade / UF"
              className="flex-1 rounded-lg border border-white/10 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-100"
              value={cidadeUf}
              onChange={(e) => setCidadeUf(e.target.value)}
            />
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => void handleQuickCreate()}
              className="shrink-0 whitespace-nowrap"
            >
              {saving ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Check size={13} />
              )}
              Salvar e vincular
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
