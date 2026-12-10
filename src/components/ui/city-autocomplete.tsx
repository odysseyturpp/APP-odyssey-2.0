import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, MapPin, X } from 'lucide-react';

export interface CitySuggestion {
  nome: string;
  uf: string;
  label: string;
}

const CACHE_KEY = 'odyssey_ibge_municipios_v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 dias

const CURATED_BR_CITIES: CitySuggestion[] = [
  { nome: 'São Paulo', uf: 'SP', label: 'São Paulo — SP' },
  { nome: 'Presidente Prudente', uf: 'SP', label: 'Presidente Prudente — SP' },
  { nome: 'Aparecida', uf: 'SP', label: 'Aparecida — SP' },
  { nome: 'Campos do Jordão', uf: 'SP', label: 'Campos do Jordão — SP' },
  { nome: 'Campinas', uf: 'SP', label: 'Campinas — SP' },
  { nome: 'Santos', uf: 'SP', label: 'Santos — SP' },
  { nome: 'Ubatuba', uf: 'SP', label: 'Ubatuba — SP' },
  { nome: 'Guarujá', uf: 'SP', label: 'Guarujá — SP' },
  { nome: 'Olímpia', uf: 'SP', label: 'Olímpia — SP' },
  { nome: 'Brotas', uf: 'SP', label: 'Brotas — SP' },
  { nome: 'Rio de Janeiro', uf: 'RJ', label: 'Rio de Janeiro — RJ' },
  { nome: 'Armação dos Búzios', uf: 'RJ', label: 'Armação dos Búzios — RJ' },
  { nome: 'Angra dos Reis', uf: 'RJ', label: 'Angra dos Reis — RJ' },
  { nome: 'Paraty', uf: 'RJ', label: 'Paraty — RJ' },
  { nome: 'Arraial do Cabo', uf: 'RJ', label: 'Arraial do Cabo — RJ' },
  { nome: 'Petrópolis', uf: 'RJ', label: 'Petrópolis — RJ' },
  { nome: 'Belo Horizonte', uf: 'MG', label: 'Belo Horizonte — MG' },
  { nome: 'Ouro Preto', uf: 'MG', label: 'Ouro Preto — MG' },
  { nome: 'Tiradentes', uf: 'MG', label: 'Tiradentes — MG' },
  { nome: 'Camanducaia', uf: 'MG', label: 'Camanducaia — MG' },
  { nome: 'Capitólio', uf: 'MG', label: 'Capitólio — MG' },
  { nome: 'Poços de Caldas', uf: 'MG', label: 'Poços de Caldas — MG' },
  { nome: 'Curitiba', uf: 'PR', label: 'Curitiba — PR' },
  { nome: 'Foz do Iguaçu', uf: 'PR', label: 'Foz do Iguaçu — PR' },
  { nome: 'Londrina', uf: 'PR', label: 'Londrina — PR' },
  { nome: 'Maringá', uf: 'PR', label: 'Maringá — PR' },
  { nome: 'Morretes', uf: 'PR', label: 'Morretes — PR' },
  { nome: 'Florianópolis', uf: 'SC', label: 'Florianópolis — SC' },
  { nome: 'Balneário Camboriú', uf: 'SC', label: 'Balneário Camboriú — SC' },
  { nome: 'Blumenau', uf: 'SC', label: 'Blumenau — SC' },
  { nome: 'Penha', uf: 'SC', label: 'Penha — SC' },
  { nome: 'Bombinhas', uf: 'SC', label: 'Bombinhas — SC' },
  { nome: 'Gramado', uf: 'RS', label: 'Gramado — RS' },
  { nome: 'Canela', uf: 'RS', label: 'Canela — RS' },
  { nome: 'Porto Alegre', uf: 'RS', label: 'Porto Alegre — RS' },
  { nome: 'Bento Gonçalves', uf: 'RS', label: 'Bento Gonçalves — RS' },
  { nome: 'Santa Cruz do Sul', uf: 'RS', label: 'Santa Cruz do Sul — RS' },
  { nome: 'Caldas Novas', uf: 'GO', label: 'Caldas Novas — GO' },
  { nome: 'Goiânia', uf: 'GO', label: 'Goiânia — GO' },
  { nome: 'Pirenópolis', uf: 'GO', label: 'Pirenópolis — GO' },
  { nome: 'Brasília', uf: 'DF', label: 'Brasília — DF' },
  { nome: 'Salvador', uf: 'BA', label: 'Salvador — BA' },
  { nome: 'Porto Seguro', uf: 'BA', label: 'Porto Seguro — BA' },
  { nome: 'Ilhéus', uf: 'BA', label: 'Ilhéus — BA' },
  { nome: 'Maceió', uf: 'AL', label: 'Maceió — AL' },
  { nome: 'Maragogi', uf: 'AL', label: 'Maragogi — AL' },
  { nome: 'Recife', uf: 'PE', label: 'Recife — PE' },
  { nome: 'Ipojuca', uf: 'PE', label: 'Ipojuca — PE' },
  { nome: 'Fortaleza', uf: 'CE', label: 'Fortaleza — CE' },
  { nome: 'Jijoca de Jericoacoara', uf: 'CE', label: 'Jijoca de Jericoacoara — CE' },
  { nome: 'Natal', uf: 'RN', label: 'Natal — RN' },
  { nome: 'João Pessoa', uf: 'PB', label: 'João Pessoa — PB' },
  { nome: 'Aracaju', uf: 'SE', label: 'Aracaju — SE' },
  { nome: 'São Luís', uf: 'MA', label: 'São Luís — MA' },
  { nome: 'Barreirinhas', uf: 'MA', label: 'Barreirinhas — MA' },
  { nome: 'Bonito', uf: 'MS', label: 'Bonito — MS' },
  { nome: 'Campo Grande', uf: 'MS', label: 'Campo Grande — MS' },
  { nome: 'Corumbá', uf: 'MS', label: 'Corumbá — MS' },
  { nome: 'Cuiabá', uf: 'MT', label: 'Cuiabá — MT' },
  { nome: 'Vitória', uf: 'ES', label: 'Vitória — ES' },
  { nome: 'Guarapari', uf: 'ES', label: 'Guarapari — ES' },
  { nome: 'Belém', uf: 'PA', label: 'Belém — PA' },
  { nome: 'Manaus', uf: 'AM', label: 'Manaus — AM' },
];

let memoryCitiesCache: CitySuggestion[] | null = null;
let inflightPromise: Promise<CitySuggestion[]> | null = null;

function normalizeText(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function readLocalCache(): CitySuggestion[] | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      savedAt?: number;
      items?: CitySuggestion[];
    };
    if (
      !parsed?.savedAt ||
      !Array.isArray(parsed.items) ||
      Date.now() - parsed.savedAt > CACHE_TTL_MS
    ) {
      return null;
    }
    return parsed.items;
  } catch {
    return null;
  }
}

function writeLocalCache(items: CitySuggestion[]) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), items })
    );
  } catch {
    // Ignora limite de quota do localStorage
  }
}

interface IbgeMunicipioRaw {
  nome?: string;
  microrregiao?: {
    mesorregiao?: {
      UF?: { sigla?: string };
    };
  } | null;
  'regiao-imediata'?: {
    'regiao-intermediaria'?: {
      UF?: { sigla?: string };
    };
  } | null;
}

export async function loadBrazilianCities(): Promise<CitySuggestion[]> {
  if (memoryCitiesCache) return memoryCitiesCache;
  const cached = readLocalCache();
  if (cached && cached.length > 0) {
    memoryCitiesCache = cached;
    return cached;
  }
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(
        'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome',
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (!res.ok) throw new Error(`IBGE HTTP ${res.status}`);
      const json = (await res.json()) as IbgeMunicipioRaw[];
      if (!Array.isArray(json) || json.length === 0) {
        return CURATED_BR_CITIES;
      }
      const mapped: CitySuggestion[] = [];
      for (const item of json) {
        const nome = String(item?.nome || '').trim();
        const uf = String(
          item?.microrregiao?.mesorregiao?.UF?.sigla ||
            item?.['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla ||
            ''
        )
          .trim()
          .toUpperCase();
        if (nome && uf.length === 2) {
          mapped.push({ nome, uf, label: `${nome} — ${uf}` });
        }
      }
      if (mapped.length > 100) {
        memoryCitiesCache = mapped;
        writeLocalCache(mapped);
        return mapped;
      }
      return CURATED_BR_CITIES;
    } catch {
      memoryCitiesCache = CURATED_BR_CITIES;
      return CURATED_BR_CITIES;
    } finally {
      inflightPromise = null;
    }
  })();

  return inflightPromise;
}

export interface CityAutocompleteProps {
  id?: string;
  value: string;
  ufValue?: string;
  valueFormat?: 'city' | 'city_uf';
  onChange: (value: string) => void;
  onSelectCity: (city: CitySuggestion) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
}

export function CityAutocomplete({
  id,
  value,
  ufValue,
  valueFormat = 'city',
  onChange,
  onSelectCity,
  placeholder = 'Digite a cidade...',
  className = '',
  required,
  disabled,
  'aria-label': ariaLabel,
}: CityAutocompleteProps) {
  const [cities, setCities] = useState<CitySuggestion[]>(
    () => memoryCitiesCache ?? CURATED_BR_CITIES
  );
  const [open, setOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<CitySuggestion | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void loadBrazilianCities().then((list) => {
      if (active && list.length > 0) setCities(list);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const searchTerm = useMemo(() => {
    const raw = valueFormat === 'city_uf' ? value.split('/')[0] : value;
    return normalizeText(raw);
  }, [value, valueFormat]);

  const suggestions = useMemo(() => {
    if (searchTerm.length < 2) return [];
    const prefixMatches: CitySuggestion[] = [];
    const partialMatches: CitySuggestion[] = [];
    for (const c of cities) {
      const normName = normalizeText(c.nome);
      const normFull = normalizeText(`${c.nome} ${c.uf}`);
      if (normName.startsWith(searchTerm)) {
        prefixMatches.push(c);
      } else if (normFull.includes(searchTerm)) {
        partialMatches.push(c);
      }
      if (prefixMatches.length >= 12) break;
    }
    return [...prefixMatches, ...partialMatches].slice(0, 10);
  }, [cities, searchTerm]);

  const applySelection = (city: CitySuggestion) => {
    setPendingConfirm(null);
    setOpen(false);
    onSelectCity(city);
  };

  const handlePickSuggestion = (city: CitySuggestion) => {
    const curClean = value.trim();
    const normCur = normalizeText(
      valueFormat === 'city_uf' ? curClean.split('/')[0] : curClean
    );
    const normCity = normalizeText(city.nome);
    const curUf = (
      ufValue ??
      (valueFormat === 'city_uf' && curClean.includes('/')
        ? curClean.split('/')[1]
        : '')
    )
      .trim()
      .toUpperCase();

    const ufConflict = Boolean(curUf && curUf !== city.uf && normCur === normCity);
    const unrelatedOverwrite = Boolean(
      curClean.length >= 3 && !normCity.includes(normCur) && !normCur.includes(normCity)
    );

    if (ufConflict || unrelatedOverwrite) {
      setPendingConfirm(city);
      setOpen(false);
      return;
    }

    applySelection(city);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        id={id}
        type="text"
        autoComplete="off"
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onFocus={() => {
          if (searchTerm.length >= 2) setOpen(true);
        }}
        onChange={(e) => {
          setPendingConfirm(null);
          onChange(e.target.value);
          setOpen(e.target.value.trim().length >= 2);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        className={className}
      />

      {open && suggestions.length > 0 && !disabled && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1 max-h-52 overflow-y-auto rounded-xl border border-white/15 bg-slate-950/95 backdrop-blur-md shadow-xl p-1"
        >
          {suggestions.map((city) => (
            <button
              key={`${city.nome}-${city.uf}`}
              type="button"
              role="option"
              onMouseDown={(e) => {
                e.preventDefault();
                handlePickSuggestion(city);
              }}
              className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-sky-500/20 hover:text-sky-100 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <MapPin size={11} className="shrink-0 text-sky-400" />
                <span className="truncate">{city.nome}</span>
              </span>
              <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                {city.uf}
              </span>
            </button>
          ))}
        </div>
      )}

      {pendingConfirm && (
        <div className="mt-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 p-2 text-[11px] text-amber-100 flex flex-wrap items-center justify-between gap-2">
          <span>
            Substituir <strong>{value}</strong>
            {ufValue ? `/${ufValue}` : ''} por{' '}
            <strong>{pendingConfirm.label}</strong>?
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => applySelection(pendingConfirm)}
              className="inline-flex items-center gap-1 rounded bg-emerald-500/25 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-medium text-emerald-100 hover:bg-emerald-500/35 cursor-pointer"
            >
              <Check size={10} />
              Confirmar
            </button>
            <button
              type="button"
              onClick={() => setPendingConfirm(null)}
              className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/20 cursor-pointer"
            >
              <X size={10} />
              Manter atual
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
